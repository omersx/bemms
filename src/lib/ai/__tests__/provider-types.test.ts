import { describe, it, expect } from 'vitest';
import type {
  ModelProvider,
  ModelMessage,
  ModelResponse,
  ModelGenerateParams,
  ModelStreamEvent,
  ModelToolCall,
  ModelMessageRole,
} from '../providers/types';

/**
 * Tests for Model Provider types — verifies the provider interface contract,
 * message shapes, and response types at runtime.
 */

describe('ModelMessage', () => {
  it('creates valid system message', () => {
    const msg: ModelMessage = {
      role: 'system',
      content: 'You are a biomedical engineering assistant.',
    };
    expect(msg.role).toBe('system');
    expect(msg.content).toBeTruthy();
  });

  it('creates valid user message', () => {
    const msg: ModelMessage = {
      role: 'user',
      content: 'What maintenance has this device had?',
    };
    expect(msg.role).toBe('user');
  });

  it('creates valid assistant message', () => {
    const msg: ModelMessage = {
      role: 'assistant',
      content: 'Based on the records...',
    };
    expect(msg.role).toBe('assistant');
  });

  it('creates valid tool response message', () => {
    const msg: ModelMessage = {
      role: 'tool',
      content: JSON.stringify({ success: true, data: [] }),
      toolCallId: 'call_abc123',
    };
    expect(msg.role).toBe('tool');
    expect(msg.toolCallId).toBe('call_abc123');
  });

  it('covers all role types', () => {
    const roles: ModelMessageRole[] = ['system', 'user', 'assistant', 'tool'];
    expect(roles).toHaveLength(4);
  });
});

describe('ModelResponse', () => {
  it('creates valid completion response', () => {
    const response: ModelResponse = {
      content: 'The ventilator has had 3 maintenance events.',
      toolCalls: [],
      finishReason: 'stop',
      usage: {
        promptTokens: 500,
        completionTokens: 100,
        totalTokens: 600,
      },
      modelId: 'gpt-4o-mini',
    };
    expect(response.finishReason).toBe('stop');
    expect(response.toolCalls).toHaveLength(0);
    expect(response.usage!.totalTokens).toBe(600);
  });

  it('creates response with tool calls', () => {
    const toolCall: ModelToolCall = {
      id: 'call_xyz789',
      toolName: 'knowledge.searchCases',
      arguments: { text: 'ventilator', limit: 5 },
    };

    const response: ModelResponse = {
      content: '',
      toolCalls: [toolCall],
      finishReason: 'tool_calls',
      modelId: 'claude-sonnet-4-20250514',
    };
    expect(response.finishReason).toBe('tool_calls');
    expect(response.toolCalls).toHaveLength(1);
    expect(response.toolCalls[0].toolName).toBe('knowledge.searchCases');
  });

  it('creates response without usage (optional field)', () => {
    const response: ModelResponse = {
      content: 'Response without usage tracking',
      toolCalls: [],
      finishReason: 'stop',
      modelId: 'ollama/llama3',
    };
    expect(response.usage).toBeUndefined();
  });

  it('handles length finish reason', () => {
    const response: ModelResponse = {
      content: 'Truncated response...',
      toolCalls: [],
      finishReason: 'length',
      modelId: 'gpt-4o-mini',
    };
    expect(response.finishReason).toBe('length');
  });
});

describe('ModelGenerateParams', () => {
  it('creates minimal params with just messages', () => {
    const params: ModelGenerateParams = {
      messages: [{ role: 'user', content: 'Hello' }],
    };
    expect(params.messages).toHaveLength(1);
    expect(params.temperature).toBeUndefined();
    expect(params.maxTokens).toBeUndefined();
  });

  it('creates full params with all options', () => {
    const params: ModelGenerateParams = {
      messages: [
        { role: 'system', content: 'You are helpful.' },
        { role: 'user', content: 'Tell me about PM schedules.' },
      ],
      systemPrompt: 'You are a BEMMS biomedical copilot.',
      temperature: 0.3,
      maxTokens: 1500,
      tools: [
        {
          name: 'knowledge.searchCases',
          description: 'Search maintenance cases',
          parameters: { type: 'object', properties: {} },
        },
      ],
    };
    expect(params.messages).toHaveLength(2);
    expect(params.temperature).toBe(0.3);
    expect(params.maxTokens).toBe(1500);
    expect(params.tools).toHaveLength(1);
  });
});

