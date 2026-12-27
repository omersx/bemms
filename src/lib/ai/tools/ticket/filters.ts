/**
 * BEMMS AI Tools — Shared Service Ticket Filter Helpers
 *
 * Centralizes enum validation, inclusive date-boundary parsing, and
 * RBAC-scoped Drizzle WHERE conditions for `ticket.search` and `ticket.stats`.
 */

import { eq, gte, inArray, lte, type SQL } from 'drizzle-orm';
import { serviceTickets } from '@/lib/db/schema';
import type { ResolvedScope } from '../../knowledge/scope';

export const TICKET_STATUS_CODES = [
  'new',
  'acknowledged',
  'in_triage',
  'in_progress',
  'waiting_requester',
  'waiting_parts_vendor',
  'resolved',
  'closed',
  'cancelled',
] as const;

export const TICKET_CLOSED_STATUS_CODES = ['resolved', 'closed', 'cancelled'] as const;

export const TICKET_PRIORITY_CODES = [
  'p1_critical',
  'p2_high',
  'p3_normal',
  'p4_low',
] as const;

export const TICKET_TYPE_CODES = [
  'device_problem',
  'urgent_equipment_concern',
  'maintenance_request',
  'inspection_request',
  'calibration_request',
  'pm_followup',
] as const;

export interface TicketFilterInput {
  statusCode?: string;
  priorityCode?: string;
  ticketType?: string;
  deviceId?: string;
  departmentId?: string;
  assignedEngineerId?: string;
  dateFrom?: string;
  dateTo?: string;
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parse an ISO date (`YYYY-MM-DD`) or ISO timestamp string into a Date boundary.
 * Date-only values become `00:00:00.000Z` for `start` and `23:59:59.999Z` for `end`.
 */
export function parseDateBoundary(value: string, bound: 'start' | 'end'): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const iso = DATE_ONLY_RE.test(trimmed)
    ? `${trimmed}T${bound === 'start' ? '00:00:00.000' : '23:59:59.999'}Z`
    : trimmed;

  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Build validated, scope-enforced WHERE conditions shared by ticket tools.
 * Returns `{ error }` if any enum code or date boundary is invalid so callers
 * return a helpful message to the LLM instead of a PostgreSQL cast error.
 */
export function buildTicketConditions(
  scope: ResolvedScope,
  input: TicketFilterInput,
): { conditions: SQL[]; error?: string } {
  const conditions: SQL[] = [eq(serviceTickets.organizationId, scope.organizationId)];

  if (!scope.isUnrestricted) {
    if (scope.hospitalIds.length > 0) {
      conditions.push(inArray(serviceTickets.hospitalId, scope.hospitalIds));
    }
    if (scope.departmentIds.length > 0) {
      conditions.push(inArray(serviceTickets.departmentId, scope.departmentIds));
    }
  }

  if (input.statusCode) {
    if (!(TICKET_STATUS_CODES as readonly string[]).includes(input.statusCode)) {
      return {
        conditions: [],
        error: `Invalid statusCode "${input.statusCode}". Valid values: ${TICKET_STATUS_CODES.join(', ')}`,
      };
    }
    conditions.push(eq(serviceTickets.statusCode, input.statusCode as typeof TICKET_STATUS_CODES[number]));
  }

  if (input.priorityCode) {
    if (!(TICKET_PRIORITY_CODES as readonly string[]).includes(input.priorityCode)) {
      return {
        conditions: [],
        error: `Invalid priorityCode "${input.priorityCode}". Valid values: ${TICKET_PRIORITY_CODES.join(', ')}`,
      };
    }
    conditions.push(eq(serviceTickets.priorityCode, input.priorityCode as typeof TICKET_PRIORITY_CODES[number]));
  }

  if (input.ticketType) {
    if (!(TICKET_TYPE_CODES as readonly string[]).includes(input.ticketType)) {
      return {
        conditions: [],
        error: `Invalid ticketType "${input.ticketType}". Valid values: ${TICKET_TYPE_CODES.join(', ')}`,
      };
    }
    conditions.push(eq(serviceTickets.ticketType, input.ticketType as typeof TICKET_TYPE_CODES[number]));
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

  if (input.dateFrom) {
    const fromDate = parseDateBoundary(input.dateFrom, 'start');
    if (!fromDate) {
      return {
        conditions: [],
        error: `Invalid dateFrom "${input.dateFrom}". Use YYYY-MM-DD or an ISO 8601 timestamp.`,
      };
    }
    conditions.push(gte(serviceTickets.reportedAt, fromDate));
  }

  if (input.dateTo) {
    const toDate = parseDateBoundary(input.dateTo, 'end');
    if (!toDate) {
      return {
        conditions: [],
        error: `Invalid dateTo "${input.dateTo}". Use YYYY-MM-DD or an ISO 8601 timestamp.`,
      };
    }
    conditions.push(lte(serviceTickets.reportedAt, toDate));
  }

  return { conditions };
}
