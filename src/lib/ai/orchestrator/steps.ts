/**
 * BEMMS AI — Agent Step Types
 *
 * Defines the step events the orchestrator emits during request processing.
 * These enable the agent-style streaming UI that shows thinking, tool calls,
 * search queries, and generation in real-time.
 */

import type { CopilotSource } from './types';

// ── Step types ────────────────────────────────────────────────────────────────

export type AgentStep =
  | AgentStepSessionResolved
  | AgentStepThinking
  | AgentStepScopeResolved
  | AgentStepToolStart
  | AgentStepToolEnd
  | AgentStepAnalyzing
  | AgentStepTextDelta
  | AgentStepSources
  | AgentStepLimitations
  | AgentStepApprovalProposed
  | AgentStepAgentDelegation
  | AgentStepAgentResult
  | AgentStepError
  | AgentStepDone;

export interface AgentStepSessionResolved {
  type: 'session_resolved';
  sessionId: string;
  isNew: boolean;
}

export interface AgentStepThinking {
  type: 'thinking';
  message: string;
}

export interface AgentStepScopeResolved {
  type: 'scope_resolved';
  scope: string;
}

export interface AgentStepToolStart {
  type: 'tool_start';
  tool: string;
  description: string;
  input: Record<string, unknown>;
}

export interface AgentStepToolEnd {
  type: 'tool_end';
  tool: string;
  summary: string;
  durationMs: number;
  output?: Record<string, unknown>;
}

export interface AgentStepAnalyzing {
  type: 'analyzing';
  message: string;
  details?: Record<string, unknown>;
}

export interface AgentStepTextDelta {
  type: 'text_delta';
  content: string;
}

export interface AgentStepSources {
  type: 'sources';
  sources: CopilotSource[];
}

export interface AgentStepLimitations {
  type: 'limitations';
  items: string[];
}

export interface AgentStepApprovalProposed {
  type: 'approval_proposed';
  approvalId: string;
  toolName: string;
  actionLabel: string;
  summary: string;
  payload: Record<string, unknown>;
  expiresAt: string;
}

export interface AgentStepAgentDelegation {
  type: 'agent_delegation';
  agentId: string;
  agentName: string;
  reason: string;
}

export interface AgentStepAgentResult {
  type: 'agent_result';
  agentId: string;
  agentName: string;
  summary: string;
  toolsUsed: string[];
  durationMs: number;
}

export interface AgentStepError {
  type: 'error';
  message: string;
}

export interface AgentStepDone {
  type: 'done';
  latencyMs: number;
  modelId?: string;
}

// ── Step emitter callback ─────────────────────────────────────────────────────

/**
 * Callback the orchestrator calls for each step during request processing.
 * The SSE route provides an implementation that writes to the response stream.
 * Server actions can omit this (undefined) for non-streaming mode.
 */
export type StepEmitter = (step: AgentStep) => void;
