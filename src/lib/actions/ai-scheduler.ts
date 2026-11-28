'use server';

/**
 * BEMMS AI — Background Scheduler Server Actions
 *
 * Manages per-organization background agent schedules and triggers manual runs.
 * Enforces RBAC (SYS_ADMIN, ORG_ADMIN, HOSP_ADMIN, BIOMED_MGR), copilot feature flag,
 * Zod validation, and organization isolation.
 */

import { requireRole } from '@/lib/auth/rbac';
import { isCopilotEnabled } from '@/lib/actions/ai-knowledge';
import {
  listSchedules,
  ensureDefaultSchedules,
  upsertSchedule,
  toggleSchedule,
  runScheduleById,
  runDueSchedules,
} from '@/lib/ai/scheduler/service';
import {
  scheduleUpsertSchema,
  scheduleToggleSchema,
  scheduleRunSchema,
} from '@/lib/validators/ai';
import { z } from 'zod';

const ALLOWED_MANAGER_ROLES = ['SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN', 'BIOMED_MGR'] as const;

export async function getAgentSchedulesAction() {
  const user = await requireRole(...ALLOWED_MANAGER_ROLES);

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    const schedules = await listSchedules(user);
    return { success: true as const, data: schedules };
  } catch (error: any) {
    return { success: false as const, error: error.message || 'Failed to load agent schedules' };
  }
}

export async function ensureDefaultSchedulesAction() {
  const user = await requireRole(...ALLOWED_MANAGER_ROLES);

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    const schedules = await ensureDefaultSchedules(user);
    return { success: true as const, data: schedules };
  } catch (error: any) {
    return { success: false as const, error: error.message || 'Failed to initialize default schedules' };
  }
}

export async function upsertAgentScheduleAction(input: z.infer<typeof scheduleUpsertSchema>) {
  const user = await requireRole(...ALLOWED_MANAGER_ROLES);

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    const data = scheduleUpsertSchema.parse(input);
    const record = await upsertSchedule(user, data);
    return { success: true as const, data: record };
  } catch (error: any) {
    return { success: false as const, error: error.message || 'Failed to save agent schedule' };
  }
}

export async function toggleAgentScheduleAction(input: z.infer<typeof scheduleToggleSchema>) {
  const user = await requireRole(...ALLOWED_MANAGER_ROLES);

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    const data = scheduleToggleSchema.parse(input);
    const updated = await toggleSchedule(user, data.scheduleId, data.enabled);
    if (!updated) {
      return { success: false as const, error: 'Schedule not found' };
    }
    return { success: true as const, data: updated };
  } catch (error: any) {
    return { success: false as const, error: error.message || 'Failed to toggle agent schedule' };
  }
}

export async function triggerAgentScheduleRunAction(input: z.infer<typeof scheduleRunSchema>) {
  const user = await requireRole(...ALLOWED_MANAGER_ROLES);

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    const data = scheduleRunSchema.parse(input);
    const result = await runScheduleById(user, data.scheduleId, 'manual');
    return { success: true as const, data: result };
  } catch (error: any) {
    return { success: false as const, error: error.message || 'Failed to run agent schedule' };
  }
}

export async function triggerDueAgentSchedulesAction() {
  const user = await requireRole(...ALLOWED_MANAGER_ROLES);

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    const results = await runDueSchedules({ organizationId: user.organizationId });
    return { success: true as const, data: results };
  } catch (error: any) {
    return { success: false as const, error: error.message || 'Failed to run due schedules' };
  }
}
