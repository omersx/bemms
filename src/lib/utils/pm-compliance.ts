import { sql, type AnyColumn } from 'drizzle-orm';

export const PM_COMPLETED_STATUSES = [
  'closed',
  'work_complete',
  'awaiting_review',
  'awaiting_release',
] as const;

export const PM_NON_OVERDUE_STATUSES = [
  ...PM_COMPLETED_STATUSES,
  'cancelled',
] as const;

export interface PmComplianceSummary {
  totalScheduled: number;
  completed: number;
  overdue: number;
  other: number;
  complianceRate: number | null;
}

/**
 * Builds mutually exclusive SQL aggregations so finished work orders are never
 * counted as both completed and overdue at the same time.
 */
export function buildPmComplianceSelectColumns(
  statusCodeCol: AnyColumn,
  dueDateCol: AnyColumn
) {
  const completedList = sql.join(
    PM_COMPLETED_STATUSES.map((s) => sql`${sql.raw(`'${s}'`)}`),
    sql`, `
  );
  const nonOverdueList = sql.join(
    PM_NON_OVERDUE_STATUSES.map((s) => sql`${sql.raw(`'${s}'`)}`),
    sql`, `
  );

  return {
    totalScheduled: sql<number>`count(*)::int`,
    completed: sql<number>`coalesce(sum(case when ${statusCodeCol} in (${completedList}) then 1 else 0 end), 0)::int`,
    overdue: sql<number>`coalesce(sum(case when ${statusCodeCol} not in (${nonOverdueList}) and ${dueDateCol} < now() then 1 else 0 end), 0)::int`,
  };
}

export function computePmComplianceRate(
  totalScheduled: number,
  completed: number
): number | null {
  if (totalScheduled <= 0) return null;
  return Math.round((completed / totalScheduled) * 1000) / 10;
}

/**
 * Ensures PM breakdown buckets are non-negative and reconcile cleanly to totalScheduled.
 */
export function buildPmComplianceSummary(
  totalScheduled: number,
  completed: number,
  overdue: number
): PmComplianceSummary {
  const safeTotal = Math.max(0, Number(totalScheduled) || 0);
  const safeCompleted = Math.min(safeTotal, Math.max(0, Number(completed) || 0));
  const maxOpenOverdue = Math.max(0, safeTotal - safeCompleted);
  const safeOverdue = Math.min(maxOpenOverdue, Math.max(0, Number(overdue) || 0));
  const other = Math.max(0, safeTotal - safeCompleted - safeOverdue);

  return {
    totalScheduled: safeTotal,
    completed: safeCompleted,
    overdue: safeOverdue,
    other,
    complianceRate: computePmComplianceRate(safeTotal, safeCompleted),
  };
}
