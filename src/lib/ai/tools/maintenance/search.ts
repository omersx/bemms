/**
 * BEMMS AI Tool — Maintenance Task Search
 *
 * Search maintenance tasks by status, type, assignee, device, or department.
 */

import { z } from 'zod';
import { eq, and, or, ilike, inArray, lte, gte, desc } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  maintenanceTasks, devices, departments, hospitals, users,
} from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';

const inputSchema = z.object({
  text: z.string().max(200).optional(),
  statusCode: z.string().max(50).optional(),
  maintenanceType: z.string().max(50).optional(),
  priorityCode: z.string().max(20).optional(),
  deviceId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  assignedEngineerId: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(20).default(10),
});

type MaintenanceSearchInput = z.infer<typeof inputSchema>;

interface MaintenanceSearchResult {
  tasks: Array<{
    id: string;
    taskNumber: string;
    title: string;
    description: string | null;
    statusCode: string;
    maintenanceType: string;
    priorityCode: string | null;
    deviceName: string | null;
    deviceId: string;
    department: string | null;
    hospital: string | null;
    assignedEngineer: string | null;
    dueDate: string | null;
    completedAt: string | null;
    url: string;
  }>;
  totalFound: number;
}

async function executeMaintenanceSearch(
  input: MaintenanceSearchInput,
  actor: SessionUser,
): Promise<ToolResult<MaintenanceSearchResult>> {
  try {
    const scope = await resolveUserKnowledgeScope(actor);
    if (!scope.organizationId) {
      return { success: false, error: 'No organization context' };
    }

    const conditions = [eq(maintenanceTasks.organizationId, scope.organizationId)];

    if (!scope.isUnrestricted) {
      if (scope.hospitalIds.length > 0) {
        conditions.push(inArray(maintenanceTasks.hospitalId, scope.hospitalIds));
      }
      if (scope.departmentIds.length > 0) {
        conditions.push(inArray(maintenanceTasks.departmentId, scope.departmentIds));
      }
    }

    if (input.statusCode) {
      conditions.push(eq(maintenanceTasks.statusCode, input.statusCode as any));
    }
    if (input.maintenanceType) {
      conditions.push(eq(maintenanceTasks.maintenanceType, input.maintenanceType as any));
    }
    if (input.priorityCode) {
      conditions.push(eq(maintenanceTasks.priorityCode, input.priorityCode as any));
    }
    if (input.deviceId) {
      conditions.push(eq(maintenanceTasks.deviceId, input.deviceId));
    }
    if (input.departmentId) {
      conditions.push(eq(maintenanceTasks.departmentId, input.departmentId));
    }
    if (input.assignedEngineerId) {
      conditions.push(eq(maintenanceTasks.assignedEngineerUserId, input.assignedEngineerId));
    }
    if (input.text) {
      const pattern = `%${input.text}%`;
      conditions.push(
        or(
          ilike(maintenanceTasks.title, pattern),
          ilike(maintenanceTasks.taskNumber, pattern),
          ilike(maintenanceTasks.description, pattern),
        )!,
      );
    }

    const rows = await db
      .select({
        id: maintenanceTasks.id,
        taskNumber: maintenanceTasks.taskNumber,
        title: maintenanceTasks.title,
        description: maintenanceTasks.description,
        statusCode: maintenanceTasks.statusCode,
        maintenanceType: maintenanceTasks.maintenanceType,
        priorityCode: maintenanceTasks.priorityCode,
        deviceId: maintenanceTasks.deviceId,
        deviceName: devices.name,
        departmentName: departments.name,
        hospitalName: hospitals.name,
        assignedEngineerName: users.fullName,
        dueDate: maintenanceTasks.dueDate,
        completedAt: maintenanceTasks.completedAt,
      })
      .from(maintenanceTasks)
      .leftJoin(devices, eq(maintenanceTasks.deviceId, devices.id))
      .leftJoin(departments, eq(maintenanceTasks.departmentId, departments.id))
      .leftJoin(hospitals, eq(maintenanceTasks.hospitalId, hospitals.id))
      .leftJoin(users, eq(maintenanceTasks.assignedEngineerUserId, users.id))
      .where(and(...conditions))
      .orderBy(desc(maintenanceTasks.createdAt))
      .limit(input.limit);

    const result: MaintenanceSearchResult = {
      tasks: rows.map((r) => ({
        id: r.id,
        taskNumber: r.taskNumber,
        title: r.title,
        description: r.description,
        statusCode: r.statusCode,
        maintenanceType: r.maintenanceType,
        priorityCode: r.priorityCode,
        deviceId: r.deviceId,
        deviceName: r.deviceName,
        department: r.departmentName,
        hospital: r.hospitalName,
        assignedEngineer: r.assignedEngineerName,
        dueDate: r.dueDate?.toISOString() ?? null,
        completedAt: r.completedAt?.toISOString() ?? null,
        url: `/maintenance/tasks/${r.id}`,
      })),
      totalFound: rows.length,
    };

    return {
      success: true,
      data: result,
      sourceRecordIds: rows.map((r) => r.id),
    };
  } catch (error: any) {
    return { success: false, error: error.message || 'Maintenance search failed' };
  }
}

const maintenanceSearchTool: ToolDefinition<MaintenanceSearchInput, MaintenanceSearchResult> = {
  name: 'maintenance.search',
  description:
    'Search maintenance tasks by text, status, type, priority, device, department, or assigned engineer. ' +
    'Returns task details including device, assignee, dates, and status.',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeMaintenanceSearch,
};

registerTool(maintenanceSearchTool);
export { maintenanceSearchTool };
