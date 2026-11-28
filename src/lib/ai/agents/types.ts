/**
 * BEMMS AI — Agent System Types
 *
 * Defines the agent hierarchy for the BEMMS Engineering Copilot.
 *
 * Architecture:
 *
 *   Lead Biomedical Agent
 *         │
 *   ┌─────┼─────────────┐
 *   │     │             │
 *   ▼     ▼             ▼
 *  Equipment  Maintenance  Document
 *   Agent      Agent       Agent
 *
 * Design rules:
 * - Simple queries go direct: Lead Agent → tool → answer
 * - Complex multi-step queries delegate to subagents
 * - Each agent owns a subset of tools and skills
 * - The Lead Agent aggregates subagent results when delegating
 * - DO NOT overuse subagents — simple questions should NOT spawn multiple agents
 */

import type { SessionUser } from '@/lib/auth/types';
import type { StepEmitter } from '../orchestrator/steps';

// ── Agent definition ──────────────────────────────────────────────────────────

export interface AgentDefinition {
  /** Unique agent identifier, e.g. 'lead', 'equipment', 'maintenance' */
  id: string;

  /** Human-readable name */
  name: string;

  /** Short description of what this agent handles */
  description: string;

  /** Skill IDs this agent uses (must be registered in the skill registry) */
  skills: string[];

  /** Tool names this agent can call (must be registered in the tool registry) */
  tools: string[];

  /** Optional: specific model override for this agent */
  model?: string;

  /** Agent-specific system prompt */
  systemPrompt: string;

  /** Intent keywords — used by the Lead Agent to decide which subagent to delegate to */
  intentKeywords: string[];

  /** Whether this agent can be delegated to (false = Lead Agent only) */
  isDelegatable: boolean;
}

// ── Agent execution context ───────────────────────────────────────────────────

export interface AgentExecutionContext {
  /** The authenticated user */
  actor: SessionUser;

  /** The user's original message */
  message: string;

  /** Session ID */
  sessionId: string;

  /** Step emitter for streaming UI */
  emit: StepEmitter;

  /** Page context from the UI */
  pageContext?: {
    type: 'device' | 'ticket' | 'maintenance_task' | 'department' | 'general';
    id?: string;
    label?: string;
  };

  /** Formatted session + long-term memory context */
  memoryContext?: string;
}

// ── Agent execution result ────────────────────────────────────────────────────

export interface AgentResult {
  /** The agent's text response */
  content: string;

  /** Sources used by this agent */
  sourceRecordIds: string[];

  /** Model used (if any) */
  modelId?: string;

  /** Tool results collected by this agent */
  toolResults: AgentToolResult[];
}

export interface AgentToolResult {
  /** Tool name that was called */
  tool: string;

  /** Whether the tool call succeeded */
  success: boolean;

  /** Summary of what the tool returned */
  summary: string;

  /** Raw data (for aggregation by the Lead Agent) */
  data?: unknown;

  /** Source record IDs from this tool call */
  sourceRecordIds?: string[];
}

// ── Agent match result ────────────────────────────────────────────────────────

export interface AgentMatch {
  /** The matched agent */
  agent: AgentDefinition;

  /** Keywords that matched */
  matchedKeywords: string[];

  /** Match score (higher = better) */
  score: number;
}

// ── Delegation decision ───────────────────────────────────────────────────────

export type DelegationDecision =
  | { type: 'direct'; reason: string }
  | { type: 'delegate'; agents: AgentDefinition[]; reason: string };
