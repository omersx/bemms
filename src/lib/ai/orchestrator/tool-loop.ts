/**
 * BEMMS AI — Model Tool-Calling Loop
 *
 * Executes multi-turn LLM tool calling for external MCP tools (and any model-bound
 * tools) across OpenAI-compatible, Anthropic, and Google Gemini providers.
 *
 * Handles:
 *   - Streaming and non-streaming model calls
 *   - Read-only MCP tool auto-execution with `tool_start` / `tool_end` step emission
 *   - Write / confirmation-required MCP tools routed through `createApproval()` and
 *     emitted as `approval_proposed` cards (never bypassing human approval)
 *   - Safe output truncation to protect context limits
 *   - Graceful fallback synthesis when max tool rounds are reached
 */

import type { SessionUser } from '@/lib/auth/types';
import type { ModelMessage, ModelProvider, ModelToolCall, ModelToolDefinition } from '../providers/types';
import type { ToolResult } from '../tools/types';
import type { PreparedMCPTools } from '../mcp';
import { createApproval } from '../approvals/service';
import { getApprovalPolicy } from '../approvals/policies';
import type { StepEmitter } from './steps';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:orchestrator:tool-loop');

const DEFAULT_MAX_TOOL_ROUNDS = 4;
const MAX_TOOL_OUTPUT_CHARS = 16_000;
const MAX_PREVIEW_CHARS = 300;

export interface RunModelWithToolsParams {
  provider: ModelProvider;
  modelId?: string;
  messages: ModelMessage[];
  systemPrompt: string;
  temperature?: number;
  maxTokens?: number;
  mcpPrepared?: PreparedMCPTools;
  actor: SessionUser;
  sessionId: string;
  emit?: StepEmitter;
  maxRounds?: number;
}

export interface RunModelWithToolsResult {
  content: string;
  modelId?: string;
  toolCallsExecuted: number;
  approvalsProposed: number;
}

/**
 * Emit text content in paragraph-sized chunks for progressive UI rendering.
 */
export function emitTextInChunks(step: StepEmitter, text: string): void {
  if (!text) return;
  const paragraphs = text.split(/(\n\n)/);
  for (const chunk of paragraphs) {
    if (chunk) {
      step({ type: 'text_delta', content: chunk });
    }
  }
}

/**
 * Run a model turn with optional multi-round tool calling support.
 * When `mcpPrepared` has no tools, executes a single standard completion.
 */
