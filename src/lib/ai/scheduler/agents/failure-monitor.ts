/**
 * BEMMS AI Background Agent — Failure Monitoring Agent
 *
 * Triggered on schedule or when a new maintenance record is finalized:
 * 1. Scans finalized corrective/troubleshooting/failed maintenance records
 * 2. Detects repeated failures on the same device (and dominant component/category)
 * 3. Sends alerts to biomedical engineers & managers via existing notifications
 * 4. Optionally creates a PENDING approval proposal (`maintenance.propose_create`)
 *    for human review — NEVER executes write actions directly
 */

import { db } from '@/lib/db';
import { agentSessions, devices, maintenanceRecords } from '@/lib/db/schema';
import { eq, and, gte, inArray, or, desc } from 'drizzle-orm';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import { createApproval } from '../../approvals/service';
import { registerBackgroundAgent } from '../registry';
import { notifyOrgTeam } from '../notifications-helper';
import type {
  BackgroundAgentContext,
  BackgroundAgentDefinition,
  BackgroundAgentFinding,
  BackgroundAgentRunResult,
} from '../types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:scheduler:failure-monitor');

export interface FailureRecordSample {
  id: string;
  recordNumber: string;
  deviceId: string;
  deviceName: string;
  hospitalId: string;
  departmentId: string;
  criticalityLevel: string;
  maintenanceType: string;
  technicalCategory: string | null;
  finalResultCode: string;
  completedAt: Date;
}

export interface RepeatFailurePattern {
  deviceId: string;
  deviceName: string;
  hospitalId: string;
  departmentId: string;
  criticalityLevel: string;
  failureCount: number;
  dominantCategory: string | null;
  recordIds: string[];
  recordNumbers: string[];
  latestCompletedAt: Date;
}

/**
 * Pure helper: group finalized failure/corrective records by device and identify
 * repeated failure patterns reaching `threshold`.
 */
export function detectRepeatedFailurePatterns(
  records: FailureRecordSample[],
  threshold = 3,
): RepeatFailurePattern[] {
  const byDevice = new Map<string, FailureRecordSample[]>();

  for (const rec of records) {
    const bucket = byDevice.get(rec.deviceId) || [];
    bucket.push(rec);
    byDevice.set(rec.deviceId, bucket);
  }

  const patterns: RepeatFailurePattern[] = [];

  for (const [deviceId, list] of byDevice.entries()) {
    if (list.length < threshold) continue;

    // Count dominant technical category
    const categoryCounts = new Map<string, number>();
    for (const item of list) {
      if (item.technicalCategory) {
        categoryCounts.set(item.technicalCategory, (categoryCounts.get(item.technicalCategory) || 0) + 1);
      }
    }

    let dominantCategory: string | null = null;
    let maxCatCount = 0;
    for (const [cat, count] of categoryCounts.entries()) {
      if (count > maxCatCount) {
        maxCatCount = count;
        dominantCategory = cat;
      }
    }

    const sorted = [...list].sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime());
    const newest = sorted[0];

    patterns.push({
      deviceId,
      deviceName: newest.deviceName,
      hospitalId: newest.hospitalId,
      departmentId: newest.departmentId,
      criticalityLevel: newest.criticalityLevel,
      failureCount: list.length,
      dominantCategory,
      recordIds: sorted.map((r) => r.id),
      recordNumbers: sorted.map((r) => r.recordNumber),
      latestCompletedAt: newest.completedAt,
    });
  }

  return patterns.sort((a, b) => b.failureCount - a.failureCount);
}

