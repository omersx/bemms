/**
 * BEMMS AI — Zod validators for knowledge search and approval flow
 */

import { z } from 'zod';
import { isValidCronExpression } from '@/lib/ai/scheduler/cron';

export const knowledgeSearchContextSchema = z.object({
  currentDeviceId: z.string().uuid().optional(),
  currentTicketId: z.string().uuid().optional(),
  currentMaintenanceTaskId: z.string().uuid().optional(),
}).default({});

export const knowledgeSearchQuerySchema = z.object({
  text: z.string().max(500).optional(),
  manufacturerId: z.string().uuid().optional(),
  modelId: z.string().uuid().optional(),
  deviceCategoryId: z.string().uuid().optional(),
  technicalCategory: z.string().max(100).optional(),
  maintenanceType: z.string().max(100).optional(),
  limit: z.number().int().min(1).max(10).default(5),
}).default({});

export const knowledgeSearchSchema = z.object({
  context: knowledgeSearchContextSchema,
  query: knowledgeSearchQuerySchema,
});

export const copilotMessageSchema = z.object({
  message: z.string().min(1).max(2000),
  sessionId: z.string().uuid().optional(),
  locale: z.enum(['en', 'ar']).optional(),
  context: z.object({
    type: z.enum(['device', 'ticket', 'maintenance_task', 'department', 'general']),
    id: z.string().uuid().optional(),
    label: z.string().max(200).optional(),
  }).optional(),
});


// ── Approval Flow Validators ─────────────────────────────────────────────────

export const approvalReviewSchema = z.object({
  approvalId: z.string().uuid(),
  decision: z.enum(['approved', 'rejected']),
  rejectionReason: z.string().max(500).optional(),
}).refine(
  (data) => data.decision !== 'rejected' || (data.rejectionReason && data.rejectionReason.length > 0),
  { message: 'Rejection reason is required when rejecting a proposal', path: ['rejectionReason'] },
);

export const approvalExecuteSchema = z.object({
  approvalId: z.string().uuid(),
});

// ── Memory System Validators ──────────────────────────────────────────────────

export const memoryTypeSchema = z.enum(['short_term', 'session', 'long_term']);

export const memoryCategorySchema = z.enum([
  'investigation_context',
  'identified_pattern',
  'conclusion',
  'pending_action',
  'user_preference',
  'department_policy',
  'general',
]);

export const memoryCreateSchema = z.object({
  memoryType: memoryTypeSchema,
  category: memoryCategorySchema,
  content: z.string().min(1).max(1000),
  sessionId: z.string().uuid().optional(),
  ttlHours: z.number().int().positive().max(24 * 365 * 2).optional(),
  explicitConsent: z.boolean().optional(),
  metadata: z.record(z.unknown()).optional(),
}).refine(
  (data) => data.memoryType === 'long_term' || Boolean(data.sessionId),
  { message: 'Session ID is required for short_term and session memory', path: ['sessionId'] },
).refine(
  (data) => data.memoryType !== 'long_term' || data.explicitConsent === true,
  { message: 'Explicit consent is required to store long-term memory', path: ['explicitConsent'] },
).refine(
  (data) =>
    data.memoryType !== 'long_term' ||
    (data.category !== 'investigation_context' && data.category !== 'pending_action'),
  { message: 'Operational investigation data cannot be stored as long-term memory', path: ['category'] },
);

export const memorySearchSchema = z.object({
  memoryType: memoryTypeSchema.optional(),
  category: memoryCategorySchema.optional(),
  sessionId: z.string().uuid().optional(),
  query: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(100).default(20),
}).default({});

export const memoryDeleteSchema = z.object({
  memoryId: z.string().uuid(),
});

// ── Background Agents & Scheduler Validators ──────────────────────────────────

export const backgroundAgentTypeSchema = z.enum(['pm_monitor', 'failure_monitor', 'asset_risk']);

export const scheduleConfigurationSchema = z.object({
  pmLeadDays: z.number().int().min(1).max(90).optional(),
  notifyWhenEmpty: z.boolean().optional(),
  failureLookbackDays: z.number().int().min(7).max(730).optional(),
  repeatFailureThreshold: z.number().int().min(2).max(20).optional(),
  autoProposeTask: z.boolean().optional(),
  riskLookbackDays: z.number().int().min(30).max(1825).optional(),
  highRiskScoreThreshold: z.number().int().min(20).max(95).optional(),
  notifyRoles: z.array(z.string().min(1).max(40)).max(10).optional(),
});

export const scheduleUpsertSchema = z.object({
  agentType: backgroundAgentTypeSchema,
  schedule: z
    .string()
    .min(5)
    .max(100)
    .refine((val) => isValidCronExpression(val), {
      message: 'Invalid 5-field cron expression',
    })
    .optional(),
  enabled: z.boolean().optional(),
  configuration: scheduleConfigurationSchema.optional(),
  serviceAccountUserId: z.string().uuid().nullable().optional(),
});

export const scheduleToggleSchema = z.object({
  scheduleId: z.string().uuid(),
  enabled: z.boolean(),
});

export const scheduleRunSchema = z.object({
  scheduleId: z.string().uuid(),
});
