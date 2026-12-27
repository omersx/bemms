/**
 * BEMMS AI — Agent Executor
 *
 * Runs a subagent: calls its tools in sequence, builds context,
 * and returns a structured result for the Lead Agent to aggregate.
 *
 * The executor:
 * 1. Emits UI steps showing which agent is working
 * 2. Calls each of the agent's tools with the user's query
 * 3. Collects tool results and source records
 * 4. Optionally calls the model with the agent's system prompt + tool results
 * 5. Returns the aggregated result
 *
 * This is the "inner loop" for subagent execution. The Lead Agent's
 * outer loop delegates here and aggregates the results.
 */

import type { AgentDefinition, AgentExecutionContext, AgentResult, AgentToolResult } from './types';
import { getTool } from '../tools/registry';
import { resolveProviderForMessage } from '../routing/resolve';
import { getBestSkill } from '../skills/registry';
import type { ModelMessage } from '../providers/types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:agents:executor');

/**
 * Execute a subagent: run its tools and optionally call the model.
 *
 * The executor uses a lightweight heuristic to decide which of the
 * agent's tools to call based on the user message, then feeds the
 * results to the model (if available) with the agent's system prompt.
 */
export async function executeAgent(
  agent: AgentDefinition,
  context: AgentExecutionContext,
): Promise<AgentResult> {
  const { actor, message, emit } = context;
  const startTime = Date.now();

  emit({
    type: 'thinking',
    message: `${agent.name} is working on your query...`,
  });

  log.debug('Executing agent', { agentId: agent.id, message: message.substring(0, 100) });

  // ── Step 1: Run relevant tools ──────────────────────────────────────────────
  const toolResults: AgentToolResult[] = [];
  const allSourceRecordIds: string[] = [];

  for (const toolName of agent.tools) {
    const tool = getTool(toolName);
    if (!tool) {
      log.warn(`Agent "${agent.id}" references unknown tool "${toolName}"`);
      continue;
    }

    // Skip write tools in subagent execution — they need approval flow
    if (tool.category === 'write') continue;

    // For device.history, require a real UUID from page context or a preceding device.search result
    let overrideInput: Record<string, unknown> | null = null;
    if (toolName === 'device.history') {
      const ctxDeviceId =
        context.pageContext?.type === 'device' && isUuid(context.pageContext.id)
          ? context.pageContext.id
          : undefined;
      const searchResult = toolResults.find((r) => r.tool === 'device.search' && r.success);
      const firstDevice = (
        searchResult?.data as { devices?: Array<{ id?: string }> } | undefined
      )?.devices?.[0];
      const targetDeviceId = ctxDeviceId || (isUuid(firstDevice?.id) ? firstDevice.id : undefined);
      if (!targetDeviceId) {
        continue; // No valid device UUID available — skip invalid device.history call
      }
      overrideInput = { deviceId: targetDeviceId, limit: 20 };
    }

    // For document.get in sequential agent execution, feed the top documentId from document.search
    if (toolName === 'document.get') {
      const searchResult = toolResults.find((r) => r.tool === 'document.search' && r.success);
      const firstMatch = (searchResult?.data as { results?: Array<{ documentId?: string }> } | undefined)?.results?.[0];
      if (!firstMatch?.documentId) {
        continue; // Nothing matched document.search — skip invalid document.get call
      }
      overrideInput = { documentId: firstMatch.documentId };
    }

    try {
      const toolInput = overrideInput ?? buildToolInput(toolName, message, context);

      emit({
        type: 'tool_start',
        tool: toolName,
        description: `${agent.name}: ${tool.description}`,
        input: toolInput,
      });

      const toolStartTime = Date.now();
      const result = await tool.execute(toolInput, actor);

      const durationMs = Date.now() - toolStartTime;

      const agentToolResult: AgentToolResult = {
        tool: toolName,
        success: result.success,
        summary: result.success
          ? summarizeToolResult(toolName, result.data)
          : (result.error || 'Tool call failed'),
        data: result.data,
        sourceRecordIds: result.sourceRecordIds,
      };

      toolResults.push(agentToolResult);

      if (result.sourceRecordIds) {
        allSourceRecordIds.push(...result.sourceRecordIds);
      }

      emit({
        type: 'tool_end',
        tool: toolName,
        summary: agentToolResult.summary,
        durationMs,
        output: { success: result.success },
      });
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      log.error(`Tool "${toolName}" failed in agent "${agent.id}"`, { error: errorMessage });
      toolResults.push({
        tool: toolName,
        success: false,
        summary: `Error: ${errorMessage}`,
      });
    }
  }

  // ── Step 2: Activate matching skill ─────────────────────────────────────────
  const activeSkill = agent.skills.length > 0
    ? getBestSkill(message, context.pageContext?.type as any)
    : undefined;

  // ── Step 3: Generate response with model (if available) ─────────────────────
  const routedProvider = resolveProviderForMessage({
    message,
    context: context.pageContext,
    skillId: activeSkill?.id,
    modelOverride: agent.model,
  });
  const provider = routedProvider?.provider;
  let content: string;
  let modelId: string | undefined;

  if (provider && toolResults.some((r) => r.success)) {
    emit({
      type: 'analyzing',
      message: `${agent.name} is analyzing the results...`,
    });

    let systemPrompt = activeSkill
      ? `${agent.systemPrompt}\n\n${activeSkill.systemPromptAddition}`
      : agent.systemPrompt;

    if (context.memoryContext) {
      systemPrompt += `\n\n${context.memoryContext}`;
    }

    const modelMessages = buildAgentModelMessages(message, toolResults);

    try {
      const response = await provider.generate({
        messages: modelMessages,
        systemPrompt,
        temperature: 0.3,
        maxTokens: 1000,
        model: routedProvider?.modelId,
      });

      content = response.content;
      modelId = response.modelId || routedProvider?.modelId;
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      log.error(`Model call failed in agent "${agent.id}"`, { error: errorMessage });
      content = formatToolResultsAsText(agent, toolResults);
    }
  } else {
    // No model or no successful tool results — format as structured text
    content = formatToolResultsAsText(agent, toolResults);
  }

  const latencyMs = Date.now() - startTime;
  log.debug('Agent execution complete', {
    agentId: agent.id,
    toolResults: toolResults.length,
    successfulTools: toolResults.filter((r) => r.success).length,
    latencyMs,
  });

  return {
    content,
    sourceRecordIds: allSourceRecordIds,
    modelId,
    toolResults,
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

const BROAD_QUERY_STOPWORDS = new Set([
  'analyze', 'analysis', 'investigate', 'investigation', 'compare', 'comparison',
  'correlate', 'report', 'comprehensive', 'detailed', 'depth', 'trend', 'pattern',
  'patterns', 'root', 'cause', 'failure', 'rate', 'why', 'explain', 'caused',
  'show', 'list', 'find', 'search', 'get', 'check', 'give', 'tell', 'what', 'which',
  'how', 'many', 'our', 'the', 'and', 'for', 'with', 'from', 'that', 'this', 'all',
  'are', 'have', 'has', 'about', 'into', 'hospital', 'bemms', 'current', 'status',
  'inventory', 'equipment', 'device', 'devices', 'medical', 'maintenance', 'ticket',
  'tickets', 'service', 'task', 'tasks', 'department', 'departments', 'history',
  'overview', 'summary',
]);

/**
 * Extract a targeted search phrase (e.g. an asset code or specific equipment name)
 * from a natural-language prompt so SQL `ILIKE` filters don't return zero rows on
 * broad sentences like "Analyze our hospital equipment inventory and device status".
 */
export function extractSearchText(message: string): string | undefined {
  const trimmed = message.trim();
  if (!trimmed) return undefined;

  // Prefer explicit internal/asset codes like HOSP-ICU-002 or TCK-202610-54503
  const codeMatch = trimmed.match(/\b[A-Z]{2,8}(?:-[A-Z0-9]{2,}){1,3}\b/);
  if (codeMatch) return codeMatch[0];

  const tokens = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !BROAD_QUERY_STOPWORDS.has(t));

  if (tokens.length === 0) return undefined;
  return tokens.slice(0, 3).join(' ').substring(0, 200);
}

/**
 * Build tool input from the user message.
 * Maps common tool names to their exact Zod input schemas.
 */
export function buildToolInput(
  toolName: string,
  message: string,
  context: AgentExecutionContext,
): Record<string, unknown> {
  const query = message.substring(0, 200);
  const extractedText = extractSearchText(message);

  switch (toolName) {
    case 'device.search':
      return { ...(extractedText ? { text: extractedText } : {}), limit: 10 };

    case 'device.history':
      if (context.pageContext?.type === 'device' && isUuid(context.pageContext.id)) {
        return { deviceId: context.pageContext.id, limit: 20 };
      }
      return { limit: 20 };

    case 'maintenance.search':
      return { ...(extractedText ? { text: extractedText } : {}), limit: 10 };

    case 'maintenance.overdue':
      return { limit: 20 };

    case 'maintenance.records':
      return {
        ...(context.pageContext?.type === 'device' && isUuid(context.pageContext.id)
          ? { deviceId: context.pageContext.id }
          : {}),
        ...(context.pageContext?.type === 'ticket' && isUuid(context.pageContext.id)
          ? { serviceTicketId: context.pageContext.id }
          : {}),
        limit: 10,
      };

    case 'engineer.list':
      return { ...(extractedText ? { text: extractedText } : {}), limit: 20 };

    case 'engineer.activity':
      return { engineerId: context.actor.id, limit: 15 };

    case 'ticket.search':
      return { ...(extractedText ? { text: extractedText } : {}), limit: 10 };

    case 'ticket.stats': {
      const lower = message.toLowerCase();
      const groupBy = lower.includes('department')
        ? 'department'
        : lower.includes('status')
          ? 'status'
          : lower.includes('priority')
            ? 'priority'
            : lower.includes('category')
              ? 'problem_category'
              : 'device';
      return { groupBy, limit: 10 };
    }

    case 'department.list':
      return { limit: 50 };

    case 'document.search':
      return { text: query, limit: 5 };

    case 'document.get':
      return { documentId: query };

    case 'document.list':
      return {};

    case 'knowledge.searchCases':
      return {
        context: {
          ...(context.pageContext?.type === 'device' && isUuid(context.pageContext.id)
            ? { currentDeviceId: context.pageContext.id }
            : {}),
          ...(context.pageContext?.type === 'ticket' && isUuid(context.pageContext.id)
            ? { currentTicketId: context.pageContext.id }
            : {}),
          ...(context.pageContext?.type === 'maintenance_task' && isUuid(context.pageContext.id)
            ? { currentMaintenanceTaskId: context.pageContext.id }
            : {}),
        },
        query: {
          text: query,
          limit: 5,
        },
      };

    default:
      return { text: extractedText ?? query };
  }
}

/**
 * Summarize a tool result for display.
 */
export function summarizeToolResult(toolName: string, data: unknown): string {
  if (!data) return 'No data returned';

  if (Array.isArray(data)) {
    return `Found ${data.length} result${data.length !== 1 ? 's' : ''}`;
  }

  if (typeof data === 'object' && data !== null) {
    const obj = data as Record<string, unknown>;
    if (toolName === 'ticket.stats' && typeof obj.totalTickets === 'number') {
      const groupCount = Array.isArray(obj.buckets) ? obj.buckets.length : 0;
      const totalGroups = typeof obj.totalGroups === 'number' ? obj.totalGroups : groupCount;
      const noun = String(obj.groupBy || 'group').replace('_', ' ');
      return `Aggregated ${obj.totalTickets} ticket${obj.totalTickets !== 1 ? 's' : ''} across ${totalGroups} ${noun}${totalGroups !== 1 ? 's' : ''}`;
    }
    if (toolName === 'ticket.search' && typeof obj.totalMatching === 'number' && typeof obj.totalFound === 'number') {
      return obj.truncated
        ? `Found ${obj.totalFound} of ${obj.totalMatching} tickets`
        : `Found ${obj.totalMatching} ticket${obj.totalMatching !== 1 ? 's' : ''}`;
    }
    if (toolName === 'engineer.activity' && typeof obj.totalReturned === 'number') {
      const engName =
        obj.engineer && typeof obj.engineer === 'object' && 'fullName' in obj.engineer
          ? String((obj.engineer as { fullName: unknown }).fullName)
          : 'engineer';
      return `Loaded ${obj.totalReturned} activit${obj.totalReturned !== 1 ? 'ies' : 'y'} for ${engName}`;
    }
    if (toolName === 'engineer.list' && typeof obj.totalFound === 'number') {
      return `Found ${obj.totalFound} engineer${obj.totalFound !== 1 ? 's' : ''}`;
    }
    if (toolName === 'maintenance.records' && typeof obj.totalFound === 'number') {
      return `Found ${obj.totalFound} maintenance record${obj.totalFound !== 1 ? 's' : ''}`;
    }
    if (typeof obj.totalOverdue === 'number') {
      return `Found ${obj.totalOverdue} overdue task${obj.totalOverdue !== 1 ? 's' : ''}`;
    }
    if (typeof obj.totalFound === 'number') {
      const noun =
        toolName === 'device.search'
          ? 'device'
          : toolName === 'ticket.search'
            ? 'ticket'
            : toolName === 'department.list'
              ? 'department'
              : toolName === 'maintenance.search'
                ? 'task'
                : 'result';
      return `Found ${obj.totalFound} ${noun}${obj.totalFound !== 1 ? 's' : ''}`;
    }
    if (typeof obj.totalDocuments === 'number') {
      return `Found ${obj.totalDocuments} document${obj.totalDocuments !== 1 ? 's' : ''}`;
    }
    if (Array.isArray(obj.cases)) {
      return `Found ${obj.cases.length} historical case${obj.cases.length !== 1 ? 's' : ''}`;
    }
    if (typeof obj.count === 'number') {
      return `Found ${obj.count} result${obj.count !== 1 ? 's' : ''}`;
    }
    if (Array.isArray(obj.results)) {
      return `Found ${obj.results.length} result${obj.results.length !== 1 ? 's' : ''}`;
    }
    if (Array.isArray(obj.statusHistory) || Array.isArray(obj.locationHistory)) {
      const s = Array.isArray(obj.statusHistory) ? obj.statusHistory.length : 0;
      const l = Array.isArray(obj.locationHistory) ? obj.locationHistory.length : 0;
      return `Loaded ${s} status & ${l} location event${s + l !== 1 ? 's' : ''}`;
    }
  }

  return `Tool ${toolName} returned data`;
}

/**
 * Build model messages from agent tool results.
 */
function buildAgentModelMessages(
  userMessage: string,
  toolResults: AgentToolResult[],
): ModelMessage[] {
  const messages: ModelMessage[] = [];

  // Build context from tool results
  let context = '## Tool Results\n\n';
  for (const result of toolResults) {
    context += `### ${result.tool}\n`;
    context += `Status: ${result.success ? 'Success' : 'Failed'}\n`;
    context += `Summary: ${result.summary}\n`;
    if (result.success && result.data) {
      context += `Data: ${JSON.stringify(result.data, null, 2).substring(0, 4500)}\n`;
    }
    context += '\n';
  }

  messages.push({ role: 'system', content: context });
  messages.push({ role: 'user', content: userMessage });

  return messages;
}

/**
 * Format tool results as plain text when no model is available.
 */
function formatToolResultsAsText(
  agent: AgentDefinition,
  toolResults: AgentToolResult[],
): string {
  if (toolResults.length === 0) {
    return `${agent.name} found no relevant data for your query.`;
  }

  const successful = toolResults.filter((r) => r.success);
  if (successful.length === 0) {
    return `${agent.name} encountered errors while processing your query. Please try again.`;
  }

  let output = `**${agent.name} Results:**\n\n`;
  for (const result of successful) {
    output += `- **${result.tool}:** ${result.summary}\n`;
  }

  return output;
}
