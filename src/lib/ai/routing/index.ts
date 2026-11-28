/**
 * BEMMS AI — Model Routing
 *
 * Public exports for the model routing subsystem.
 *
 * Usage:
 *   import { classifyRequest, getModelRouter } from '@/lib/ai/routing';
 *
 *   const classification = classifyRequest(message, context, skillId);
 *   const resolved = getModelRouter().selectModel(classification);
 */

// Types
export type {
  ModelSlot,
  ModelSlotConfig,
  ModelRoutingRequest,
  RequestComplexity,
  PrivacyLevel,
  ResolvedModel,
  ModelRouter,
  ModelRouterConfig,
  ImageMimeType,
  ImageContent,
  TextContent,
  MessageContentPart,
  MultimodalMessage,
} from './types';
export { MODEL_SLOTS } from './types';

// Classifier
export {
  classifyRequest,
  classifyComplexity,
  detectVisionNeed,
  detectReasoningNeed,
  classifyPrivacy,
  detectImageReferences,
} from './classifier';

// Router
export {
  getPreferredSlots,
  loadSlotConfigFromEnv,
  loadRouterConfigFromEnv,
  createModelRouter,
  getModelRouter,
  resetModelRouter,
} from './router';

// Resolution helper
export {
  resolveProviderForMessage,
  type RoutedProviderResolution,
  type ResolveProviderInput,
} from './resolve';
