import { describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_READ_TOOL_NAMES,
  buildBuiltinToolsSystemPromptSection,
  prepareBuiltinReadTools,
} from '../orchestrator/builtin-tools';
import {
  buildToolInput,
  extractSearchText,
  summarizeToolResult,
} from '../agents/executor';
import { runModelWithTools } from '../orchestrator/tool-loop';
import type { AgentExecutionContext } from '../agents/types';
import type { AgentStep } from '../orchestrator/steps';
import type { ModelProvider } from '../providers/types';
import type { SessionUser } from '@/lib/auth/types';

const PROVIDER_TOOL_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;

const mockActor = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'engineer@bemms.test',
  name: 'Test Engineer',
  organizationId: '00000000-0000-4000-8000-000000000002',
  roles: ['SYS_ADMIN'],
} as unknown as SessionUser;

describe('built-in read-only tool bridge', () => {
  it('exposes all 16 read-only tools with provider-safe names and zero write tools', () => {
    const entries = prepareBuiltinReadTools();
    expect(entries.map((e) => e.llmTool.name)).toEqual(BUILTIN_READ_TOOL_NAMES);
    expect(entries).toHaveLength(16);

    for (const entry of entries) {
      expect(entry.llmTool.name).toMatch(PROVIDER_TOOL_NAME_RE);
      expect(entry.toolDef.category).toBe('read');
      expect(entry.toolDef.requiresApproval).toBe(false);
    }
  });

  it('keeps JSON Schema property keys in exact sync with each tool Zod inputSchema', () => {
    const entries = prepareBuiltinReadTools();

    for (const entry of entries) {
      const schemaProps = Object.keys(
        (entry.llmTool.parameters as { properties?: Record<string, unknown> }).properties ?? {},
      ).sort();
      const zodShape = (entry.toolDef.inputSchema as unknown as { shape?: Record<string, unknown> }).shape ?? {};
      const zodKeys = Object.keys(zodShape).sort();

      expect(schemaProps, `Schema drift for ${entry.llmTool.name}`).toEqual(zodKeys);
    }
  });

  it('builds a concise system-prompt section listing exposed tools', () => {
    const section = buildBuiltinToolsSystemPromptSection(prepareBuiltinReadTools());
    expect(section).toContain('`device_search`');
    expect(section).toContain('`ticket_search`');
    expect(section).toContain('`ticket_stats`');
    expect(section).toContain('`engineer_list`');
    expect(section).toContain('`engineer_activity`');
    expect(section).toContain('`maintenance_records`');
    expect(section).toContain('`department_list`');
    expect(section).toContain('`document_get`');
    expect(buildBuiltinToolsSystemPromptSection([])).toBe('');
  });
});

describe('agent executor input & summary fixes', () => {
  const baseCtx: AgentExecutionContext = {
    actor: mockActor,
    message: 'Analyze our hospital equipment inventory and device status',
    sessionId: 'sess-1',
    emit: () => {},
  };

  it('extracts asset codes or specific terms and omits text for broad inventory queries', () => {
    expect(extractSearchText('Analyze our hospital equipment inventory and device status')).toBeUndefined();
    expect(extractSearchText('Check history for HOSP-ICU-002 please')).toBe('HOSP-ICU-002');
    expect(extractSearchText('Find issues on infusion pump')).toBe('issues on infusion');
  });

  it('builds Zod-valid inputs for every built-in read tool', () => {
    const entries = prepareBuiltinReadTools();
    const uuid = '11111111-1111-4111-8111-111111111111';
    const ctxWithDevice: AgentExecutionContext = {
      ...baseCtx,
      pageContext: { type: 'device', id: uuid, label: 'Patient Monitor' },
    };

    for (const entry of entries) {
      const input = buildToolInput(entry.toolDef.name, 'Check HOSP-ICU-002 status', ctxWithDevice);
      const parsed = entry.toolDef.inputSchema.safeParse(input);
      expect(parsed.success, `Invalid input for ${entry.toolDef.name}: ${JSON.stringify(input)}`).toBe(true);
    }

    expect(buildToolInput('device.search', 'Analyze our hospital equipment inventory', baseCtx)).toEqual({
      limit: 10,
    });
    expect(buildToolInput('knowledge.searchCases', 'Infusion pump alarm', baseCtx)).toEqual({
      context: {},
      query: { text: 'Infusion pump alarm', limit: 5 },
    });
  });

  it('produces domain-specific summaries for database tool results', () => {
    expect(summarizeToolResult('device.search', { devices: [], totalFound: 10 })).toBe('Found 10 devices');
    expect(summarizeToolResult('ticket.search', { tickets: [], totalFound: 1 })).toBe('Found 1 ticket');
    expect(
      summarizeToolResult('ticket.search', { tickets: [], totalFound: 20, totalMatching: 47, truncated: true }),
    ).toBe('Found 20 of 47 tickets');
    expect(
      summarizeToolResult('ticket.stats', { groupBy: 'device', totalTickets: 42, totalGroups: 5, buckets: [] }),
    ).toBe('Aggregated 42 tickets across 5 devices');
    expect(
      summarizeToolResult('engineer.list', { engineers: [], totalFound: 3 }),
    ).toBe('Found 3 engineers');
    expect(
      summarizeToolResult('engineer.activity', { engineer: { fullName: 'Sara Ali' }, activities: [], totalReturned: 1 }),
    ).toBe('Loaded 1 activity for Sara Ali');
    expect(
      summarizeToolResult('maintenance.records', { records: [], totalFound: 2 }),
    ).toBe('Found 2 maintenance records');
    expect(summarizeToolResult('department.list', { departments: [], totalFound: 7 })).toBe('Found 7 departments');
    expect(summarizeToolResult('maintenance.overdue', { overdueTasks: [], totalOverdue: 0 })).toBe('Found 0 overdue tasks');
    expect(summarizeToolResult('document.list', { documents: [], totalDocuments: 10 })).toBe('Found 10 documents');
    expect(summarizeToolResult('knowledge.searchCases', { cases: [{}] })).toBe('Found 1 historical case');
    expect(summarizeToolResult('device.history', { statusHistory: [{}], locationHistory: [{}, {}] })).toBe(
      'Loaded 1 status & 2 location events',
    );
  });
});

