/**
 * BEMMS AI — MCP Tool Loop & Provider Tool-Calling Tests
 *
 * Tests the orchestrator multi-turn tool-calling loop (`runModelWithTools`),
 * approval gating for confirmation-required MCP tools, step emissions,
 * and OpenAI / Anthropic / Google Gemini tool formatting helpers.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { z } from 'zod';

const mockCreateApproval = vi.fn();

vi.mock('../approvals/service', () => ({
  createApproval: (...args: any[]) => mockCreateApproval(...args),
}));

import { runModelWithTools } from '../orchestrator/tool-loop';
import type { AgentStep } from '../orchestrator/steps';
import type { ModelProvider, ModelStreamEvent } from '../providers/types';
import { buildOpenAITools, buildOpenAIMessages } from '../providers/openai-compat';
import { buildAnthropicTools, buildAnthropicMessages } from '../providers/anthropic';
import { buildGeminiTools, buildGeminiContents } from '../providers/google';
import { registerApprovalPolicy } from '../approvals/policies';
import type { PreparedMCPTools } from '../mcp/model-tools';
import type { ToolDefinition } from '../tools/types';

describe('Orchestrator Tool Loop (runModelWithTools)', () => {
  const actor = {
    id: 'user-eng-1',
    organizationId: 'org-hospital-1',
    email: 'engineer@hospital.org',
    fullName: 'Sara Biomed',
    roles: ['BIOMED_ENG'],
    avatarUrl: null,
  } as any;

  let readToolExecute: ReturnType<typeof vi.fn<ToolDefinition['execute']>>;
  let writeToolExecute: ReturnType<typeof vi.fn<ToolDefinition['execute']>>;
  let prepared: PreparedMCPTools;

  beforeEach(() => {
    vi.clearAllMocks();
    readToolExecute = vi.fn<ToolDefinition['execute']>().mockResolvedValue({
      success: true,
      data: { text: 'Panasonic LC-R127R2PG 12V 7.2Ah battery. Source: https://ge.com/r860' },
    });
    writeToolExecute = vi.fn<ToolDefinition['execute']>().mockResolvedValue({
      success: true,
      data: { text: 'Scraped markdown content' },
    });

    const readTool: ToolDefinition = {
      name: 'mcp.brave.web_search',
      description: '[Brave Search] Search the web',
      category: 'read',
      inputSchema: z.object({ query: z.string() }),
      requiresApproval: false,
      execute: (input, act) => readToolExecute(input, act),
    };

    const writeTool: ToolDefinition = {
      name: 'mcp.firecrawl.scrape',
      description: '[Firecrawl] Scrape webpage',
      category: 'write',
      inputSchema: z.object({ url: z.string().url() }),
      requiresApproval: true,
      execute: (input, act) => writeToolExecute(input, act),
    };

    registerApprovalPolicy({
      toolName: 'mcp.firecrawl.scrape',
      actionLabel: 'MCP: Firecrawl → scrape',
      requiresApproval: true,
      approvalLevel: 'confirmation',
      expiresAfterMinutes: 15,
    });

    prepared = {
      llmTools: [
        {
          name: 'mcp__brave__web_search',
          description: readTool.description,
          parameters: {
            type: 'object',
            properties: { query: { type: 'string' } },
            required: ['query'],
          },
        },
        {
          name: 'mcp__firecrawl__scrape',
          description: writeTool.description,
          parameters: {
            type: 'object',
            properties: { url: { type: 'string' } },
            required: ['url'],
          },
        },
      ],
      toolMap: new Map<string, ToolDefinition>([
        ['mcp__brave__web_search', readTool],
        ['mcp__firecrawl__scrape', writeTool],
      ]),
    };

    mockCreateApproval.mockResolvedValue({
      id: 'approval-123',
      sessionId: 'session-1',
      userId: actor.id,
      organizationId: actor.organizationId,
      toolName: 'mcp.firecrawl.scrape',
      proposedPayload: { url: 'https://manufacturer.example.com/manual' },
      proposalSummary: 'Confirm external tool mcp.firecrawl.scrape',
      status: 'pending',
      reviewedByUserId: null,
      reviewedAt: null,
      rejectionReason: null,
      executionResult: null,
      expiresAt: new Date(Date.now() + 15 * 60_000),
      createdAt: new Date(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('executes streaming multi-turn read MCP tool calls and emits External MCP UI steps', async () => {
    let callIndex = 0;
    const provider: ModelProvider = {
      id: 'mock',
      name: 'Mock Streaming',
      async generate() {
        throw new Error('should use stream when emit is passed');
      },
      async *stream(params): AsyncIterable<ModelStreamEvent> {
        callIndex++;
        if (callIndex === 1) {
          expect(params.tools).toHaveLength(2);
          yield {
            type: 'done',
            response: {
              content: '',
              toolCalls: [
                {
                  id: 'tc-1',
                  toolName: 'mcp__brave__web_search',
                  arguments: { query: 'GE CARESCAPE R860 battery' },
                },
              ],
              finishReason: 'tool_calls',
              modelId: 'mock-model',
            },
          };
          return;
        }

        // Second round should include assistant toolCalls + tool result message
        const toolMsg = params.messages.find((m) => m.role === 'tool');
        expect(toolMsg?.toolCallId).toBe('tc-1');
        expect(toolMsg?.content).toContain('Panasonic LC-R127R2PG');

        yield { type: 'text_delta', content: 'Recommended battery: Panasonic LC-R127R2PG.' };
        yield {
          type: 'done',
          response: {
            content: 'Recommended battery: Panasonic LC-R127R2PG.',
            toolCalls: [],
            finishReason: 'stop',
            modelId: 'mock-model',
          },
        };
      },
    };

    const emitted: AgentStep[] = [];
    const result = await runModelWithTools({
      provider,
      messages: [{ role: 'user', content: 'What battery does a GE CARESCAPE R860 use?' }],
      systemPrompt: 'System',
      mcpPrepared: prepared,
      actor,
      sessionId: 'session-1',
      emit: (s) => emitted.push(s),
    });

    expect(result.toolCallsExecuted).toBe(1);
    expect(result.approvalsProposed).toBe(0);
    expect(result.content).toBe('Recommended battery: Panasonic LC-R127R2PG.');
    expect(readToolExecute).toHaveBeenCalledWith({ query: 'GE CARESCAPE R860 battery' }, actor);

    const startStep = emitted.find((s) => s.type === 'tool_start');
    const endStep = emitted.find((s) => s.type === 'tool_end');
    expect(startStep).toMatchObject({ type: 'tool_start', tool: 'mcp.brave.web_search' });
    expect(endStep).toMatchObject({ type: 'tool_end', tool: 'mcp.brave.web_search' });
  });

  it('routes approval-required MCP tools through createApproval without immediate execution', async () => {
    let callIndex = 0;
    const provider: ModelProvider = {
      id: 'mock',
      name: 'Mock Non-Streaming',
      async generate(params) {
        callIndex++;
        if (callIndex === 1) {
          return {
            content: '',
            toolCalls: [
              {
                id: 'tc-write-1',
                toolName: 'mcp__firecrawl__scrape',
                arguments: { url: 'https://manufacturer.example.com/manual' },
              },
            ],
            finishReason: 'tool_calls',
            modelId: 'mock-model',
          };
        }

        const toolMsg = params.messages.find((m) => m.role === 'tool');
        expect(toolMsg?.content).toContain('pending_approval');

        return {
          content: 'Please confirm scraping the manufacturer manual URL in the card above.',
          toolCalls: [],
          finishReason: 'stop',
          modelId: 'mock-model',
        };
      },
    };

    const emitted: AgentStep[] = [];
    const result = await runModelWithTools({
      provider,
      messages: [{ role: 'user', content: 'Scrape the manual at https://manufacturer.example.com/manual' }],
      systemPrompt: 'System',
      mcpPrepared: prepared,
      actor,
      sessionId: 'session-1',
      emit: (s) => emitted.push(s),
    });

    expect(writeToolExecute).not.toHaveBeenCalled();
    expect(mockCreateApproval).toHaveBeenCalledTimes(1);
    expect(result.approvalsProposed).toBe(1);
    expect(result.toolCallsExecuted).toBe(0);
    expect(result.content).toContain('confirm');

    const approvalStep = emitted.find((s) => s.type === 'approval_proposed');
    expect(approvalStep).toMatchObject({
      type: 'approval_proposed',
      approvalId: 'approval-123',
      toolName: 'mcp.firecrawl.scrape',
      actionLabel: 'MCP: Firecrawl → scrape',
    });
  });

  it('rejects invalid parameters before queuing approval', async () => {
    let callIndex = 0;
    const provider: ModelProvider = {
      id: 'mock',
      name: 'Mock',
      async generate(params) {
        callIndex++;
        if (callIndex === 1) {
          return {
            content: '',
            toolCalls: [
              {
                id: 'tc-bad-args',
                toolName: 'mcp__firecrawl__scrape',
                arguments: { url: 'not-a-url' },
              },
            ],
            finishReason: 'tool_calls',
            modelId: 'mock-model',
          };
        }
        const toolMsg = params.messages.find((m) => m.role === 'tool');
        expect(toolMsg?.content).toContain('Invalid parameters');
        return {
          content: 'I need a valid URL to proceed.',
          toolCalls: [],
          finishReason: 'stop',
          modelId: 'mock-model',
        };
      },
    };

    const result = await runModelWithTools({
      provider,
      messages: [{ role: 'user', content: 'Scrape bad url' }],
      systemPrompt: 'System',
      mcpPrepared: prepared,
      actor,
      sessionId: 'session-1',
    });

    expect(mockCreateApproval).not.toHaveBeenCalled();
    expect(result.content).toBe('I need a valid URL to proceed.');
  });

  it('recovers gracefully when model hallucinates unknown tool or hits maxRounds', async () => {
    let callIndex = 0;
    const provider: ModelProvider = {
      id: 'mock',
      name: 'Mock Loop',
      async generate(params) {
        callIndex++;
        if (callIndex === 1) {
          return {
            content: '',
            toolCalls: [{ id: 'tc-unknown', toolName: 'mcp__blocked__rm_rf', arguments: {} }],
            finishReason: 'tool_calls',
            modelId: 'mock-model',
          };
        }
        if (callIndex === 2) {
          expect(params.tools).toBeUndefined(); // maxRounds=1 exhausted -> final synthesis without tools
          return {
            content: 'That tool is not available.',
            toolCalls: [],
            finishReason: 'stop',
            modelId: 'mock-model',
          };
        }
        throw new Error('Too many calls');
      },
    };

    const result = await runModelWithTools({
      provider,
      messages: [{ role: 'user', content: 'Run blocked tool' }],
      systemPrompt: 'System',
      mcpPrepared: prepared,
      actor,
      sessionId: 'session-1',
      maxRounds: 1,
    });

    expect(result.content).toBe('That tool is not available.');
  });
});

describe('Provider Tool Formatting Helpers', () => {
  const sampleTools = [
    {
      name: 'mcp__brave__web_search',
      description: 'Search web',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query' },
          limit: { type: 'integer' },
          filters: { type: ['string', 'null'] },
          nested: { type: 'object', properties: {} },
        },
        required: ['query'],
      },
    },
  ];

  const sampleMessages = [
    { role: 'user' as const, content: 'Search for pump manual' },
    {
      role: 'assistant' as const,
      content: '',
      toolCalls: [{ id: 'c1', toolName: 'mcp__brave__web_search', arguments: { query: 'pump manual' } }],
    },
    {
      role: 'tool' as const,
      toolCallId: 'c1',
      toolName: 'mcp__brave__web_search',
      content: 'Found manual URL',
    },
  ];

  it('formats OpenAI tools and tool-calling messages cleanly', () => {
    const oaiTools = buildOpenAITools(sampleTools);
    expect(oaiTools).toHaveLength(1);
    expect(oaiTools![0].type).toBe('function');

    const oaiMessages = buildOpenAIMessages({
      messages: sampleMessages,
      systemPrompt: 'Sys',
    });
    expect(oaiMessages[0]).toEqual({ role: 'system', content: 'Sys' });
    expect((oaiMessages[2] as any).tool_calls[0].function.name).toBe('mcp__brave__web_search');
    expect((oaiMessages[3] as any)).toEqual({
      role: 'tool',
      tool_call_id: 'c1',
      content: 'Found manual URL',
    });
  });

  it('formats Anthropic tools and merges tool_result user turns', () => {
    const claudeTools = buildAnthropicTools(sampleTools);
    expect(claudeTools).toHaveLength(1);
    expect(claudeTools![0].input_schema.type).toBe('object');

    const claudeMessages = buildAnthropicMessages({ messages: sampleMessages });
    expect(claudeMessages).toHaveLength(3);
    expect(claudeMessages[1].role).toBe('assistant');
    expect(claudeMessages[2].role).toBe('user');
    expect((claudeMessages[2].content as any)[0].type).toBe('tool_result');
  });

  it('sanitizes Gemini function declarations and builds functionResponse turns', () => {
    const geminiTools = buildGeminiTools(sampleTools);
    expect(geminiTools).toHaveLength(1);
    const decl = geminiTools![0].functionDeclarations![0];
    expect(decl.name).toBe('mcp__brave__web_search');
    expect(decl.parameters?.properties?.filters).toMatchObject({ type: 'string', nullable: true });
    // Empty object property falls back cleanly to string description for Gemini
    expect(decl.parameters?.properties?.nested).toMatchObject({ type: 'string' });

    const geminiContents = buildGeminiContents({ messages: sampleMessages });
    expect(geminiContents[1].role).toBe('model');
    expect(geminiContents[2].role).toBe('function');
    expect((geminiContents[2].parts[0] as any).functionResponse.name).toBe('mcp__brave__web_search');
  });
});