export async function runModelWithTools(
  params: RunModelWithToolsParams,
): Promise<RunModelWithToolsResult> {
  const {
    provider,
    modelId: requestedModelId,
    messages,
    systemPrompt,
    temperature = 0.3,
    maxTokens = 1500,
    mcpPrepared,
    actor,
    sessionId,
    emit,
    maxRounds = DEFAULT_MAX_TOOL_ROUNDS,
  } = params;

  const llmTools: ModelToolDefinition[] | undefined =
    mcpPrepared && mcpPrepared.llmTools.length > 0 ? mcpPrepared.llmTools : undefined;

  const conversation: ModelMessage[] = [...messages];
  let fullContent = '';
  let resolvedModelId = requestedModelId;
  let toolCallsExecuted = 0;
  let approvalsProposed = 0;
  let needsSeparator = false;

  const totalAttempts = llmTools ? maxRounds + 1 : 1;

  for (let round = 0; round < totalAttempts; round++) {
    // On the final fallback attempt after exhausting maxRounds, omit tools so the model synthesizes text
    const allowToolsThisRound = Boolean(llmTools && round < maxRounds);
    const roundTools = allowToolsThisRound ? llmTools : undefined;

    let roundContent = '';
    let roundToolCalls: ModelToolCall[] = [];

    if (emit && provider.stream) {
      const stream = provider.stream({
        messages: conversation,
        systemPrompt,
        temperature,
        maxTokens,
        model: resolvedModelId,
        ...(roundTools ? { tools: roundTools } : {}),
      });

      let roundChunkEmitted = false;
      for await (const event of stream) {
        if (event.type === 'text_delta') {
          if (needsSeparator && !roundChunkEmitted && event.content.length > 0) {
            const sep = getParagraphSeparator(fullContent, event.content);
            if (sep) {
              fullContent += sep;
              emit({ type: 'text_delta', content: sep });
            }
          }
          roundChunkEmitted = true;
          roundContent += event.content;
          fullContent += event.content;
          emit({ type: 'text_delta', content: event.content });
        } else if (event.type === 'done') {
          resolvedModelId = event.response.modelId || resolvedModelId;
          roundToolCalls = event.response.toolCalls || [];
          // Fallback if a streaming implementation omitted deltas and returned text only on done
          if (!roundChunkEmitted && event.response.content) {
            const sep = needsSeparator ? getParagraphSeparator(fullContent, event.response.content) : '';
            if (sep) {
              fullContent += sep;
              emit({ type: 'text_delta', content: sep });
            }
            roundContent = event.response.content;
            fullContent += event.response.content;
            emitTextInChunks(emit, event.response.content);
          }
        }
      }
    } else {
      const response = await provider.generate({
        messages: conversation,
        systemPrompt,
        temperature,
        maxTokens,
        model: resolvedModelId,
        ...(roundTools ? { tools: roundTools } : {}),
      });

      roundContent = response.content || '';
      roundToolCalls = response.toolCalls || [];
      resolvedModelId = response.modelId || resolvedModelId;

      if (roundContent) {
        const sep = needsSeparator ? getParagraphSeparator(fullContent, roundContent) : '';
        if (sep) {
          fullContent += sep;
          emit?.({ type: 'text_delta', content: sep });
        }
        fullContent += roundContent;
        if (emit) {
          emitTextInChunks(emit, roundContent);
        }
      }
    }

    if (roundToolCalls.length === 0 || !mcpPrepared || !allowToolsThisRound) {
      break;
    }

    needsSeparator = fullContent.length > 0;

    // Record the assistant turn with its tool calls
    conversation.push({
      role: 'assistant',
      content: roundContent,
      toolCalls: roundToolCalls,
    });

    // Execute each requested tool call (or queue approval for confirmation-required tools)
    for (const tc of roundToolCalls) {
      const outcome = await handleSingleToolCall(tc, mcpPrepared, actor, sessionId, emit);
      toolCallsExecuted += outcome.executed ? 1 : 0;
      approvalsProposed += outcome.approvalCreated ? 1 : 0;

      conversation.push({
        role: 'tool',
        toolCallId: tc.id,
        toolName: tc.toolName,
        content: outcome.toolOutputForModel,
      });
    }

    if (round + 1 === maxRounds) {
      conversation.push({
        role: 'system',
        content: 'Maximum tool call rounds reached. Summarize your findings clearly for the user using the tool results already collected.',
      });
    }
  }

  return {
    content: fullContent,
    modelId: resolvedModelId,
    toolCallsExecuted,
    approvalsProposed,
  };
}

// ── Internal helpers ──────────────────────────────────────────────────────────

interface ToolCallOutcome {
  executed: boolean;
  approvalCreated: boolean;
  toolOutputForModel: string;
}

