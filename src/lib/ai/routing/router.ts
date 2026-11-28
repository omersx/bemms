/**
 * BEMMS AI — Model Router
 *
 * Routes requests to the most appropriate model based on task characteristics.
 *
 * Routing logic:
 *   1. Classify the request → ModelRoutingRequest
 *   2. Determine preferred slot(s) based on classification
 *   3. Check slot availability in preference order
 *   4. Fall back to default provider if no slot configured
 *
 * Configuration sources (priority order):
 *   1. Per-slot env vars: COPILOT_FAST_PROVIDER, COPILOT_FAST_MODEL, etc.
 *   2. Default env vars: COPILOT_PROVIDER, COPILOT_MODEL
 *
 * Example env configuration:
 *   COPILOT_PROVIDER=openai          (default)
 *   COPILOT_MODEL=gpt-4o             (default model)
 *   COPILOT_FAST_PROVIDER=openai
 *   COPILOT_FAST_MODEL=gpt-4o-mini
 *   COPILOT_REASONING_PROVIDER=anthropic
 *   COPILOT_REASONING_MODEL=claude-sonnet-4-20250514
 *   COPILOT_VISION_PROVIDER=google
 *   COPILOT_VISION_MODEL=gemini-2.0-flash
 *   COPILOT_LOCAL_PROVIDER=ollama
 *   COPILOT_LOCAL_MODEL=llama3.2
 */

import type {
  ModelRouter,
  ModelRoutingRequest,
  ModelSlot,
  ModelSlotConfig,
  ModelRouterConfig,
  ResolvedModel,
} from './types';
import { MODEL_SLOTS } from './types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:routing:router');

// ── Slot preference ordering ──────────────────────────────────────────────────

/**
 * For a given classification, return the preferred slot order.
 * First slot is preferred; subsequent slots are fallbacks.
 */
export function getPreferredSlots(request: ModelRoutingRequest): ModelSlot[] {
  // Privacy-sensitive → local first, then reasoning for quality
  if (request.privacyLevel === 'sensitive') {
    return ['local', 'reasoning', 'fast'];
  }

  // Vision request → vision first, then reasoning (many reasoning models have vision)
  if (request.requiresVision || request.hasImages) {
    return ['vision', 'reasoning', 'fast'];
  }

  // Complex reasoning → reasoning first
  if (request.requiresReasoning || request.complexity === 'complex') {
    return ['reasoning', 'fast'];
  }

  // Moderate → fast by default (escalate to reasoning on complex tasks)
  if (request.complexity === 'moderate') {
    return ['fast', 'reasoning'];
  }

  // Simple → fast is best
  return ['fast', 'reasoning'];
}

// ── Environment-based configuration ──────────────────────────────────────────

/** Env var prefix mapping for each slot */
const SLOT_ENV_PREFIX: Record<ModelSlot, string> = {
  fast: 'COPILOT_FAST',
  reasoning: 'COPILOT_REASONING',
  vision: 'COPILOT_VISION',
  local: 'COPILOT_LOCAL',
};

/**
 * Read model slot configuration from environment variables.
 *
 * For each slot (e.g., 'fast'), checks:
 *   COPILOT_FAST_PROVIDER — provider ID
 *   COPILOT_FAST_MODEL    — model name
 *   COPILOT_FAST_API_KEY  — optional override key
 *   COPILOT_FAST_BASE_URL — optional override URL
 */
export function loadSlotConfigFromEnv(slot: ModelSlot): ModelSlotConfig | undefined {
  const prefix = SLOT_ENV_PREFIX[slot];
  const providerId = process.env[`${prefix}_PROVIDER`];
  const modelId = process.env[`${prefix}_MODEL`];

  if (!providerId || !modelId) return undefined;

  return {
    providerId,
    modelId,
    apiKey: process.env[`${prefix}_API_KEY`],
    baseUrl: process.env[`${prefix}_BASE_URL`],
    enabled: true,
  };
}

/**
 * Load the full router configuration from environment variables.
 */
export function loadRouterConfigFromEnv(): ModelRouterConfig {
  const slots: Partial<Record<ModelSlot, ModelSlotConfig>> = {};

  for (const slot of MODEL_SLOTS) {
    const config = loadSlotConfigFromEnv(slot);
    if (config) {
      slots[slot] = config;
    }
  }

  return {
    slots,
    defaultProviderId: process.env.COPILOT_PROVIDER,
    defaultModelId: process.env.COPILOT_MODEL,
  };
}

