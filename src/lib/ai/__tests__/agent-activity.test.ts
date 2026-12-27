import { describe, expect, it } from 'vitest';
import {
  cleanRunningLabel,
  collapseActivitySteps,
  formatStepDuration,
  formatToolLabel,
} from '../orchestrator/activity';
import type { AgentStep } from '../orchestrator/types';

describe('activity trace helpers', () => {
  describe('formatStepDuration', () => {
    it('formats sub-second, short, and longer durations cleanly', () => {
      expect(formatStepDuration(0)).toBe('0ms');
      expect(formatStepDuration(248.4)).toBe('248ms');
      expect(formatStepDuration(2450)).toBe('2.5s');
      expect(formatStepDuration(9900)).toBe('9.9s');
      expect(formatStepDuration(10000)).toBe('10s');
      expect(formatStepDuration(38827)).toBe('39s');
    });

    it('returns empty string for invalid numbers', () => {
      expect(formatStepDuration(-1)).toBe('');
      expect(formatStepDuration(Number.NaN)).toBe('');
      expect(formatStepDuration(Number.POSITIVE_INFINITY)).toBe('');
    });
  });

  describe('formatToolLabel', () => {
    it('strips mcp.<server>. prefix and humanizes standard tool names', () => {
      expect(formatToolLabel('mcp.firecrawl.firecrawl_search')).toBe('firecrawl_search');
      expect(formatToolLabel('document.search')).toBe('document search');
      expect(formatToolLabel('knowledge_search_cases')).toBe('knowledge search cases');
    });
  });

  describe('cleanRunningLabel', () => {
    it('removes trailing ellipses and falls back to Thinking', () => {
      expect(cleanRunningLabel('Running document search…')).toBe('Running document search');
      expect(cleanRunningLabel('Thinking...')).toBe('Thinking');
      expect(cleanRunningLabel('...')).toBe('Thinking');
      expect(cleanRunningLabel('')).toBe('Thinking');
    });
  });

  describe('collapseActivitySteps', () => {
    it('deduplicates completed tool_start/tool_end pairs and superseded thinking steps', () => {
      const steps: AgentStep[] = [
        { type: 'thinking', message: 'Resolving access scope...' },
        { type: 'scope_resolved', scope: 'Full organization access' },
        { type: 'thinking', message: 'Searching documents...' },
        { type: 'tool_start', tool: 'document.search', description: 'Searching manuals', input: {} },
        { type: 'tool_end', tool: 'document.search', summary: 'Found 3 sections', durationMs: 42 },
        { type: 'analyzing', message: 'Synthesizing answer' },
      ];

      expect(collapseActivitySteps(steps)).toEqual([
        { type: 'scope_resolved', scope: 'Full organization access' },
        { type: 'tool_end', tool: 'document.search', summary: 'Found 3 sections', durationMs: 42 },
        { type: 'analyzing', message: 'Synthesizing answer' },
      ]);
    });

    it('keeps a still-running second call of the same tool', () => {
      const steps: AgentStep[] = [
        { type: 'tool_start', tool: 'document.get', description: 'Reading section 1', input: { id: '1' } },
        { type: 'tool_end', tool: 'document.get', summary: 'Loaded section 1', durationMs: 12 },
        { type: 'tool_start', tool: 'document.get', description: 'Reading section 2', input: { id: '2' } },
      ];

      expect(collapseActivitySteps(steps)).toEqual([
        { type: 'tool_end', tool: 'document.get', summary: 'Loaded section 1', durationMs: 12 },
        { type: 'tool_start', tool: 'document.get', description: 'Reading section 2', input: { id: '2' } },
      ]);
    });

    it('deduplicates completed agent_delegation/agent_result pairs and preceding thinking', () => {
      const steps: AgentStep[] = [
        { type: 'thinking', message: 'Routing request...' },
        { type: 'agent_delegation', agentId: 'doc-agent', agentName: 'Document Agent', reason: 'Manual lookup' },
        {
          type: 'agent_result',
          agentId: 'doc-agent',
          agentName: 'Document Agent',
          summary: 'Returned checklist',
          durationMs: 320,
          toolsUsed: ['document.search'],
        },
      ];

      expect(collapseActivitySteps(steps)).toEqual([
        {
          type: 'agent_result',
          agentId: 'doc-agent',
          agentName: 'Document Agent',
          summary: 'Returned checklist',
          durationMs: 320,
          toolsUsed: ['document.search'],
        },
      ]);
    });

    it('keeps an active agent_delegation when no agent_result arrived yet', () => {
      const steps: AgentStep[] = [
        { type: 'agent_delegation', agentId: 'doc-agent', agentName: 'Document Agent', reason: 'Manual lookup' },
      ];

      expect(collapseActivitySteps(steps)).toEqual(steps);
    });
  });
});
