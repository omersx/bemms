/**
 * BEMMS AI Tool — Engineer Activity Timeline
 *
 * Returns a unified, newest-first timeline of an engineer's recent activity
 * across service tickets, maintenance tasks, maintenance records, device
 * status/location changes, engineer rounds, and electronic signatures.
 *
 * Security invariants:
 * - Target engineer must belong to the caller's organization.
 * - Every underlying query enforces the caller's hospital/department scope
 *   so restricted users never see activity outside their authorized scope.
 */

import { z } from 'zod';
import { and, desc, eq, gte, inArray, lte, or, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  deviceLocationHistory,
  devices,
  deviceStatusHistory,
  electronicSignatures,
  engineerRounds,
  maintenanceRecords,
  maintenanceTasks,
  serviceTickets,
  users,
} from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import { parseDateBoundary } from '../ticket/filters';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';

export const ENGINEER_ACTIVITY_TYPES = [
  'ticket',
  'maintenance_task',
  'maintenance_record',
  'device_change',
  'round',
  'signature',
] as const;

const inputSchema = z.object({
  engineerId: z.string().uuid(),
  types: z.array(z.enum(ENGINEER_ACTIVITY_TYPES)).min(1).max(6).optional(),
  dateFrom: z.string().max(40).optional(),
  dateTo: z.string().max(40).optional(),
  limit: z.number().int().min(1).max(50).default(15),
});

export type EngineerActivityInput = z.infer<typeof inputSchema>;
export type EngineerActivityType = (typeof ENGINEER_ACTIVITY_TYPES)[number];

export interface EngineerActivityItem {
  type: EngineerActivityType;
  action: string;
  timestamp: string;
  title: string;
  entityCode: string | null;
  deviceName: string | null;
  deviceId: string | null;
  status: string | null;
  url: string | null;
}

export interface EngineerActivityResult {
  engineer: {
    id: string;
    fullName: string;
    jobTitle: string | null;
  };
  activities: EngineerActivityItem[];
  totalReturned: number;
  dateRange: {
    from: string | null;
    to: string | null;
  };
}

function getLatestTicketActionForUser(
  row: {
    reportedByUserId: string;
    triagedByUserId: string | null;
    assignedEngineerUserId: string | null;
    resolvedByUserId: string | null;
    closedByUserId: string | null;
    reportedAt: Date;
    triagedAt: Date | null;
    assignedAt: Date | null;
    resolvedAt: Date | null;
    closedAt: Date | null;
    updatedAt: Date;
  },
  engineerId: string,
): { action: string; timestamp: Date } {
  const events: Array<{ action: string; timestamp: Date }> = [];

  if (row.closedByUserId === engineerId) {
    events.push({ action: 'Closed ticket', timestamp: row.closedAt ?? row.updatedAt });
  }
  if (row.resolvedByUserId === engineerId) {
    events.push({ action: 'Resolved ticket', timestamp: row.resolvedAt ?? row.updatedAt });
  }
  if (row.assignedEngineerUserId === engineerId) {
    events.push({ action: 'Assigned to ticket', timestamp: row.assignedAt ?? row.updatedAt });
  }
  if (row.triagedByUserId === engineerId) {
    events.push({ action: 'Triaged ticket', timestamp: row.triagedAt ?? row.updatedAt });
  }
  if (row.reportedByUserId === engineerId) {
    events.push({ action: 'Reported ticket', timestamp: row.reportedAt });
  }

  events.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  return events[0] ?? { action: 'Updated ticket', timestamp: row.updatedAt };
}

