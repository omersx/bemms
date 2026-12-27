/**
 * BEMMS AI — PostgreSQL Skill Store & Runtime Hydration
 *
 * Bridges built-in skills in code (`src/lib/ai/skills/*`) with PostgreSQL-stored
 * custom skills and built-in enable/override entries (`ai_copilot_skills`).
 */

import { db } from '@/lib/db';
import { aiCopilotSkills } from '@/lib/db/schema';
import { asc, eq, sql } from 'drizzle-orm';
import { getLogger } from '@/lib/logger';
import {
  applyRuntimeSkills,
  getSkill,
  isBuiltinSkill,
  unregisterSkill,
} from './registry';
import type { SkillContextType, SkillDefinition, SkillWorkflowStep } from './types';

const log = getLogger('ai:skills:db-store');

const SKILL_HYDRATION_TTL_MS = 15_000;
let skillTableEnsured = false;
let lastSkillHydratedAt = 0;

export async function ensureSkillTables(): Promise<void> {
  if (skillTableEnsured) return;

  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS "ai_copilot_skills" (
        "id" uuid PRIMARY KEY NOT NULL,
        "skill_id" text NOT NULL UNIQUE,
        "source" text DEFAULT 'custom' NOT NULL,
        "enabled" boolean DEFAULT true NOT NULL,
        "name" text NOT NULL,
        "description" text NOT NULL,
        "trigger_keywords" jsonb DEFAULT '[]'::jsonb NOT NULL,
        "relevant_context_types" jsonb DEFAULT '[]'::jsonb NOT NULL,
        "required_tools" jsonb DEFAULT '[]'::jsonb NOT NULL,
        "system_prompt_addition" text NOT NULL,
        "workflow" jsonb,
        "created_by_user_id" uuid REFERENCES "users"("id"),
        "updated_by_user_id" uuid REFERENCES "users"("id"),
        "created_at" timestamp with time zone DEFAULT now() NOT NULL,
        "updated_at" timestamp with time zone DEFAULT now() NOT NULL
      );
    `);
    skillTableEnsured = true;
  } catch (err: unknown) {
    log.debug('Could not auto-ensure ai_copilot_skills table (may be mocked/test env)', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
  }
}

export function invalidateRuntimeSkills(): void {
  lastSkillHydratedAt = 0;
}

/**
 * Hydrate custom skills & built-in enable/override rows from PostgreSQL.
 */
export async function hydrateRuntimeSkills(forceRefresh = false): Promise<void> {
  if (!forceRefresh && lastSkillHydratedAt > 0 && Date.now() - lastSkillHydratedAt < SKILL_HYDRATION_TTL_MS) {
    return;
  }

  try {
    await ensureSkillTables();

    const rows = await db
      .select()
      .from(aiCopilotSkills)
      .orderBy(asc(aiCopilotSkills.name));

    const mapped: SkillDefinition[] = rows.map((r) => ({
      id: r.skillId,
      name: r.name,
      description: r.description,
      enabled: r.enabled,
      source: isBuiltinSkill(r.skillId) ? 'builtin' : 'custom',
      triggerKeywords: Array.isArray(r.triggerKeywords) ? r.triggerKeywords : [],
      relevantContextTypes: Array.isArray(r.relevantContextTypes) ? r.relevantContextTypes : [],
      requiredTools: Array.isArray(r.requiredTools) ? r.requiredTools : [],
      systemPromptAddition: r.systemPromptAddition,
      workflow: Array.isArray(r.workflow) ? r.workflow : undefined,
    }));

    applyRuntimeSkills(mapped);
    lastSkillHydratedAt = Date.now();
  } catch (err: unknown) {
    log.debug('Skipping DB skills hydration (falling back to built-in code skills)', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
  }
}

export interface UpsertSkillInput {
  skillId: string;
  name: string;
  description: string;
  enabled?: boolean;
  triggerKeywords: string[];
  relevantContextTypes: SkillContextType[];
  requiredTools: string[];
  systemPromptAddition: string;
  workflow?: SkillWorkflowStep[];
  actorUserId: string;
}

/**
 * Persist a new custom skill or update an existing custom/built-in override skill.
 */
export async function upsertSkillInDb(input: UpsertSkillInput): Promise<SkillDefinition> {
  await ensureSkillTables();

  const existing = await db.query.aiCopilotSkills.findFirst({
    where: eq(aiCopilotSkills.skillId, input.skillId),
  });

  const builtin = isBuiltinSkill(input.skillId);
  const source = builtin ? 'builtin_override' : 'custom';
  const now = new Date();

  if (existing) {
    await db
      .update(aiCopilotSkills)
      .set({
        source,
        enabled: input.enabled ?? existing.enabled,
        name: input.name,
        description: input.description,
        triggerKeywords: input.triggerKeywords,
        relevantContextTypes: input.relevantContextTypes,
        requiredTools: input.requiredTools,
        systemPromptAddition: input.systemPromptAddition,
        workflow: input.workflow ?? existing.workflow ?? null,
        updatedByUserId: input.actorUserId,
        updatedAt: now,
      })
      .where(eq(aiCopilotSkills.id, existing.id));
  } else {
    await db.insert(aiCopilotSkills).values({
      id: crypto.randomUUID(),
      skillId: input.skillId,
      source,
      enabled: input.enabled ?? true,
      name: input.name,
      description: input.description,
      triggerKeywords: input.triggerKeywords,
      relevantContextTypes: input.relevantContextTypes,
      requiredTools: input.requiredTools,
      systemPromptAddition: input.systemPromptAddition,
      workflow: input.workflow ?? null,
      createdByUserId: input.actorUserId,
      updatedByUserId: input.actorUserId,
      createdAt: now,
      updatedAt: now,
    });
  }

  invalidateRuntimeSkills();
  await hydrateRuntimeSkills(true);

  return getSkill(input.skillId)!;
}

/**
 * Toggle enabled/disabled state for either a built-in skill or a custom skill.
 */
export async function toggleSkillInDb(
  skillId: string,
  enabled: boolean,
  actorUserId: string,
): Promise<SkillDefinition> {
  await ensureSkillTables();

  const existing = await db.query.aiCopilotSkills.findFirst({
    where: eq(aiCopilotSkills.skillId, skillId),
  });

  if (existing) {
    await db
      .update(aiCopilotSkills)
      .set({
        enabled,
        updatedByUserId: actorUserId,
        updatedAt: new Date(),
      })
      .where(eq(aiCopilotSkills.id, existing.id));
  } else {
    const current = getSkill(skillId);
    if (!current) {
      throw new Error(`Skill "${skillId}" not found`);
    }
    await db.insert(aiCopilotSkills).values({
      id: crypto.randomUUID(),
      skillId,
      source: isBuiltinSkill(skillId) ? 'builtin_override' : 'custom',
      enabled,
      name: current.name,
      description: current.description,
      triggerKeywords: current.triggerKeywords,
      relevantContextTypes: current.relevantContextTypes,
      requiredTools: current.requiredTools,
      systemPromptAddition: current.systemPromptAddition,
      workflow: current.workflow ?? null,
      createdByUserId: actorUserId,
      updatedByUserId: actorUserId,
    });
  }

  invalidateRuntimeSkills();
  await hydrateRuntimeSkills(true);

  return getSkill(skillId)!;
}

/**
 * Delete a custom skill from PostgreSQL (refuses to delete built-in code skills;
 * for built-in overrides, resets them back to their code defaults).
 */
export async function deleteSkillFromDb(skillId: string): Promise<{ deleted: boolean; resetToDefault?: boolean }> {
  await ensureSkillTables();

  const builtin = isBuiltinSkill(skillId);
  const existing = await db.query.aiCopilotSkills.findFirst({
    where: eq(aiCopilotSkills.skillId, skillId),
  });

  if (!existing && builtin) {
    return { deleted: false };
  }

  if (!existing) {
    return { deleted: false };
  }

  await db.delete(aiCopilotSkills).where(eq(aiCopilotSkills.id, existing.id));
  unregisterSkill(skillId);
  invalidateRuntimeSkills();
  await hydrateRuntimeSkills(true);

  return { deleted: true, resetToDefault: builtin };
}