describe('runModelWithTools with built-in read tools', () => {
  it('validates tool args, executes device_search, and emits clean summaries', async () => {
    const deviceSearchEntry = prepareBuiltinReadTools().find((e) => e.llmTool.name === 'device_search')!;
    const executeSpy = vi.fn().mockResolvedValue({
      success: true,
      data: {
        devices: [{ id: 'd1', name: 'Patient Monitor IntelliVue', currentStatusCode: 'waiting_for_parts' }],
        totalFound: 1,
      },
    });

    const mockedEntry = {
      llmTool: deviceSearchEntry.llmTool,
      toolDef: { ...deviceSearchEntry.toolDef, execute: executeSpy },
    };

    const generate = vi
      .fn()
      .mockResolvedValueOnce({
        content: '',
        modelId: 'mock-model',
        toolCalls: [{ id: 'tc-1', toolName: 'device_search', arguments: { statusCode: 'waiting_for_parts' } }],
      })
      .mockResolvedValueOnce({
        content: 'Found 1 device waiting for parts: Patient Monitor IntelliVue.',
        modelId: 'mock-model',
        toolCalls: [],
      });

    const provider: ModelProvider = {
      id: 'mock',
      name: 'Mock Provider',
      generate,
    };

    const emitted: AgentStep[] = [];
    const result = await runModelWithTools({
      provider,
      modelId: 'mock-model',
      messages: [{ role: 'user', content: 'Which devices are waiting for parts?' }],
      systemPrompt: 'System prompt',
      extraModelTools: [mockedEntry],
      actor: mockActor,
      sessionId: 'sess-test',
      emit: (s) => emitted.push(s),
    });

    expect(executeSpy).toHaveBeenCalledWith({ statusCode: 'waiting_for_parts', limit: 10, offset: 0 }, mockActor);
    expect(result.toolCallsExecuted).toBe(1);
    expect(result.content).toContain('Patient Monitor IntelliVue');

    const toolEnd = emitted.find((s) => s.type === 'tool_end');
    expect(toolEnd).toMatchObject({
      type: 'tool_end',
      tool: 'device.search',
      summary: 'Found 1 device',
    });
  });

  it('returns validation error to the model instead of executing with bad UUID', async () => {
    const historyEntry = prepareBuiltinReadTools().find((e) => e.llmTool.name === 'device_history')!;
    const executeSpy = vi.fn();

    const mockedEntry = {
      llmTool: historyEntry.llmTool,
      toolDef: { ...historyEntry.toolDef, execute: executeSpy },
    };

    const generate = vi
      .fn()
      .mockResolvedValueOnce({
        content: '',
        modelId: 'mock-model',
        toolCalls: [{ id: 'tc-bad', toolName: 'device_history', arguments: { deviceId: 'not-a-uuid' } }],
      })
      .mockResolvedValueOnce({
        content: 'Please provide a valid device.',
        modelId: 'mock-model',
        toolCalls: [],
      });

    const provider: ModelProvider = {
      id: 'mock',
      name: 'Mock Provider',
      generate,
    };

    const result = await runModelWithTools({
      provider,
      modelId: 'mock-model',
      messages: [{ role: 'user', content: 'Show history' }],
      systemPrompt: 'System prompt',
      extraModelTools: [mockedEntry],
      actor: mockActor,
      sessionId: 'sess-test',
    });

    expect(executeSpy).not.toHaveBeenCalled();
    expect(result.toolCallsExecuted).toBe(0);
    const toolMessage = generate.mock.calls[1][0].messages.find((m: { role: string }) => m.role === 'tool');
    expect(toolMessage.content).toContain('Invalid parameters for device.history');
  });
});
