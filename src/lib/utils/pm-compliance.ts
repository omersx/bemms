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
