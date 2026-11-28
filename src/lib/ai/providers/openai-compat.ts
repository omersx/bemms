/**
 * BEMMS AI — OpenAI-Compatible Model Provider
 *
 * Handles OpenAI, OpenRouter, Ollama, and any custom provider that
 * exposes an OpenAI-compatible chat completions API.
 *
 * Provider IDs: 'openai', 'openrouter', 'ollama', 'custom'
 *
 * Configuration:
 * - COPILOT_API_KEY     — API key (not required for Ollama)
 * - COPILOT_MODEL       — Model name (e.g., 'gpt-4o', 'meta-llama/llama-3-70b')
 * - COPILOT_BASE_URL    — Override base URL (auto-set for openrouter/ollama)
 */

import type OpenAI from 'openai';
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

const log = getLogger('ai:providers:openai-compat');

/** Default base URLs per provider ID */
const BASE_URLS: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  ollama: 'http://localhost:11434/v1',
};

/** Default model per provider ID */
const DEFAULT_MODELS: Record<string, string> = {
  openai: 'gpt-4o',
  openrouter: 'openai/gpt-4o',
  ollama: 'llama3.2',
  custom: 'default',
};

export function createOpenAICompatibleProvider(
  providerId: string,
  options?: ProviderFactoryOptions,
): ModelProvider {
  const apiKey = options?.apiKey || process.env.COPILOT_API_KEY || (providerId === 'ollama' ? 'ollama' : '');
  const baseURL = options?.baseURL || process.env.COPILOT_BASE_URL || BASE_URLS[providerId] || BASE_URLS.openai;
  const defaultModel = options?.defaultModel || process.env.COPILOT_MODEL || DEFAULT_MODELS[providerId] || 'gpt-4o';

  let clientPromise: Promise<OpenAI> | undefined;
  function getClient(): Promise<OpenAI> {
    if (!clientPromise) {
      clientPromise = import('openai').then(({ default: OpenAIClient }) =>
        new OpenAIClient({
          apiKey: apiKey || 'not-set',
          baseURL,
          // For OpenRouter, pass extra headers
          ...(providerId === 'openrouter' ? {
            defaultHeaders: {
              'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'https://bemms.local',
              'X-Title': 'BEMMS Engineering Copilot',
            },
          } : {}),
        }),
      );
    }
    return clientPromise;
  }

  const providerNames: Record<string, string> = {
    openai: 'OpenAI',
    openrouter: 'OpenRouter',
    ollama: 'Ollama (Local)',
    custom: 'Custom OpenAI-Compatible',
  };

  return {
    id: providerId,
    name: providerNames[providerId] || `Custom (${providerId})`,

    async generate(params: ModelGenerateParams): Promise<ModelResponse> {
      const model = params.model || defaultModel;
      const messages = buildOpenAIMessages(params);
      const tools = buildOpenAITools(params.tools);

      try {
        const client = await getClient();
        const response = await client.chat.completions.create({
          model,
          messages,
          ...(tools ? { tools } : {}),
          temperature: params.temperature ?? 0.3,
          max_tokens: params.maxTokens ?? 1500,
        });

        const choice = response.choices[0];
        const toolCalls = extractOpenAIToolCalls(choice?.message?.tool_calls);

        return {
          content: choice?.message?.content || '',
          toolCalls,
          finishReason: mapFinishReason(choice?.finish_reason, toolCalls.length > 0),
          usage: response.usage ? {
            promptTokens: response.usage.prompt_tokens,
            completionTokens: response.usage.completion_tokens,
            totalTokens: response.usage.total_tokens,
          } : undefined,
          modelId: response.model || model,
        };
      } catch (error: any) {
        log.error(`${providerId} generate failed`, error);
        throw new Error(`Model provider error (${providerId}): ${error.message}`);
      }
    },

    async *stream(params: ModelGenerateParams): AsyncIterable<ModelStreamEvent> {
      const model = params.model || defaultModel;
      const messages = buildOpenAIMessages(params);
      const tools = buildOpenAITools(params.tools);

      try {
        const client = await getClient();
        const stream = await client.chat.completions.create({
          model,
          messages,
          ...(tools ? { tools } : {}),
          temperature: params.temperature ?? 0.3,
          max_tokens: params.maxTokens ?? 1500,
          stream: true,
        });

        let fullContent = '';
        let finishReason: string | null = null;
        const partialTools = new Map<number, { id: string; name: string; argsJson: string }>();

        for await (const chunk of stream) {
          const delta = chunk.choices[0]?.delta;
          finishReason = chunk.choices[0]?.finish_reason || finishReason;

          if (delta?.content) {
            fullContent += delta.content;
            yield { type: 'text_delta', content: delta.content };
          }

          if (delta?.tool_calls) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              const existing = partialTools.get(idx) || {
                id: tc.id || `call_${idx}`,
                name: tc.function?.name || '',
                argsJson: '',
              };
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.name = tc.function.name;
              if (tc.function?.arguments) existing.argsJson += tc.function.arguments;
              partialTools.set(idx, existing);
            }
          }
        }

        const toolCalls: ModelToolCall[] = Array.from(partialTools.entries())
          .sort(([a], [b]) => a - b)
          .filter(([, tc]) => Boolean(tc.name))
          .map(([, tc]) => ({
            id: tc.id,
            toolName: tc.name,
            arguments: safeParseJsonObject(tc.argsJson),
          }));

        for (const tc of toolCalls) {
          yield { type: 'tool_call_start', toolCall: tc };
          yield { type: 'tool_call_end', toolCallId: tc.id };
        }

        yield {
          type: 'done',
          response: {
            content: fullContent,
            toolCalls,
            finishReason: mapFinishReason(finishReason, toolCalls.length > 0),
            modelId: model,
          },
        };
      } catch (error: any) {
        log.error(`${providerId} stream failed`, error);
        throw new Error(`Model provider stream error (${providerId}): ${error.message}`);
      }
    },
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export function buildOpenAITools(
  tools?: ModelToolDefinition[],
): OpenAI.Chat.ChatCompletionTool[] | undefined {
  if (!tools || tools.length === 0) return undefined;

  return tools.map((tool) => ({
    type: 'function' as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

export function buildOpenAIMessages(
  params: ModelGenerateParams,
): OpenAI.Chat.ChatCompletionMessageParam[] {
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [];

  if (params.systemPrompt) {
    messages.push({ role: 'system', content: params.systemPrompt });
  }

  for (const msg of params.messages) {
    if (msg.role === 'system') {
      messages.push({ role: 'system', content: msg.content });
    } else if (msg.role === 'user') {
      if (msg.parts && msg.parts.length > 0) {
        const contentParts: OpenAI.Chat.ChatCompletionContentPart[] = msg.parts.map((part) =>
          part.type === 'text'
            ? { type: 'text', text: part.text }
            : {
                type: 'image_url',
                image_url: {
                  url: `data:${part.mimeType};base64,${part.data}`,
                },
              },
        );
        messages.push({ role: 'user', content: contentParts });
      } else {
        messages.push({ role: 'user', content: msg.content });
      }
    } else if (msg.role === 'assistant') {
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        messages.push({
          role: 'assistant',
          content: msg.content || null,
          tool_calls: msg.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function' as const,
            function: {
              name: tc.toolName,
              arguments: JSON.stringify(tc.arguments || {}),
            },
          })),
        });
      } else {
        messages.push({ role: 'assistant', content: msg.content });
      }
    } else if (msg.role === 'tool') {
      messages.push({
        role: 'tool',
        tool_call_id: msg.toolCallId || '',
        content: msg.content,
      });
    }
  }

  return messages;
}

function extractOpenAIToolCalls(
  rawToolCalls: OpenAI.Chat.ChatCompletionMessageToolCall[] | undefined,
): ModelToolCall[] {
  if (!rawToolCalls || rawToolCalls.length === 0) return [];

  const result: ModelToolCall[] = [];
  for (const tc of rawToolCalls) {
    if (tc.type === 'function' && tc.function) {
      result.push({
        id: tc.id,
        toolName: tc.function.name,
        arguments: safeParseJsonObject(tc.function.arguments),
      });
    }
  }
  return result;
}

function safeParseJsonObject(raw: string | undefined): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function mapFinishReason(
  reason: string | null | undefined,
  hasToolCalls = false,
): ModelResponse['finishReason'] {
  switch (reason) {
    case 'stop': return hasToolCalls ? 'tool_calls' : 'stop';
    case 'length': return 'length';
    case 'tool_calls':
    case 'function_call': return 'tool_calls';
    default: return hasToolCalls ? 'tool_calls' : 'stop';
  }
}
