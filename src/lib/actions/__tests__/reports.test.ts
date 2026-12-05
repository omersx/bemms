import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockSelectQueue, mockDb } = vi.hoisted(() => {
  const selectQueue: any[] = [];

  const makeChain = () => {
    const chain: any = {
      from: vi.fn(() => chain),
      innerJoin: vi.fn(() => chain),
      where: vi.fn(() => {
        const nextVal = selectQueue.shift() ?? [];
        const p: any = Promise.resolve(nextVal);
        p.groupBy = vi.fn().mockResolvedValue(nextVal);
        return p;
      }),
      groupBy: vi.fn(() => Promise.resolve(selectQueue.shift() ?? [])),
    };
    return chain;
  };

  const db = {
    select: vi.fn(() => makeChain()),
  };

  return { mockSelectQueue: selectQueue, mockDb: db };
});

vi.mock('@/lib/auth/rbac', () => ({
  requireAuth: vi.fn().mockResolvedValue({
    id: 'admin-1',
    organizationId: '00000000-0000-0000-0000-000000000001',
    roles: ['SYS_ADMIN'],
  }),
  requirePermission: vi.fn().mockResolvedValue({
    id: 'admin-1',
    organizationId: '00000000-0000-0000-0000-000000000001',
    roles: ['SYS_ADMIN'],
  }),
}));

vi.mock('@/lib/db', () => ({
  db: mockDb,
}));

import { getInventoryReport, getCostReport, getWorkloadReport } from '../reports';

describe('ISS-13 & ISS-16: Reports Queries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelectQueue.length = 0;
  });

  it('getInventoryReport joins human-readable department names instead of raw UUIDs (ISS-13)', async () => {
    mockSelectQueue.push(
      [
        {
          groupId: 'dept-icu',
          totalCount: 7,
          operationalCount: 4,
          maintenanceCount: 2,
          outOfServiceCount: 1,
          decommissionedCount: 0,
        },
      ],
      [{ id: 'dept-icu', name: 'Intensive Care Unit (ICU)' }]
    );

    const rows = await getInventoryReport({ groupBy: 'department' } as any);
    expect(rows).toHaveLength(1);
    expect(rows[0].groupName).toBe('Intensive Care Unit (ICU)');
    expect(rows[0].outOfServiceCount).toBe(1);
  });

  it('getCostReport combines maintenanceCosts and maintenanceParts (ISS-16)', async () => {
    mockSelectQueue.push(
      [{ costType: 'part', totalAmount: 15000, count: 1 }],
      [{ totalAmount: 5000, count: 1 }]
    );

    const report = await getCostReport({} as any);
    expect(report.totalCost).toBe(20000);
    expect(report.byCostType).toEqual([
      { costType: 'part', totalAmount: 20000, count: 2 },
    ]);
  });

  it('getWorkloadReport aggregates both maintenanceTasks and serviceTickets per engineer (ISS-16)', async () => {
    mockSelectQueue.push(
      [
        {
          engineerId: 'eng-1',
          assignedCount: 1,
          completedCount: 1,
          inProgressCount: 0,
          priorityP1Count: 0,
          pmCount: 1,
        },
      ],
      [
        {
          engineerId: 'eng-1',
          assignedCount: 2,
          completedCount: 1,
          inProgressCount: 1,
          priorityP1Count: 1,
        },
      ]
    );

    const rows = await getWorkloadReport({} as any);
    expect(rows).toEqual([
      {
        engineerId: 'eng-1',
        assignedCount: 3,
        completedCount: 2,
        inProgressCount: 1,
        priorityP1Count: 1,
        pmCount: 1,
      },
    ]);
  });
});
