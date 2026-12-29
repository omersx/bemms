/**
 * BEMMS AI — Orchestrator
 *
 * The core agent loop. Receives a user message, resolves context,
 * calls the knowledge service, optionally calls a model provider,
 * and returns a cited response.
 *
 * Supports two modes:
 * 1. **Streaming mode** (with StepEmitter): emits real-time steps for the
 *    agent-style UI — thinking, tool calls, search results, text deltas.
 * 2. **Non-streaming mode** (without StepEmitter): returns the final response
 *    directly. Used by server actions.
 *
 * Design rules:
 * - The orchestrator never calls the database directly — it uses tools.
 * - Every response includes source citations from the knowledge service.
 * - The model never invents sources or chooses scopes.
 * - If no model is available, the orchestrator returns structured evidence directly.
 */

import { db } from '@/lib/db';
import { agentSessions, agentMessages } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import type { SessionUser } from '@/lib/auth/types';
import { searchHistoricalMaintenanceCases } from '../knowledge/service';
import { ensureUnifiedIndex, searchDocuments } from '../knowledge/documents/service';
import type { DocumentSearchMatch } from '../knowledge/documents/types';
import { resolveUserKnowledgeScope, type ResolvedScope } from '../knowledge/scope';
import { createAgentAuditEvent } from '../audit';
import type {
  CopilotRequest,
  CopilotResponse,
  CopilotMessage,
  CopilotSource,
} from './types';
import type { StepEmitter } from './steps';
import type { HistoricalMaintenanceCase } from '../knowledge/types';
import type { ModelMessage } from '../providers/types';
import { getBestSkill } from '../skills/registry';
import { hydrateRuntimeSkills } from '../skills/db-store';
import type { SkillDefinition } from '../skills/types';
import { SKILL_CREATOR_MODEL_TOOL, skillProposeCreateTool } from '../tools/skill/propose-create';
import { decideDelegation } from '../agents/registry';
import { executeAgent } from '../agents/executor';
import type { AgentResult } from '../agents/types';
import { getSessionMemories, getLongTermMemories, createMemory } from '../memory/service';
import type { MemoryEntry } from '../memory/types';
import { resolveProviderForMessage } from '../routing/resolve';
import {
  initializeMCPServers,
  isMCPInitialized,
  prepareMCPToolsForModel,
  buildMCPSystemPromptSection,
  type PreparedMCPTools,
} from '../mcp';
import {
  hydrateRuntimeAIConfig,
  getEffectiveMCPConfig,
} from '../settings/runtime-config';
import { runModelWithTools, emitTextInChunks, type ExtraModelToolEntry } from './tool-loop';
import {
  prepareBuiltinReadTools,
  buildBuiltinToolsSystemPromptSection,
} from './builtin-tools';
import { loadConversationHistory } from './history';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:orchestrator');

const SYSTEM_PROMPT = `You are the BEMMS Engineering Copilot — a biomedical engineering assistant embedded inside a hospital equipment management system.

Your role:
- Help biomedical engineers find relevant historical maintenance experience from BEMMS records.
- Answer questions about equipment, maintenance history, failure patterns, and past repairs.
- Always cite your sources — every claim must reference a specific BEMMS maintenance record.

Rules:
1. ONLY use information from the retrieved BEMMS records and tool outputs provided to you. Never fabricate data.
2. Clearly distinguish between:
   - KNOWN FACTS: data directly from BEMMS records
   - INFERENCE: your reasoning based on the evidence
   - RECOMMENDATIONS: your suggestions for next steps
3. If the retrieved records do not contain enough information to answer, say so clearly.
4. Never claim a maintenance procedure is manufacturer-approved unless the source explicitly states it.
5. Never invent equipment IDs, maintenance records, or failure histories.
6. Present source record numbers and links for every substantive claim.
7. When data quality is limited (missing diagnosis, root cause, etc.), note the gaps.
8. Use prior conversation messages to resolve follow-up references (e.g., "that device", "its tickets", "the same engineer"), but ALWAYS re-query live BEMMS tools for current statuses, counts, or records — never rely solely on earlier messages for live data.
9. Respond in the same language as the user's message. When responding in Arabic, use clear, natural biomedical engineering Arabic and Arabic section headings (الحقائق المؤكدة، الاستنتاج، التوصيات) instead of English headings, while keeping device codes (e.g., HOSP-ICU-002), ticket numbers (e.g., TCK-...), raw status/enum tokens, URLs, and Markdown links verbatim.

You are an assistant, not a replacement for the engineer's judgment.`;

/** No-op emitter for non-streaming mode */
const NOOP_EMIT: StepEmitter = () => {};

/**
 * Process a copilot request: retrieve evidence, optionally call the model, return cited response.
 *
 * @param actor - The authenticated user
 * @param request - The copilot request
 * @param emit - Optional StepEmitter callback for streaming UI. If omitted, steps are not emitted.
 */
