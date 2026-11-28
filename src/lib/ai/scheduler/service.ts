/**
 * BEMMS AI — Background Scheduler Service
 *
 * Manages per-organization agent schedules (`agent_schedules`),
 * enforces org feature flags and service-account scope, runs due jobs,
 * and audits every execution in `agent_audit_events`.
 */

import { db } from '@/lib/db';
import { agentSchedules } from '@/lib/db/schema';
import { eq, and, lte, or, isNull, asc } from 'drizzle-orm';
import type { SessionUser } from '@/lib/auth/types';
import { createAgentAuditEvent } from '../audit';
import { computeNextRunAt, isValidCronExpression } from './cron';
import { getAllBackgroundAgents, getBackgroundAgent } from './registry';
import {
  isOrganizationBackgroundAgentsAllowed,
  resolveBackgroundServiceActor,
} from './service-account';
import type {
  AgentScheduleRecord,
  BackgroundAgentRunResult,
  BackgroundAgentType,
  ScheduleConfiguration,
  ScheduleTriggerSource,
  UpsertScheduleInput,
} from './types';
import { getLogger } from '@/lib/logger';

// Side-effect imports ensure built-in agents are registered when service loads
import './agents/daily-pm-monitor';
import './agents/failure-monitor';
import './agents/asset-risk';

const log = getLogger('ai:scheduler:service');

// ── Schedule CRUD ─────────────────────────────────────────────────────────────

export async function listSchedules(actor: SessionUser): Promise<AgentScheduleRecord[]> {
  if (!actor.organizationId) return [];

  const rows = await db
    .select()
    .from(agentSchedules)
    .where(eq(agentSchedules.organizationId, actor.organizationId))
    .orderBy(asc(agentSchedules.agentType));

  return rows.map(mapToScheduleRecord);
}

export async function getSchedule(
  actor: SessionUser,
  scheduleId: string,
): Promise<AgentScheduleRecord | null> {
  if (!actor.organizationId) return null;

  const row = await db.query.agentSchedules.findFirst({
    where: and(
      eq(agentSchedules.id, scheduleId),
      eq(agentSchedules.organizationId, actor.organizationId),
    ),
  });

  return row ? mapToScheduleRecord(row) : null;
}

export async function upsertSchedule(
  actor: SessionUser,
  input: UpsertScheduleInput,
): Promise<AgentScheduleRecord> {
  if (!actor.organizationId) {
    throw new Error('User has no organization — cannot manage agent schedules.');
  }

  const agent = getBackgroundAgent(input.agentType);
  if (!agent) {
    throw new Error(`Unknown background agent type: "${input.agentType}"`);
  }

  const cronExpr = (input.schedule || agent.defaultCron).trim();
  if (!isValidCronExpression(cronExpr)) {
    throw new Error(`Invalid cron expression: "${cronExpr}"`);
  }

  const existing = await db.query.agentSchedules.findFirst({
    where: and(
      eq(agentSchedules.organizationId, actor.organizationId),
      eq(agentSchedules.agentType, input.agentType),
    ),
  });

  const nextEnabled = input.enabled ?? existing?.enabled ?? false;
  const nextRunAt = nextEnabled ? computeNextRunAt(cronExpr) : null;
  const now = new Date();

  if (existing) {
    const [updated] = await db
      .update(agentSchedules)
      .set({
        schedule: cronExpr,
        enabled: nextEnabled,
        configuration:
          input.configuration !== undefined
            ? (input.configuration as Record<string, unknown>)
            : existing.configuration,
        serviceAccountUserId:
          input.serviceAccountUserId !== undefined
            ? input.serviceAccountUserId
            : existing.serviceAccountUserId,
        nextRunAt,
        updatedAt: now,
      })
      .where(and(
        eq(agentSchedules.id, existing.id),
        eq(agentSchedules.organizationId, actor.organizationId),
      ))
      .returning();

    return mapToScheduleRecord(updated);
  }

  const [created] = await db
    .insert(agentSchedules)
    .values({
      organizationId: actor.organizationId,
      agentType: input.agentType,
      schedule: cronExpr,
      enabled: nextEnabled,
      configuration: (input.configuration || {}) as Record<string, unknown>,
      serviceAccountUserId: input.serviceAccountUserId || null,
      nextRunAt,
    })
    .returning();

  return mapToScheduleRecord(created);
}

export async function toggleSchedule(
  actor: SessionUser,
  scheduleId: string,
  enabled: boolean,
): Promise<AgentScheduleRecord | null> {
  if (!actor.organizationId) return null;

  const existing = await db.query.agentSchedules.findFirst({
    where: and(
      eq(agentSchedules.id, scheduleId),
      eq(agentSchedules.organizationId, actor.organizationId),
    ),
  });

  if (!existing) return null;

  const nextRunAt = enabled ? computeNextRunAt(existing.schedule) : null;

  const [updated] = await db
    .update(agentSchedules)
    .set({
      enabled,
      nextRunAt,
      updatedAt: new Date(),
    })
    .where(and(
      eq(agentSchedules.id, scheduleId),
      eq(agentSchedules.organizationId, actor.organizationId),
    ))
    .returning();

  return mapToScheduleRecord(updated);
}

