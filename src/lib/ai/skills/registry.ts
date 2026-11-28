/**
 * BEMMS AI — Skill Registry
 *
 * Central registry for biomedical engineering skills.
 * Skills self-register on import, and the orchestrator uses the registry
 * to match user intent and load the appropriate skill context.
 */

import type { SkillDefinition, SkillMatch } from './types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:skills');

const registry = new Map<string, SkillDefinition>();

// ── Registration ──────────────────────────────────────────────────────────────

/**
 * Register a skill in the global registry.
 */
export function registerSkill(skill: SkillDefinition): void {
  if (registry.has(skill.id)) {
    log.warn(`Skill "${skill.id}" is already registered — overwriting`);
  }
  registry.set(skill.id, skill);
  log.debug(`Skill registered: ${skill.id}`, {
    triggers: skill.triggerKeywords.length,
    tools: skill.requiredTools.length,
  });
}

// ── Lookup ────────────────────────────────────────────────────────────────────

/**
 * Get a skill by ID.
 */
export function getSkill(id: string): SkillDefinition | undefined {
  return registry.get(id);
}

/**
 * Get all registered skills.
 */
export function getAllSkills(): SkillDefinition[] {
  return Array.from(registry.values());
}

// ── Intent matching ───────────────────────────────────────────────────────────

/**
 * Match user message and page context against registered skills.
 * Returns skills ranked by relevance score.
 *
 * Scoring:
 * - Each matched keyword = +1 point
 * - Context type match = +2 points
 * - Results sorted descending by score
 */
export function matchSkills(
  userMessage: string,
  contextType?: 'device' | 'ticket' | 'maintenance_task' | 'department' | 'general',
): SkillMatch[] {
  const messageLower = userMessage.toLowerCase();
  const matches: SkillMatch[] = [];

  for (const skill of registry.values()) {
    const matchedKeywords: string[] = [];

    // Check trigger keywords
    for (const keyword of skill.triggerKeywords) {
      if (messageLower.includes(keyword.toLowerCase())) {
        matchedKeywords.push(keyword);
      }
    }

    // Check context relevance
    const contextRelevant = contextType
      ? skill.relevantContextTypes.includes(contextType)
      : false;

    // Calculate score
    const score = matchedKeywords.length + (contextRelevant ? 2 : 0);

    // Only include if there's at least one keyword match or context is relevant
    if (score > 0) {
      matches.push({
        skill,
        matchedKeywords,
        contextRelevant,
        score,
      });
    }
  }

  // Sort by score descending
  matches.sort((a, b) => b.score - a.score);

  return matches;
}

/**
 * Get the best matching skill for a user message, or undefined if no match.
 * Requires a minimum score threshold to avoid false positives.
 */
export function getBestSkill(
  userMessage: string,
  contextType?: 'device' | 'ticket' | 'maintenance_task' | 'department' | 'general',
  minScore = 1,
): SkillDefinition | undefined {
  const matches = matchSkills(userMessage, contextType);
  if (matches.length > 0 && matches[0].score >= minScore) {
    return matches[0].skill;
  }
  return undefined;
}
