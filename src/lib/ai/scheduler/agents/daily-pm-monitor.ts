/**
 * BEMMS AI Background Agent — Daily PM Monitor
 *
 * Scheduled daily (default "0 7 * * *"):
 * 1. Finds overdue preventive maintenance tasks
 * 2. Finds upcoming PM tasks due within the configured lead window
 * 3. Prioritizes by equipment criticality (critical > high > medium > low) & due date
 * 4. Generates an engineering briefing (with optional LLM enhancement)
 * 5. Notifies the scoped biomedical team via existing BEMMS notification system
 */

import { db } from '@/lib/db';
import { maintenanceTasks, devices, departments, hospitals } from '@/lib/db/schema';
import { eq, and, lte, notInArray, inArray } from 'drizzle-orm';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import { getDefaultProvider } from '../../providers/registry';
import { registerBackgroundAgent } from '../registry';
import { notifyOrgTeam } from '../notifications-helper';
import type {
  BackgroundAgentContext,
  BackgroundAgentDefinition,
  BackgroundAgentFinding,
  BackgroundAgentRunResult,
} from '../types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:scheduler:pm-monitor');

const CRITICALITY_WEIGHT: Record<string, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export interface PmMonitorTaskItem {
  id: string;
  taskNumber: string;
  title: string;
  dueDate: Date;
  daysUntilDue: number;
  deviceId: string;
  deviceName: string;
  criticalityLevel: string;
  departmentName: string | null;
  hospitalName: string | null;
}

/**
 * Pure helper: sort PM tasks by overdue severity, equipment criticality descending,
 * and earliest due date ascending.
 */
export function prioritizePmItems(items: PmMonitorTaskItem[]): PmMonitorTaskItem[] {
  return [...items].sort((a, b) => {
    const aOverdue = a.daysUntilDue < 0 ? 1 : 0;
    const bOverdue = b.daysUntilDue < 0 ? 1 : 0;
    if (aOverdue !== bOverdue) return bOverdue - aOverdue;

    const aCrit = CRITICALITY_WEIGHT[a.criticalityLevel] || 1;
    const bCrit = CRITICALITY_WEIGHT[b.criticalityLevel] || 1;
    if (aCrit !== bCrit) return bCrit - aCrit;

    return a.dueDate.getTime() - b.dueDate.getTime();
  });
}

export function formatDeterministicPmBriefing(
  overdue: PmMonitorTaskItem[],
  upcoming: PmMonitorTaskItem[],
  leadDays: number,
): string {
  if (overdue.length === 0 && upcoming.length === 0) {
    return `Daily PM Check: All preventive maintenance tasks are on schedule (0 overdue, 0 due within ${leadDays} days).`;
  }

  const lines: string[] = [
    `Daily PM Briefing: ${overdue.length} overdue and ${upcoming.length} upcoming (next ${leadDays} days).`,
  ];

  if (overdue.length > 0) {
    lines.push('Top Overdue PM Tasks:');
    for (const item of overdue.slice(0, 5)) {
      lines.push(
        `- [${item.criticalityLevel.toUpperCase()}] ${item.taskNumber}: ${item.deviceName} (${Math.abs(item.daysUntilDue)}d overdue)`,
      );
    }
  }

  if (upcoming.length > 0) {
    lines.push('Upcoming Critical/High-Priority PM Tasks:');
    for (const item of upcoming.slice(0, 5)) {
      lines.push(
        `- [${item.criticalityLevel.toUpperCase()}] ${item.taskNumber}: ${item.deviceName} (due in ${item.daysUntilDue}d)`,
      );
    }
  }

  return lines.join('\n');
}

