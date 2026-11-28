/**
 * BEMMS AI — Google Gemini Model Provider
 *
 * Handles Google Gemini models via the Google Generative AI SDK.
 *
 * Configuration:
 * - COPILOT_API_KEY  — Google AI API key
 * - COPILOT_MODEL    — Model name (e.g., 'gemini-2.0-flash')
 */

import type {
  GoogleGenerativeAI,
  Part,
  FunctionDeclaration,
  FunctionDeclarationSchema,
  FunctionDeclarationsTool,
  Schema,
} from '@google/generative-ai';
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

const log = getLogger('ai:providers:google');

const DEFAULT_MODEL = 'gemini-2.0-flash';

export function createGoogleProvider(options?: ProviderFactoryOptions): ModelProvider {
  const apiKey = options?.apiKey || process.env.COPILOT_API_KEY || '';
  const defaultModel = options?.defaultModel || process.env.COPILOT_MODEL || DEFAULT_MODEL;

  let clientPromise: Promise<GoogleGenerativeAI> | undefined;
  function getClient(): Promise<GoogleGenerativeAI> {
    if (!clientPromise) {
      clientPromise = import('@google/generative-ai').then(({ GoogleGenerativeAI: GoogleClient }) =>
        new GoogleClient(apiKey || 'not-set'),
      );
    }
    return clientPromise;
  }

  return {
    id: 'google',
    name: 'Google Gemini',

    async generate(params: ModelGenerateParams): Promise<ModelResponse> {
      const model = params.model || defaultModel;
      try {
        const client = await getClient();
        const tools = buildGeminiTools(params.tools);
        const genModel = client.getGenerativeModel({
          model,
          systemInstruction: params.systemPrompt || undefined,
          ...(tools ? { tools } : {}),
          generationConfig: {
            temperature: params.temperature ?? 0.3,
            maxOutputTokens: params.maxTokens ?? 1500,
          },
        });

        const contents = buildGeminiContents(params);
        const result = await genModel.generateContent({ contents });
        const response = result.response;

        let text = '';
        try {
          text = response.text();
        } catch {
          // response.text() throws or returns empty when only functionCall parts exist
          text = '';
        }

        const toolCalls = extractGeminiToolCalls(response.functionCalls?.());

        return {
          content: text,
          toolCalls,
          finishReason: mapFinishReason(response.candidates?.[0]?.finishReason, toolCalls.length > 0),
          usage: response.usageMetadata ? {
            promptTokens: response.usageMetadata.promptTokenCount || 0,
            completionTokens: response.usageMetadata.candidatesTokenCount || 0,
            totalTokens: response.usageMetadata.totalTokenCount || 0,
          } : undefined,
          modelId: model,
        };
      } catch (error: any) {
        log.error('Google generate failed', error);
        throw new Error(`Model provider error (google): ${error.message}`);
      }
    },

    async *stream(params: ModelGenerateParams): AsyncIterable<ModelStreamEvent> {
      const model = params.model || defaultModel;
      try {
        const client = await getClient();
        const tools = buildGeminiTools(params.tools);
        const genModel = client.getGenerativeModel({
          model,
          systemInstruction: params.systemPrompt || undefined,
          ...(tools ? { tools } : {}),
          generationConfig: {
            temperature: params.temperature ?? 0.3,
            maxOutputTokens: params.maxTokens ?? 1500,
          },
        });

        const contents = buildGeminiContents(params);
        const result = await genModel.generateContentStream({ contents });

        let fullContent = '';

        for await (const chunk of result.stream) {
          let text = '';
          try {
            text = chunk.text();
          } catch {
            text = '';
          }
          if (text) {
            fullContent += text;
            yield { type: 'text_delta', content: text };
          }
        }

        const finalResponse = await result.response;
        const toolCalls = extractGeminiToolCalls(finalResponse.functionCalls?.());

        for (const tc of toolCalls) {
          yield { type: 'tool_call_start', toolCall: tc };
          yield { type: 'tool_call_end', toolCallId: tc.id };
        }

        yield {
          type: 'done',
          response: {
            content: fullContent,
            toolCalls,
            finishReason: mapFinishReason(finalResponse.candidates?.[0]?.finishReason, toolCalls.length > 0),
            usage: finalResponse.usageMetadata ? {
              promptTokens: finalResponse.usageMetadata.promptTokenCount || 0,
              completionTokens: finalResponse.usageMetadata.candidatesTokenCount || 0,
              totalTokens: finalResponse.usageMetadata.totalTokenCount || 0,
            } : undefined,
            modelId: model,
          },
        };
      } catch (error: any) {
        log.error('Google stream failed', error);
        throw new Error(`Model provider stream error (google): ${error.message}`);
      }
    },
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export function buildGeminiTools(
  tools?: ModelToolDefinition[],
): FunctionDeclarationsTool[] | undefined {
  if (!tools || tools.length === 0) return undefined;

  const functionDeclarations: FunctionDeclaration[] = tools.map((tool) => {
    const parameters = sanitizeGeminiFunctionParameters(tool.parameters);
    return {
      name: tool.name,
      description: tool.description,
      ...(parameters ? { parameters } : {}),
    };
  });

  return [{ functionDeclarations }];
}

function sanitizeGeminiFunctionParameters(
  rawSchema: Record<string, unknown> | undefined,
): FunctionDeclarationSchema | undefined {
  if (!rawSchema || typeof rawSchema !== 'object') return undefined;

  const rawProps = rawSchema.properties as Record<string, Record<string, unknown>> | undefined;
  if (!rawProps || typeof rawProps !== 'object' || Object.keys(rawProps).length === 0) {
    // Gemini recommends omitting parameters when an object has zero declared properties
    return undefined;
  }

  const properties: Record<string, Schema> = {};
  for (const [key, propSchema] of Object.entries(rawProps)) {
    properties[key] = sanitizeGeminiPropertySchema(propSchema);
  }

  return {
    type: 'object',
    properties,
    ...(typeof rawSchema.description === 'string' ? { description: rawSchema.description } : {}),
    ...(Array.isArray(rawSchema.required) && rawSchema.required.length > 0
      ? { required: rawSchema.required as string[] }
      : {}),
  } as FunctionDeclarationSchema;
}

function sanitizeGeminiPropertySchema(raw: Record<string, unknown>): Schema {
  const description = typeof raw?.description === 'string' ? raw.description : undefined;

  // Handle nullable union types
  const rawType = raw?.type;
  let nullable = false;
  let resolvedType = typeof rawType === 'string' ? rawType : undefined;

  if (Array.isArray(rawType)) {
    nullable = rawType.includes('null');
    resolvedType = rawType.find((t) => t !== 'null') as string | undefined;
  }

  const union = (raw?.anyOf || raw?.oneOf) as Array<Record<string, unknown>> | undefined;
  if (!resolvedType && Array.isArray(union)) {
    nullable = union.some((u) => u?.type === 'null');
    const firstNonNull = union.find((u) => u && u.type !== 'null');
    if (firstNonNull) {
      const inner = sanitizeGeminiPropertySchema(firstNonNull);
      return {
        ...inner,
        ...(description && !inner.description ? { description } : {}),
        ...(nullable ? { nullable: true } : {}),
      } as Schema;
    }
  }

  if (Array.isArray(raw?.enum) && raw.enum.every((v) => typeof v === 'string')) {
    return {
      type: 'string',
      format: 'enum',
      enum: raw.enum as string[],
      ...(description ? { description } : {}),
      ...(nullable ? { nullable: true } : {}),
    } as Schema;
  }

  switch (resolvedType) {
    case 'number':
      return {
        type: 'number',
        ...(description ? { description } : {}),
        ...(nullable ? { nullable: true } : {}),
      } as Schema;
    case 'integer':
      return {
        type: 'integer',
        ...(description ? { description } : {}),
        ...(nullable ? { nullable: true } : {}),
      } as Schema;
    case 'boolean':
      return {
        type: 'boolean',
        ...(description ? { description } : {}),
        ...(nullable ? { nullable: true } : {}),
      } as Schema;
    case 'array': {
      const itemSchema = raw.items && typeof raw.items === 'object'
        ? sanitizeGeminiPropertySchema(raw.items as Record<string, unknown>)
        : ({ type: 'string' } as Schema);
      return {
        type: 'array',
        items: itemSchema,
        ...(description ? { description } : {}),
        ...(nullable ? { nullable: true } : {}),
      } as Schema;
    }
    case 'object': {
      const props = raw.properties as Record<string, Record<string, unknown>> | undefined;
      if (!props || Object.keys(props).length === 0) {
        return {
          type: 'string',
          ...(description ? { description: `${description} (JSON object)` } : { description: 'JSON object' }),
          ...(nullable ? { nullable: true } : {}),
        } as Schema;
      }
      const nestedProps: Record<string, Schema> = {};
      for (const [k, v] of Object.entries(props)) {
        nestedProps[k] = sanitizeGeminiPropertySchema(v);
      }
      return {
        type: 'object',
        properties: nestedProps,
        ...(Array.isArray(raw.required) ? { required: raw.required as string[] } : {}),
        ...(description ? { description } : {}),
        ...(nullable ? { nullable: true } : {}),
      } as Schema;
    }
    default:
      return {
        type: 'string',
        ...(description ? { description } : {}),
        ...(nullable ? { nullable: true } : {}),
      } as Schema;
  }
}

function extractGeminiToolCalls(
  rawCalls: Array<{ name: string; args: object }> | undefined,
): ModelToolCall[] {
  if (!rawCalls || rawCalls.length === 0) return [];
  return rawCalls.map((fc, index) => ({
    id: `gemini_call_${index}_${fc.name}`,
    toolName: fc.name,
    arguments: (fc.args && typeof fc.args === 'object') ? (fc.args as Record<string, unknown>) : {},
  }));
}

function wrapToolResponseObject(content: string): object {
  try {
    const parsed = JSON.parse(content);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
    return { result: parsed };
  } catch {
    return { result: content };
  }
}

interface GeminiContent {
  role: 'user' | 'model' | 'function';
  parts: Part[];
}

export function buildGeminiContents(params: ModelGenerateParams): GeminiContent[] {
  const contents: GeminiContent[] = [];

  for (const msg of params.messages) {
    if (msg.role === 'user' || msg.role === 'system') {
      const msgParts: Part[] =
        msg.role === 'user' && msg.parts && msg.parts.length > 0
          ? msg.parts.map((part): Part =>
              part.type === 'text'
                ? { text: part.text }
                : { inlineData: { mimeType: part.mimeType, data: part.data } },
            )
          : [{ text: msg.content }];

      const lastContent = contents[contents.length - 1];
      if (lastContent && lastContent.role === 'user') {
        lastContent.parts.push(...msgParts);
      } else {
        contents.push({ role: 'user', parts: msgParts });
      }
    } else if (msg.role === 'assistant') {
      const parts: Part[] = [];
      if (msg.content) parts.push({ text: msg.content });
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        for (const tc of msg.toolCalls) {
          parts.push({
            functionCall: {
              name: tc.toolName,
              args: tc.arguments || {},
            },
          });
        }
      }
      if (parts.length > 0) {
        contents.push({ role: 'model', parts });
      }
    } else if (msg.role === 'tool') {
      const fnPart: Part = {
        functionResponse: {
          name: msg.toolName || msg.toolCallId || 'tool',
          response: wrapToolResponseObject(msg.content),
        },
      };
      const lastContent = contents[contents.length - 1];
      if (lastContent && lastContent.role === 'function') {
        lastContent.parts.push(fnPart);
      } else {
        contents.push({ role: 'function', parts: [fnPart] });
      }
    }
  }

  return contents;
}

function mapFinishReason(
  reason: string | undefined,
  hasToolCalls = false,
): ModelResponse['finishReason'] {
  if (hasToolCalls) return 'tool_calls';
  switch (reason) {
    case 'STOP': return 'stop';
    case 'MAX_TOKENS': return 'length';
    default: return 'stop';
  }
}
