import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  buildTicketConditions,
  parseDateBoundary,
} from '../tools/ticket/filters';
import type { ResolvedScope } from '../knowledge/scope';
import type { SessionUser } from '@/lib/auth/types';

// Mock DB + scope for execution tests
const mockSelectResults: unknown[] = [];
const makeChain = (resultIndex: number) => {
  const result = mockSelectResults[resultIndex] ?? [];
  const chain: Record<string, unknown> = {};
  for (const method of ['from', 'leftJoin', 'where', 'groupBy', 'orderBy', 'limit', 'offset']) {
    chain[method] = vi.fn(() => chain);
  }
  chain.then = (resolve: (value: unknown) => unknown, reject: (reason?: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return chain;
};

let selectCallIndex = 0;
vi.mock('@/lib/db', () => ({
  db: {
    select: vi.fn(() => makeChain(selectCallIndex++)),
  },
}));

const mockScope: ResolvedScope = {
  organizationId: '00000000-0000-4000-8000-000000000002',
  hospitalIds: [],
  departmentIds: [],
  locationIds: [],
  isUnrestricted: true,
};

vi.mock('../knowledge/scope', () => ({
  resolveUserKnowledgeScope: vi.fn(async () => mockScope),
}));

import { ticketStatsTool } from '../tools/ticket/stats';
import { ticketSearchTool } from '../tools/ticket/search';

const mockActor = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'admin@bemms.test',
  name: 'Admin',
  organizationId: '00000000-0000-4000-8000-000000000002',
  roles: ['SYS_ADMIN'],
} as unknown as SessionUser;

beforeEach(() => {
  mockSelectResults.length = 0;
  selectCallIndex = 0;
  mockScope.isUnrestricted = true;
  mockScope.hospitalIds = [];
  mockScope.departmentIds = [];
});

describe('ticket filter helpers', () => {
  it('parses inclusive date-only boundaries and rejects invalid dates', () => {
    expect(parseDateBoundary('2026-12-01', 'start')?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(parseDateBoundary('2026-12-31', 'end')?.toISOString()).toBe('2026-12-31T23:59:59.999Z');
    expect(parseDateBoundary('2026-12-15T10:30:00Z', 'start')?.toISOString()).toBe('2026-12-15T10:30:00.000Z');
    expect(parseDateBoundary('not-a-date', 'start')).toBeNull();
    expect(parseDateBoundary('', 'end')).toBeNull();
  });

  it('rejects invalid enum codes and date strings cleanly', () => {
    expect(buildTicketConditions(mockScope, { statusCode: 'made_up' }).error).toContain('Invalid statusCode');
    expect(buildTicketConditions(mockScope, { priorityCode: 'urgent' }).error).toContain('Invalid priorityCode');
    expect(buildTicketConditions(mockScope, { ticketType: 'bad_type' }).error).toContain('Invalid ticketType');
    expect(buildTicketConditions(mockScope, { dateFrom: 'yesterday' }).error).toContain('Invalid dateFrom');
    expect(buildTicketConditions(mockScope, { dateTo: 'tomorrow' }).error).toContain('Invalid dateTo');
  });

  it('accepts valid enum codes and applies hospital/department scope restrictions', () => {
    const scoped: ResolvedScope = {
      ...mockScope,
      isUnrestricted: false,
      hospitalIds: ['11111111-1111-4111-8111-111111111111'],
      departmentIds: ['22222222-2222-4222-8222-222222222222'],
    };
    const res = buildTicketConditions(scoped, {
      statusCode: 'waiting_parts_vendor',
      priorityCode: 'p1_critical',
      ticketType: 'device_problem',
      dateFrom: '2026-01-01',
      dateTo: '2026-12-31',
    });
    expect(res.error).toBeUndefined();
    // org + hospital + department + status + priority + type + dateFrom + dateTo
    expect(res.conditions).toHaveLength(8);
  });
});

describe('ticket.stats tool', () => {
  it('returns clean empty structure when zero tickets match', async () => {
    mockSelectResults.push([{ totalTickets: 0, totalOpenTickets: 0 }]);

    const result = await ticketStatsTool.execute({ groupBy: 'device', limit: 10 }, mockActor);
    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      groupBy: 'device',
      totalTickets: 0,
      totalOpenTickets: 0,
      totalGroups: 0,
      truncated: false,
      buckets: [],
      dateRange: { from: null, to: null },
    });
  });

  it('computes percentages, open counts, fallback labels, and truncation for device grouping', async () => {
    mockSelectResults.push([{ totalTickets: 10, totalOpenTickets: 4 }]);
    mockSelectResults.push([{ groups: 3 }]);
    mockSelectResults.push([
      {
        key: 'dev-1',
        label: 'Patient Monitor IntelliVue',
        code: 'HOSP-ICU-002',
        count: 6,
        openCount: 3,
        latestReportedAt: new Date('2026-12-20T09:00:00.000Z'),
      },
      {
        key: null,
        label: null,
        code: null,
        count: 2,
        openCount: 1,
        latestReportedAt: new Date('2026-12-10T08:00:00.000Z'),
      },
    ]);

    const result = await ticketStatsTool.execute({ groupBy: 'device', limit: 2 }, mockActor);
    expect(result.success).toBe(true);
    expect(result.data?.totalTickets).toBe(10);
    expect(result.data?.totalOpenTickets).toBe(4);
    expect(result.data?.totalGroups).toBe(3);
    expect(result.data?.truncated).toBe(true);
    expect(result.data?.buckets).toEqual([
      {
        key: 'dev-1',
        label: 'Patient Monitor IntelliVue',
        code: 'HOSP-ICU-002',
        count: 6,
        openCount: 3,
        percentage: 60,
        latestReportedAt: '2026-12-20T09:00:00.000Z',
        url: '/devices/dev-1',
      },
      {
        key: 'unassigned',
        label: 'Unassigned / Non-device ticket',
        code: null,
        count: 2,
        openCount: 1,
        percentage: 20,
        latestReportedAt: '2026-12-10T08:00:00.000Z',
        url: null,
      },
    ]);
    expect(result.sourceRecordIds).toEqual(['dev-1']);
  });
});

