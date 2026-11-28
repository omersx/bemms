/**
 * BEMMS AI — Model Provider Registry
 *
 * Manages available model providers. The orchestrator selects a provider
 * via the ModelRouter (Phase 9) or falls back to the default provider.
 *
 * Supported providers:
 * - 'openai'      — OpenAI API (GPT-4o, GPT-4, etc.)
 * - 'anthropic'   — Anthropic API (Claude)
 * - 'google'      — Google Generative AI (Gemini)
 * - 'openrouter'  — OpenRouter (any model via OpenAI-compatible API)
 * - 'ollama'      — Ollama local models (OpenAI-compatible API)
 * - 'custom'      — Any OpenAI-compatible API with custom base URL
 *
 * Configuration (all via server-only env vars — NEVER NEXT_PUBLIC_):
 * - COPILOT_PROVIDER  — Default provider ID
 * - COPILOT_API_KEY   — API key for the default provider
 * - COPILOT_MODEL     — Default model name
 * - COPILOT_BASE_URL  — (Optional) Override base URL
 *
 * Per-slot overrides (Phase 9 — Model Routing):
 * - COPILOT_FAST_PROVIDER / COPILOT_FAST_MODEL
 * - COPILOT_REASONING_PROVIDER / COPILOT_REASONING_MODEL
 * - COPILOT_VISION_PROVIDER / COPILOT_VISION_MODEL
 * - COPILOT_LOCAL_PROVIDER / COPILOT_LOCAL_MODEL
 */

import type { ModelProvider, ProviderFactoryOptions } from './types';
import type { ResolvedModel } from '../routing/types';
import { createOpenAICompatibleProvider } from './openai-compat';
import { createAnthropicProvider } from './anthropic';
import { createGoogleProvider } from './google';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:providers');

const providers = new Map<string, ModelProvider>();
const routedProviders = new Map<string, ModelProvider>();
let initialized = false;

export interface RuntimeDefaultProviderConfig {
  providerId?: string;
  model?: string;
  baseUrl?: string;
  apiKey?: string;
}

let runtimeDefaultConfig: RuntimeDefaultProviderConfig | null = null;

/**
 * Apply or clear a runtime default provider configuration (typically loaded from DB).
 * Resets cached provider instances so changes take effect immediately.
 */
export function setRuntimeDefaultProviderConfig(config: RuntimeDefaultProviderConfig | null): void {
  runtimeDefaultConfig = config;
  providers.clear();
  routedProviders.clear();
  initialized = false;
}

/**
 * Instantiate an uncached provider instance for isolated connectivity testing.
 */
export function instantiateProviderForTest(
  providerId: string,
  options?: ProviderFactoryOptions,
): ModelProvider | undefined {
  return instantiateProvider(providerId, options);
}

/**
 * Register a model provider.
 * Use this to add custom providers at runtime.
 */
export function registerProvider(provider: ModelProvider): void {
  if (providers.has(provider.id)) {
    log.warn(`Provider "${provider.id}" is already registered — overwriting`);
  }
  providers.set(provider.id, provider);
  log.info(`Model provider registered: ${provider.name} (${provider.id})`);
}

/**
 * Get a provider by ID.
 */
export function getProvider(id: string): ModelProvider | undefined {
  ensureInitialized();
  return providers.get(id);
}

/**
 * Get the configured default provider, or undefined if none is configured.
 */
export function getDefaultProvider(): ModelProvider | undefined {
  ensureInitialized();
  const defaultId = runtimeDefaultConfig?.providerId || process.env.COPILOT_PROVIDER;
  if (defaultId) {
    return providers.get(defaultId);
  }
  // Return the first registered provider as fallback
  const first = providers.values().next();
  return first.done ? undefined : first.value;
}

/**
 * Resolve a provider for a routed model selection.
 *
 * Uses the ModelRouter's ResolvedModel to find or lazily initialize the
 * right provider. When a slot specifies a custom apiKey or baseUrl, a
 * dedicated cached provider instance is created so it never overwrites
 * the default provider configuration.
 *
 * Returns the provider, the model ID to pass to generate/stream, and slot.
 */
