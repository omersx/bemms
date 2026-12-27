/**
 * BEMMS AI Tool — Ticket Analytics & Frequency Stats
 *
 * Aggregates helpdesk service tickets directly in PostgreSQL using COUNT(*) and
 * GROUP BY so Copilot can accurately answer frequency and breakdown questions
 * ("which device has the most tickets?", "which department reports the most issues?")
 * across arbitrarily large ticket histories within the user's authorized scope.
 */

import { z } from 'zod';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { departments, devices, serviceTickets } from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';
import { buildTicketConditions } from './filters';

export const TICKET_STATS_GROUP_BY = [
  'device',
  'department',
  'status',
  'priority',
  'problem_category',
] as const;

const inputSchema = z.object({
  groupBy: z.enum(TICKET_STATS_GROUP_BY).default('device'),
  departmentId: z.string().uuid().optional(),
  deviceId: z.string().uuid().optional(),
  statusCode: z.string().max(30).optional(),
  priorityCode: z.string().max(20).optional(),
  ticketType: z.string().max(50).optional(),
  dateFrom: z.string().max(40).optional(),
  dateTo: z.string().max(40).optional(),
  limit: z.number().int().min(1).max(50).default(10),
});

export type TicketStatsInput = z.infer<typeof inputSchema>;

export interface TicketStatsBucket {
  key: string;
  label: string;
  code: string | null;
  count: number;
  openCount: number;
  percentage: number;
  latestReportedAt: string | null;
  url: string | null;
}

export interface TicketStatsResult {
  groupBy: TicketStatsInput['groupBy'];
  totalTickets: number;
  totalOpenTickets: number;
  totalGroups: number;
  truncated: boolean;
  buckets: TicketStatsBucket[];
  dateRange: {
    from: string | null;
    to: string | null;
  };
}