async function runFailureMonitor(ctx: BackgroundAgentContext): Promise<BackgroundAgentRunResult> {
  const startTime = Date.now();
  const lookbackDays = ctx.config.failureLookbackDays ?? 90;
  const repeatThreshold = ctx.config.repeatFailureThreshold ?? 3;
  const autoProposeTask = ctx.config.autoProposeTask ?? false;
  const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);

  const scope = await resolveUserKnowledgeScope(ctx.actor);
  if (!scope.organizationId) {
    return {
      agentType: 'failure_monitor',
      organizationId: ctx.organizationId,
      status: 'failed',
      summary: 'No organization scope resolved',
      findings: [],
      notificationsSent: 0,
      proposalsCreated: 0,
      sourceRecordIds: [],
      durationMs: Date.now() - startTime,
      error: 'No organization scope resolved',
    };
  }

  let focusDeviceId: string | undefined;
  if (ctx.eventPayload?.maintenanceRecordId) {
    const triggerRec = await db.query.maintenanceRecords.findFirst({
      where: and(
        eq(maintenanceRecords.id, ctx.eventPayload.maintenanceRecordId),
        eq(maintenanceRecords.organizationId, scope.organizationId),
        eq(maintenanceRecords.isFinalized, true),
      ),
      columns: { deviceId: true },
    });

    if (!triggerRec) {
      return {
        agentType: 'failure_monitor',
        organizationId: ctx.organizationId,
        status: 'skipped',
        summary: `Maintenance record "${ctx.eventPayload.maintenanceRecordId}" not finalized or not in org`,
        findings: [],
        notificationsSent: 0,
        proposalsCreated: 0,
        sourceRecordIds: [],
        durationMs: Date.now() - startTime,
      };
    }

    focusDeviceId = triggerRec.deviceId;
  }

  const conditions = [
    eq(maintenanceRecords.organizationId, scope.organizationId),
    eq(maintenanceRecords.isFinalized, true),
    gte(maintenanceRecords.completedAt, since),
    or(
      eq(maintenanceRecords.maintenanceType, 'corrective_maintenance'),
      eq(maintenanceRecords.maintenanceType, 'troubleshooting'),
      eq(maintenanceRecords.finalResultCode, 'failed'),
    )!,
  ];

  if (focusDeviceId) {
    conditions.push(eq(maintenanceRecords.deviceId, focusDeviceId));
  }

  if (!scope.isUnrestricted) {
    if (scope.hospitalIds.length > 0) {
      conditions.push(inArray(devices.hospitalId, scope.hospitalIds));
    }
    if (scope.departmentIds.length > 0) {
      conditions.push(inArray(devices.departmentId, scope.departmentIds));
    }
  }

  const rows = await db
    .select({
      id: maintenanceRecords.id,
      recordNumber: maintenanceRecords.recordNumber,
      deviceId: maintenanceRecords.deviceId,
      maintenanceType: maintenanceRecords.maintenanceType,
      technicalCategory: maintenanceRecords.technicalCategory,
      finalResultCode: maintenanceRecords.finalResultCode,
      completedAt: maintenanceRecords.completedAt,
      deviceName: devices.name,
      hospitalId: devices.hospitalId,
      departmentId: devices.departmentId,
      criticalityLevel: devices.criticalityLevel,
    })
    .from(maintenanceRecords)
    .innerJoin(devices, eq(maintenanceRecords.deviceId, devices.id))
    .where(and(...conditions))
    .orderBy(desc(maintenanceRecords.completedAt))
    .limit(500);

  const samples: FailureRecordSample[] = rows.map((r) => ({
    id: r.id,
    recordNumber: r.recordNumber,
    deviceId: r.deviceId,
    deviceName: r.deviceName,
    hospitalId: r.hospitalId,
    departmentId: r.departmentId,
    criticalityLevel: r.criticalityLevel || 'medium',
    maintenanceType: r.maintenanceType,
    technicalCategory: r.technicalCategory,
    finalResultCode: r.finalResultCode,
    completedAt: r.completedAt,
  }));

  const patterns = detectRepeatedFailurePatterns(samples, repeatThreshold);

  const findings: BackgroundAgentFinding[] = patterns.map((p) => ({
    severity: p.failureCount >= repeatThreshold * 2 || p.criticalityLevel === 'critical' ? 'critical' : 'warning',
    title: `Repeated failure pattern: ${p.deviceName}`,
    description:
      `${p.failureCount} failures recorded over the last ${lookbackDays} days` +
      (p.dominantCategory ? ` (primary category: ${p.dominantCategory.replace(/_/g, ' ')})` : '') +
      `. Records: ${p.recordNumbers.slice(0, 5).join(', ')}`,
    deviceId: p.deviceId,
    recordId: p.recordIds[0],
    metadata: {
      failureCount: p.failureCount,
      dominantCategory: p.dominantCategory,
      recordNumbers: p.recordNumbers,
    },
  }));

  let notificationsSent = 0;
  let proposalsCreated = 0;

  if (patterns.length > 0) {
    const top = patterns[0];
    const roleCodes = ctx.config.notifyRoles || ['BIOMED_MGR', 'BIOMED_ENG'];

    notificationsSent = await notifyOrgTeam({
      organizationId: ctx.organizationId,
      roleCodes,
      notificationType: 'system_alert',
      title: `Repeated Failure Alert: ${patterns.length} device(s) flagged`,
      body:
        `${top.deviceName} experienced ${top.failureCount} failures in ${lookbackDays} days` +
        (top.dominantCategory ? ` (${top.dominantCategory.replace(/_/g, ' ')})` : '') +
        '. Review maintenance history and root cause.',
      relatedEntityType: 'device',
      relatedEntityId: top.deviceId,
      actionUrl: `/devices/${top.deviceId}`,
    });

    // Optional: create PENDING approval proposal (never auto-executes write)
    if (autoProposeTask) {
      const [systemSession] = await db
        .insert(agentSessions)
        .values({
          organizationId: ctx.organizationId,
          userId: ctx.actor.id,
          title: `Background Failure Monitor (${new Date().toISOString().slice(0, 10)})`,
          contextType: 'device',
          contextId: top.deviceId,
          status: 'active',
        })
        .returning();

      for (const pattern of patterns.slice(0, 5)) {
        try {
          const categoryLabel = pattern.dominantCategory
            ? pattern.dominantCategory.replace(/_/g, ' ')
            : 'recurring fault';
          const title = `Root-cause inspection: ${pattern.deviceName} (${pattern.failureCount} repeat failures)`;
          await createApproval(
            {
              sessionId: systemSession.id,
              userId: ctx.actor.id,
              organizationId: ctx.organizationId,
              toolName: 'maintenance.propose_create',
              proposedPayload: {
                deviceId: pattern.deviceId,
                organizationId: ctx.organizationId,
                hospitalId: pattern.hospitalId,
                departmentId: pattern.departmentId,
                maintenanceType: 'inspection',
                ...(pattern.dominantCategory
                  ? { technicalProblemCategory: pattern.dominantCategory }
                  : {}),
                title: title.slice(0, 200),
                description: `Auto-proposed by Failure Monitoring Agent after ${pattern.failureCount} failures in ${lookbackDays} days (${categoryLabel}). Records: ${pattern.recordNumbers.slice(0, 5).join(', ')}`,
                priorityCode: pattern.criticalityLevel === 'critical' ? 'p1_critical' : 'p2_high',
              },
              proposalSummary: `Proposed inspection for ${pattern.deviceName} (${pattern.failureCount} failures)`,
            },
            ctx.actor,
          );
          proposalsCreated += 1;
        } catch (err: unknown) {
          log.warn('Failed to create failure-monitor approval proposal', {
            deviceId: pattern.deviceId,
            error: err instanceof Error ? err.message : 'Unknown error',
          });
        }
      }
    }
  }

  return {
    agentType: 'failure_monitor',
    organizationId: ctx.organizationId,
    status: 'success',
    summary:
      patterns.length > 0
        ? `Detected ${patterns.length} device(s) with repeated failures (>= ${repeatThreshold} in ${lookbackDays}d).`
        : `Scanned ${samples.length} finalized failure records; no repeated failure patterns detected.`,
    findings,
    notificationsSent,
    proposalsCreated,
    sourceRecordIds: patterns.flatMap((p) => p.recordIds),
    durationMs: Date.now() - startTime,
  };
}

const failureMonitorAgent: BackgroundAgentDefinition = {
  type: 'failure_monitor',
  name: 'Failure Monitoring Agent',
  description:
    'Detects repeated failures on medical devices from finalized maintenance records, alerts engineers, and optionally proposes review tasks.',
  defaultCron: '*/30 * * * *',
  run: runFailureMonitor,
};

registerBackgroundAgent(failureMonitorAgent);
export { failureMonitorAgent };