export async function processCopilotRequest(
  actor: SessionUser,
  request: CopilotRequest,
  emit?: StepEmitter,
): Promise<CopilotResponse> {
  const startTime = Date.now();
  const step = emit || NOOP_EMIT;

  if (!actor.organizationId) {
    step({ type: 'error', message: 'User has no organization — cannot use the copilot.' });
    throw new Error('User has no organization — cannot use the copilot.');
  }

  // ── Step 1: Resolve or create session ───────────────────────────────────────
  step({ type: 'thinking', message: 'Starting copilot session...' });

  const { sessionId, isNew } = await resolveSession(actor, request);
  step({ type: 'session_resolved', sessionId, isNew });

  // ── Step 1b: Load recent prior turns BEFORE storing the new user message ────
  let conversationHistory: ModelMessage[] = [];
  if (!isNew) {
    try {
      conversationHistory = await loadConversationHistory(sessionId);
      if (conversationHistory.length > 0) {
        log.debug('Conversation history loaded', {
          sessionId,
          turns: conversationHistory.length,
        });
      }
    } catch (err: unknown) {
      // Conversation history is non-critical — log and continue without prior turns
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      log.warn('Failed to load conversation history', { error: errorMessage });
    }
  }

  // ── Step 2: Store the user message ──────────────────────────────────────────
  await storeMessage(sessionId, 'user', request.message);

  // ── Step 3: Resolve scope ───────────────────────────────────────────────────
  step({ type: 'thinking', message: 'Resolving your access scope...' });

  const scope = await resolveUserKnowledgeScope(actor);
  const scopeLabel = describeScopeForUI(scope);
  step({ type: 'scope_resolved', scope: scopeLabel });

  // ── Step 3a: Load memory context & record structured entity context ─────────
  let memoryContext = '';
  try {
    const [sessionMems, longTermMems] = await Promise.all([
      getSessionMemories(actor, sessionId),
      getLongTermMemories(actor),
    ]);

    // Record structured page entity context in session memory (never raw message text)
    if (
      request.context?.id &&
      (request.context.type === 'device' ||
        request.context.type === 'ticket' ||
        request.context.type === 'maintenance_task')
    ) {
      const alreadyTracked = sessionMems.some(
        (m) => m.category === 'investigation_context' && m.metadata?.contextId === request.context?.id,
      );
      if (!alreadyTracked) {
        const entityLabel = request.context.label || request.context.id;
        const created = await createMemory(actor, {
          memoryType: 'session',
          category: 'investigation_context',
          sessionId,
          content: `Investigating ${request.context.type.replace('_', ' ')}: ${entityLabel}`,
          metadata: {
            contextType: request.context.type,
            contextId: request.context.id,
          },
        });
        sessionMems.unshift(created);
      }
    }

    memoryContext = buildMemoryContext(sessionMems, longTermMems);
    if (sessionMems.length > 0 || longTermMems.length > 0) {
      log.debug('Memory loaded', {
        sessionMemories: sessionMems.length,
        longTermMemories: longTermMems.length,
      });
    }
  } catch (err: unknown) {
    // Memory is non-critical — log and continue
    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    log.warn('Failed to load memory context', { error: errorMessage });
  }

  // ── Step 3a′: Pure greeting fast-path (when a model provider is connected) ───
  if (isSimpleGreeting(request.message)) {
    await hydrateRuntimeAIConfig();
    const greetingRoute = resolveProviderForMessage({
      message: request.message,
      context: request.context,
    });
    if (greetingRoute?.provider) {
      step({ type: 'thinking', message: 'Preparing reply...' });
      const loopResult = await runModelWithTools({
        provider: greetingRoute.provider,
        modelId: greetingRoute.modelId,
        messages: [
          {
            role: 'system',
            content:
              (conversationHistory.length > 0
                ? 'The user sent a brief acknowledgment, thanks, or check-in in an ongoing conversation. Respond warmly and concisely in the same language, staying consistent with the prior messages. Do not invent new database facts.'
                : 'The user sent a brief greeting or conversational check-in. Respond warmly and concisely in the same language as the user as the BEMMS Engineering Copilot, briefly mentioning you can help with biomedical equipment, maintenance records, troubleshooting manuals, and procedures. Do not mention missing search results.') +
              (request.locale === 'ar'
                ? ' If the user message is ambiguous or language-neutral (for example "ok", "hi", or a code), reply in natural Arabic.'
                : ''),
          },
          ...conversationHistory,
          { role: 'user', content: request.message },
        ],
        systemPrompt: SYSTEM_PROMPT,
        temperature: 0.4,
        maxTokens: 300,
        actor,
        sessionId,
        emit,
      });

      const latencyMs = Date.now() - startTime;
      await storeMessage(sessionId, 'assistant', loopResult.content, {
        sourceRecordIds: [],
        modelId: loopResult.modelId,
      });

      await createAgentAuditEvent({
        organizationId: actor.organizationId,
        userId: actor.id,
        sessionId,
        eventType: 'model_call',
        modelId: loopResult.modelId,
        sourceRecordIds: [],
        latencyMs,
        metadata: {
          greetingFastPath: true,
          routingSlot: greetingRoute.slot,
        },
      });

      step({ type: 'done', latencyMs, modelId: loopResult.modelId });

      return {
        sessionId,
        message: {
          content: loopResult.content,
          sources: [],
          limitations: [],
          modelId: loopResult.modelId,
          latencyMs,
        },
      };
    }
  }

  // ── Step 3b: Hydrate DB skills & match skill ────────────────────────────────
  await hydrateRuntimeSkills();
  const activeSkill = getBestSkill(request.message, request.context?.type as any);
  if (activeSkill) {
    step({
      type: 'thinking',
      message: `Activated skill: ${activeSkill.name}`,
    });
    log.debug('Skill activated', { skillId: activeSkill.id, name: activeSkill.name });
  }

  // ── Step 3b′: Hydrate runtime AI config & initialize MCP servers ──────────
  await hydrateRuntimeAIConfig();

  const builtinReadTools = prepareBuiltinReadTools();
  const canUseSkillCreator = (actor.roles || []).includes('SYS_ADMIN');
  const extraModelTools: ExtraModelToolEntry[] = [
    ...builtinReadTools,
    ...(canUseSkillCreator
      ? [{ llmTool: SKILL_CREATOR_MODEL_TOOL, toolDef: skillProposeCreateTool }]
      : []),
  ];

  let mcpPrepared: PreparedMCPTools | undefined;
  const effectiveMcp = await getEffectiveMCPConfig();
  if (effectiveMcp.enabled) {
    try {
      if (!isMCPInitialized()) {
        step({ type: 'thinking', message: 'Connecting to external MCP tool servers...' });
        await initializeMCPServers(effectiveMcp);
      }
      const prepared = prepareMCPToolsForModel();
      if (prepared.llmTools.length > 0) {
        mcpPrepared = prepared;
        log.debug('MCP tools prepared for model', { count: prepared.llmTools.length });
      }
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      log.error('MCP initialization failed — continuing without external tools', { error: errorMessage });
    }
  }

  // ── Step 3c: Check agent delegation ─────────────────────────────────────────
  const delegation = decideDelegation(request.message);

  if (delegation.type === 'delegate') {
    log.info('Delegating to subagents', {
      agents: delegation.agents.map((a) => a.id),
      reason: delegation.reason,
    });

    step({
      type: 'thinking',
      message: delegation.reason,
    });

    // Execute all delegated agents in parallel
    const agentResults: AgentResult[] = [];

    const agentPromises = delegation.agents.map(async (agent) => {
      step({
        type: 'agent_delegation',
        agentId: agent.id,
        agentName: agent.name,
        reason: `Delegating to ${agent.name}`,
      });

      const agentStartTime = Date.now();
      const result = await executeAgent(agent, {
        actor,
        message: request.message,
        sessionId,
        emit: step,
        pageContext: request.context,
        memoryContext: memoryContext || undefined,
      });

      step({
        type: 'agent_result',
        agentId: agent.id,
        agentName: agent.name,
        summary: `${agent.name} completed with ${result.toolResults.length} tool call${result.toolResults.length !== 1 ? 's' : ''}`,
        toolsUsed: result.toolResults.map((r) => r.tool),
        durationMs: Date.now() - agentStartTime,
      });

      return result;
    });

    const results = await Promise.all(agentPromises);
    agentResults.push(...results);

    // Aggregate results from all agents
    const aggregatedContent = aggregateAgentResults(agentResults, delegation.agents);
    const allSources = buildSourcesFromAgentResults(agentResults);
    const latencyMs = Date.now() - startTime;

    // Try to synthesize with model if available
    let responseContent: string;
    let modelId: string | undefined;

    // Route to best model for synthesis
    const routedProvider = resolveProviderForMessage({
      message: request.message,
      context: request.context,
      skillId: activeSkill?.id,
    });
    const provider = routedProvider?.provider;
    if (provider) {
      try {
        step({ type: 'analyzing', message: 'Synthesizing results from specialized agents...' });

        const effectiveSystemPrompt = buildEffectiveSystemPrompt(
          activeSkill,
          memoryContext,
          mcpPrepared,
          canUseSkillCreator,
          builtinReadTools,
          request.locale,
        );

        const synthMessages: ModelMessage[] = [
          { role: 'system', content: `## Subagent Results\n\n${aggregatedContent}` },
          ...conversationHistory,
          { role: 'user', content: request.message },
        ];

        const synthResult = await runModelWithTools({
          provider,
          modelId: routedProvider?.modelId,
          messages: synthMessages,
          systemPrompt: effectiveSystemPrompt,
          temperature: 0.3,
          maxTokens: 2000,
          mcpPrepared,
          extraModelTools,
          actor,
          sessionId,
          emit,
        });
        responseContent = synthResult.content;
        modelId = synthResult.modelId;
      } catch {
        // Fallback to aggregated text
        responseContent = aggregatedContent;
        emitTextInChunks(step, responseContent);
      }
    } else {
      const canConfigure = canActorConfigureCopilot(actor);
      const notice = `No AI model provider is connected — showing collected results directly. ${buildNoProviderNotice(canConfigure)}\n\n`;
      responseContent = notice + aggregatedContent;
      emitTextInChunks(step, responseContent);
    }

    // Store and audit
    await storeMessage(sessionId, 'assistant', responseContent, {
      sourceRecordIds: agentResults.flatMap((r) => r.sourceRecordIds),
      modelId,
    });

    await createAgentAuditEvent({
      organizationId: actor.organizationId!,
      userId: actor.id,
      sessionId,
      eventType: 'knowledge_search',
      contextType: request.context?.type,
      contextId: request.context?.id,
      sourceRecordIds: agentResults.flatMap((r) => r.sourceRecordIds),
      latencyMs,
      metadata: {
        query: request.message.substring(0, 200),
        delegatedAgents: delegation.agents.map((a) => a.id),
        skillId: activeSkill?.id,
      },
    });

    step({ type: 'done', latencyMs, modelId });

    return {
      sessionId,
      message: {
        content: responseContent,
        sources: allSources,
        limitations: [],
        modelId,
        latencyMs,
      },
    };
  }

  // ── Step 4: Search knowledge base (direct handling) ─────────────────────────
  const searchInput = {
    context: {
      currentDeviceId: request.context?.type === 'device' ? request.context.id : undefined,
      currentTicketId: request.context?.type === 'ticket' ? request.context.id : undefined,
      currentMaintenanceTaskId: request.context?.type === 'maintenance_task' ? request.context.id : undefined,
    },
    query: {
      text: request.message,
      limit: 5,
    },
  };

  step({
    type: 'tool_start',
    tool: 'search_maintenance_cases',
    description: 'Searching historical maintenance records',
    input: {
      query: request.message.substring(0, 100),
      ...(request.context?.type ? { contextType: request.context.type } : {}),
      ...(request.context?.id ? { contextId: request.context.id } : {}),
    },
  });

  const searchStartTime = Date.now();
  const evidence = await searchHistoricalMaintenanceCases(actor, searchInput);
  const searchDurationMs = Date.now() - searchStartTime;

  step({
    type: 'tool_end',
    tool: 'search_maintenance_cases',
    summary: evidence.cases.length > 0
      ? `Found ${evidence.cases.length} matching record${evidence.cases.length > 1 ? 's' : ''}`
      : 'No matching records found',
    durationMs: searchDurationMs,
    output: {
      count: evidence.cases.length,
      devices: [...new Set(evidence.cases.map((c) => c.device.name))],
    },
  });

  // Also query unified PDF & Markdown knowledge base (Stage-1 Hybrid PageIndex filter)
  let docMatches: DocumentSearchMatch[] = [];
  try {
    await ensureUnifiedIndex();
    const docSearch = searchDocuments({
      text: request.message,
      limit: 3,
      organizationId: actor.organizationId ?? undefined,
    });
    docMatches = docSearch.results;
    if (docMatches.length > 0) {
      step({
        type: 'tool_end',
        tool: 'document.search',
        summary: `Found ${docMatches.length} matching manual/SOP section${docMatches.length > 1 ? 's' : ''}`,
        durationMs: 0,
        output: { count: docMatches.length },
      });
    }
  } catch (err: unknown) {
    log.debug('Document search skipped in orchestrator', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
  }

  // ── Step 5: Build sources and limitations ───────────────────────────────────
  const sources = buildSources(evidence.cases);

  const allLimitations = new Set<string>();
  for (const c of evidence.cases) {
    for (const l of c.quality.limitations) {
      allLimitations.add(l);
    }
  }
  const limitations = Array.from(allLimitations);

  if (sources.length > 0) {
    step({ type: 'sources', sources });
  }
  if (limitations.length > 0) {
    step({ type: 'limitations', items: limitations });
  }

  // ── Step 6: Generate response ───────────────────────────────────────────────
  let responseContent: string;
  let modelId: string | undefined;

  // Route to best model based on request classification
  const routedProvider = resolveProviderForMessage({
    message: request.message,
    context: request.context,
    skillId: activeSkill?.id,
  });
  const provider = routedProvider?.provider;

  if (provider) {
    // Model is available
    step({ type: 'analyzing', message: `Analyzing ${evidence.cases.length} maintenance record${evidence.cases.length !== 1 ? 's' : ''} with AI model...` });

    try {
      const hasMCPTools = Boolean(mcpPrepared && mcpPrepared.llmTools.length > 0);
      const hasBuiltinTools = builtinReadTools.length > 0;
      const modelMessages = buildModelMessages(
        request.message,
        evidence.cases,
        request.context,
        hasMCPTools,
        docMatches,
        hasBuiltinTools,
        conversationHistory,
      );
      const effectiveSystemPrompt = buildEffectiveSystemPrompt(
        activeSkill,
        memoryContext,
        mcpPrepared,
        canUseSkillCreator,
        builtinReadTools,
        request.locale,
      );

      const loopResult = await runModelWithTools({
        provider,
        modelId: routedProvider?.modelId,
        messages: modelMessages,
        systemPrompt: effectiveSystemPrompt,
        temperature: 0.3,
        maxTokens: 1500,
        mcpPrepared,
        extraModelTools,
        actor,
        sessionId,
        emit,
      });

      responseContent = loopResult.content;
      modelId = loopResult.modelId;

      // Audit the model call
      await createAgentAuditEvent({
        organizationId: actor.organizationId,
        userId: actor.id,
        sessionId,
        eventType: 'model_call',
        modelId,
        sourceRecordIds: evidence.cases.map((c) => c.source.maintenanceRecordId),
        latencyMs: Date.now() - startTime,
        metadata: {
          casesProvided: evidence.cases.length,
          skillId: activeSkill?.id,
          routingSlot: routedProvider?.slot,
          toolCallsExecuted: loopResult.toolCallsExecuted,
          approvalsProposed: loopResult.approvalsProposed,
          mcpToolCallsExecuted: loopResult.toolCallsExecuted,
          mcpApprovalsProposed: loopResult.approvalsProposed,
        },
      });
    } catch (err: any) {
      log.error('Model call failed — falling back to structured evidence', err);
      step({ type: 'error', message: 'AI model unavailable — showing structured evidence instead.' });
      responseContent = formatStructuredEvidence(evidence.cases, request.message, {
        reason: 'model_error',
        canConfigureProvider: canActorConfigureCopilot(actor),
        docMatches,
      });
      emitTextInChunks(step, responseContent);
    }
  } else {
    // No model available — return structured evidence or setup guidance directly
    const canConfigureProvider = canActorConfigureCopilot(actor);
    step({
      type: 'analyzing',
      message:
        evidence.cases.length > 0 || docMatches.length > 0
          ? `No AI model connected — formatting ${evidence.cases.length} maintenance record${evidence.cases.length !== 1 ? 's' : ''} and ${docMatches.length} manual match${docMatches.length !== 1 ? 'es' : ''}...`
          : 'No AI model provider connected — preparing setup guidance...',
    });
    responseContent = formatStructuredEvidence(evidence.cases, request.message, {
      reason: 'no_provider',
      canConfigureProvider,
      docMatches,
    });
    emitTextInChunks(step, responseContent);
  }

  const latencyMs = Date.now() - startTime;

  // ── Step 7: Store the assistant response ────────────────────────────────────
  await storeMessage(sessionId, 'assistant', responseContent, {
    sourceRecordIds: evidence.cases.map((c) => c.source.maintenanceRecordId),
    modelId,
  });

  // ── Step 8: Audit ───────────────────────────────────────────────────────────
  await createAgentAuditEvent({
    organizationId: actor.organizationId,
    userId: actor.id,
    sessionId,
    eventType: 'knowledge_search',
    contextType: request.context?.type,
    contextId: request.context?.id,
    sourceRecordIds: evidence.cases.map((c) => c.source.maintenanceRecordId),
    latencyMs,
    metadata: {
      query: request.message.substring(0, 200),
      casesFound: evidence.cases.length,
      skillId: activeSkill?.id,
    },
  });

  // ── Step 9: Done ────────────────────────────────────────────────────────────
  step({ type: 'done', latencyMs, modelId });

  return {
    sessionId,
    message: {
      content: responseContent,
      sources,
      limitations,
      modelId,
      latencyMs,
    },
  };
}

// ── Internal helpers ──────────────────────────────────────────────────────────

interface SessionResolution {
  sessionId: string;
  isNew: boolean;
}

async function resolveSession(actor: SessionUser, request: CopilotRequest): Promise<SessionResolution> {
  if (request.sessionId) {
    // Verify the session belongs to this user and organization
    const existing = await db.query.agentSessions.findFirst({
      where: eq(agentSessions.id, request.sessionId),
    });

    if (existing && existing.userId === actor.id && existing.organizationId === actor.organizationId) {
      // Update the session timestamp
      await db.update(agentSessions)
        .set({ updatedAt: new Date() })
        .where(eq(agentSessions.id, request.sessionId));
      return { sessionId: request.sessionId, isNew: false };
    }
    // Session not found or not owned — create new
    log.warn('Session not found or not authorized — creating new session', {
      requestedSessionId: request.sessionId,
      userId: actor.id,
    });
  }

  // Create a new session
  const [newSession] = await db.insert(agentSessions).values({
    organizationId: actor.organizationId!,
    userId: actor.id,
    title: request.message.substring(0, 100),
    contextType: (request.context?.type as any) || 'general',
    contextId: request.context?.id || null,
    status: 'active',
  }).returning();

  await createAgentAuditEvent({
    organizationId: actor.organizationId!,
    userId: actor.id,
    sessionId: newSession.id,
    eventType: 'session_created',
    contextType: request.context?.type,
    contextId: request.context?.id,
  });

  return { sessionId: newSession.id, isNew: true };
}

async function storeMessage(
  sessionId: string,
  role: 'user' | 'assistant' | 'system' | 'tool',
  content: string,
  extra?: { sourceRecordIds?: string[]; modelId?: string; tokenCount?: number },
): Promise<void> {
  await db.insert(agentMessages).values({
    sessionId,
    role,
    content,
    sourceRecordIds: extra?.sourceRecordIds || null,
    modelId: extra?.modelId || null,
    tokenCount: extra?.tokenCount || null,
  });
}

function buildSources(cases: HistoricalMaintenanceCase[]): CopilotSource[] {
  const sources: CopilotSource[] = [];

  for (const c of cases) {
    sources.push({
      type: 'maintenance_record',
      id: c.source.maintenanceRecordId,
      label: `${c.source.maintenanceRecordNumber} — ${c.device.name}`,
      url: c.source.sourceUrl,
    });
  }

  return sources;
}

function buildModelMessages(
  userMessage: string,
  cases: HistoricalMaintenanceCase[],
  context?: CopilotRequest['context'],
  hasMCPTools = false,
  docMatches: DocumentSearchMatch[] = [],
  hasBuiltinTools = false,
  conversationHistory: ModelMessage[] = [],
): ModelMessage[] {
  const messages: ModelMessage[] = [];

  // Build context message with retrieved evidence
  if (cases.length > 0 || docMatches.length > 0) {
    let evidenceText = cases.length > 0 ? '## Retrieved BEMMS Records\n\n' : '';

    if (context?.type && context.id) {
      evidenceText += `Current page context: ${context.type} (${context.label || context.id})\n\n`;
    }

    for (const c of cases) {
      evidenceText += `### Record: ${c.source.maintenanceRecordNumber}\n`;
      evidenceText += `- **Device:** ${c.device.name} (${c.device.internalCode})`;
      if (c.device.manufacturer) evidenceText += ` — ${c.device.manufacturer}`;
      if (c.device.model) evidenceText += ` ${c.device.model}`;
      evidenceText += '\n';
      evidenceText += `- **Maintenance type:** ${c.engineering.maintenanceType}\n`;
      if (c.engineering.technicalCategory) evidenceText += `- **Technical category:** ${c.engineering.technicalCategory}\n`;
      if (c.engineering.diagnosis) evidenceText += `- **Diagnosis:** ${c.engineering.diagnosis}\n`;
      if (c.engineering.rootCause) evidenceText += `- **Root cause:** ${c.engineering.rootCause}\n`;
      if (c.engineering.findings) evidenceText += `- **Findings:** ${c.engineering.findings}\n`;
      if (c.engineering.workPerformed) evidenceText += `- **Work performed:** ${c.engineering.workPerformed}\n`;
      if (c.engineering.recommendations) evidenceText += `- **Recommendations:** ${c.engineering.recommendations}\n`;
      evidenceText += `- **Final result:** ${c.verification.finalResult} → Device: ${c.verification.finalDeviceStatus}\n`;

      if (c.parts.length > 0) {
        evidenceText += `- **Parts used:** ${c.parts.map((p) => `${p.partName} (${p.partNumber}) ×${p.quantity}`).join(', ')}\n`;
      }

      if (c.verification.checklistResults.length > 0) {
        evidenceText += `- **Checklist:** ${c.verification.checklistResults.length} items verified\n`;
      }

      if (c.quality.limitations.length > 0) {
        evidenceText += `- **⚠ Data gaps:** ${c.quality.limitations.join('; ')}\n`;
      }

      if (c.report) {
        evidenceText += `- **Original report:** ${c.report.title || 'N/A'}`;
        if (c.report.reportedProblemCategory) evidenceText += ` (${c.report.reportedProblemCategory})`;
        evidenceText += '\n';
      }

      evidenceText += `- **Link:** [${c.source.maintenanceRecordNumber}](${c.source.sourceUrl})\n\n`;
    }

    if (docMatches.length > 0) {
      evidenceText += '## Retrieved Knowledge Base Manuals & SOPs (PageIndex)\n\n';
      for (const m of docMatches) {
        const pageTag = m.pageStart
          ? m.pageEnd && m.pageEnd !== m.pageStart
            ? `pp. ${m.pageStart}–${m.pageEnd}`
            : `p. ${m.pageStart}`
          : '';
        evidenceText += `### ${m.documentTitle} — ${m.headingPath}${pageTag ? ` (${pageTag})` : ''}\n`;
        if (m.summary) evidenceText += `- **Summary:** ${m.summary}\n`;
        evidenceText += `${m.content}\n\n`;
      }
    }

    messages.push({ role: 'system', content: evidenceText });
  } else {
    messages.push({
      role: 'system',
      content: hasBuiltinTools || hasMCPTools
        ? `No pre-fetched historical maintenance cases matched this search. Use your live read-only BEMMS database and knowledge-base tools${hasBuiltinTools ? ' (e.g. device_search, ticket_search, department_list, maintenance_search, maintenance_overdue, device_history, document_list, document_search, document_get)' : ''} to query current hospital records before saying data is unavailable.${hasMCPTools ? ' Use external MCP tools if web search, scraping, or external documentation is needed.' : ''}`
        : 'No historical maintenance cases matched the search. Tell the user no relevant records were found and suggest refining their query.',
    });
  }

  if (conversationHistory.length > 0) {
    messages.push(...conversationHistory);
  }

  messages.push({ role: 'user', content: userMessage });

  return messages;
}

const GREETING_PATTERNS = [
  /^(?:hi|hello|hey|heyy+|yo|sup|hiya|good\s+(?:morning|afternoon|evening|day)|greetings|welcome)(?:\s+(?:there|copilot|assistant|team|bot|ai))?[!.,?؟\s]*$/i,
  /^(?:how\s+are\s+you|what(?:'s|s)\s+up|who\s+are\s+you|what\s+can\s+you\s+do)[!.,?؟\s]*$/i,
  /^(?:thanks|thank\s+you|thx|ok|okay|cool|nice|great|awesome|got\s+it|bye|goodbye)[!.,?؟\s]*$/i,
  /^(?:مرحبا|أهلا|اهلا|سلام|السلام\s+عليكم|صباح\s+الخير|مساء\s+الخير|شكرا|شكراً|تمام|حسناً|حسنا|كيف\s+حالك|من\s+أنت|ماذا\s+تستطيع\s+أن\s+تفعل)[!.,?؟\s]*$/,
];

/**
 * Returns true when a message is strictly a short greeting, thanks, or small-talk
 * check-in that should bypass database and manual keyword searches.
 */
export function isSimpleGreeting(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed || trimmed.length > 60) return false;
  return GREETING_PATTERNS.some((re) => re.test(trimmed));
}

function canActorConfigureCopilot(actor: SessionUser): boolean {
  return (actor.roles || []).some((r) => r === 'SYS_ADMIN' || r === 'ORG_ADMIN');
}

function buildNoProviderNotice(canConfigureProvider: boolean): string {
  return canConfigureProvider
    ? 'To enable conversational AI responses, connect a model provider in Administration → AI Copilot (/admin/copilot).'
    : 'Ask your system administrator to connect an AI model provider in Administration → AI Copilot.';
}

export interface StructuredEvidenceOptions {
  reason?: 'no_provider' | 'model_error';
  canConfigureProvider?: boolean;
  docMatches?: DocumentSearchMatch[];
}

/**
 * Format evidence as structured text when no model is available or a model call fails.
 * Provides clear setup guidance when no provider is configured, plus any matching records/manuals.
 */
export function formatStructuredEvidence(
  cases: HistoricalMaintenanceCase[],
  query: string,
  options?: StructuredEvidenceOptions,
): string {
  const reason = options?.reason ?? 'no_provider';
  const canConfigureProvider = options?.canConfigureProvider ?? false;
  const docMatches = options?.docMatches ?? [];

  if (cases.length === 0 && docMatches.length === 0) {
    if (reason === 'model_error') {
      return `The AI model is temporarily unavailable, and no historical maintenance cases matched your query: "${query}"\n\nTry broadening your search or checking different terms.`;
    }
    return `No AI model provider is connected yet, so Engineering Copilot is running in record-search mode.\n\nNo historical maintenance cases matched "${query}".\n\n${buildNoProviderNotice(canConfigureProvider)}`;
  }

  let output =
    reason === 'no_provider'
      ? `No AI model provider is connected — showing matching evidence directly.\n${buildNoProviderNotice(canConfigureProvider)}\n\n`
      : `Found **${cases.length} historical maintenance case${cases.length > 1 ? 's' : ''}** matching your query.\n\n`;

  if (docMatches.length > 0 && cases.length === 0) {
    output += formatDocMatchesText(docMatches);
    return output;
  }

  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    output += `---\n\n`;
    output += `### ${i + 1}. ${c.source.maintenanceRecordNumber}\n\n`;
    output += `**Device:** ${c.device.name} (${c.device.internalCode})`;
    if (c.device.manufacturer) output += ` — ${c.device.manufacturer}`;
    if (c.device.model) output += ` ${c.device.model}`;
    output += '\n\n';

    output += `**Type:** ${c.engineering.maintenanceType}`;
    if (c.engineering.technicalCategory) output += ` | **Category:** ${c.engineering.technicalCategory}`;
    output += '\n\n';

    if (c.engineering.diagnosis) output += `**Diagnosis:** ${c.engineering.diagnosis}\n\n`;
    if (c.engineering.rootCause) output += `**Root cause:** ${c.engineering.rootCause}\n\n`;
    if (c.engineering.workPerformed) output += `**Work performed:** ${c.engineering.workPerformed}\n\n`;
    if (c.engineering.findings) output += `**Findings:** ${c.engineering.findings}\n\n`;
    if (c.engineering.recommendations) output += `**Recommendations:** ${c.engineering.recommendations}\n\n`;

    if (c.parts.length > 0) {
      output += `**Parts used:** ${c.parts.map((p) => `${p.partName} ×${p.quantity}`).join(', ')}\n\n`;
    }

    output += `**Result:** ${c.verification.finalResult} → Device status: ${c.verification.finalDeviceStatus}\n\n`;

    if (c.quality.limitations.length > 0) {
      output += `⚠ **Data gaps:** ${c.quality.limitations.join(' | ')}\n\n`;
    }

    output += `📎 [View record](${c.source.sourceUrl})\n\n`;
  }

  if (docMatches.length > 0) {
    output += formatDocMatchesText(docMatches);
  }

  return output;
}

function formatDocMatchesText(docMatches: DocumentSearchMatch[]): string {
  let text = `### Matching Knowledge Base Manuals (${docMatches.length})\n\n`;
  for (const m of docMatches) {
    const pageTag = m.pageStart
      ? m.pageEnd && m.pageEnd !== m.pageStart
        ? `pp. ${m.pageStart}–${m.pageEnd}`
        : `p. ${m.pageStart}`
      : '';
    text += `- **${m.documentTitle}** — ${m.headingPath}${pageTag ? ` (${pageTag})` : ''}\n`;
    if (m.summary) text += `  ${m.summary}\n`;
  }
  text += '\n';
  return text;
}

/**
 * Aggregate results from multiple subagents into a single text block.
 * Used by the Lead Agent to combine findings before model synthesis.
 */
function aggregateAgentResults(
  results: AgentResult[],
  agents: import('../agents/types').AgentDefinition[],
): string {
  let output = '';

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const agent = agents[i];
    output += `### ${agent?.name || `Agent ${i + 1}`}\n\n`;
    output += result.content;
    output += '\n\n';
  }

  return output;
}

