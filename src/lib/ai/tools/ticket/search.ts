/**
 * BEMMS AI Tool — Ticket Search
 *
 * Search service tickets by text, status, priority, type, device, or department.
 */

import { z } from 'zod';
import { eq, and, or, ilike, inArray, desc } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  serviceTickets, devices, departments, hospitals, users,
} from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';

const inputSchema = z.object({
  text: z.string().max(200).optional(),
  statusCode: z.string().max(30).optional(),
  priorityCode: z.string().max(20).optional(),
  ticketType: z.string().max(50).optional(),
  deviceId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  assignedEngineerId: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(20).default(10),
});

type TicketSearchInput = z.infer<typeof inputSchema>;

interface TicketSearchResult {
  tickets: Array<{
    id: string;
    ticketNumber: string;
    title: string;
    description: string;
    statusCode: string;
    priorityCode: string;
    ticketType: string;
    reportedImpact: string;
    deviceName: string | null;
    deviceId: string | null;
    department: string | null;
    hospital: string | null;
    assignedEngineer: string | null;
    reportedBy: string | null;
    reportedAt: string;
    resolvedAt: string | null;
    url: string;
  }>;
  totalFound: number;
}

async function executeTicketSearch(
  input: TicketSearchInput,
  actor: SessionUser,
): Promise<ToolResult<TicketSearchResult>> {
  try {
    const scope = await resolveUserKnowledgeScope(actor);
    if (!scope.organizationId) {
      return { success: false, error: 'No organization context' };
    }

    const conditions = [eq(serviceTickets.organizationId, scope.organizationId)];

    if (!scope.isUnrestricted) {
      if (scope.hospitalIds.length > 0) {
        conditions.push(inArray(serviceTickets.hospitalId, scope.hospitalIds));
      }
      if (scope.departmentIds.length > 0) {
        conditions.push(inArray(serviceTickets.departmentId, scope.departmentIds));
      }
    }

    if (input.statusCode) {
      conditions.push(eq(serviceTickets.statusCode, input.statusCode as any));
    }
    if (input.priorityCode) {
      conditions.push(eq(serviceTickets.priorityCode, input.priorityCode as any));
    }
    if (input.ticketType) {
      conditions.push(eq(serviceTickets.ticketType, input.ticketType as any));
    }
    if (input.deviceId) {
      conditions.push(eq(serviceTickets.deviceId, input.deviceId));
    }
    if (input.departmentId) {
      conditions.push(eq(serviceTickets.departmentId, input.departmentId));
    }
    if (input.assignedEngineerId) {
      conditions.push(eq(serviceTickets.assignedEngineerUserId, input.assignedEngineerId));
    }
    if (input.text) {
      const pattern = `%${input.text}%`;
      conditions.push(
        or(
          ilike(serviceTickets.title, pattern),
          ilike(serviceTickets.ticketNumber, pattern),
          ilike(serviceTickets.description, pattern),
        )!,
      );
    }

    const reporterAlias = users;

    const rows = await db
      .select({
        id: serviceTickets.id,
        ticketNumber: serviceTickets.ticketNumber,
        title: serviceTickets.title,
        description: serviceTickets.description,
        statusCode: serviceTickets.statusCode,
        priorityCode: serviceTickets.priorityCode,
        ticketType: serviceTickets.ticketType,
        reportedImpact: serviceTickets.reportedImpact,
        deviceId: serviceTickets.deviceId,
        deviceName: devices.name,
        departmentName: departments.name,
        hospitalName: hospitals.name,
        reportedAt: serviceTickets.reportedAt,
        resolvedAt: serviceTickets.resolvedAt,
      })
      .from(serviceTickets)
      .leftJoin(devices, eq(serviceTickets.deviceId, devices.id))
      .leftJoin(departments, eq(serviceTickets.departmentId, departments.id))
      .leftJoin(hospitals, eq(serviceTickets.hospitalId, hospitals.id))
      .where(and(...conditions))
      .orderBy(desc(serviceTickets.reportedAt))
      .limit(input.limit);

    const result: TicketSearchResult = {
      tickets: rows.map((r) => ({
        id: r.id,
        ticketNumber: r.ticketNumber,
        title: r.title,
        description: r.description,
        statusCode: r.statusCode,
        priorityCode: r.priorityCode,
        ticketType: r.ticketType,
        reportedImpact: r.reportedImpact,
        deviceName: r.deviceName,
        deviceId: r.deviceId,
        department: r.departmentName,
        hospital: r.hospitalName,
        assignedEngineer: null,
        reportedBy: null,
        reportedAt: r.reportedAt.toISOString(),
        resolvedAt: r.resolvedAt?.toISOString() ?? null,
        url: `/tickets/${r.id}`,
      })),
      totalFound: rows.length,
    };

    return {
      success: true,
      data: result,
      sourceRecordIds: rows.map((r) => r.id),
    };
  } catch (error: any) {
    return { success: false, error: error.message || 'Ticket search failed' };
  }
}

const ticketSearchTool: ToolDefinition<TicketSearchInput, TicketSearchResult> = {
  name: 'ticket.search',
  description:
    'Search helpdesk service tickets by text, status, priority, type, device, department, or assigned engineer. ' +
    'Returns ticket details including device, reporter, dates, and resolution status.',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeTicketSearch,
};

registerTool(ticketSearchTool);
export { ticketSearchTool };