async function runDailyPmMonitor(ctx: BackgroundAgentContext): Promise<BackgroundAgentRunResult> {
  const startTime = Date.now();
  const leadDays = ctx.config.pmLeadDays ?? 7;
  const notifyWhenEmpty = ctx.config.notifyWhenEmpty ?? false;
  const now = new Date();
  const windowEnd = new Date(now.getTime() + leadDays * 24 * 60 * 60 * 1000);

  const scope = await resolveUserKnowledgeScope(ctx.actor);
  if (!scope.organizationId) {
    return {
      agentType: 'pm_monitor',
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

  const conditions = [
    eq(maintenanceTasks.organizationId, scope.organizationId),
    eq(maintenanceTasks.maintenanceType, 'preventive_maintenance'),
    notInArray(maintenanceTasks.statusCode, ['closed', 'cancelled']),
    lte(maintenanceTasks.dueDate, windowEnd),
  ];

  if (!scope.isUnrestricted) {
    if (scope.hospitalIds.length > 0) {
      conditions.push(inArray(maintenanceTasks.hospitalId, scope.hospitalIds));
    }
    if (scope.departmentIds.length > 0) {
      conditions.push(inArray(maintenanceTasks.departmentId, scope.departmentIds));
    }
  }

  const rows = await db
    .select({
      id: maintenanceTasks.id,
      taskNumber: maintenanceTasks.taskNumber,
      title: maintenanceTasks.title,
      dueDate: maintenanceTasks.dueDate,
      deviceId: maintenanceTasks.deviceId,
      deviceName: devices.name,
      criticalityLevel: devices.criticalityLevel,
      departmentName: departments.name,
      hospitalName: hospitals.name,
    })
    .from(maintenanceTasks)
    .leftJoin(devices, eq(maintenanceTasks.deviceId, devices.id))
    .leftJoin(departments, eq(maintenanceTasks.departmentId, departments.id))
    .leftJoin(hospitals, eq(maintenanceTasks.hospitalId, hospitals.id))
    .where(and(...conditions))
    .limit(100);

  const items: PmMonitorTaskItem[] = rows
    .filter((r) => r.dueDate !== null)
    .map((r) => {
      const due = r.dueDate!;
      const daysUntilDue = Math.ceil((due.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      return {
        id: r.id,
        taskNumber: r.taskNumber,
        title: r.title,
        dueDate: due,
        daysUntilDue,
        deviceId: r.deviceId,
        deviceName: r.deviceName || 'Unknown device',
        criticalityLevel: r.criticalityLevel || 'medium',
        departmentName: r.departmentName,
        hospitalName: r.hospitalName,
      };
    });

  const prioritized = prioritizePmItems(items);
  const overdue = prioritized.filter((i) => i.daysUntilDue < 0);
  const upcoming = prioritized.filter((i) => i.daysUntilDue >= 0);

  const findings: BackgroundAgentFinding[] = [
    ...overdue.map((item) => ({
      severity: (item.criticalityLevel === 'critical' || Math.abs(item.daysUntilDue) >= 14
        ? 'critical'
        : 'warning') as BackgroundAgentFinding['severity'],
      title: `Overdue PM: ${item.taskNumber}`,
      description: `${item.deviceName} (${item.criticalityLevel}) is ${Math.abs(item.daysUntilDue)} day(s) overdue`,
      deviceId: item.deviceId,
      taskId: item.id,
      metadata: {
        criticalityLevel: item.criticalityLevel,
        daysOverdue: Math.abs(item.daysUntilDue),
        department: item.departmentName,
      },
    })),
    ...upcoming.map((item) => ({
      severity: (item.criticalityLevel === 'critical' ? 'warning' : 'info') as BackgroundAgentFinding['severity'],
      title: `Upcoming PM: ${item.taskNumber}`,
      description: `${item.deviceName} (${item.criticalityLevel}) due in ${item.daysUntilDue} day(s)`,
      deviceId: item.deviceId,
      taskId: item.id,
      metadata: {
        criticalityLevel: item.criticalityLevel,
        daysUntilDue: item.daysUntilDue,
        department: item.departmentName,
      },
    })),
  ];

  let briefing = formatDeterministicPmBriefing(overdue, upcoming, leadDays);

  const provider = getDefaultProvider();
  if (provider && (overdue.length > 0 || upcoming.length > 0)) {
    try {
      const response = await provider.generate({
        systemPrompt:
          'You are a biomedical engineering coordinator writing a concise morning PM briefing based ONLY on the facts provided.',
        messages: [{ role: 'user', content: briefing }],
        temperature: 0.2,
        maxTokens: 350,
      });
      if (response.content.trim()) {
        briefing = response.content.trim();
      }
    } catch (err: unknown) {
      log.warn('LLM briefing synthesis failed; using deterministic briefing', {
        error: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  }

  let notificationsSent = 0;
  if (overdue.length > 0 || upcoming.length > 0 || notifyWhenEmpty) {
    const roleCodes = ctx.config.notifyRoles || ['BIOMED_MGR', 'BIOMED_ENG', 'BIOMED_TECH'];
    notificationsSent = await notifyOrgTeam({
      organizationId: ctx.organizationId,
      roleCodes,
      notificationType: overdue.length > 0 ? 'pm_overdue' : 'pm_due_soon',
      title:
        overdue.length > 0
          ? `Daily PM Alert: ${overdue.length} overdue, ${upcoming.length} due soon`
          : `Daily PM Briefing: ${upcoming.length} upcoming within ${leadDays}d`,
      body: briefing.slice(0, 500),
      relatedEntityType: overdue.length > 0 ? 'task' : undefined,
      relatedEntityId: overdue[0]?.id,
      actionUrl: '/maintenance/tasks',
    });
  }

  return {
    agentType: 'pm_monitor',
    organizationId: ctx.organizationId,
    status: 'success',
    summary: `Checked PM compliance: ${overdue.length} overdue, ${upcoming.length} upcoming (${leadDays}d window).`,
    findings,
    notificationsSent,
    proposalsCreated: 0,
    sourceRecordIds: prioritized.map((p) => p.id),
    durationMs: Date.now() - startTime,
  };
}

const dailyPmMonitorAgent: BackgroundAgentDefinition = {
  type: 'pm_monitor',
  name: 'Daily PM Monitor',
  description:
    'Monitors overdue and upcoming preventive maintenance tasks, prioritizes by criticality, and sends morning briefings.',
  defaultCron: '0 7 * * *',
  run: runDailyPmMonitor,
};

registerBackgroundAgent(dailyPmMonitorAgent);
export { dailyPmMonitorAgent };