describe('ticket.search tool upgrade', () => {
  it('returns totalMatching, offset, truncated, and joined user names', async () => {
    mockSelectResults.push([{ totalMatching: 47 }]);
    mockSelectResults.push([
      {
        id: 'tck-1',
        ticketNumber: 'TCK-202612-0001',
        title: 'Screen flickering',
        description: 'Monitor display blinks',
        statusCode: 'waiting_parts_vendor',
        priorityCode: 'p2_high',
        ticketType: 'device_problem',
        reportedImpact: 'device_not_usable',
        deviceId: 'dev-1',
        deviceName: 'Patient Monitor IntelliVue',
        departmentName: 'Radiology',
        hospitalName: 'Main Hospital',
        assignedEngineerName: 'Eng. Sara Ali',
        reportedByName: 'Nurse Omar',
        triagedByName: 'Eng. Khaled',
        resolvedByName: 'Eng. Sara Ali',
        closedByName: 'Lead Eng. Mona',
        reportedAt: new Date('2026-12-22T12:00:00.000Z'),
        triagedAt: new Date('2026-12-22T12:15:00.000Z'),
        resolvedAt: new Date('2026-12-22T15:00:00.000Z'),
        closedAt: new Date('2026-12-22T16:00:00.000Z'),
      },
    ]);

    const result = await ticketSearchTool.execute(
      { departmentId: '22222222-2222-4222-8222-222222222222', sortBy: 'oldest', offset: 10, limit: 1 },
      mockActor,
    );

    expect(result.success).toBe(true);
    expect(result.data?.totalFound).toBe(1);
    expect(result.data?.totalMatching).toBe(47);
    expect(result.data?.offset).toBe(10);
    expect(result.data?.truncated).toBe(true);
    expect(result.data?.tickets[0].assignedEngineer).toBe('Eng. Sara Ali');
    expect(result.data?.tickets[0].reportedBy).toBe('Nurse Omar');
    expect(result.data?.tickets[0].triagedBy).toBe('Eng. Khaled');
    expect(result.data?.tickets[0].resolvedBy).toBe('Eng. Sara Ali');
    expect(result.data?.tickets[0].closedBy).toBe('Lead Eng. Mona');
    expect(result.data?.tickets[0].resolvedAt).toBe('2026-12-22T15:00:00.000Z');
    expect(result.data?.tickets[0].closedAt).toBe('2026-12-22T16:00:00.000Z');
  });
});
