import { describe, it, expect } from 'vitest';
import type {
  AgentStep,
  AgentStepSessionResolved,
  AgentStepThinking,
  AgentStepScopeResolved,
  AgentStepToolStart,
  AgentStepToolEnd,
  AgentStepAnalyzing,
  AgentStepTextDelta,
  AgentStepSources,
  AgentStepLimitations,
  AgentStepError,
  AgentStepDone,
  StepEmitter,
} from '../orchestrator/steps';

/**
 * Tests for AgentStep types — verifies the discriminated union,
 * step shapes, and emitter callback type work correctly at runtime.
 */

describe('AgentStep types', () => {
  it('creates a valid session_resolved step', () => {
    const step: AgentStepSessionResolved = {
      type: 'session_resolved',
      sessionId: '550e8400-e29b-41d4-a716-446655440000',
      isNew: true,
    };
    expect(step.type).toBe('session_resolved');
    expect(step.sessionId).toBeDefined();
    expect(step.isNew).toBe(true);
  });

  it('creates a valid thinking step', () => {
    const step: AgentStepThinking = {
      type: 'thinking',
      message: 'Analyzing maintenance records...',
    };
    expect(step.type).toBe('thinking');
    expect(step.message).toBe('Analyzing maintenance records...');
  });

  it('creates a valid scope_resolved step', () => {
    const step: AgentStepScopeResolved = {
      type: 'scope_resolved',
      scope: 'Organization: Acme Health | 2 hospitals | unrestricted',
    };
    expect(step.type).toBe('scope_resolved');
    expect(step.scope).toContain('Acme Health');
  });

  it('creates a valid tool_start step', () => {
    const step: AgentStepToolStart = {
      type: 'tool_start',
      tool: 'knowledge.searchCases',
      description: 'Searching historical maintenance cases',
      input: { text: 'ventilator battery', limit: 5 },
    };
    expect(step.type).toBe('tool_start');
    expect(step.tool).toBe('knowledge.searchCases');
    expect(step.input).toHaveProperty('text');
  });

  it('creates a valid tool_end step', () => {
    const step: AgentStepToolEnd = {
      type: 'tool_end',
      tool: 'knowledge.searchCases',
      summary: 'Found 3 matching cases',
      durationMs: 142,
      output: { count: 3 },
    };
    expect(step.type).toBe('tool_end');
    expect(step.durationMs).toBe(142);
    expect(step.output).toHaveProperty('count');
  });

  it('creates a valid tool_end step without output', () => {
    const step: AgentStepToolEnd = {
      type: 'tool_end',
      tool: 'device.search',
      summary: 'No results found',
      durationMs: 50,
    };
    expect(step.output).toBeUndefined();
  });

  it('creates a valid analyzing step', () => {
    const step: AgentStepAnalyzing = {
      type: 'analyzing',
      message: 'Generating response from evidence',
      details: { caseCount: 3, modelId: 'gpt-4o-mini' },
    };
    expect(step.type).toBe('analyzing');
    expect(step.details).toHaveProperty('caseCount');
  });

  it('creates a valid text_delta step', () => {
    const step: AgentStepTextDelta = {
      type: 'text_delta',
      content: 'Based on the maintenance records, ',
    };
    expect(step.type).toBe('text_delta');
    expect(step.content).toContain('maintenance records');
  });

  it('creates a valid sources step', () => {
    const step: AgentStepSources = {
      type: 'sources',
      sources: [
        {
          type: 'maintenance_record',
          id: '550e8400-e29b-41d4-a716-446655440000',
          label: 'MT-00142 — Battery Replacement',
          url: '/maintenance/tasks/550e8400-e29b-41d4-a716-446655440000',
        },
      ],
    };
    expect(step.type).toBe('sources');
    expect(step.sources).toHaveLength(1);
    expect(step.sources[0].type).toBe('maintenance_record');
  });

  it('creates a valid limitations step', () => {
    const step: AgentStepLimitations = {
      type: 'limitations',
      items: [
        'Analysis based on finalized maintenance records only',
        'Does not include open or in-progress tasks',
      ],
    };
    expect(step.type).toBe('limitations');
    expect(step.items).toHaveLength(2);
  });

  it('creates a valid error step', () => {
    const step: AgentStepError = {
      type: 'error',
      message: 'Model provider temporarily unavailable',
    };
    expect(step.type).toBe('error');
    expect(step.message).toContain('unavailable');
  });

  it('creates a valid done step', () => {
    const step: AgentStepDone = {
      type: 'done',
      latencyMs: 1250,
      modelId: 'gpt-4o-mini',
    };
    expect(step.type).toBe('done');
    expect(step.latencyMs).toBe(1250);
    expect(step.modelId).toBe('gpt-4o-mini');
  });

  it('creates a done step without modelId (structured fallback)', () => {
    const step: AgentStepDone = {
      type: 'done',
      latencyMs: 320,
    };
    expect(step.modelId).toBeUndefined();
  });
});

describe('StepEmitter callback', () => {
  it('accumulates emitted steps', () => {
    const steps: AgentStep[] = [];
    const emitter: StepEmitter = (step) => {
      steps.push(step);
    };

    emitter({ type: 'thinking', message: 'Starting analysis...' });
    emitter({ type: 'tool_start', tool: 'knowledge.searchCases', description: 'Searching...', input: {} });
    emitter({ type: 'tool_end', tool: 'knowledge.searchCases', summary: 'Found 2 results', durationMs: 100 });
    emitter({ type: 'text_delta', content: 'Here are the results:' });
    emitter({ type: 'done', latencyMs: 500 });

    expect(steps).toHaveLength(5);
    expect(steps[0].type).toBe('thinking');
    expect(steps[4].type).toBe('done');
  });

  it('can be used to filter step types', () => {
    const textDeltas: string[] = [];
    const emitter: StepEmitter = (step) => {
      if (step.type === 'text_delta') {
        textDeltas.push(step.content);
      }
    };

    emitter({ type: 'thinking', message: 'Working...' });
    emitter({ type: 'text_delta', content: 'Part 1 ' });
    emitter({ type: 'text_delta', content: 'Part 2' });
    emitter({ type: 'done', latencyMs: 200 });

    expect(textDeltas).toEqual(['Part 1 ', 'Part 2']);
    expect(textDeltas.join('')).toBe('Part 1 Part 2');
  });
});

describe('AgentStep discriminated union', () => {
  it('type narrows correctly with switch', () => {
    const steps: AgentStep[] = [
      { type: 'tool_start', tool: 'knowledge.searchCases', description: 'Searching...', input: { text: 'test' } },
      { type: 'tool_end', tool: 'knowledge.searchCases', summary: 'Found 2', durationMs: 100 },
    ];

    const toolNames: string[] = [];
    for (const step of steps) {
      switch (step.type) {
        case 'tool_start':
          toolNames.push(step.tool);
          break;
        case 'tool_end':
          toolNames.push(step.tool);
          break;
      }
    }

    expect(toolNames).toEqual(['knowledge.searchCases', 'knowledge.searchCases']);
  });

  it('covers all 11 step types', () => {
    const allTypes: AgentStep['type'][] = [
      'session_resolved',
      'thinking',
      'scope_resolved',
      'tool_start',
      'tool_end',
      'analyzing',
      'text_delta',
      'sources',
      'limitations',
      'error',
      'done',
    ];

    // Verify uniqueness
    const unique = new Set(allTypes);
    expect(unique.size).toBe(11);
    expect(allTypes).toHaveLength(11);
  });
});
