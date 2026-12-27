import {
  pgTable,
  uuid,
  text,
  boolean,
  jsonb,
  timestamp,
} from 'drizzle-orm/pg-core';
import { users } from './users';
import type { SkillWorkflowStep } from '../../ai/skills/types';

/**
 * Persisted AI Agent Skills and built-in skill enable/override states.
 * Custom skills are declarative prompt + tool + keyword packages created via
 * /admin/copilot (manual / SKILL.md upload) or approved from AI `skill.propose_create`.
 */
export const aiCopilotSkills = pgTable('ai_copilot_skills', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  skillId: text('skill_id').notNull().unique(),
  source: text('source').notNull().default('custom'), // 'custom' | 'builtin_override'
  enabled: boolean('enabled').notNull().default(true),
  name: text('name').notNull(),
  description: text('description').notNull(),
  triggerKeywords: jsonb('trigger_keywords').$type<string[]>().notNull().default([]),
  relevantContextTypes: jsonb('relevant_context_types')
    .$type<Array<'device' | 'ticket' | 'maintenance_task' | 'department' | 'general'>>()
    .notNull()
    .default([]),
  requiredTools: jsonb('required_tools').$type<string[]>().notNull().default([]),
  systemPromptAddition: text('system_prompt_addition').notNull(),
  workflow: jsonb('workflow').$type<SkillWorkflowStep[]>(),
  createdByUserId: uuid('created_by_user_id').references(() => users.id),
  updatedByUserId: uuid('updated_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
