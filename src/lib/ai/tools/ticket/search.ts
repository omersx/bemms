/**
 * BEMMS AI Tool — Ticket Search
 *
 * Search service tickets by text, status, priority, type, device, or department.
 */

import { z } from 'zod';
import { aliasedTable, and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  serviceTickets, devices, deviceModels, locations, departments, hospitals, users,
} from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';
import { buildTicketConditions } from './filters';

const inputSchema = z.object({
  text: z.string().max(200).optional(),
  statusCode: z.string().max(30).optional(),
  priorityCode: z.string().max(20).optional(),
  ticketType: z.string().max(50).optional(),
  deviceId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  assignedEngineerId: z.string().uuid().optional(),
  dateFrom: z.string().max(40).optional(),
  dateTo: z.string().max(40).optional(),
  sortBy: z.enum(['newest', 'oldest']).default('newest'),
  offset: z.number().int().min(0).max(10000).default(0),
  limit: z.number().int().min(1).max(50).default(10),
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
    deviceAssetNumber: string | null;
    deviceSerialNumber: string | null;
    deviceModel: string | null;
    deviceLocation: string | null;
    department: string | null;
    hospital: string | null;
    assignedEngineer: string | null;
    reportedBy: string | null;
    triagedBy: string | null;
    resolvedBy: string | null;
    closedBy: string | null;
    reportedAt: string;
    triagedAt: string | null;
    resolvedAt: string | null;
    closedAt: string | null;
    url: string;
  }>;
  totalFound: number;
  totalMatching: number;
  offset: number;
  truncated: boolean;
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

    const { conditions, error } = buildTicketConditions(scope, input);
    if (error) {
      return { success: false, error };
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

    const whereClause = and(...conditions);
    const assignedEngineerUser = aliasedTable(users, 'ticket_assigned_engineer');
    const reporterUser = aliasedTable(users, 'ticket_reporter');
    const triagedByUser = aliasedTable(users, 'ticket_triaged_by');
    const resolvedByUser = aliasedTable(users, 'ticket_resolved_by');
    const closedByUser = aliasedTable(users, 'ticket_closed_by');
    const deviceLocation = aliasedTable(locations, 'ticket_device_location');
    const orderClause =
      input.sortBy === 'oldest'
        ? asc(serviceTickets.reportedAt)
        : desc(serviceTickets.reportedAt);

    const [countRow] = await db
      .select({ totalMatching: sql<number>`count(*)::int` })
      .from(serviceTickets)
      .where(whereClause);

    const totalMatching = Number(countRow?.totalMatching ?? 0);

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
        deviceAssetNumber: devices.assetNumber,
        deviceSerialNumber: devices.serialNumber,
        deviceModelName: deviceModels.modelName,
        deviceModelNameFree: devices.modelNameFree,
        deviceLocationName: deviceLocation.name,
        deviceExactLocation: devices.exactLocationDescription,
        ticketExactLocation: serviceTickets.exactLocationDescription,
        departmentName: departments.name,
        hospitalName: hospitals.name,
        assignedEngineerName: assignedEngineerUser.fullName,
        reportedByName: reporterUser.fullName,
        triagedByName: triagedByUser.fullName,
        resolvedByName: resolvedByUser.fullName,
        closedByName: closedByUser.fullName,
        reportedAt: serviceTickets.reportedAt,
        triagedAt: serviceTickets.triagedAt,
        resolvedAt: serviceTickets.resolvedAt,
        closedAt: serviceTickets.closedAt,
      })
      .from(serviceTickets)
      .leftJoin(devices, eq(serviceTickets.deviceId, devices.id))
      .leftJoin(deviceModels, eq(devices.deviceModelId, deviceModels.id))
      .leftJoin(deviceLocation, eq(devices.locationId, deviceLocation.id))
      .leftJoin(departments, eq(serviceTickets.departmentId, departments.id))
      .leftJoin(hospitals, eq(serviceTickets.hospitalId, hospitals.id))
      .leftJoin(assignedEngineerUser, eq(serviceTickets.assignedEngineerUserId, assignedEngineerUser.id))
      .leftJoin(reporterUser, eq(serviceTickets.reportedByUserId, reporterUser.id))
      .leftJoin(triagedByUser, eq(serviceTickets.triagedByUserId, triagedByUser.id))
      .leftJoin(resolvedByUser, eq(serviceTickets.resolvedByUserId, resolvedByUser.id))
      .leftJoin(closedByUser, eq(serviceTickets.closedByUserId, closedByUser.id))
      .where(whereClause)
      .orderBy(orderClause)
      .limit(input.limit)
      .offset(input.offset);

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
        deviceAssetNumber: r.deviceAssetNumber ?? null,
        deviceSerialNumber: r.deviceSerialNumber ?? null,
        deviceModel: r.deviceModelName || r.deviceModelNameFree || null,
        deviceLocation: r.deviceLocationName || r.deviceExactLocation || r.ticketExactLocation || null,
        department: r.departmentName,
        hospital: r.hospitalName,
        assignedEngineer: r.assignedEngineerName,
        reportedBy: r.reportedByName,
        triagedBy: r.triagedByName,
        resolvedBy: r.resolvedByName,
        closedBy: r.closedByName,
        reportedAt: r.reportedAt.toISOString(),
        triagedAt: r.triagedAt?.toISOString() ?? null,
        resolvedAt: r.resolvedAt?.toISOString() ?? null,
        closedAt: r.closedAt?.toISOString() ?? null,
        url: `/tickets/${r.id}`,
      })),
      totalFound: rows.length,
      totalMatching,
      offset: input.offset,
      truncated: input.offset + rows.length < totalMatching,
    };

    return {
      success: true,
      data: result,
      sourceRecordIds: rows.map((r) => r.id),
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Ticket search failed';
    return { success: false, error: message };
  }
}

const ticketSearchTool: ToolDefinition<TicketSearchInput, TicketSearchResult> = {
  name: 'ticket.search',
  description:
    'Search helpdesk service tickets by text, status, priority, type, device, department, assigned engineer, or date range. ' +
    'Supports sorting (newest/oldest), pagination (limit up to 50 + offset), and returns totalMatching/truncated, ' +
    'unit identity (deviceAssetNumber, deviceSerialNumber, deviceModel, deviceLocation), and full actor attribution ' +
    '(reportedBy, triagedBy, assignedEngineer, resolvedBy, closedBy).',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeTicketSearch,
};

registerTool(ticketSearchTool);
export { ticketSearchTool };
