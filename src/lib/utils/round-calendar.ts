export interface CalendarRoundMetrics {
  id: string;
  totalDepartments: number;
  completedDepartments: number;
  totalIssuesReported: number;
  totalNotes: number;
  scheduledCount?: number;
  completedCount?: number;
  inProgressCount?: number;
  missedCount?: number;
  teamBreakdown?: {
    id: string;
    name: string;
    hospital: string;
    status: string;
    roundId?: string;
  }[];
}

/**
 * Formats a compact, non-truncating metric string for narrow mobile calendar tiles.
 */
export function formatCompactCalendarMetric(
  round: CalendarRoundMetrics | null | undefined,
): string | null {
  if (!round) return null;

  if (round.scheduledCount !== undefined && round.scheduledCount > 0) {
    return `${round.completedCount ?? 0}/${round.scheduledCount}`;
  }

  if (round.totalDepartments > 0) {
    return `${round.completedDepartments}/${round.totalDepartments}`;
  }

  return null;
}

/**
 * Formats a YYYY-MM-DD calendar date into a readable full date heading.
 */
export function formatCalendarFullDate(dateStr: string): string {
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