export async function deleteSchedule(actor: SessionUser, scheduleId: string): Promise<boolean> {
  if (!actor.organizationId) return false;

  const deleted = await db
    .delete(agentSchedules)
    .where(and(
      eq(agentSchedules.id, scheduleId),
      eq(agentSchedules.organizationId, actor.organizationId),
    ))
    .returning();

  return deleted.length > 0;
}

/**
 * Ensure default (disabled) schedule rows exist for all built-in agents in an org.
 */
export async function ensureDefaultSchedules(actor: SessionUser): Promise<AgentScheduleRecord[]> {
  if (!actor.organizationId) {
    throw new Error('User has no organization — cannot initialize schedules.');
  }

  const existing = await listSchedules(actor);
  const existingTypes = new Set(existing.map((s) => s.agentType));

  for (const agent of getAllBackgroundAgents()) {
    if (!existingTypes.has(agent.type)) {
      await upsertSchedule(actor, {
        agentType: agent.type,
        schedule: agent.defaultCron,
        enabled: false,
      });
    }
  }

  return listSchedules(actor);
}

// ── Schedule Execution ────────────────────────────────────────────────────────

/**
 * Execute a specific schedule owned by `actor.organizationId`.
 */
export async function runScheduleById(
  actor: SessionUser,
  scheduleId: string,
  triggerSource: ScheduleTriggerSource = 'manual',
): Promise<BackgroundAgentRunResult> {
  if (!actor.organizationId) {
    throw new Error('User has no organization — cannot run schedule.');
  }

  const row = await db.query.agentSchedules.findFirst({
    where: and(
      eq(agentSchedules.id, scheduleId),
      eq(agentSchedules.organizationId, actor.organizationId),
    ),
  });

  if (!row) {
    throw new Error('Schedule not found');
  }

  return executeScheduleRow(mapToScheduleRecord(row), triggerSource);
}

/**
 * Find and execute all enabled, due schedules across active copilot-enabled orgs
 * (or filtered to `organizationId` when called from an org-scoped route).
 */
export async function runDueSchedules(options?: {
  now?: Date;
  organizationId?: string;
}): Promise<BackgroundAgentRunResult[]> {
  const now = options?.now || new Date();

  const conditions = [
    eq(agentSchedules.enabled, true),
    or(
      isNull(agentSchedules.nextRunAt),
      lte(agentSchedules.nextRunAt, now),
    )!,
  ];

  if (options?.organizationId) {
    conditions.push(eq(agentSchedules.organizationId, options.organizationId));
  }

  const dueRows = await db
    .select()
    .from(agentSchedules)
    .where(and(...conditions))
    .orderBy(asc(agentSchedules.nextRunAt));

  const results: BackgroundAgentRunResult[] = [];
  for (const row of dueRows) {
    const result = await executeScheduleRow(mapToScheduleRecord(row), 'cron', now);
    results.push(result);
  }

  return results;
}

/**
 * Event hook called after a maintenance record is finalized: runs the
 * `failure_monitor` agent immediately for that organization & record ONLY if
 * copilotEnabled is true AND failure_monitor schedule is enabled for that org.
 */
export async function triggerFailureMonitorOnRecordFinalized(
  organizationId: string,
  maintenanceRecordId: string,
): Promise<BackgroundAgentRunResult | null> {
  const scheduleRow = await db.query.agentSchedules.findFirst({
    where: and(
      eq(agentSchedules.organizationId, organizationId),
      eq(agentSchedules.agentType, 'failure_monitor'),
      eq(agentSchedules.enabled, true),
    ),
  });

  if (!scheduleRow) {
    return null;
  }

  const allowed = await isOrganizationBackgroundAgentsAllowed(organizationId);
  if (!allowed) {
    return null;
  }

  return executeScheduleRow(
    mapToScheduleRecord(scheduleRow),
    'event',
    new Date(),
    { maintenanceRecordId },
  );
}

// ── Internal Runner ───────────────────────────────────────────────────────────

