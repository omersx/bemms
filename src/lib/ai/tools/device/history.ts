/**
 * BEMMS AI Tool — Device History
 *
 * Retrieves the status change and location transfer history for a device.
 */

import { z } from 'zod';
import { eq, and, desc, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { devices, deviceStatusHistory, deviceLocationHistory, users } from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';

const inputSchema = z.object({
  deviceId: z.string().uuid(),
  limit: z.number().int().min(1).max(50).default(20),
});

type DeviceHistoryInput = z.infer<typeof inputSchema>;

interface DeviceHistoryResult {
  deviceId: string;
  deviceName: string;
  statusHistory: Array<{
    id: string;
    previousStatusCode: string | null;
    newStatusCode: string;
    reason: string | null;
    effectiveAt: string;
    changedBy: string | null;
  }>;
  locationHistory: Array<{
    id: string;
    transferReason: string;
    notes: string | null;
    effectiveAt: string;
    changedBy: string | null;
  }>;
}

async function executeDeviceHistory(
  input: DeviceHistoryInput,
  actor: SessionUser,
): Promise<ToolResult<DeviceHistoryResult>> {
  try {
    const scope = await resolveUserKnowledgeScope(actor);
    if (!scope.organizationId) {
      return { success: false, error: 'No organization context' };
    }

    // Verify device belongs to org and user scope
    const device = await db.query.devices.findFirst({
      where: and(
        eq(devices.id, input.deviceId),
        eq(devices.organizationId, scope.organizationId),
      ),
      columns: { id: true, name: true, hospitalId: true, departmentId: true },
    });

    if (!device) {
      return { success: false, error: 'Device not found or not accessible' };
    }

    // Scope check
    if (!scope.isUnrestricted) {
      if (scope.hospitalIds.length > 0 && !scope.hospitalIds.includes(device.hospitalId)) {
        return { success: false, error: 'Device not within your authorized scope' };
      }
      if (scope.departmentIds.length > 0 && !scope.departmentIds.includes(device.departmentId)) {
        return { success: false, error: 'Device not within your authorized scope' };
      }
    }

    // Fetch status history
    const statusRows = await db
      .select({
        id: deviceStatusHistory.id,
        previousStatusCode: deviceStatusHistory.previousStatusCode,
        newStatusCode: deviceStatusHistory.newStatusCode,
        reason: deviceStatusHistory.reason,
        effectiveAt: deviceStatusHistory.effectiveAt,
        changedByName: users.fullName,
      })
      .from(deviceStatusHistory)
      .leftJoin(users, eq(deviceStatusHistory.changedByUserId, users.id))
      .where(eq(deviceStatusHistory.deviceId, input.deviceId))
      .orderBy(desc(deviceStatusHistory.effectiveAt))
      .limit(input.limit);

    // Fetch location history
    const locationRows = await db
      .select({
        id: deviceLocationHistory.id,
        transferReason: deviceLocationHistory.transferReason,
        notes: deviceLocationHistory.notes,
        effectiveAt: deviceLocationHistory.effectiveAt,
        changedByName: users.fullName,
      })
      .from(deviceLocationHistory)
      .leftJoin(users, eq(deviceLocationHistory.changedByUserId, users.id))
      .where(eq(deviceLocationHistory.deviceId, input.deviceId))
      .orderBy(desc(deviceLocationHistory.effectiveAt))
      .limit(input.limit);

    const result: DeviceHistoryResult = {
      deviceId: device.id,
      deviceName: device.name,
      statusHistory: statusRows.map((r) => ({
        id: r.id,
        previousStatusCode: r.previousStatusCode,
        newStatusCode: r.newStatusCode,
        reason: r.reason,
        effectiveAt: r.effectiveAt.toISOString(),
        changedBy: r.changedByName,
      })),
      locationHistory: locationRows.map((r) => ({
        id: r.id,
        transferReason: r.transferReason,
        notes: r.notes,
        effectiveAt: r.effectiveAt.toISOString(),
        changedBy: r.changedByName,
      })),
    };

    return {
      success: true,
      data: result,
      sourceRecordIds: [device.id],
    };
  } catch (error: any) {
    return { success: false, error: error.message || 'Device history failed' };
  }
}

const deviceHistoryTool: ToolDefinition<DeviceHistoryInput, DeviceHistoryResult> = {
  name: 'device.history',
  description:
    'Retrieve the status change history and location transfer history for a specific device. ' +
    'Shows when and why status changed, and when the device was moved between departments or locations.',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeDeviceHistory,
};

registerTool(deviceHistoryTool);
export { deviceHistoryTool };