function roundPercentage(count: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((count / total) * 1000) / 10;
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

async function executeTicketStats(
  input: TicketStatsInput,
  actor: SessionUser,
): Promise<ToolResult<TicketStatsResult>> {
  try {
    const scope = await resolveUserKnowledgeScope(actor);
    if (!scope.organizationId) {
      return { success: false, error: 'No organization context' };
    }

    const { conditions, error } = buildTicketConditions(scope, input);
    if (error) {
      return { success: false, error };
    }

    const whereClause = and(...conditions);
    const openCountExpr = sql<number>`count(*) filter (where ${serviceTickets.statusCode} not in ('resolved', 'closed', 'cancelled'))::int`;
    const totalCountExpr = sql<number>`count(*)::int`;
    const latestExpr = sql<Date | null>`max(${serviceTickets.reportedAt})`;

    // 1. Exact totals across the entire filtered scope
    const [totalsRow] = await db
      .select({
        totalTickets: totalCountExpr,
        totalOpenTickets: openCountExpr,
      })
      .from(serviceTickets)
      .where(whereClause);

    const totalTickets = Number(totalsRow?.totalTickets ?? 0);
    const totalOpenTickets = Number(totalsRow?.totalOpenTickets ?? 0);

    if (totalTickets === 0) {
      return {
        success: true,
        data: {
          groupBy: input.groupBy,
          totalTickets: 0,
          totalOpenTickets: 0,
          totalGroups: 0,
          truncated: false,
          buckets: [],
          dateRange: {
            from: input.dateFrom ?? null,
            to: input.dateTo ?? null,
          },
        },
        sourceRecordIds: [],
      };
    }

    // 2. Dimension-specific SQL GROUP BY
    let rawBuckets: Array<{
      key: string | null;
      label: string | null;
      code: string | null;
      count: number;
      openCount: number;
      latestReportedAt: Date | string | null;
    }> = [];
    let totalGroups = 0;

    switch (input.groupBy) {
      case 'device': {
        const [groupCountRow] = await db
          .select({
            groups: sql<number>`count(distinct coalesce(${serviceTickets.deviceId}::text, 'unassigned'))::int`,
          })
          .from(serviceTickets)
          .where(whereClause);
        totalGroups = Number(groupCountRow?.groups ?? 0);

        rawBuckets = await db
          .select({
            key: serviceTickets.deviceId,
            label: devices.name,
            code: devices.internalCode,
            count: totalCountExpr,
            openCount: openCountExpr,
            latestReportedAt: latestExpr,
          })
          .from(serviceTickets)
          .leftJoin(devices, eq(serviceTickets.deviceId, devices.id))
          .where(whereClause)
          .groupBy(serviceTickets.deviceId, devices.name, devices.internalCode)
          .orderBy(desc(sql`count(*)`), desc(sql`max(${serviceTickets.reportedAt})`))
          .limit(input.limit);
        break;
      }

      case 'department': {
        const [groupCountRow] = await db
          .select({
            groups: sql<number>`count(distinct ${serviceTickets.departmentId})::int`,
          })
          .from(serviceTickets)
          .where(whereClause);
        totalGroups = Number(groupCountRow?.groups ?? 0);

        rawBuckets = await db
          .select({
            key: serviceTickets.departmentId,
            label: departments.name,
            code: departments.code,
            count: totalCountExpr,
            openCount: openCountExpr,
            latestReportedAt: latestExpr,
          })
          .from(serviceTickets)
          .leftJoin(departments, eq(serviceTickets.departmentId, departments.id))
          .where(whereClause)
          .groupBy(serviceTickets.departmentId, departments.name, departments.code)
          .orderBy(desc(sql`count(*)`), desc(sql`max(${serviceTickets.reportedAt})`))
          .limit(input.limit);
        break;
      }

      case 'status': {
        const [groupCountRow] = await db
          .select({
            groups: sql<number>`count(distinct ${serviceTickets.statusCode})::int`,
          })
          .from(serviceTickets)
          .where(whereClause);
        totalGroups = Number(groupCountRow?.groups ?? 0);

        rawBuckets = await db
          .select({
            key: sql<string>`${serviceTickets.statusCode}::text`,
            label: sql<string>`${serviceTickets.statusCode}::text`,
            code: sql<null>`null`,
            count: totalCountExpr,
            openCount: openCountExpr,
            latestReportedAt: latestExpr,
          })
          .from(serviceTickets)
          .where(whereClause)
          .groupBy(serviceTickets.statusCode)
          .orderBy(desc(sql`count(*)`), desc(sql`max(${serviceTickets.reportedAt})`))
          .limit(input.limit);
        break;
      }

      case 'priority': {
        const [groupCountRow] = await db
          .select({
            groups: sql<number>`count(distinct ${serviceTickets.priorityCode})::int`,
          })
          .from(serviceTickets)
          .where(whereClause);
        totalGroups = Number(groupCountRow?.groups ?? 0);

        rawBuckets = await db
          .select({
            key: sql<string>`${serviceTickets.priorityCode}::text`,
            label: sql<string>`${serviceTickets.priorityCode}::text`,
            code: sql<null>`null`,
            count: totalCountExpr,
            openCount: openCountExpr,
            latestReportedAt: latestExpr,
          })
          .from(serviceTickets)
          .where(whereClause)
          .groupBy(serviceTickets.priorityCode)
          .orderBy(desc(sql`count(*)`), desc(sql`max(${serviceTickets.reportedAt})`))
          .limit(input.limit);
        break;
      }

      case 'problem_category': {
        const [groupCountRow] = await db
          .select({
            groups: sql<number>`count(distinct coalesce(${serviceTickets.reportedProblemCategory}::text, 'unspecified'))::int`,
          })
          .from(serviceTickets)
          .where(whereClause);
        totalGroups = Number(groupCountRow?.groups ?? 0);

        rawBuckets = await db
          .select({
            key: sql<string | null>`${serviceTickets.reportedProblemCategory}::text`,
            label: sql<string | null>`${serviceTickets.reportedProblemCategory}::text`,
            code: sql<null>`null`,
            count: totalCountExpr,
            openCount: openCountExpr,
            latestReportedAt: latestExpr,
          })
          .from(serviceTickets)
          .where(whereClause)
          .groupBy(serviceTickets.reportedProblemCategory)
          .orderBy(desc(sql`count(*)`), desc(sql`max(${serviceTickets.reportedAt})`))
          .limit(input.limit);
        break;
      }
    }

    const buckets: TicketStatsBucket[] = rawBuckets.map((row) => {
      const count = Number(row.count);
      const openCount = Number(row.openCount);
      const fallbackKey = input.groupBy === 'device' ? 'unassigned' : 'unspecified';
      const fallbackLabel =
        input.groupBy === 'device' ? 'Unassigned / Non-device ticket' : 'Unspecified';
      const key = row.key ?? fallbackKey;
      const label = row.label ?? fallbackLabel;

      const url =
        input.groupBy === 'device' && row.key
          ? `/devices/${row.key}`
          : input.groupBy === 'department' && row.key
            ? `/departments/${row.key}`
            : null;

      return {
        key,
        label,
        code: row.code ?? null,
        count,
        openCount,
        percentage: roundPercentage(count, totalTickets),
        latestReportedAt: toIsoOrNull(row.latestReportedAt),
        url,
      };
    });

    const sourceRecordIds = rawBuckets
      .map((r) => r.key)
      .filter((k): k is string => Boolean(k) && (input.groupBy === 'device' || input.groupBy === 'department'));

    return {
      success: true,
      data: {
        groupBy: input.groupBy,
        totalTickets,
        totalOpenTickets,
        totalGroups,
        truncated: buckets.length < totalGroups,
        buckets,
        dateRange: {
          from: input.dateFrom ?? null,
          to: input.dateTo ?? null,
        },
      },
      sourceRecordIds,
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Ticket stats query failed';
    return { success: false, error: message };
  }
}

const ticketStatsTool: ToolDefinition<TicketStatsInput, TicketStatsResult> = {
  name: 'ticket.stats',
  description:
    'Aggregate service ticket counts and frequencies across the full authorized ticket history using SQL GROUP BY. ' +
    'Use this to find which devices or departments have the most or most frequent tickets, or to break down tickets by status, priority, or problem category. ' +
    'Supports optional department, device, status, priority, type, and date-range filters.',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeTicketStats,
};

registerTool(ticketStatsTool);
export { ticketStatsTool };
