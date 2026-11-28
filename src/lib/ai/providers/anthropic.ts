/**
 * BEMMS AI — Anthropic Model Provider
 *
 * Handles Claude models via the Anthropic API.
 *
 * Configuration:
 * - COPILOT_API_KEY  — Anthropic API key
 * - COPILOT_MODEL    — Model name (e.g., 'claude-sonnet-4-20250514')
 */

import type Anthropic from '@anthropic-ai/sdk';
import type {
  ModelProvider,
  ModelGenerateParams,
  ModelResponse,
  ModelStreamEvent,
  ModelToolCall,
  ModelToolDefinition,
  ProviderFactoryOptions,
} from './types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:providers:anthropic');

const DEFAULT_MODEL = 'claude-sonnet-4-20250514';

export function createAnthropicProvider(options?: ProviderFactoryOptions): ModelProvider {
  const apiKey = options?.apiKey || process.env.COPILOT_API_KEY || '';
  const defaultModel = options?.defaultModel || process.env.COPILOT_MODEL || DEFAULT_MODEL;

  let clientPromise: Promise<Anthropic> | undefined;
  function getClient(): Promise<Anthropic> {
    if (!clientPromise) {
      clientPromise = import('@anthropic-ai/sdk').then(({ default: AnthropicClient }) =>
        new AnthropicClient({
          apiKey: apiKey || 'not-set',
          ...(options?.baseURL ? { baseURL: options.baseURL } : {}),
        }),
      );
    }
    return clientPromise;
  }

  return {
    id: 'anthropic',
    name: 'Anthropic (Claude)',

    async generate(params: ModelGenerateParams): Promise<ModelResponse> {
      const model = params.model || defaultModel;
      try {
        const client = await getClient();
        const messages = buildAnthropicMessages(params);
        const tools = buildAnthropicTools(params.tools);

        const response = await client.messages.create({
          model,
          max_tokens: params.maxTokens ?? 1500,
          system: params.systemPrompt || undefined,
          ...(tools ? { tools } : {}),
          messages,
        });

        const textContent = response.content
          .filter((block): block is Anthropic.TextBlock => block.type === 'text')
          .map((block) => block.text)
          .join('');

        const toolCalls = extractAnthropicToolCalls(response.content);

        return {
          content: textContent,
          toolCalls,
          finishReason: mapStopReason(response.stop_reason, toolCalls.length > 0),
          usage: {
            promptTokens: response.usage.input_tokens,
            completionTokens: response.usage.output_tokens,
            totalTokens: response.usage.input_tokens + response.usage.output_tokens,
          },
          modelId: response.model || model,
        };
      } catch (error: any) {
        log.error('Anthropic generate failed', error);
        throw new Error(`Model provider error (anthropic): ${error.message}`);
      }
    },

    async *stream(params: ModelGenerateParams): AsyncIterable<ModelStreamEvent> {
      const model = params.model || defaultModel;
      try {
        const client = await getClient();
        const messages = buildAnthropicMessages(params);
        const tools = buildAnthropicTools(params.tools);

        const stream = client.messages.stream({
          model,
          max_tokens: params.maxTokens ?? 1500,
          system: params.systemPrompt || undefined,
          ...(tools ? { tools } : {}),
          messages,
        });

        let fullContent = '';

        for await (const event of stream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            fullContent += event.delta.text;
            yield { type: 'text_delta', content: event.delta.text };
          }
        }

        const finalMessage = await stream.finalMessage();
        const toolCalls = extractAnthropicToolCalls(finalMessage.content);

        for (const tc of toolCalls) {
          yield { type: 'tool_call_start', toolCall: tc };
          yield { type: 'tool_call_end', toolCallId: tc.id };
        }

        yield {
          type: 'done',
          response: {
            content: fullContent,
            toolCalls,
            finishReason: mapStopReason(finalMessage.stop_reason, toolCalls.length > 0),
            usage: {
              promptTokens: finalMessage.usage.input_tokens,
              completionTokens: finalMessage.usage.output_tokens,
              totalTokens: finalMessage.usage.input_tokens + finalMessage.usage.output_tokens,
            },
            modelId: finalMessage.model || model,
          },
        };
      } catch (error: any) {
        log.error('Anthropic stream failed', error);
        throw new Error(`Model provider stream error (anthropic): ${error.message}`);
      }
    },
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export function buildAnthropicTools(
  tools?: ModelToolDefinition[],
): Anthropic.Tool[] | undefined {
  if (!tools || tools.length === 0) return undefined;

  return tools.map((tool) => {
    const schema = tool.parameters || {};
    return {
      name: tool.name,
      description: tool.description,
      input_schema: {
        type: 'object' as const,
        properties: (schema.properties as Record<string, unknown>) || {},
        ...(Array.isArray(schema.required) ? { required: schema.required as string[] } : {}),
      },
    };
  });
}

function extractAnthropicToolCalls(blocks: Anthropic.ContentBlock[]): ModelToolCall[] {
  const calls: ModelToolCall[] = [];
  for (const block of blocks) {
    if (block.type === 'tool_use') {
      const input = block.input && typeof block.input === 'object' && !Array.isArray(block.input)
        ? (block.input as Record<string, unknown>)
        : {};
      calls.push({
        id: block.id,
        toolName: block.name,
        arguments: input,
      });
    }
  }
  return calls;
}

type AnthropicUserOrToolBlock = Anthropic.TextBlockParam | Anthropic.ImageBlockParam | Anthropic.ToolResultBlockParam;

function toAnthropicBlocks(content: Anthropic.MessageParam['content']): Anthropic.ContentBlockParam[] {
  if (typeof content === 'string') {
    return [{ type: 'text', text: content }];
  }
  return content;
}

export function buildAnthropicMessages(
  params: ModelGenerateParams,
): Anthropic.MessageParam[] {
  const messages: Anthropic.MessageParam[] = [];

  for (const msg of params.messages) {
    if (msg.role === 'user') {
      if (msg.parts && msg.parts.length > 0) {
        const blocks: AnthropicUserOrToolBlock[] = msg.parts.map((part) =>
          part.type === 'text'
            ? { type: 'text', text: part.text }
            : {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: part.mimeType,
                  data: part.data,
                },
              },
        );
        messages.push({ role: 'user', content: blocks });
      } else {
        messages.push({ role: 'user', content: msg.content });
      }
    } else if (msg.role === 'assistant') {
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        const blocks: Anthropic.ContentBlockParam[] = [];
        if (msg.content) {
          blocks.push({ type: 'text', text: msg.content });
        }
        for (const tc of msg.toolCalls) {
          blocks.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.toolName,
            input: tc.arguments || {},
          });
        }
        messages.push({ role: 'assistant', content: blocks });
      } else {
        messages.push({ role: 'assistant', content: msg.content });
      }
    } else if (msg.role === 'tool') {
      messages.push({
        role: 'user',
        content: [{
          type: 'tool_result',
          tool_use_id: msg.toolCallId || '',
          content: msg.content,
        }],
      });
    } else if (msg.role === 'system') {
      // Anthropic treats extra system messages as user messages with context
      messages.push({ role: 'user', content: `[System Context]\n${msg.content}` });
    }
  }

  // Anthropic requires messages to alternate user/assistant and start with user
  // Merge consecutive same-role messages
  const merged: Anthropic.MessageParam[] = [];
  for (const msg of messages) {
    const last = merged[merged.length - 1];
    if (last && last.role === msg.role) {
      if (typeof last.content === 'string' && typeof msg.content === 'string') {
        last.content = `${last.content}\n\n${msg.content}`;
      } else {
        last.content = [...toAnthropicBlocks(last.content), ...toAnthropicBlocks(msg.content)];
      }
    } else {
      merged.push({ ...msg });
    }
  }

  return merged;
}

function mapStopReason(
  reason: string | null | undefined,
  hasToolCalls = false,
): ModelResponse['finishReason'] {
  if (hasToolCalls || reason === 'tool_use') return 'tool_calls';
  switch (reason) {
    case 'end_turn': return 'stop';
    case 'max_tokens': return 'length';
    default: return 'stop';
  }
}