async function handleSingleToolCall(
  tc: ModelToolCall,
  mcpPrepared: PreparedMCPTools,
  actor: SessionUser,
  sessionId: string,
  emit?: StepEmitter,
): Promise<ToolCallOutcome> {
  const toolDef = mcpPrepared.toolMap.get(tc.toolName);

  if (!toolDef) {
    log.warn('Model invoked unknown or unavailable tool', { llmToolName: tc.toolName });
    return {
      executed: false,
      approvalCreated: false,
      toolOutputForModel: JSON.stringify({
        error: `Tool "${tc.toolName}" is not available or is blocked.`,
      }),
    };
  }

  // Write / approval-required tools → validate first, then create pending approval
  if (toolDef.requiresApproval) {
    const parsed = toolDef.inputSchema.safeParse(tc.arguments);
    if (!parsed.success) {
      const validationError = parsed.error.issues
        .map((i) => `${i.path.join('.') || 'input'}: ${i.message}`)
        .join('; ');
      return {
        executed: false,
        approvalCreated: false,
        toolOutputForModel: JSON.stringify({
          error: `Invalid parameters for ${toolDef.name}: ${validationError}`,
        }),
      };
    }

    if (!actor.organizationId) {
      return {
        executed: false,
        approvalCreated: false,
        toolOutputForModel: JSON.stringify({
          error: 'User organization required to propose approval-gated tool calls.',
        }),
      };
    }

    const payload = (parsed.data && typeof parsed.data === 'object')
      ? (parsed.data as Record<string, unknown>)
      : {};
    const policy = getApprovalPolicy(toolDef.name);
    const actionLabel = policy?.actionLabel || `MCP: ${toolDef.name}`;
    const summary = buildApprovalSummary(toolDef.name, payload);

    try {
      const approval = await createApproval(
        {
          sessionId,
          userId: actor.id,
          organizationId: actor.organizationId,
          toolName: toolDef.name,
          proposedPayload: payload,
          proposalSummary: summary,
        },
        actor,
      );

      emit?.({
        type: 'approval_proposed',
        approvalId: approval.id,
        toolName: toolDef.name,
        actionLabel,
        summary,
        payload,
        expiresAt: approval.expiresAt.toISOString(),
      });

      return {
        executed: false,
        approvalCreated: true,
        toolOutputForModel: JSON.stringify({
          status: 'pending_approval',
          approvalId: approval.id,
          toolName: toolDef.name,
          message:
            'Human confirmation is required before executing this external MCP tool. An approval card has been shown to the user; ask them to review and confirm or reject it.',
        }),
      };
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to create approval';
      log.error('Failed to create MCP tool approval', { toolName: toolDef.name, error: errorMessage });
      return {
        executed: false,
        approvalCreated: false,
        toolOutputForModel: JSON.stringify({ error: errorMessage }),
      };
    }
  }

  // Auto-executable read MCP tool
  emit?.({
    type: 'tool_start',
    tool: toolDef.name,
    description: toolDef.description,
    input: tc.arguments,
  });

  const startTime = Date.now();
  try {
    const result = await toolDef.execute(tc.arguments, actor);
    const durationMs = Date.now() - startTime;

    emit?.({
      type: 'tool_end',
      tool: toolDef.name,
      summary: result.success
        ? summarizeToolOutput(result.data)
        : (result.error || 'External tool call failed'),
      durationMs,
      output: {
        success: result.success,
        ...(result.error ? { error: result.error } : { preview: previewToolOutput(result.data) }),
      },
    });

    return {
      executed: true,
      approvalCreated: false,
      toolOutputForModel: serializeToolResultForModel(result),
    };
  } catch (err: unknown) {
    const durationMs = Date.now() - startTime;
    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    log.error('MCP tool execution threw inside orchestrator loop', {
      toolName: toolDef.name,
      error: errorMessage,
    });

    emit?.({
      type: 'tool_end',
      tool: toolDef.name,
      summary: `Error: ${errorMessage}`,
      durationMs,
      output: { success: false, error: errorMessage },
    });

    return {
      executed: true,
      approvalCreated: false,
      toolOutputForModel: JSON.stringify({ success: false, error: errorMessage }),
    };
  }
}

function getParagraphSeparator(existing: string, incoming: string): string {
  if (!existing || !incoming) return '';
  if (existing.endsWith('\n\n') || incoming.startsWith('\n\n')) return '';
  if (existing.endsWith('\n') || incoming.startsWith('\n')) return '\n';
  return '\n\n';
}

function buildApprovalSummary(toolName: string, payload: Record<string, unknown>): string {
  const entries = Object.entries(payload)
    .filter(([, v]) => v !== undefined && v !== null)
    .slice(0, 3)
    .map(([k, v]) => `${k}=${typeof v === 'string' ? v.slice(0, 60) : JSON.stringify(v).slice(0, 60)}`);
  return entries.length > 0
    ? `Confirm external tool ${toolName} (${entries.join(', ')})`
    : `Confirm external tool ${toolName}`;
}

function extractText(data: unknown): string {
  if (typeof data === 'string') return data;
  if (data && typeof data === 'object' && 'text' in data && typeof (data as { text: unknown }).text === 'string') {
    return (data as { text: string }).text;
  }
  return JSON.stringify(data ?? '');
}

function summarizeToolOutput(data: unknown): string {
  const text = extractText(data);
  if (!text) return 'Completed (no text output)';
  return `Retrieved ${text.length.toLocaleString()} characters from external MCP server`;
}

function previewToolOutput(data: unknown): string {
  const text = extractText(data);
  if (text.length <= MAX_PREVIEW_CHARS) return text;
  return `${text.slice(0, MAX_PREVIEW_CHARS)}...`;
}

function serializeToolResultForModel(result: ToolResult): string {
  if (!result.success) {
    return JSON.stringify({ success: false, error: result.error || 'Tool call failed' });
  }

  const text = extractText(result.data);
  if (text.length <= MAX_TOOL_OUTPUT_CHARS) {
    return text || JSON.stringify({ success: true });
  }

  return `${text.slice(0, MAX_TOOL_OUTPUT_CHARS)}\n\n[Truncated: returned ${text.length} total characters]`;
}
