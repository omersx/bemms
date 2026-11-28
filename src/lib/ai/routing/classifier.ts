/**
 * BEMMS AI — Request Classifier
 *
 * Classifies incoming copilot requests to determine the best model slot.
 * Uses heuristic-based classification — no ML model needed.
 *
 * Classification dimensions:
 *   complexity      — simple / moderate / complex
 *   requiresVision  — image content detected
 *   requiresReasoning — deep analysis (failure, risk, comparison)
 *   privacyLevel    — standard / sensitive (patient data, PHI)
 *   hasImages       — explicit image references or base64 content
 */

import type { ModelRoutingRequest, RequestComplexity, PrivacyLevel } from './types';
import type { CopilotPageContext } from '../orchestrator/types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:routing:classifier');

// ── Keyword sets for heuristic classification ─────────────────────────────────

/** Keywords that indicate complex reasoning tasks */
const REASONING_KEYWORDS = [
  'analyze', 'analysis', 'compare', 'comparison', 'evaluate', 'assessment',
  'investigate', 'root cause', 'failure pattern', 'risk', 'trend',
  'correlat', 'predict', 'forecast', 'recommend', 'prioritize',
  'explain why', 'troubleshoot', 'diagnose', 'differential',
  'cost-benefit', 'lifecycle', 'depreciation', 'compliance',
  'comprehensive', 'detailed report', 'in-depth',
] as const;

/** Keywords that indicate simple/quick questions */
const SIMPLE_KEYWORDS = [
  'what is', 'where is', 'when is', 'who is', 'how many', 'how much',
  'list', 'show', 'find', 'get', 'look up', 'search', 'check',
  'status', 'schedule', 'next', 'last', 'count', 'total',
  'name', 'location', 'department', 'serial number',
  'yes', 'no', 'ok', 'thanks', 'hello', 'hi',
] as const;

/** Keywords that suggest privacy-sensitive content */
const SENSITIVE_KEYWORDS = [
  'patient', 'phi', 'hipaa', 'confidential', 'private',
  'personal', 'ssn', 'social security', 'medical record',
  'health record', 'diagnosis', 'treatment',
] as const;

/** Keywords or patterns that indicate image/vision content */
const VISION_KEYWORDS = [
  'photo', 'photograph', 'picture', 'image', 'screenshot',
  'inspect', 'visual', 'look at', 'can you see', 'attached',
  'camera', 'scan', 'qr code', 'barcode', 'label',
  'damage', 'crack', 'corrosion', 'wear', 'display reading',
] as const;

/** Skill IDs that typically require reasoning */
const REASONING_SKILL_IDS = new Set([
  'failure-analysis',
  'equipment-analysis',
  'biomedical-reporting',
]);

/** Skill IDs that are typically simple lookups */
const SIMPLE_SKILL_IDS = new Set([
  'app-help',
]);

// ── Classifier ────────────────────────────────────────────────────────────────

/**
 * Classify a copilot request for model routing.
 *
 * @param message  - The user's raw message text
 * @param context  - Page context from the UI (optional)
 * @param skillId  - Matched skill ID (optional — from getBestSkill)
 * @param hasImageAttachments - Whether the request includes image attachments
 */
export function classifyRequest(
  message: string,
  context?: CopilotPageContext,
  skillId?: string,
  hasImageAttachments = false,
): ModelRoutingRequest {
  const lowerMessage = message.toLowerCase();

  const complexity = classifyComplexity(lowerMessage, context, skillId);
  const requiresVision = detectVisionNeed(lowerMessage, hasImageAttachments);
  const requiresReasoning = detectReasoningNeed(lowerMessage, skillId);
  const privacyLevel = classifyPrivacy(lowerMessage);
  const hasImages = hasImageAttachments || detectImageReferences(lowerMessage);

  const result: ModelRoutingRequest = {
    complexity,
    requiresVision,
    requiresReasoning,
    privacyLevel,
    hasImages,
  };

  log.debug('Request classified', {
    complexity: result.complexity,
    requiresVision: result.requiresVision,
    requiresReasoning: result.requiresReasoning,
    privacyLevel: result.privacyLevel,
    hasImages: result.hasImages,
    skillId,
    contextType: context?.type,
  });

  return result;
}

// ── Internal classifiers ──────────────────────────────────────────────────────

/**
 * Classify request complexity.
 *
 * Uses keyword matching, message length, and skill context.
 * Short messages with simple keywords → simple
 * Medium messages or moderate context → moderate
 * Long messages with reasoning keywords → complex
 */
export function classifyComplexity(
  lowerMessage: string,
  context?: CopilotPageContext,
  skillId?: string,
): RequestComplexity {
  // Skill-based override
  if (skillId && REASONING_SKILL_IDS.has(skillId)) return 'complex';
  if (skillId && SIMPLE_SKILL_IDS.has(skillId)) return 'simple';

  // Count reasoning keyword matches
  const reasoningMatches = REASONING_KEYWORDS.filter((kw) =>
    lowerMessage.includes(kw),
  ).length;

  const simpleMatches = SIMPLE_KEYWORDS.filter((kw) =>
    lowerMessage.includes(kw),
  ).length;

  // If many reasoning keywords → complex
  if (reasoningMatches >= 2) return 'complex';

  // Short greetings / simple lookups
  if (lowerMessage.length < 30 && simpleMatches > 0) return 'simple';

  // Very short messages are typically simple
  if (lowerMessage.length < 15) return 'simple';

  // Longer messages with reasoning terms → complex
  if (lowerMessage.length > 150 && reasoningMatches >= 1) return 'complex';

  // Context-aware: device/maintenance pages often need moderate analysis
  if (context?.type === 'device' || context?.type === 'maintenance_task') {
    if (reasoningMatches >= 1) return 'complex';
    return 'moderate';
  }

  // Default: moderate for medium-length questions, simple for short
  return lowerMessage.length > 60 ? 'moderate' : 'simple';
}

/**
 * Detect whether the request needs vision capabilities.
 */
export function detectVisionNeed(
  lowerMessage: string,
  hasImageAttachments: boolean,
): boolean {
  if (hasImageAttachments) return true;
  return VISION_KEYWORDS.some((kw) => lowerMessage.includes(kw));
}

/**
 * Detect whether the request needs deep reasoning.
 */
export function detectReasoningNeed(
  lowerMessage: string,
  skillId?: string,
): boolean {
  if (skillId && REASONING_SKILL_IDS.has(skillId)) return true;

  const reasoningMatches = REASONING_KEYWORDS.filter((kw) =>
    lowerMessage.includes(kw),
  ).length;

  return reasoningMatches >= 2;
}

/**
 * Classify privacy sensitivity of the request.
 */
export function classifyPrivacy(lowerMessage: string): PrivacyLevel {
  return SENSITIVE_KEYWORDS.some((kw) => lowerMessage.includes(kw))
    ? 'sensitive'
    : 'standard';
}

/**
 * Check if the message references images (base64 data, file extensions, URLs).
 */
export function detectImageReferences(lowerMessage: string): boolean {
  // Check for base64 image data
  if (lowerMessage.includes('data:image/')) return true;

  // Check for common image file extensions
  if (/\.(jpg|jpeg|png|gif|webp|bmp|tiff)\b/.test(lowerMessage)) return true;

  return false;
}
