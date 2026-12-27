/**
 * BEMMS AI — Skill Registry
 *
 * Central registry for biomedical engineering skills (built-in workflows + DB-persisted
 * custom skills and enable/override toggles).
 */

import type { SkillContextType, SkillDefinition, SkillMatch } from './types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:skills');

const registry = new Map<string, SkillDefinition>();
const builtinDefaults = new Map<string, SkillDefinition>();

// ── Registration ──────────────────────────────────────────────────────────────

/**
 * Register a skill in the global registry.
 */
export function registerSkill(skill: SkillDefinition): void {
  const normalized: SkillDefinition = {
    ...skill,
    enabled: skill.enabled ?? true,
    source: skill.source ?? 'builtin',
  };

  if (normalized.source === 'builtin') {
    builtinDefaults.set(normalized.id, normalized);
  }

  if (registry.has(normalized.id)) {
    log.warn(`Skill "${normalized.id}" is already registered — overwriting`);
  }

  registry.set(normalized.id, normalized);
  log.debug(`Skill registered: ${normalized.id}`, {
    triggers: normalized.triggerKeywords.length,
    tools: normalized.requiredTools.length,
    source: normalized.source,
    enabled: normalized.enabled,
  });
}

/**
 * Unregister a custom skill (or reset a built-in override back to its code default).
 */
export function unregisterSkill(id: string): boolean {
  const builtin = builtinDefaults.get(id);
  if (builtin) {
    registry.set(id, { ...builtin });
    return true;
  }
  return registry.delete(id);
}

/**
 * Reconcile in-memory registry with PostgreSQL-persisted custom skills & overrides.
 */
export function applyRuntimeSkills(rows: SkillDefinition[]): void {
  // Restore clean built-in defaults first
  for (const [id, skill] of builtinDefaults.entries()) {
    registry.set(id, { ...skill, enabled: true, source: 'builtin' });
  }

  // Remove previously hydrated custom skills so deletions reflect cleanly
  for (const [id, skill] of Array.from(registry.entries())) {
    if (skill.source === 'custom') {
      registry.delete(id);
    }
  }

  // Apply DB records
  for (const row of rows) {
    const isBuiltin = builtinDefaults.has(row.id);
    registry.set(row.id, {
      ...row,
      source: isBuiltin ? 'builtin' : 'custom',
      enabled: row.enabled ?? true,
    });
  }
}

export function isBuiltinSkill(id: string): boolean {
  return builtinDefaults.has(id);
}

// ── Lookup ────────────────────────────────────────────────────────────────────

export function getSkill(id: string): SkillDefinition | undefined {
  return registry.get(id);
}

export function getAllSkills(): SkillDefinition[] {
  return Array.from(registry.values());
}

export function getEnabledSkills(): SkillDefinition[] {
  return Array.from(registry.values()).filter((s) => s.enabled !== false);
}

// ── Intent matching ───────────────────────────────────────────────────────────

/**
 * Match user message and page context against enabled registered skills.
 */
export function matchSkills(
  userMessage: string,
  contextType?: SkillContextType,
): SkillMatch[] {
  const messageLower = userMessage.toLowerCase();
  const matches: SkillMatch[] = [];

  for (const skill of registry.values()) {
    if (skill.enabled === false) continue;

    const matchedKeywords: string[] = [];

    for (const keyword of skill.triggerKeywords) {
      if (keyword && messageLower.includes(keyword.toLowerCase())) {
        matchedKeywords.push(keyword);
      }
    }

    const contextRelevant = contextType
      ? skill.relevantContextTypes.includes(contextType)
      : false;

    const score = matchedKeywords.length + (contextRelevant ? 2 : 0);

    if (score > 0) {
      matches.push({
        skill,
        matchedKeywords,
        contextRelevant,
        score,
      });
    }
  }

  matches.sort((a, b) => b.score - a.score);

  return matches;
}

/**
 * Get the best matching enabled skill for a user message, or undefined if no match.
 */
export function getBestSkill(
  userMessage: string,
  contextType?: SkillContextType,
  minScore = 1,
): SkillDefinition | undefined {
  const matches = matchSkills(userMessage, contextType);
  if (matches.length > 0 && matches[0].score >= minScore) {
    return matches[0].skill;
  }
  return undefined;
}