/**
 * Build CopilotSource[] from aggregated agent results.
 * Deduplicates source record IDs across agents.
 */
function buildSourcesFromAgentResults(results: AgentResult[]): CopilotSource[] {
  const seen = new Set<string>();
  const sources: CopilotSource[] = [];

  for (const result of results) {
    for (const id of result.sourceRecordIds) {
      if (!seen.has(id)) {
        seen.add(id);
        sources.push({
          type: 'maintenance_record',
          id,
          label: id,
          url: `/maintenance/${id}`,
        });
      }
    }
  }

  return sources;
}

/**
 * Describe the resolved scope in human-readable form for the UI.
 */
function describeScopeForUI(scope: ResolvedScope): string {
  if (scope.isUnrestricted) return 'Full organization access';
  const parts: string[] = [];
  if (scope.hospitalIds.length > 0) {
    parts.push(`${scope.hospitalIds.length} hospital${scope.hospitalIds.length > 1 ? 's' : ''}`);
  }
  if (scope.departmentIds.length > 0) {
    parts.push(`${scope.departmentIds.length} department${scope.departmentIds.length > 1 ? 's' : ''}`);
  }
  if (parts.length === 0) return 'Organization-wide access';
  return parts.join(' → ');
}


/**
 * Build the effective system prompt by combining:
 * 1. Base SYSTEM_PROMPT
 * 2. Active skill's system prompt addition (if any)
 * 3. Memory context (session + long-term memories)
 * 4. MCP external tools section (if any MCP tools are available)
 */