export function resolveProviderForRoute(
  resolved: ResolvedModel,
): { provider: ModelProvider; modelId: string; slot: ResolvedModel['slot'] } | undefined {
  ensureInitialized();

  const hasCustomConfig = Boolean(resolved.apiKey || resolved.baseUrl);

  // If custom slot credentials or baseUrl are specified, use a dedicated routed instance
  if (hasCustomConfig) {
    const cacheKey = `${resolved.providerId}|${resolved.baseUrl ?? ''}|${resolved.apiKey ?? ''}`;
    let slotProvider = routedProviders.get(cacheKey);
    if (!slotProvider) {
      slotProvider = instantiateProvider(resolved.providerId, {
        apiKey: resolved.apiKey,
        baseURL: resolved.baseUrl,
        defaultModel: resolved.modelId || undefined,
      });
      if (slotProvider) {
        routedProviders.set(cacheKey, slotProvider);
        log.info('Routed slot provider initialized', {
          providerId: resolved.providerId,
          slot: resolved.slot,
          hasCustomBaseUrl: Boolean(resolved.baseUrl),
        });
      }
    }

    if (!slotProvider) {
      log.warn('Could not resolve custom provider for route', {
        providerId: resolved.providerId,
        slot: resolved.slot,
      });
      return undefined;
    }

    return { provider: slotProvider, modelId: resolved.modelId, slot: resolved.slot };
  }

  // Try to get the provider from the default registry first
  let provider = providers.get(resolved.providerId);

  // If not registered yet, try to lazily initialize it
  if (!provider) {
    const matchesRuntimeDefault = runtimeDefaultConfig?.providerId === resolved.providerId;
    provider = lazyInitializeProvider(resolved.providerId, {
      defaultModel: resolved.modelId || undefined,
      ...(matchesRuntimeDefault
        ? {
            apiKey: runtimeDefaultConfig?.apiKey || undefined,
            baseURL: runtimeDefaultConfig?.baseUrl || undefined,
          }
        : {}),
    });
  }

  if (!provider) {
    log.warn('Could not resolve provider for route', {
      providerId: resolved.providerId,
      slot: resolved.slot,
    });
    return undefined;
  }

  return { provider, modelId: resolved.modelId, slot: resolved.slot };
}

/**
 * List all registered providers.
 */
export function listProviders(): Array<{ id: string; name: string }> {
  ensureInitialized();
  return Array.from(providers.values()).map((p) => ({ id: p.id, name: p.name }));
}

/**
 * Reset provider caches (for unit testing).
 * @internal
 */
export function resetProvidersForTesting(): void {
  providers.clear();
  routedProviders.clear();
  runtimeDefaultConfig = null;
  initialized = false;
}

// ── Auto-initialization ───────────────────────────────────────────────────────

/** OpenAI-compatible provider IDs */
const OPENAI_COMPAT_IDS = new Set(['openai', 'openrouter', 'ollama', 'custom']);

/**
 * Lazily initialize the configured provider on first access.
 * Uses dynamic imports to avoid loading unused SDKs.
 */
function ensureInitialized(): void {
  if (initialized) return;
  initialized = true;

  const providerId = runtimeDefaultConfig?.providerId || process.env.COPILOT_PROVIDER;
  if (!providerId) {
    log.info('No COPILOT_PROVIDER configured — copilot will use structured evidence mode');
    return;
  }

  const options: ProviderFactoryOptions | undefined = runtimeDefaultConfig?.providerId
    ? {
        apiKey: runtimeDefaultConfig.apiKey || undefined,
        baseURL: runtimeDefaultConfig.baseUrl || undefined,
        defaultModel: runtimeDefaultConfig.model || undefined,
      }
    : undefined;

  lazyInitializeProvider(providerId, options);
}

/**
 * Instantiate a provider by ID without mutating the default registry.
 */
function instantiateProvider(
  providerId: string,
  options?: ProviderFactoryOptions,
): ModelProvider | undefined {
  try {
    if (OPENAI_COMPAT_IDS.has(providerId)) {
      return createOpenAICompatibleProvider(providerId, options);
    } else if (providerId === 'anthropic') {
      return createAnthropicProvider(options);
    } else if (providerId === 'google') {
      return createGoogleProvider(options);
    } else {
      log.warn(`Unknown provider ID: "${providerId}" — trying as OpenAI-compatible`);
      return createOpenAICompatibleProvider(providerId, options);
    }
  } catch (error: any) {
    log.error(`Failed to initialize provider "${providerId}": ${error.message}`);
    return undefined;
  }
}

/**
 * Lazily initialize and register a provider by ID into the default map.
 */
function lazyInitializeProvider(
  providerId: string,
  options?: ProviderFactoryOptions,
): ModelProvider | undefined {
  if (providers.has(providerId)) {
    return providers.get(providerId);
  }

  const provider = instantiateProvider(providerId, options);
  if (provider) {
    registerProvider(provider);
  }
  return provider;
}
