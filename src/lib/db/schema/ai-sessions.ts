import { pgTable, uuid, text, timestamp, integer, boolean, jsonb, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import {
  agentSessionStatusEnum,
  agentSessionContextTypeEnum,
  agentMessageRoleEnum,
  agentAuditEventTypeEnum,
  agentApprovalStatusEnum,
  agentMemoryTypeEnum,
  agentMemoryCategoryEnum,
  agentScheduleTypeEnum,
  agentScheduleRunStatusEnum,
} from './enums';
import { organizations } from './organizations';
import { users } from './users';

// ── Agent Sessions ────────────────────────────────────────────────────────────

export const agentSessions = pgTable('agent_sessions', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  title: text('title'),
  contextType: agentSessionContextTypeEnum('context_type').default('general').notNull(),
  contextId: uuid('context_id'),
  status: agentSessionStatusEnum('status').default('active').notNull(),
  metadata: jsonb('metadata'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  userIdx: index('idx_agent_sessions_user').on(t.userId, t.status),
  orgIdx: index('idx_agent_sessions_org').on(t.organizationId, t.createdAt),
  contextIdx: index('idx_agent_sessions_context').on(t.contextType, t.contextId),
}));

export const agentSessionsRelations = relations(agentSessions, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [agentSessions.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [agentSessions.userId],
    references: [users.id],
    relationName: 'agentSessionsForUser',
  }),
  messages: many(agentMessages),
}));

// ── Agent Messages ────────────────────────────────────────────────────────────

export const agentMessages = pgTable('agent_messages', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  sessionId: uuid('session_id').notNull().references(() => agentSessions.id, { onDelete: 'cascade' }),
  role: agentMessageRoleEnum('role').notNull(),
  content: text('content').notNull(),
  toolCalls: jsonb('tool_calls'),
  sourceRecordIds: jsonb('source_record_ids').$type<string[]>(),
  tokenCount: integer('token_count'),
  modelId: text('model_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  sessionTimeIdx: index('idx_agent_messages_session').on(t.sessionId, t.createdAt),
}));

export const agentMessagesRelations = relations(agentMessages, ({ one }) => ({
  session: one(agentSessions, {
    fields: [agentMessages.sessionId],
    references: [agentSessions.id],
  }),
}));

// ── Agent Audit Events ────────────────────────────────────────────────────────
// Dedicated AI audit trail — complements the existing audit_logs table.
// Records metadata about AI operations, not raw prompts/answers by default.

export const agentAuditEvents = pgTable('agent_audit_events', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  sessionId: uuid('session_id').references(() => agentSessions.id),
  eventType: agentAuditEventTypeEnum('event_type').notNull(),
  contextType: text('context_type'),
  contextId: text('context_id'),
  toolName: text('tool_name'),
  sourceRecordIds: jsonb('source_record_ids').$type<string[]>(),
  modelId: text('model_id'),
  latencyMs: integer('latency_ms'),
  errorCategory: text('error_category'),
  metadata: jsonb('metadata'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  orgTimeIdx: index('idx_agent_audit_org_time').on(t.organizationId, t.createdAt),
  userIdx: index('idx_agent_audit_user').on(t.userId, t.createdAt),
  sessionIdx: index('idx_agent_audit_session').on(t.sessionId),
  eventTypeIdx: index('idx_agent_audit_event_type').on(t.eventType, t.createdAt),
}));

export const agentAuditEventsRelations = relations(agentAuditEvents, ({ one }) => ({
  organization: one(organizations, {
    fields: [agentAuditEvents.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [agentAuditEvents.userId],
    references: [users.id],
    relationName: 'agentAuditEventsForUser',
  }),
  session: one(agentSessions, {
    fields: [agentAuditEvents.sessionId],
    references: [agentSessions.id],
  }),
}));

// ── Agent Approvals ───────────────────────────────────────────────────────────
// Stores AI-proposed write actions that require human review before execution.
// The approval record captures the full lifecycle: proposal → review → execution.

export const agentApprovals = pgTable('agent_approvals', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  sessionId: uuid('session_id').notNull().references(() => agentSessions.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id),
  toolName: text('tool_name').notNull(),
  proposedPayload: jsonb('proposed_payload').notNull(),
  proposalSummary: text('proposal_summary').notNull(),
  status: agentApprovalStatusEnum('status').default('pending').notNull(),
  reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  rejectionReason: text('rejection_reason'),
  executionResult: jsonb('execution_result'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  userStatusIdx: index('idx_agent_approvals_user_status').on(t.userId, t.status),
  orgTimeIdx: index('idx_agent_approvals_org_time').on(t.organizationId, t.createdAt),
  sessionIdx: index('idx_agent_approvals_session').on(t.sessionId),
  statusExpiresIdx: index('idx_agent_approvals_status_expires').on(t.status, t.expiresAt),
}));

