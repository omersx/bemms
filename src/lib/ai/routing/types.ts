/**
 * BEMMS AI — Model Routing Types
 *
 * Defines the model routing abstraction that lets BEMMS route different
 * request types to the most appropriate provider + model combination.
 *
 * Model slots:
 *   fast       → cheap/fast model for simple questions (GPT-4o-mini, Claude Haiku)
 *   reasoning  → reasoning model for complex analysis (GPT-4o, Claude Sonnet)
 *   vision     → vision-capable model for equipment photos (GPT-4o vision, Gemini Pro Vision)
 *   local      → local/private model via Ollama for sensitive data
 *
 * The router classifies each request and selects the best slot.
 * If a slot isn't configured, it falls back to the default provider.
 */

import type {
  ImageContent,
  ImageMimeType,
  MessageContentPart,
  ModelMessage,
  TextContent,
} from '../providers/types';

// Re-export multimodal types from providers/types (single source of truth)
export type { ImageContent, ImageMimeType, TextContent, MessageContentPart };

// ── Model slots ───────────────────────────────────────────────────────────────

/** Available model slot types */
export type ModelSlot = 'fast' | 'reasoning' | 'vision' | 'local';

export const MODEL_SLOTS: readonly ModelSlot[] = ['fast', 'reasoning', 'vision', 'local'] as const;

/** Configuration for a single model slot */
export interface ModelSlotConfig {
  /** Provider ID (e.g. 'openai', 'anthropic', 'google', 'ollama') */
  providerId: string;

  /** Model name (e.g. 'gpt-4o-mini', 'claude-sonnet-4-20250514', 'gemini-2.0-flash') */
  modelId: string;

  /** Override API key for this slot (optional — falls back to provider default) */
  apiKey?: string;

  /** Override base URL for this slot (optional — falls back to provider default) */
  baseUrl?: string;

  /** Whether this slot is enabled (default: true) */
  enabled?: boolean;
}

// ── Request classification ────────────────────────────────────────────────────

/** Complexity levels for routing decisions */
export type RequestComplexity = 'simple' | 'moderate' | 'complex';

/** Privacy classification */
export type PrivacyLevel = 'standard' | 'sensitive';

/** Classification of a request for routing purposes */
export interface ModelRoutingRequest {
  /** Estimated complexity of the request */
  complexity: RequestComplexity;

  /** Whether the request involves images or needs vision capabilities */
  requiresVision: boolean;

  /** Whether the request needs deep reasoning (failure analysis, risk assessment) */
  requiresReasoning: boolean;

  /** Privacy sensitivity — 'sensitive' prefers local models */
  privacyLevel: PrivacyLevel;

  /** Whether the user message contains image references or attachments */
  hasImages: boolean;
}

// ── Resolved model ────────────────────────────────────────────────────────────

/** The result of routing — which provider and model to use */
export interface ResolvedModel {
  /** Provider ID */
  providerId: string;

  /** Model name to use */
  modelId: string;

  /** Which slot was selected */
  slot: ModelSlot | 'default';

  /** Override API key (if slot-specific) */
  apiKey?: string;

  /** Override base URL (if slot-specific) */
  baseUrl?: string;
}

// ── Model router interface ────────────────────────────────────────────────────

/**
 * Routes requests to the most appropriate model based on task characteristics.
 *
 * The router checks configured slots in preference order based on the
 * classification, falling back through alternatives until it finds
 * a configured and enabled slot.
 */
export interface ModelRouter {
  /**
   * Select the best model for a given request classification.
   * Returns undefined if no model is available.
   */
  selectModel(request: ModelRoutingRequest): ResolvedModel | undefined;

  /** List all configured and enabled slots */
  getAvailableSlots(): ModelSlot[];

  /** Get configuration for a specific slot */
  getSlotConfig(slot: ModelSlot): ModelSlotConfig | undefined;
}

// ── Vision content types ──────────────────────────────────────────────────────

/**
 * Multimodal model message supporting structured text and image parts.
 * Directly assignable to ModelMessage.
 */
export type MultimodalMessage = ModelMessage & {
  /** Structured multimodal content parts (text + images) */
  parts?: MessageContentPart[];
};

// ── Router configuration ──────────────────────────────────────────────────────

/** Full router configuration — all model slots */
export interface ModelRouterConfig {
  /** Configured model slots */
  slots: Partial<Record<ModelSlot, ModelSlotConfig>>;

  /** Default provider ID fallback (from COPILOT_PROVIDER) */
  defaultProviderId?: string;

  /** Default model ID fallback (from COPILOT_MODEL) */
  defaultModelId?: string;
}
