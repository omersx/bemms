/**
 * BEMMS AI Tool — Overdue Maintenance
 *
 * Finds maintenance tasks that are past their due date and not yet completed.
 */

import { z } from 'zod';
import { eq, and, lt, notInArray, inArray, desc } from 'drizzle-orm';
import { db } from '@/lib/db';
import { maintenanceTasks, devices, departments, hospitals, users } from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';

const inputSchema = z.object({
  departmentId: z.string().uuid().optional(),
  deviceId: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

type OverdueInput = z.infer<typeof inputSchema>;

interface OverdueResult {
  overdueTasks: Array<{
    id: string;
    taskNumber: string;
    title: string;
    maintenanceType: string;
    priorityCode: string | null;
    dueDate: string;
    daysOverdue: number;
    deviceName: string | null;
    deviceId: string;
    department: string | null;
    hospital: string | null;
    assignedEngineer: string | null;
    statusCode: string;
    url: string;
  }>;
  totalOverdue: number;
}

async function executeOverdue(
  input: OverdueInput,
  actor: SessionUser,
): Promise<ToolResult<OverdueResult>> {
  try {
    const scope = await resolveUserKnowledgeScope(actor);
    if (!scope.organizationId) {
      return { success: false, error: 'No organization context' };
    }

    const now = new Date();
    const closedStatuses = ['closed', 'cancelled'] as const;

    const conditions = [
      eq(maintenanceTasks.organizationId, scope.organizationId),
      lt(maintenanceTasks.dueDate, now),
      notInArray(maintenanceTasks.statusCode, [...closedStatuses]),
    ];

    if (!scope.isUnrestricted) {
      if (scope.hospitalIds.length > 0) {
        conditions.push(inArray(maintenanceTasks.hospitalId, scope.hospitalIds));
      }
      if (scope.departmentIds.length > 0) {
        conditions.push(inArray(maintenanceTasks.departmentId, scope.departmentIds));
      }
    }

    if (input.departmentId) {
      conditions.push(eq(maintenanceTasks.departmentId, input.departmentId));
    }
    if (input.deviceId) {
      conditions.push(eq(maintenanceTasks.deviceId, input.deviceId));
    }

    const rows = await db
      .select({
        id: maintenanceTasks.id,
        taskNumber: maintenanceTasks.taskNumber,
        title: maintenanceTasks.title,
        maintenanceType: maintenanceTasks.maintenanceType,
        priorityCode: maintenanceTasks.priorityCode,
        dueDate: maintenanceTasks.dueDate,
        deviceId: maintenanceTasks.deviceId,
        statusCode: maintenanceTasks.statusCode,
        deviceName: devices.name,
        departmentName: departments.name,
        hospitalName: hospitals.name,
        assignedEngineerName: users.fullName,
      })
      .from(maintenanceTasks)
      .leftJoin(devices, eq(maintenanceTasks.deviceId, devices.id))
      .leftJoin(departments, eq(maintenanceTasks.departmentId, departments.id))
      .leftJoin(hospitals, eq(maintenanceTasks.hospitalId, hospitals.id))
      .leftJoin(users, eq(maintenanceTasks.assignedEngineerUserId, users.id))
      .where(and(...conditions))
      .orderBy(maintenanceTasks.dueDate)
      .limit(input.limit);

    const result: OverdueResult = {
      overdueTasks: rows.map((r) => {
        const dueDate = r.dueDate!;
        const daysOverdue = Math.floor((now.getTime() - dueDate.getTime()) / (1000 * 60 * 60 * 24));
        return {
          id: r.id,
          taskNumber: r.taskNumber,
          title: r.title,
          maintenanceType: r.maintenanceType,
          priorityCode: r.priorityCode,
          dueDate: dueDate.toISOString(),
          daysOverdue,
          deviceName: r.deviceName,
          deviceId: r.deviceId,
          department: r.departmentName,
          hospital: r.hospitalName,
          assignedEngineer: r.assignedEngineerName,
          statusCode: r.statusCode,
          url: `/maintenance/tasks/${r.id}`,
        };
      }),
      totalOverdue: rows.length,
    };

    return {
      success: true,
      data: result,
      sourceRecordIds: rows.map((r) => r.id),
    };
  } catch (error: any) {
    return { success: false, error: error.message || 'Overdue search failed' };
  }
}

const maintenanceOverdueTool: ToolDefinition<OverdueInput, OverdueResult> = {
  name: 'maintenance.overdue',
  description:
    'Find maintenance tasks that are past their due date and still open. ' +
    'Returns overdue tasks with days overdue, device, and assignee details. ' +
    'Useful for PM compliance monitoring and workload assessment.',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeOverdue,
};

registerTool(maintenanceOverdueTool);
export { maintenanceOverdueTool };