export const agentApprovalsRelations = relations(agentApprovals, ({ one }) => ({
  session: one(agentSessions, {
    fields: [agentApprovals.sessionId],
    references: [agentSessions.id],
  }),
  user: one(users, {
    fields: [agentApprovals.userId],
    references: [users.id],
    relationName: 'agentApprovalsForUser',
  }),
  reviewer: one(users, {
    fields: [agentApprovals.reviewedByUserId],
    references: [users.id],
    relationName: 'agentApprovalsReviewedByUser',
  }),
  organization: one(organizations, {
    fields: [agentApprovals.organizationId],
    references: [organizations.id],
  }),
}));


// ── Agent Memory ──────────────────────────────────────────────────────────────
// Stores structured memory entries for the AI copilot.
// Three types: short_term (session-scoped), session (investigation-scoped),
// long_term (reusable facts with explicit consent).
//
// Design rules (from agent-idea1.md Section 23):
// - Do NOT automatically save arbitrary conversation content
// - Session memory stores investigation context: device, failure patterns, conclusions
// - Long-term memory requires explicit user consent or well-defined extraction rules
// - All memory has a documented retention policy
// - Do NOT store sensitive operational data as unrestricted "long-term memory"

export const agentMemory = pgTable('agent_memory', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  sessionId: uuid('session_id').references(() => agentSessions.id, { onDelete: 'cascade' }),
  memoryType: agentMemoryTypeEnum('memory_type').notNull(),
  category: agentMemoryCategoryEnum('category').notNull(),
  content: text('content').notNull(),
  /** Structured key-value metadata for the memory entry */
  metadata: jsonb('metadata').$type<Record<string, unknown>>(),
  /** When this memory expires (null = no expiry, only for long_term with explicit consent) */
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  userTypeIdx: index('idx_agent_memory_user_type').on(t.userId, t.memoryType),
  sessionIdx: index('idx_agent_memory_session').on(t.sessionId),
  orgCategoryIdx: index('idx_agent_memory_org_category').on(t.organizationId, t.category),
  expiresIdx: index('idx_agent_memory_expires').on(t.expiresAt),
}));

export const agentMemoryRelations = relations(agentMemory, ({ one }) => ({
  organization: one(organizations, {
    fields: [agentMemory.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [agentMemory.userId],
    references: [users.id],
    relationName: 'agentMemoryForUser',
  }),
  session: one(agentSessions, {
    fields: [agentMemory.sessionId],
    references: [agentSessions.id],
  }),
}));


// ── Agent Schedules ───────────────────────────────────────────────────────────
// Stores per-organization cron schedules for background monitoring agents
// (Daily PM Monitor, Failure Monitoring Agent, Asset Risk Agent).
//
// Rules:
// - Disabled by default; explicitly toggleable per organization
// - Executes within an org-scoped service account user (never bypasses RBAC)
// - Every run updates lastRunAt/nextRunAt and logs to agent_audit_events

export const agentSchedules = pgTable('agent_schedules', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id),
  agentType: agentScheduleTypeEnum('agent_type').notNull(),
  schedule: text('schedule').notNull(),
  enabled: boolean('enabled').default(false).notNull(),
  configuration: jsonb('configuration').$type<Record<string, unknown>>(),
  serviceAccountUserId: uuid('service_account_user_id').references(() => users.id),
  lastRunAt: timestamp('last_run_at', { withTimezone: true }),
  nextRunAt: timestamp('next_run_at', { withTimezone: true }),
  lastRunStatus: agentScheduleRunStatusEnum('last_run_status'),
  lastRunSummary: jsonb('last_run_summary').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  orgTypeUniqueIdx: uniqueIndex('idx_agent_schedules_org_type').on(t.organizationId, t.agentType),
  dueIdx: index('idx_agent_schedules_due').on(t.enabled, t.nextRunAt),
}));

export const agentSchedulesRelations = relations(agentSchedules, ({ one }) => ({
  organization: one(organizations, {
    fields: [agentSchedules.organizationId],
    references: [organizations.id],
  }),
  serviceAccountUser: one(users, {
    fields: [agentSchedules.serviceAccountUserId],
    references: [users.id],
    relationName: 'agentSchedulesServiceAccount',
  }),
}));