async function executeScheduleRow(
  schedule: AgentScheduleRecord,
  triggerSource: ScheduleTriggerSource,
  now: Date = new Date(),
  eventPayload?: { maintenanceRecordId?: string },
): Promise<BackgroundAgentRunResult> {
  const startTime = Date.now();
  const agent = getBackgroundAgent(schedule.agentType);

  if (!agent) {
    const errMsg = `Unregistered background agent type "${schedule.agentType}"`;
    await persistScheduleRunOutcome(schedule, 'failed', { error: errMsg }, now);
    return {
      agentType: schedule.agentType,
      organizationId: schedule.organizationId,
      status: 'failed',
      summary: errMsg,
      findings: [],
      notificationsSent: 0,
      proposalsCreated: 0,
      sourceRecordIds: [],
      durationMs: Date.now() - startTime,
      error: errMsg,
    };
  }

  // Feature-flag check (for automatic cron/event runs, skip cleanly if copilot disabled)
  const allowed = await isOrganizationBackgroundAgentsAllowed(schedule.organizationId);
  if (!allowed && triggerSource !== 'manual') {
    const skippedResult: BackgroundAgentRunResult = {
      agentType: schedule.agentType,
      organizationId: schedule.organizationId,
      status: 'skipped',
      summary: 'Skipped — Engineering Copilot feature flag is disabled for this organization',
      findings: [],
      notificationsSent: 0,
      proposalsCreated: 0,
      sourceRecordIds: [],
      durationMs: Date.now() - startTime,
    };
    await persistScheduleRunOutcome(schedule, 'skipped', { summary: skippedResult.summary }, now);
    return skippedResult;
  }

  let serviceActor: SessionUser | undefined;
  try {
    serviceActor = await resolveBackgroundServiceActor(
      schedule.organizationId,
      schedule.serviceAccountUserId,
    );

    const result = await agent.run({
      actor: serviceActor,
      organizationId: schedule.organizationId,
      schedule,
      config: schedule.configuration || {},
      triggerSource,
      eventPayload,
    });

    await persistScheduleRunOutcome(
      schedule,
      result.status,
      {
        summary: result.summary,
        findingsCount: result.findings.length,
        notificationsSent: result.notificationsSent,
        proposalsCreated: result.proposalsCreated,
        durationMs: result.durationMs,
        triggerSource,
      },
      now,
    );

    await createAgentAuditEvent({
      organizationId: schedule.organizationId,
      userId: serviceActor.id,
      eventType: result.status === 'failed' ? 'error' : 'background_agent_run',
      toolName: `scheduler.${schedule.agentType}`,
      sourceRecordIds: result.sourceRecordIds,
      latencyMs: result.durationMs,
      errorCategory: result.error ? 'background_agent_error' : undefined,
      metadata: {
        scheduleId: schedule.id,
        agentType: schedule.agentType,
        triggerSource,
        status: result.status,
        findingsCount: result.findings.length,
        notificationsSent: result.notificationsSent,
        proposalsCreated: result.proposalsCreated,
      },
    });

    return result;
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : 'Background execution failed';
    const durationMs = Date.now() - startTime;
    log.error('Background agent run failed', err, {
      scheduleId: schedule.id,
      agentType: schedule.agentType,
      organizationId: schedule.organizationId,
    });

    await persistScheduleRunOutcome(
      schedule,
      'failed',
      { error: errMsg, triggerSource, durationMs },
      now,
    );

    if (serviceActor) {
      await createAgentAuditEvent({
        organizationId: schedule.organizationId,
        userId: serviceActor.id,
        eventType: 'error',
        toolName: `scheduler.${schedule.agentType}`,
        latencyMs: durationMs,
        errorCategory: 'background_agent_exception',
        metadata: {
          scheduleId: schedule.id,
          agentType: schedule.agentType,
          triggerSource,
          error: errMsg,
        },
      });
    }

    return {
      agentType: schedule.agentType,
      organizationId: schedule.organizationId,
      status: 'failed',
      summary: errMsg,
      findings: [],
      notificationsSent: 0,
      proposalsCreated: 0,
      sourceRecordIds: [],
      durationMs,
      error: errMsg,
    };
  }
}

async function persistScheduleRunOutcome(
  schedule: AgentScheduleRecord,
  status: 'success' | 'failed' | 'skipped',
  summary: Record<string, unknown>,
  now: Date,
): Promise<void> {
  const nextRunAt = schedule.enabled ? computeNextRunAt(schedule.schedule, now) : null;

  await db
    .update(agentSchedules)
    .set({
      lastRunAt: now,
      nextRunAt,
      lastRunStatus: status,
      lastRunSummary: summary,
      updatedAt: now,
    })
    .where(eq(agentSchedules.id, schedule.id));
}

function mapToScheduleRecord(row: typeof agentSchedules.$inferSelect): AgentScheduleRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    agentType: row.agentType as BackgroundAgentType,
    schedule: row.schedule,
    enabled: row.enabled,
    configuration: (row.configuration as ScheduleConfiguration | null) ?? null,
    serviceAccountUserId: row.serviceAccountUserId,
    lastRunAt: row.lastRunAt,
    nextRunAt: row.nextRunAt,
    lastRunStatus: (row.lastRunStatus as AgentScheduleRecord['lastRunStatus']) ?? null,
    lastRunSummary: (row.lastRunSummary as Record<string, unknown> | null) ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
