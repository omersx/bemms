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

    try {
      emit({
        type: 'tool_start',
        tool: toolName,
        description: `${agent.name}: ${tool.description}`,
        input: { query: message.substring(0, 100) },
      });

      const toolStartTime = Date.now();

      // Build a minimal input for the tool based on the user's message
      const toolInput = buildToolInput(toolName, message, context);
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

/**
 * Build tool input from the user message.
 * Maps common tool names to their expected input shapes.
 */
function buildToolInput(
  toolName: string,
  message: string,
  context: AgentExecutionContext,
): Record<string, unknown> {
  // Extract the query text for search tools
  const query = message.substring(0, 200);

  switch (toolName) {
    case 'device.search':
      return { query, limit: 10 };

    case 'device.history':
      // If we have a device context, use that ID
      if (context.pageContext?.type === 'device' && context.pageContext.id) {
        return { deviceId: context.pageContext.id, limit: 20 };
      }
      return { query, limit: 10 };

    case 'maintenance.search':
      return { query, limit: 10 };

    case 'maintenance.overdue':
      return { limit: 20 };

    case 'ticket.search':
      return { query, limit: 10 };

    case 'department.list':
      return {};

    case 'document.search':
      return { query, limit: 5 };

    case 'document.get':
      return { query };

    case 'document.list':
      return {};

    case 'knowledge.searchCases':
      return { query, limit: 5 };

    default:
      return { query };
  }
}

/**
 * Summarize a tool result for display.
 */
function summarizeToolResult(toolName: string, data: unknown): string {
  if (!data) return 'No data returned';

  if (Array.isArray(data)) {
    return `Found ${data.length} result${data.length !== 1 ? 's' : ''}`;
  }

  if (typeof data === 'object' && data !== null) {
    const obj = data as Record<string, unknown>;
    if ('count' in obj) return `Found ${obj.count} result${obj.count !== 1 ? 's' : ''}`;
    if ('results' in obj && Array.isArray(obj.results)) {
      return `Found ${obj.results.length} result${obj.results.length !== 1 ? 's' : ''}`;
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
      context += `Data: ${JSON.stringify(result.data, null, 2).substring(0, 2000)}\n`;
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
