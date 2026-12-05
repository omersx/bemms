export interface PmComplianceSummary {
  totalScheduled: number;
  completed: number;
  overdue: number;
  complianceRate: number | null;
}

export function computePmComplianceRate(
  totalScheduled: number,
  completed: number
): number | null {
  if (totalScheduled <= 0) return null;
  return Math.round((completed / totalScheduled) * 1000) / 10;
}
