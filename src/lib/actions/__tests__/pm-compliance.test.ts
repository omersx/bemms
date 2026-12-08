import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

const { capturedSelect, mockDb } = vi.hoisted(() => {
  const captured: { fields?: Record<string, any> } = {};
  const whereMock = vi.fn().mockResolvedValue([
    { totalScheduled: 2, completed: 1, overdue: 1 },
  ]);
  const fromMock = vi.fn().mockReturnValue({ where: whereMock });
  const selectMock = vi.fn().mockImplementation((fields: Record<string, any>) => {
    captured.fields = fields;
    return { from: fromMock };
  });

  return {
    capturedSelect: captured,
    mockDb: { select: selectMock },
  };
});

vi.mock('@/lib/db', () => ({
  db: mockDb,
}));

import { queryPmComplianceStats } from '../pm-compliance';

describe('ISS-23: queryPmComplianceStats mutually exclusive buckets', () => {
  it('excludes finished workflow statuses from overdue SQL and reconciles buckets to 100%', async () => {
    const result = await queryPmComplianceStats({ organizationId: 'org-1' });

    expect(result).toEqual({
      totalScheduled: 2,
      completed: 1,
      overdue: 1,
      other: 0,
      complianceRate: 50,
    });
    expect(result.completed + result.overdue + result.other).toBe(result.totalScheduled);
    expect(result.overdue).toBeLessThanOrEqual(result.totalScheduled - result.completed);
    expect(result.other).toBeGreaterThanOrEqual(0);

    const dialect = new PgDialect();
    const completedSql = dialect.sqlToQuery(capturedSelect.fields!.completed).sql;
    const overdueSql = dialect.sqlToQuery(capturedSelect.fields!.overdue).sql;

    for (const status of ['closed', 'work_complete', 'awaiting_review', 'awaiting_release']) {
      expect(completedSql).toContain(`'${status}'`);
      expect(overdueSql).toContain(`'${status}'`);
    }
    expect(overdueSql).toContain(`'cancelled'`);
    expect(overdueSql).toContain('not in');
  });
});
