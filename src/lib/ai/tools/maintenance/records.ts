/**
 * BEMMS AI Tool — Maintenance Records Lookup
 *
 * Returns maintenance records (including non-finalized/in-progress logs) with
 * exact performer (`createdBy`) and active electronic signature attribution
 * (`signers[]`) so Copilot can accurately answer "which engineer performed
 * maintenance on device X?" even when task assignee differs from the performer.
 */

import { z } from 'zod';
import { and, desc, eq, gte, inArray, lte, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  devices,
  electronicSignatures,
  maintenanceRecords,
  maintenanceTasks,
  users,
} from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import { parseDateBoundary } from '../ticket/filters';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';

const inputSchema = z.object({
  deviceId: z.string().uuid().optional(),
  serviceTicketId: z.string().uuid().optional(),
  performedByUserId: z.string().uuid().optional(),
  dateFrom: z.string().max(40).optional(),
  dateTo: z.string().max(40).optional(),
  limit: z.number().int().min(1).max(30).default(10),
});

export type MaintenanceRecordsInput = z.infer<typeof inputSchema>;

export interface MaintenanceRecordSigner {
  purpose: string;
  signerName: string;
  signerRole: string;
  signedAt: string;
}

export interface MaintenanceRecordItem {
  id: string;
  recordNumber: string;
  maintenanceType: string;
  technicalCategory: string | null;
  finalResultCode: string;
  finalDeviceStatusCode: string;
  isFinalized: boolean;
  deviceId: string;
  deviceName: string;
  deviceCode: string;
  taskNumber: string;
  performedBy: string | null;
  diagnosis: string | null;
  workPerformed: string | null;
  completedAt: string;
  signers: MaintenanceRecordSigner[];
  url: string;
}

export interface MaintenanceRecordsResult {
  records: MaintenanceRecordItem[];
  totalFound: number;
}

async function executeMaintenanceRecords(
  input: MaintenanceRecordsInput,
  actor: SessionUser,
): Promise<ToolResult<MaintenanceRecordsResult>> {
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

    const conditions: SQL[] = [eq(maintenanceRecords.organizationId, scope.organizationId)];

    if (!scope.isUnrestricted) {
      if (scope.hospitalIds.length > 0) {
        conditions.push(inArray(devices.hospitalId, scope.hospitalIds));
      }
      if (scope.departmentIds.length > 0) {
        conditions.push(inArray(devices.departmentId, scope.departmentIds));
      }
    }

    if (input.deviceId) conditions.push(eq(maintenanceRecords.deviceId, input.deviceId));
    if (input.serviceTicketId) conditions.push(eq(maintenanceRecords.serviceTicketId, input.serviceTicketId));
    if (input.performedByUserId) conditions.push(eq(maintenanceRecords.createdByUserId, input.performedByUserId));
    if (fromDate) conditions.push(gte(maintenanceRecords.completedAt, fromDate));
    if (toDate) conditions.push(lte(maintenanceRecords.completedAt, toDate));

    const rows = await db
      .select({
        id: maintenanceRecords.id,
        recordNumber: maintenanceRecords.recordNumber,
        maintenanceType: maintenanceRecords.maintenanceType,
        technicalCategory: maintenanceRecords.technicalCategory,
        finalResultCode: maintenanceRecords.finalResultCode,
        finalDeviceStatusCode: maintenanceRecords.finalDeviceStatusCode,
        isFinalized: maintenanceRecords.isFinalized,
        deviceId: maintenanceRecords.deviceId,
        deviceName: devices.name,
        deviceCode: devices.internalCode,
        taskNumber: maintenanceTasks.taskNumber,
        performedByName: users.fullName,
        diagnosis: maintenanceRecords.diagnosis,
        workPerformed: maintenanceRecords.workPerformed,
        completedAt: maintenanceRecords.completedAt,
      })
      .from(maintenanceRecords)
      .innerJoin(devices, eq(maintenanceRecords.deviceId, devices.id))
      .innerJoin(maintenanceTasks, eq(maintenanceRecords.maintenanceTaskId, maintenanceTasks.id))
      .leftJoin(users, eq(maintenanceRecords.createdByUserId, users.id))
      .where(and(...conditions))
      .orderBy(desc(maintenanceRecords.completedAt))
      .limit(input.limit);

    // Attach active electronic signatures for each returned maintenance record
    const signersByRecordId = new Map<string, MaintenanceRecordSigner[]>();
    if (rows.length > 0) {
      const recordIds = rows.map((r) => r.id);
      const sigRows = await db
        .select({
          entityId: electronicSignatures.entityId,
          signaturePurpose: electronicSignatures.signaturePurpose,
          signerNameSnapshot: electronicSignatures.signerNameSnapshot,
          signerRoleSnapshot: electronicSignatures.signerRoleSnapshot,
          signedAt: electronicSignatures.signedAt,
        })
        .from(electronicSignatures)
        .where(
          and(
            eq(electronicSignatures.organizationId, scope.organizationId),
            eq(electronicSignatures.entityType, 'maintenance_record'),
            eq(electronicSignatures.signatureStatus, 'active'),
            inArray(electronicSignatures.entityId, recordIds),
          ),
        );

      for (const sig of sigRows) {
        const list = signersByRecordId.get(sig.entityId) ?? [];
        list.push({
          purpose: sig.signaturePurpose,
          signerName: sig.signerNameSnapshot,
          signerRole: sig.signerRoleSnapshot,
          signedAt: sig.signedAt.toISOString(),
        });
        signersByRecordId.set(sig.entityId, list);
      }
    }

    const records: MaintenanceRecordItem[] = rows.map((r) => ({
      id: r.id,
      recordNumber: r.recordNumber,
      maintenanceType: r.maintenanceType,
      technicalCategory: r.technicalCategory,
      finalResultCode: r.finalResultCode,
      finalDeviceStatusCode: r.finalDeviceStatusCode,
      isFinalized: r.isFinalized,
      deviceId: r.deviceId,
      deviceName: r.deviceName,
      deviceCode: r.deviceCode,
      taskNumber: r.taskNumber,
      performedBy: r.performedByName,
      diagnosis: r.diagnosis,
      workPerformed: r.workPerformed,
      completedAt: r.completedAt.toISOString(),
      signers: signersByRecordId.get(r.id) ?? [],
      url: `/devices/${r.deviceId}`,
    }));

    return {
      success: true,
      data: {
        records,
        totalFound: records.length,
      },
      sourceRecordIds: records.map((r) => r.id),
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Maintenance records lookup failed';
    return { success: false, error: message };
  }
}

const maintenanceRecordsTool: ToolDefinition<MaintenanceRecordsInput, MaintenanceRecordsResult> = {
  name: 'maintenance.records',
  description:
    'Look up maintenance records with exact performer (createdBy) and active electronic signature attribution (signers). ' +
    'Use this to answer which engineer performed, logged, or signed maintenance for a specific device or ticket.',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeMaintenanceRecords,
};

registerTool(maintenanceRecordsTool);
export { maintenanceRecordsTool };