async function executeEngineerActivity(
  input: EngineerActivityInput,
  actor: SessionUser,
): Promise<ToolResult<EngineerActivityResult>> {
  try {
    const scope = await resolveUserKnowledgeScope(actor);
    if (!scope.organizationId) {
      return { success: false, error: 'No organization context' };
    }

    const fromDate = input.dateFrom ? parseDateBoundary(input.dateFrom, 'start') : null;
    if (input.dateFrom && !fromDate) {
      return {
        success: false,
        error: `Invalid dateFrom "${input.dateFrom}". Use YYYY-MM-DD or an ISO 8601 timestamp.`,
      };
    }

    const toDate = input.dateTo ? parseDateBoundary(input.dateTo, 'end') : null;
    if (input.dateTo && !toDate) {
      return {
        success: false,
        error: `Invalid dateTo "${input.dateTo}". Use YYYY-MM-DD or an ISO 8601 timestamp.`,
      };
    }

    // Verify target engineer exists in the caller's organization
    const [engineer] = await db
      .select({
        id: users.id,
        fullName: users.fullName,
        jobTitle: users.jobTitle,
      })
      .from(users)
      .where(
        and(
          eq(users.id, input.engineerId),
          eq(users.organizationId, scope.organizationId),
        ),
      )
      .limit(1);

    if (!engineer) {
      return { success: false, error: 'Engineer not found or not accessible' };
    }

    const enabledTypes = new Set<EngineerActivityType>(
      input.types && input.types.length > 0 ? input.types : ENGINEER_ACTIVITY_TYPES,
    );
    const perSourceLimit = Math.min(Math.max(input.limit, 10), 25);
    const tasks: Array<Promise<EngineerActivityItem[]>> = [];

    // 1. Service tickets
    if (enabledTypes.has('ticket')) {
      tasks.push(
        (async () => {
          const conds: SQL[] = [
            eq(serviceTickets.organizationId, scope.organizationId),
            or(
              eq(serviceTickets.reportedByUserId, engineer.id),
              eq(serviceTickets.triagedByUserId, engineer.id),
              eq(serviceTickets.assignedEngineerUserId, engineer.id),
              eq(serviceTickets.resolvedByUserId, engineer.id),
              eq(serviceTickets.closedByUserId, engineer.id),
            )!,
          ];
          if (!scope.isUnrestricted) {
            if (scope.hospitalIds.length > 0) conds.push(inArray(serviceTickets.hospitalId, scope.hospitalIds));
            if (scope.departmentIds.length > 0) conds.push(inArray(serviceTickets.departmentId, scope.departmentIds));
          }
          if (fromDate) conds.push(gte(serviceTickets.updatedAt, fromDate));
          if (toDate) conds.push(lte(serviceTickets.updatedAt, toDate));

          const rows = await db
            .select({
              id: serviceTickets.id,
              ticketNumber: serviceTickets.ticketNumber,
              title: serviceTickets.title,
              statusCode: serviceTickets.statusCode,
              deviceId: serviceTickets.deviceId,
              deviceName: devices.name,
              reportedByUserId: serviceTickets.reportedByUserId,
              triagedByUserId: serviceTickets.triagedByUserId,
              assignedEngineerUserId: serviceTickets.assignedEngineerUserId,
              resolvedByUserId: serviceTickets.resolvedByUserId,
              closedByUserId: serviceTickets.closedByUserId,
              reportedAt: serviceTickets.reportedAt,
              triagedAt: serviceTickets.triagedAt,
              assignedAt: serviceTickets.assignedAt,
              resolvedAt: serviceTickets.resolvedAt,
              closedAt: serviceTickets.closedAt,
              updatedAt: serviceTickets.updatedAt,
            })
            .from(serviceTickets)
            .leftJoin(devices, eq(serviceTickets.deviceId, devices.id))
            .where(and(...conds))
            .orderBy(desc(serviceTickets.updatedAt))
            .limit(perSourceLimit);

          return rows.map((r) => {
            const picked = getLatestTicketActionForUser(r, engineer.id);
            return {
              type: 'ticket' as const,
              action: picked.action,
              timestamp: picked.timestamp.toISOString(),
              title: r.title,
              entityCode: r.ticketNumber,
              deviceName: r.deviceName,
              deviceId: r.deviceId,
              status: r.statusCode,
              url: `/tickets/${r.id}`,
            };
          });
        })(),
      );
    }

    // 2. Maintenance tasks
    if (enabledTypes.has('maintenance_task')) {
      tasks.push(
        (async () => {
          const conds: SQL[] = [
            eq(maintenanceTasks.organizationId, scope.organizationId),
            eq(maintenanceTasks.assignedEngineerUserId, engineer.id),
          ];
          if (!scope.isUnrestricted) {
            if (scope.hospitalIds.length > 0) conds.push(inArray(maintenanceTasks.hospitalId, scope.hospitalIds));
            if (scope.departmentIds.length > 0) conds.push(inArray(maintenanceTasks.departmentId, scope.departmentIds));
          }
          if (fromDate) conds.push(gte(maintenanceTasks.updatedAt, fromDate));
          if (toDate) conds.push(lte(maintenanceTasks.updatedAt, toDate));

          const rows = await db
            .select({
              id: maintenanceTasks.id,
              taskNumber: maintenanceTasks.taskNumber,
              title: maintenanceTasks.title,
              statusCode: maintenanceTasks.statusCode,
              deviceId: maintenanceTasks.deviceId,
              deviceName: devices.name,
              completedAt: maintenanceTasks.completedAt,
              updatedAt: maintenanceTasks.updatedAt,
            })
            .from(maintenanceTasks)
            .leftJoin(devices, eq(maintenanceTasks.deviceId, devices.id))
            .where(and(...conds))
            .orderBy(desc(maintenanceTasks.updatedAt))
            .limit(perSourceLimit);

          return rows.map((r) => ({
            type: 'maintenance_task' as const,
            action: r.completedAt ? 'Completed maintenance task' : 'Assigned maintenance task',
            timestamp: (r.completedAt ?? r.updatedAt).toISOString(),
            title: r.title,
            entityCode: r.taskNumber,
            deviceName: r.deviceName,
            deviceId: r.deviceId,
            status: r.statusCode,
            url: `/maintenance/tasks/${r.id}`,
          }));
        })(),
      );
    }

    // 3. Maintenance records
    if (enabledTypes.has('maintenance_record')) {
      tasks.push(
        (async () => {
          const conds: SQL[] = [
            eq(maintenanceRecords.organizationId, scope.organizationId),
            eq(maintenanceRecords.createdByUserId, engineer.id),
          ];
          if (!scope.isUnrestricted) {
            if (scope.hospitalIds.length > 0) conds.push(inArray(devices.hospitalId, scope.hospitalIds));
            if (scope.departmentIds.length > 0) conds.push(inArray(devices.departmentId, scope.departmentIds));
          }
          if (fromDate) conds.push(gte(maintenanceRecords.completedAt, fromDate));
          if (toDate) conds.push(lte(maintenanceRecords.completedAt, toDate));

          const rows = await db
            .select({
              id: maintenanceRecords.id,
              recordNumber: maintenanceRecords.recordNumber,
              maintenanceType: maintenanceRecords.maintenanceType,
              finalResultCode: maintenanceRecords.finalResultCode,
              deviceId: maintenanceRecords.deviceId,
              deviceName: devices.name,
              completedAt: maintenanceRecords.completedAt,
            })
            .from(maintenanceRecords)
            .innerJoin(devices, eq(maintenanceRecords.deviceId, devices.id))
            .where(and(...conds))
            .orderBy(desc(maintenanceRecords.completedAt))
            .limit(perSourceLimit);

          return rows.map((r) => ({
            type: 'maintenance_record' as const,
            action: 'Logged maintenance record',
            timestamp: r.completedAt.toISOString(),
            title: r.maintenanceType.replace(/_/g, ' '),
            entityCode: r.recordNumber,
            deviceName: r.deviceName,
            deviceId: r.deviceId,
            status: r.finalResultCode,
            url: `/devices/${r.deviceId}`,
          }));
        })(),
      );
    }

    // 4. Device status & location changes
    if (enabledTypes.has('device_change')) {
      tasks.push(
        (async () => {
          const statusConds: SQL[] = [
            eq(deviceStatusHistory.organizationId, scope.organizationId),
            eq(deviceStatusHistory.changedByUserId, engineer.id),
          ];
          const locConds: SQL[] = [
            eq(deviceLocationHistory.organizationId, scope.organizationId),
            eq(deviceLocationHistory.changedByUserId, engineer.id),
          ];
          if (!scope.isUnrestricted) {
            if (scope.hospitalIds.length > 0) {
              statusConds.push(inArray(devices.hospitalId, scope.hospitalIds));
              locConds.push(inArray(devices.hospitalId, scope.hospitalIds));
            }
            if (scope.departmentIds.length > 0) {
              statusConds.push(inArray(devices.departmentId, scope.departmentIds));
              locConds.push(inArray(devices.departmentId, scope.departmentIds));
            }
          }
          if (fromDate) {
            statusConds.push(gte(deviceStatusHistory.effectiveAt, fromDate));
            locConds.push(gte(deviceLocationHistory.effectiveAt, fromDate));
          }
          if (toDate) {
            statusConds.push(lte(deviceStatusHistory.effectiveAt, toDate));
            locConds.push(lte(deviceLocationHistory.effectiveAt, toDate));
          }

          const [statusRows, locRows] = await Promise.all([
            db
              .select({
                deviceId: deviceStatusHistory.deviceId,
                deviceName: devices.name,
                internalCode: devices.internalCode,
                previousStatusCode: deviceStatusHistory.previousStatusCode,
                newStatusCode: deviceStatusHistory.newStatusCode,
                reason: deviceStatusHistory.reason,
                effectiveAt: deviceStatusHistory.effectiveAt,
              })
              .from(deviceStatusHistory)
              .innerJoin(devices, eq(deviceStatusHistory.deviceId, devices.id))
              .where(and(...statusConds))
              .orderBy(desc(deviceStatusHistory.effectiveAt))
              .limit(perSourceLimit),
            db
              .select({
                deviceId: deviceLocationHistory.deviceId,
                deviceName: devices.name,
                internalCode: devices.internalCode,
                transferReason: deviceLocationHistory.transferReason,
                effectiveAt: deviceLocationHistory.effectiveAt,
              })
              .from(deviceLocationHistory)
              .innerJoin(devices, eq(deviceLocationHistory.deviceId, devices.id))
              .where(and(...locConds))
              .orderBy(desc(deviceLocationHistory.effectiveAt))
              .limit(perSourceLimit),
          ]);

          return [
            ...statusRows.map((r) => ({
              type: 'device_change' as const,
              action: 'Changed device status',
              timestamp: r.effectiveAt.toISOString(),
              title: `${r.previousStatusCode ?? 'unknown'} → ${r.newStatusCode}${r.reason ? ` (${r.reason})` : ''}`,
              entityCode: r.internalCode,
              deviceName: r.deviceName,
              deviceId: r.deviceId,
              status: r.newStatusCode,
              url: `/devices/${r.deviceId}`,
            })),
            ...locRows.map((r) => ({
              type: 'device_change' as const,
              action: 'Transferred device location',
              timestamp: r.effectiveAt.toISOString(),
              title: r.transferReason.replace(/_/g, ' '),
              entityCode: r.internalCode,
              deviceName: r.deviceName,
              deviceId: r.deviceId,
              status: null,
              url: `/devices/${r.deviceId}`,
            })),
          ];
        })(),
      );
    }

    // 5. Engineer rounds
    if (enabledTypes.has('round')) {
      tasks.push(
        (async () => {
          const conds: SQL[] = [
            eq(engineerRounds.organizationId, scope.organizationId),
            eq(engineerRounds.engineerId, engineer.id),
          ];
          if (!scope.isUnrestricted && scope.hospitalIds.length > 0) {
            conds.push(inArray(engineerRounds.hospitalId, scope.hospitalIds));
          }
          if (fromDate) conds.push(gte(engineerRounds.updatedAt, fromDate));
          if (toDate) conds.push(lte(engineerRounds.updatedAt, toDate));

          const rows = await db
            .select({
              id: engineerRounds.id,
              roundDate: engineerRounds.roundDate,
              shiftType: engineerRounds.shiftType,
              status: engineerRounds.status,
              completedDepartments: engineerRounds.completedDepartments,
              totalDepartments: engineerRounds.totalDepartments,
              completedAt: engineerRounds.completedAt,
              startedAt: engineerRounds.startedAt,
              updatedAt: engineerRounds.updatedAt,
            })
            .from(engineerRounds)
            .where(and(...conds))
            .orderBy(desc(engineerRounds.updatedAt))
            .limit(perSourceLimit);

          return rows.map((r) => ({
            type: 'round' as const,
            action: r.status === 'completed' ? 'Completed daily round' : 'Conducted daily round',
            timestamp: (r.completedAt ?? r.startedAt ?? r.updatedAt).toISOString(),
            title: `${r.shiftType} round (${r.completedDepartments}/${r.totalDepartments} departments)`,
            entityCode: String(r.roundDate),
            deviceName: null,
            deviceId: null,
            status: r.status,
            url: '/rounds',
          }));
        })(),
      );
    }

    // 6. Electronic signatures (uses idx_signatures_signer index)
    if (enabledTypes.has('signature') && scope.isUnrestricted) {
      tasks.push(
        (async () => {
          const conds: SQL[] = [
            eq(electronicSignatures.organizationId, scope.organizationId),
            eq(electronicSignatures.signerUserId, engineer.id),
          ];
          if (fromDate) conds.push(gte(electronicSignatures.signedAt, fromDate));
          if (toDate) conds.push(lte(electronicSignatures.signedAt, toDate));

          const rows = await db
            .select({
              id: electronicSignatures.id,
              entityType: electronicSignatures.entityType,
              entityId: electronicSignatures.entityId,
              signaturePurpose: electronicSignatures.signaturePurpose,
              signatureStatus: electronicSignatures.signatureStatus,
              signedAt: electronicSignatures.signedAt,
            })
            .from(electronicSignatures)
            .where(and(...conds))
            .orderBy(desc(electronicSignatures.signedAt))
            .limit(perSourceLimit);

          return rows.map((r) => ({
            type: 'signature' as const,
            action: `Signed (${r.signaturePurpose})`,
            timestamp: r.signedAt.toISOString(),
            title: r.entityType.replace(/_/g, ' '),
            entityCode: null,
            deviceName: null,
            deviceId: null,
            status: r.signatureStatus,
            url: null,
          }));
        })(),
      );
    }

    const batches = await Promise.all(tasks);
    const merged = batches
      .flat()
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, input.limit);

    return {
      success: true,
      data: {
        engineer,
        activities: merged,
        totalReturned: merged.length,
        dateRange: {
          from: input.dateFrom ?? null,
          to: input.dateTo ?? null,
        },
      },
      sourceRecordIds: [engineer.id],
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Engineer activity query failed';
    return { success: false, error: message };
  }
}

const engineerActivityTool: ToolDefinition<EngineerActivityInput, EngineerActivityResult> = {
  name: 'engineer.activity',
  description:
    'Retrieve a chronological timeline of an engineer\'s latest activity across service tickets, maintenance tasks, ' +
    'maintenance records, device status/location changes, daily rounds, and electronic signatures. ' +
    'Call engineer_list first to resolve an engineer\'s name to their userId UUID.',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeEngineerActivity,
};

registerTool(engineerActivityTool);
export { engineerActivityTool };