// ── Default Model Router ──────────────────────────────────────────────────────

/**
 * Creates a ModelRouter from a configuration.
 *
 * The router checks configured slots in preference order based on the
 * request classification. If no slot is configured for the preferred type,
 * it falls back through alternatives and ultimately to the default provider.
 */
export function createModelRouter(config: ModelRouterConfig): ModelRouter {
  const router: ModelRouter = {
    selectModel(request: ModelRoutingRequest): ResolvedModel | undefined {
      const preferredSlots = getPreferredSlots(request);

      // Try each preferred slot in order
      for (const slot of preferredSlots) {
        const slotConfig = config.slots[slot];
        if (slotConfig && slotConfig.enabled !== false) {
          log.debug('Model slot selected', { slot, providerId: slotConfig.providerId, modelId: slotConfig.modelId });
          return {
            providerId: slotConfig.providerId,
            modelId: slotConfig.modelId,
            slot,
            apiKey: slotConfig.apiKey,
            baseUrl: slotConfig.baseUrl,
          };
        }
      }

      // Fall back to default provider
      if (config.defaultProviderId) {
        log.debug('No slot configured — using default provider', {
          providerId: config.defaultProviderId,
          modelId: config.defaultModelId,
        });
        return {
          providerId: config.defaultProviderId,
          modelId: config.defaultModelId ?? '',
          slot: 'default',
        };
      }

      log.debug('No model available — no slots or default configured');
      return undefined;
    },

    getAvailableSlots(): ModelSlot[] {
      return MODEL_SLOTS.filter((slot) => {
        const slotConfig = config.slots[slot];
        return slotConfig && slotConfig.enabled !== false;
      });
    },

    getSlotConfig(slot: ModelSlot): ModelSlotConfig | undefined {
      return config.slots[slot];
    },
  };

  // Log configuration on creation
  const availableSlots = router.getAvailableSlots();
  if (availableSlots.length > 0) {
    log.info('Model router initialized', {
      slots: availableSlots,
      defaultProvider: config.defaultProviderId,
    });
  } else {
    log.info('Model router initialized with default provider only', {
      defaultProvider: config.defaultProviderId,
      defaultModel: config.defaultModelId,
    });
  }

  return router;
}

// ── Singleton ─────────────────────────────────────────────────────────────────

let _defaultRouter: ModelRouter | undefined;
let _runtimeRouterOverride: Partial<ModelRouterConfig> | null = null;

/**
 * Apply or clear runtime model router overrides (loaded from DB settings).
 * Invalidates the cached router singleton so changes take effect immediately.
 */
export function setRuntimeRouterConfig(override: Partial<ModelRouterConfig> | null): void {
  _runtimeRouterOverride = override;
  _defaultRouter = undefined;
}

/**
 * Get the default model router (lazily initialized from env vars + DB overrides).
 */
export function getModelRouter(): ModelRouter {
  if (!_defaultRouter) {
    const envConfig = loadRouterConfigFromEnv();
    if (_runtimeRouterOverride) {
      const mergedSlots: Partial<Record<ModelSlot, ModelSlotConfig>> = { ...envConfig.slots };
      if (_runtimeRouterOverride.slots) {
        for (const slot of MODEL_SLOTS) {
          const overrideSlot = _runtimeRouterOverride.slots[slot];
          if (overrideSlot !== undefined) {
            mergedSlots[slot] = overrideSlot;
          }
        }
      }
      _defaultRouter = createModelRouter({
        slots: mergedSlots,
        defaultProviderId: _runtimeRouterOverride.defaultProviderId || envConfig.defaultProviderId,
        defaultModelId: _runtimeRouterOverride.defaultModelId || envConfig.defaultModelId,
      });
    } else {
      _defaultRouter = createModelRouter(envConfig);
    }
  }
  return _defaultRouter;
}

/**
 * Reset the default router (for testing).
 * @internal
 */
export function resetModelRouter(): void {
  _runtimeRouterOverride = null;
  _defaultRouter = undefined;
}