describe('ModelStreamEvent', () => {
  it('creates text_delta event', () => {
    const event: ModelStreamEvent = {
      type: 'text_delta',
      content: 'The device ',
    };
    expect(event.type).toBe('text_delta');
  });

  it('creates done event with full response', () => {
    const event: ModelStreamEvent = {
      type: 'done',
      response: {
        content: 'Complete response text',
        toolCalls: [],
        finishReason: 'stop',
        modelId: 'gpt-4o-mini',
        usage: {
          promptTokens: 100,
          completionTokens: 50,
          totalTokens: 150,
        },
      },
    };
    expect(event.type).toBe('done');
    if (event.type === 'done') {
      expect(event.response.finishReason).toBe('stop');
    }
  });

  it('creates tool_call_start event', () => {
    const event: ModelStreamEvent = {
      type: 'tool_call_start',
      toolCall: {
        id: 'call_001',
        toolName: 'device.search',
        arguments: { text: 'ventilator' },
      },
    };
    expect(event.type).toBe('tool_call_start');
  });

  it('creates tool_call_end event', () => {
    const event: ModelStreamEvent = {
      type: 'tool_call_end',
      toolCallId: 'call_001',
    };
    expect(event.type).toBe('tool_call_end');
  });
});

describe('ModelProvider interface contract', () => {
  it('mock provider satisfies the interface', async () => {
    const mockProvider: ModelProvider = {
      id: 'mock',
      name: 'Mock Provider',
      async generate(params: ModelGenerateParams): Promise<ModelResponse> {
        const userMessage = params.messages.find((m) => m.role === 'user');
        return {
          content: `Mock response to: ${userMessage?.content || 'unknown'}`,
          toolCalls: [],
          finishReason: 'stop',
          usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
          modelId: 'mock-v1',
        };
      },
    };

    expect(mockProvider.id).toBe('mock');
    expect(mockProvider.name).toBe('Mock Provider');

    const response = await mockProvider.generate({
      messages: [{ role: 'user', content: 'test query' }],
    });

    expect(response.content).toContain('test query');
    expect(response.finishReason).toBe('stop');
    expect(response.modelId).toBe('mock-v1');
  });

  it('mock provider with streaming satisfies the interface', async () => {
    const mockProvider: ModelProvider = {
      id: 'mock-stream',
      name: 'Mock Streaming Provider',
      async generate(): Promise<ModelResponse> {
        return {
          content: 'full response',
          toolCalls: [],
          finishReason: 'stop',
          modelId: 'mock-v1',
        };
      },
      async *stream(params: ModelGenerateParams): AsyncIterable<ModelStreamEvent> {
        yield { type: 'text_delta', content: 'Part 1 ' };
        yield { type: 'text_delta', content: 'Part 2' };
        yield {
          type: 'done',
          response: {
            content: 'Part 1 Part 2',
            toolCalls: [],
            finishReason: 'stop',
            modelId: 'mock-v1',
          },
        };
      },
    };

    expect(mockProvider.stream).toBeDefined();

    const events: ModelStreamEvent[] = [];
    for await (const event of mockProvider.stream!({
      messages: [{ role: 'user', content: 'test' }],
    })) {
      events.push(event);
    }

    expect(events).toHaveLength(3);
    expect(events[0].type).toBe('text_delta');
    expect(events[2].type).toBe('done');
  });
});
