import { describe, it, expect } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { maintenanceTasks } from '@/lib/db/schema';
import {
  PM_COMPLETED_STATUSES,
  PM_NON_OVERDUE_STATUSES,
  buildPmComplianceSelectColumns,
  buildPmComplianceSummary,
  computePmComplianceRate,
} from '../pm-compliance';

describe('ISS-15 & ISS-23: computePmComplianceRate, buildPmComplianceSummary & SQL buckets', () => {
  it('returns null when totalScheduled is 0 (displays — instead of misleading 100%)', () => {
    expect(computePmComplianceRate(0, 0)).toBeNull();
  });

  it('computes rounded percentage for partial and complete schedules', () => {
    expect(computePmComplianceRate(4, 3)).toBe(75);
    expect(computePmComplianceRate(3, 2)).toBe(66.7);
    expect(computePmComplianceRate(5, 5)).toBe(100);
    expect(computePmComplianceRate(5, 0)).toBe(0);
  });

  it('keeps Completed, Overdue, and Other non-negative and summing to Total Scheduled', () => {
    const scenario = buildPmComplianceSummary(2, 1, 1);
    expect(scenario).toEqual({
      totalScheduled: 2,
      completed: 1,
      overdue: 1,
      other: 0,
      complianceRate: 50,
    });
    expect(scenario.completed + scenario.overdue + scenario.other).toBe(
      scenario.totalScheduled
    );

    // Defensive clamp if caller passes inconsistent overdue > total - completed
    const clamped = buildPmComplianceSummary(2, 1, 2);
    expect(clamped.overdue).toBe(1);
    expect(clamped.other).toBe(0);
    expect(clamped.completed + clamped.overdue + clamped.other).toBe(
      clamped.totalScheduled
    );
  });

  it('excludes all finished workflow statuses from overdue SQL projection (ISS-23)', () => {
    const cols = buildPmComplianceSelectColumns(
      maintenanceTasks.statusCode,
      maintenanceTasks.dueDate
    );
    const dialect = new PgDialect();
    const completedSql = dialect.sqlToQuery(cols.completed).sql;
    const overdueSql = dialect.sqlToQuery(cols.overdue).sql;

    for (const status of PM_COMPLETED_STATUSES) {
      expect(completedSql).toContain(`'${status}'`);
      expect(overdueSql).toContain(`'${status}'`);
    }
    for (const status of PM_NON_OVERDUE_STATUSES) {
      expect(overdueSql).toContain(`'${status}'`);
    }
    expect(overdueSql).toContain('not in');
  });
});
