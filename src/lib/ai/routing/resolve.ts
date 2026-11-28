/**
 * BEMMS AI — Routed Provider Resolution Helper
 *
 * Bridges request classification, ModelRouter, and the provider registry
 * so callers (Orchestrator, Agent Executor) share one consistent routing path
 * with graceful fallback to getDefaultProvider().
 */

import type { ModelProvider } from '../providers/types';
import { getDefaultProvider, resolveProviderForRoute } from '../providers/registry';
import type { CopilotPageContext } from '../orchestrator/types';
import { classifyRequest } from './classifier';
import { getModelRouter } from './router';
import type { ModelSlot } from './types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:routing:resolve');

export interface RoutedProviderResolution {
  provider: ModelProvider;
  modelId?: string;
  slot: ModelSlot | 'default';
}

export interface ResolveProviderInput {
  message: string;
  context?: CopilotPageContext;
  skillId?: string;
  hasImageAttachments?: boolean;
  /** Optional explicit model ID override (e.g., AgentDefinition.model) */
  modelOverride?: string;
}

/**
 * Resolve the best ModelProvider and model ID for a message, falling back to
 * getDefaultProvider() if routing is unconfigured or resolution fails.
 */
export function resolveProviderForMessage(
  input: ResolveProviderInput,
): RoutedProviderResolution | undefined {
  try {
    const router = getModelRouter();
    const classification = classifyRequest(
      input.message,
      input.context,
      input.skillId,
      input.hasImageAttachments ?? false,
    );
    const resolved = router.selectModel(classification);

    if (resolved) {
      const routed = resolveProviderForRoute(resolved);
      if (routed) {
        const effectiveModelId = input.modelOverride || routed.modelId || undefined;
        log.debug('Model routed', {
          slot: routed.slot,
          providerId: resolved.providerId,
          modelId: effectiveModelId,
          complexity: classification.complexity,
        });
        return {
          provider: routed.provider,
          modelId: effectiveModelId,
          slot: routed.slot,
        };
      }
    }
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    log.warn('Model routing failed — falling back to default', { error: errorMessage });
  }

  const provider = getDefaultProvider();
  if (!provider) return undefined;

  return {
    provider,
    modelId: input.modelOverride || undefined,
    slot: 'default',
  };
}
