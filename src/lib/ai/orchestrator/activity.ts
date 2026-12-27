/**
 * BEMMS AI — Activity Trace Helpers
 *
 * Pure formatting and deduplication utilities for the ChatGPT / Coding Agent
 * style collapsible activity feed. Kept framework-free so they can be unit
 * tested directly in Vitest's Node environment.
 */

import type { AgentStep } from './types';

export function formatStepDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

export function formatToolLabel(tool: string): string {
  if (tool.startsWith('mcp.')) {
    const parts = tool.split('.');
    return parts.slice(2).join('.') || tool;
  }
  return tool.replace(/[_.]/g, ' ');
}

export function cleanRunningLabel(label: string): string {
  return label.replace(/(?:\.\.\.|…)+$/, '').trim() || 'Thinking';
}

/**
 * Deduplicate noisy intermediate steps for a clean timeline:
 * - Replace each `tool_start` with an unmatched subsequent `tool_end` for the same tool
 * - Replace each `agent_delegation` with an unmatched subsequent `agent_result` for the same agent
 * - Drop boilerplate `thinking` steps that are immediately superseded by another trace step
 */
export function collapseActivitySteps(steps: AgentStep[]): AgentStep[] {
  const unmatchedToolEnds = new Map<string, number>();
  const unmatchedAgentResults = new Map<string, number>();

  for (const step of steps) {
    if (step.type === 'tool_end') {
      unmatchedToolEnds.set(step.tool, (unmatchedToolEnds.get(step.tool) ?? 0) + 1);
    } else if (step.type === 'agent_result') {
      unmatchedAgentResults.set(step.agentId, (unmatchedAgentResults.get(step.agentId) ?? 0) + 1);
    }
  }

  const result: AgentStep[] = [];

  for (let i = 0; i < steps.length; i++) {
    const current = steps[i];
    const next = steps[i + 1];

    if (current.type === 'tool_end') {
      const remaining = unmatchedToolEnds.get(current.tool) ?? 0;
      if (remaining > 0) unmatchedToolEnds.set(current.tool, remaining - 1);
      result.push(current);
      continue;
    }

    if (current.type === 'tool_start') {
      if ((unmatchedToolEnds.get(current.tool) ?? 0) > 0) {
        continue;
      }
      result.push(current);
      continue;
    }

    if (current.type === 'agent_result') {
      const remaining = unmatchedAgentResults.get(current.agentId) ?? 0;
      if (remaining > 0) unmatchedAgentResults.set(current.agentId, remaining - 1);
      result.push(current);
      continue;
    }

    if (current.type === 'agent_delegation') {
      if ((unmatchedAgentResults.get(current.agentId) ?? 0) > 0) {
        continue;
      }
      result.push(current);
      continue;
    }

    if (
      current.type === 'thinking' &&
      next &&
      (next.type === 'thinking' ||
        next.type === 'scope_resolved' ||
        next.type === 'tool_start' ||
        next.type === 'tool_end' ||
        next.type === 'analyzing' ||
        next.type === 'agent_delegation' ||
        next.type === 'agent_result')
    ) {
      continue;
    }

    result.push(current);
  }

  return result;
}