function buildEffectiveSystemPrompt(
  activeSkill: SkillDefinition | undefined,
  memoryContext: string,
  mcpPrepared?: PreparedMCPTools,
  canUseSkillCreator = false,
  builtinReadTools: ExtraModelToolEntry[] = [],
  locale?: 'en' | 'ar',
): string {
  let prompt = SYSTEM_PROMPT;

  if (locale === 'ar') {
    prompt += `\n\n## UI Language Fallback\nThe user interface is currently set to Arabic. Always match the language of the user's message; if the user message is short, ambiguous, or contains only an identifier/code (e.g., "ok", "hi", "HOSP-ICU-002"), respond in natural biomedical engineering Arabic.`;
  }

  const builtinSection = buildBuiltinToolsSystemPromptSection(builtinReadTools);
  if (builtinSection) {
    prompt += `\n\n${builtinSection}`;
  }

  if (canUseSkillCreator) {
    prompt += `\n\n## Skill Creator Capability (SYS_ADMIN Only)\nIf the System Administrator asks to create, design, or install a new Agent Skill, call \`skill__propose_create\` with structured Markdown instructions, trigger keywords, relevant BEMMS contexts, and existing read-only tools. It will present a confirmation card before saving.`;
  }

  if (activeSkill) {
    prompt += `\n\n${activeSkill.systemPromptAddition}`;
  }

  if (memoryContext) {
    prompt += `\n\n${memoryContext}`;
  }

  if (mcpPrepared && mcpPrepared.llmTools.length > 0) {
    const mcpSection = buildMCPSystemPromptSection(mcpPrepared);
    if (mcpSection) {
      prompt += `\n\n${mcpSection}`;
    }
  }

  return prompt;
}

/**
 * Build a memory context block from session and long-term memories.
 * Returns empty string if no memories are available.
 */
function buildMemoryContext(
  sessionMemories: MemoryEntry[],
  longTermMemories: MemoryEntry[],
): string {
  if (sessionMemories.length === 0 && longTermMemories.length === 0) {
    return '';
  }

  let context = '## Memory Context\n\n';

  if (sessionMemories.length > 0) {
    context += '### Session Memory (current investigation)\n\n';
    for (const mem of sessionMemories) {
      context += `- **[${mem.category}]** ${mem.content}\n`;
    }
    context += '\n';
  }

  if (longTermMemories.length > 0) {
    context += '### Long-term Memory (user preferences & policies)\n\n';
    for (const mem of longTermMemories) {
      context += `- **[${mem.category}]** ${mem.content}\n`;
    }
    context += '\n';
  }

  return context;
}
