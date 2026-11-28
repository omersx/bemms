/**
 * BEMMS AI — Background Agents & Scheduler Service Tests
 *
 * Covers:
 * - Registry & built-in agents (pm_monitor, failure_monitor, asset_risk)
 * - PM prioritization & briefing generation
 * - Failure pattern detection
 * - Asset risk scoring formula
 * - Service account org isolation & RBAC stripping (no SYS_ADMIN bypass)
 * - Feature-flag gated execution & auditing
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mocks ─────────────────────────────────────────────────────────────────────

const {
  mockCreateAgentAuditEvent,
  mockCreateNotification,
  mockCreateApproval,
  mockDb,
  state,
} = vi.hoisted(() => {
  const state = {
    org: {
      id: 'org-1',
      status: 'active',
      settings: { features: { copilotEnabled: true, engineerRoundEnabled: false } },
    } as Record<string, any> | null,
    schedule: {
      id: 'sched-1',
      organizationId: 'org-1',
      agentType: 'pm_monitor',
      schedule: '0 7 * * *',
      enabled: true,
      configuration: { pmLeadDays: 7 },
      serviceAccountUserId: null,
      lastRunAt: null,
      nextRunAt: new Date('2026-11-28T07:00:00Z'),
      lastRunStatus: null,
      lastRunSummary: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as Record<string, any> | null,
    user: {
      id: 'user-mgr-1',
      email: 'mgr@hospital.org',
      fullName: 'Biomed Manager',
      organizationId: 'org-1',
      accountStatus: 'active',
      avatarUrl: null,
    } as Record<string, any> | null,
    roleRows: [{ id: 'role-1', code: 'BIOMED_MGR' }],
    roleAssignments: [{ userId: 'user-mgr-1', organizationId: 'org-1', code: 'BIOMED_MGR' }],
  };

  const mockReturning = vi.fn().mockImplementation(async () => (state.schedule ? [state.schedule] : []));
  const mockWhereUpdate = vi.fn().mockReturnValue({ returning: mockReturning });
  const mockSet = vi.fn().mockReturnValue({ where: mockWhereUpdate });

  const selectResult = (rows: any[] = []) => {
    const limitFn = vi.fn().mockResolvedValue(rows);
    const orderByFn = vi.fn(() => Object.assign(Promise.resolve(rows), { limit: limitFn }));
    const whereFn = vi.fn(() => Object.assign(Promise.resolve(rows), { orderBy: orderByFn, limit: limitFn }));
    const joinFn: any = vi.fn(() => ({
      leftJoin: joinFn,
      innerJoin: joinFn,
      where: whereFn,
    }));
    return {
      from: vi.fn(() => ({
        where: whereFn,
        leftJoin: joinFn,
        innerJoin: joinFn,
      })),
    };
  };

  const mockSelect = vi.fn().mockImplementation(() => {
    return {
      from: vi.fn((table: any) => {
        const tableName = table?.__name || '';
        const rows = tableName === 'userRoleAssignments' ? state.roleAssignments : [];
        const limitFn = vi.fn().mockResolvedValue(rows);
        const orderByFn = vi.fn(() => Object.assign(Promise.resolve(rows), { limit: limitFn }));
        const whereFn = vi.fn(() => Object.assign(Promise.resolve(rows), { orderBy: orderByFn, limit: limitFn }));
        const joinFn: any = vi.fn(() => ({
          leftJoin: joinFn,
          innerJoin: joinFn,
          where: whereFn,
        }));
        return {
          where: whereFn,
          leftJoin: joinFn,
          innerJoin: joinFn,
        };
      }),
    };
  });

  // Expose selectResult unused warning avoidance
  void selectResult;

  const db = {
    query: {
      organizations: {
        findFirst: vi.fn().mockImplementation(async () => state.org),
      },
      users: {
        findFirst: vi.fn().mockImplementation(async () => state.user),
        findMany: vi.fn().mockImplementation(async () => (state.user ? [state.user] : [])),
      },
      roles: {
        findMany: vi.fn().mockImplementation(async () => state.roleRows),
      },
      userRoleAssignments: {
        findMany: vi.fn().mockImplementation(async () => state.roleAssignments),
      },
      userAccessScopes: {
        findMany: vi.fn().mockResolvedValue([{ id: 'scope-1', scopeType: 'organization', hospitalId: null, departmentId: null, locationId: null }]),
      },
      agentSchedules: {
        findFirst: vi.fn().mockImplementation(async () => state.schedule),
      },
      maintenanceRecords: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    },
    select: mockSelect,
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({ returning: mockReturning }),
    }),
    update: vi.fn().mockReturnValue({ set: mockSet }),
    delete: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning: mockReturning }) }),
  };

  return {
    mockCreateAgentAuditEvent: vi.fn().mockResolvedValue(undefined),
    mockCreateNotification: vi.fn().mockResolvedValue({ id: 'notif-1' }),
    mockCreateApproval: vi.fn().mockResolvedValue({ id: 'app-1' }),
    mockDb: db,
    state,
  };
});

vi.mock('@/lib/logger', () => ({
  getLogger: () => ({
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  }),
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));

vi.mock('@/lib/db/schema', () => ({
  organizations: { id: 'id', status: 'status' },
  users: { id: 'id', organizationId: 'organizationId', accountStatus: 'accountStatus' },
  roles: { id: 'id', code: 'code' },
  userRoleAssignments: { __name: 'userRoleAssignments', userId: 'userId', roleId: 'roleId', status: 'status', organizationId: 'organizationId' },
  userAccessScopes: { userId: 'userId', status: 'status' },
  agentSchedules: { id: 'id', organizationId: 'organizationId', agentType: 'agentType', enabled: 'enabled', nextRunAt: 'nextRunAt' },
  agentSessions: { id: 'id' },
  maintenanceTasks: { id: 'id', organizationId: 'organizationId', maintenanceType: 'maintenanceType', statusCode: 'statusCode', dueDate: 'dueDate', hospitalId: 'hospitalId', departmentId: 'departmentId', deviceId: 'deviceId' },
  maintenanceRecords: { id: 'id', organizationId: 'organizationId', isFinalized: 'isFinalized', completedAt: 'completedAt', maintenanceType: 'maintenanceType', finalResultCode: 'finalResultCode', deviceId: 'deviceId' },
  maintenanceCosts: { maintenanceTaskId: 'maintenanceTaskId', amount: 'amount', recordedAt: 'recordedAt' },
  devices: { id: 'id', organizationId: 'organizationId', lifecycleStatus: 'lifecycleStatus', hospitalId: 'hospitalId', departmentId: 'departmentId' },
  departments: { id: 'id', name: 'name' },
  hospitals: { id: 'id', name: 'name' },
}));

vi.mock('drizzle-orm', () => ({
  eq: vi.fn((...args: unknown[]) => ({ type: 'eq', args })),
  and: vi.fn((...args: unknown[]) => ({ type: 'and', args })),
  or: vi.fn((...args: unknown[]) => ({ type: 'or', args })),
  lte: vi.fn((...args: unknown[]) => ({ type: 'lte', args })),
  gte: vi.fn((...args: unknown[]) => ({ type: 'gte', args })),
  asc: vi.fn((...args: unknown[]) => ({ type: 'asc', args })),
  desc: vi.fn((...args: unknown[]) => ({ type: 'desc', args })),
  isNull: vi.fn((...args: unknown[]) => ({ type: 'isNull', args })),
  inArray: vi.fn((...args: unknown[]) => ({ type: 'inArray', args })),
  notInArray: vi.fn((...args: unknown[]) => ({ type: 'notInArray', args })),
}));

vi.mock('../audit', () => ({
  createAgentAuditEvent: mockCreateAgentAuditEvent,
}));

vi.mock('@/lib/notifications/create', () => ({
  createNotification: mockCreateNotification,
}));

vi.mock('../approvals/service', () => ({
  createApproval: mockCreateApproval,
}));

vi.mock('../providers/registry', () => ({
  getDefaultProvider: () => undefined,
}));

// ── Imports under test ────────────────────────────────────────────────────────

import '../scheduler';
import { getAllBackgroundAgents, getBackgroundAgent } from '../scheduler/registry';
import { prioritizePmItems, formatDeterministicPmBriefing } from '../scheduler/agents/daily-pm-monitor';
import { detectRepeatedFailurePatterns } from '../scheduler/agents/failure-monitor';
import { calculateAssetRiskScore } from '../scheduler/agents/asset-risk';
import { resolveBackgroundServiceActor, isOrganizationBackgroundAgentsAllowed } from '../scheduler/service-account';
import { upsertSchedule, runScheduleById, triggerFailureMonitorOnRecordFinalized } from '../scheduler/service';
import type { SessionUser } from '@/lib/auth/types';

const mgrActor: SessionUser = {
  id: 'user-mgr-1',
  email: 'mgr@hospital.org',
  fullName: 'Manager User',
  organizationId: 'org-1',
  roles: ['BIOMED_MGR'],
  avatarUrl: null,
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('Background Agent Registry', () => {
  it('registers all 3 built-in background agents with expected crons', () => {
    const agents = getAllBackgroundAgents();
    expect(agents.length).toBeGreaterThanOrEqual(3);

    expect(getBackgroundAgent('pm_monitor')?.defaultCron).toBe('0 7 * * *');
    expect(getBackgroundAgent('failure_monitor')?.defaultCron).toBe('*/30 * * * *');
    expect(getBackgroundAgent('asset_risk')?.defaultCron).toBe('0 8 * * 1');
  });
});

describe('Daily PM Monitor Pure Logic', () => {
  it('prioritizes overdue items before upcoming, then criticality descending', () => {
    const items = [
      {
        id: 't1', taskNumber: 'PM-1', title: 'Low Upcoming',
        dueDate: new Date('2026-12-01T00:00:00Z'), daysUntilDue: 3,
        deviceId: 'd1', deviceName: 'Pump A', criticalityLevel: 'low',
        departmentName: 'Ward', hospitalName: 'H1',
      },
      {
        id: 't2', taskNumber: 'PM-2', title: 'Critical Overdue',
        dueDate: new Date('2026-11-25T00:00:00Z'), daysUntilDue: -3,
        deviceId: 'd2', deviceName: 'Ventilator B', criticalityLevel: 'critical',
        departmentName: 'ICU', hospitalName: 'H1',
      },
      {
        id: 't3', taskNumber: 'PM-3', title: 'Medium Overdue',
        dueDate: new Date('2026-11-20T00:00:00Z'), daysUntilDue: -8,
        deviceId: 'd3', deviceName: 'Monitor C', criticalityLevel: 'medium',
        departmentName: 'ER', hospitalName: 'H1',
      },
    ];

    const sorted = prioritizePmItems(items);
    expect(sorted.map((s) => s.id)).toEqual(['t2', 't3', 't1']);
  });

  it('formats a clear deterministic briefing when overdue tasks exist', () => {
    const text = formatDeterministicPmBriefing(
      [{
        id: 't2', taskNumber: 'PM-2', title: 'Critical Overdue',
        dueDate: new Date('2026-11-25T00:00:00Z'), daysUntilDue: -3,
        deviceId: 'd2', deviceName: 'Ventilator B', criticalityLevel: 'critical',
        departmentName: 'ICU', hospitalName: 'H1',
      }],
      [],
      7,
    );
    expect(text).toContain('1 overdue');
    expect(text).toContain('PM-2');
    expect(text).toContain('Ventilator B');
  });
});

describe('Failure Monitoring Pure Logic', () => {
  it('detects repeated failures reaching threshold and extracts dominant category', () => {
    const records = [
      {
        id: 'r1', recordNumber: 'MR-1', deviceId: 'dev-1', deviceName: 'Infusion Pump X',
        hospitalId: 'h1', departmentId: 'd1', criticalityLevel: 'critical',
        maintenanceType: 'corrective_maintenance', technicalCategory: 'electrical_power',
        finalResultCode: 'failed', completedAt: new Date('2026-11-20T00:00:00Z'),
      },
      {
        id: 'r2', recordNumber: 'MR-2', deviceId: 'dev-1', deviceName: 'Infusion Pump X',
        hospitalId: 'h1', departmentId: 'd1', criticalityLevel: 'critical',
        maintenanceType: 'corrective_maintenance', technicalCategory: 'electrical_power',
        finalResultCode: 'passed', completedAt: new Date('2026-11-24T00:00:00Z'),
      },
      {
        id: 'r3', recordNumber: 'MR-3', deviceId: 'dev-1', deviceName: 'Infusion Pump X',
        hospitalId: 'h1', departmentId: 'd1', criticalityLevel: 'critical',
        maintenanceType: 'troubleshooting', technicalCategory: 'sensor_measurement',
        finalResultCode: 'passed', completedAt: new Date('2026-11-27T00:00:00Z'),
      },
      {
        id: 'r4', recordNumber: 'MR-4', deviceId: 'dev-2', deviceName: 'Monitor Y',
        hospitalId: 'h1', departmentId: 'd1', criticalityLevel: 'low',
        maintenanceType: 'corrective_maintenance', technicalCategory: 'mechanical',
        finalResultCode: 'passed', completedAt: new Date('2026-11-26T00:00:00Z'),
      },
    ];

    const patterns = detectRepeatedFailurePatterns(records, 3);
    expect(patterns).toHaveLength(1);
    expect(patterns[0].deviceId).toBe('dev-1');
    expect(patterns[0].failureCount).toBe(3);
    expect(patterns[0].dominantCategory).toBe('electrical_power');
    expect(patterns[0].recordNumbers[0]).toBe('MR-3');
  });
});

describe('Asset Risk Scoring Pure Logic', () => {
  it('computes critical risk score for aging, expensive, failing critical device', () => {
    const score = calculateAssetRiskScore({
      criticalityLevel: 'critical', // 30
      failureCount: 5, // 35
      totalMaintenanceCost: 6000, // baseline $5000 -> 20
      purchaseCost: null,
      ageYears: 10, // 15
    });

    expect(score.totalScore).toBe(100);
    expect(score.riskTier).toBe('critical');
    expect(score.components).toEqual({
      criticalityScore: 30,
      failureScore: 35,
      costScore: 20,
      ageScore: 15,
    });
  });

  it('computes low risk score for healthy new low-criticality device', () => {
    const score = calculateAssetRiskScore({
      criticalityLevel: 'low', // 5
      failureCount: 0, // 0
      totalMaintenanceCost: 0, // 0
      purchaseCost: 20000,
      ageYears: 1, // 1
    });

    expect(score.totalScore).toBe(6);
    expect(score.riskTier).toBe('low');
  });
});

describe('Service Account & Feature Flag Governance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.org = {
      id: 'org-1',
      status: 'active',
      settings: { features: { copilotEnabled: true, engineerRoundEnabled: false } },
    };
    state.user = {
      id: 'user-mgr-1',
      email: 'mgr@hospital.org',
      fullName: 'Biomed Manager',
      organizationId: 'org-1',
      accountStatus: 'active',
      avatarUrl: null,
    };
    state.roleAssignments = [{ userId: 'user-mgr-1', organizationId: 'org-1', code: 'SYS_ADMIN' }, { userId: 'user-mgr-1', organizationId: 'org-1', code: 'BIOMED_MGR' }];
    state.schedule = {
      id: 'sched-1',
      organizationId: 'org-1',
      agentType: 'pm_monitor',
      schedule: '0 7 * * *',
      enabled: true,
      configuration: { pmLeadDays: 7 },
      serviceAccountUserId: null,
      lastRunAt: null,
      nextRunAt: new Date('2026-11-28T07:00:00Z'),
      lastRunStatus: null,
      lastRunSummary: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  });

  it('strips SYS_ADMIN role from background service actor to preserve RBAC scope', async () => {
    const actor = await resolveBackgroundServiceActor('org-1');
    expect(actor.organizationId).toBe('org-1');
    expect(actor.roles).not.toContain('SYS_ADMIN');
    expect(actor.roles).toContain('BIOMED_MGR');
  });

  it('rejects inactive or unknown organization', async () => {
    state.org = { id: 'org-1', status: 'archived', settings: {} };
    await expect(resolveBackgroundServiceActor('org-1')).rejects.toThrow('not found or inactive');
    expect(await isOrganizationBackgroundAgentsAllowed('org-1')).toBe(false);
  });

  it('skips scheduled run when copilotEnabled feature flag is false', async () => {
    state.org = {
      id: 'org-1',
      status: 'active',
      settings: { features: { copilotEnabled: false, engineerRoundEnabled: false } },
    };

    const result = await runScheduleById(mgrActor, 'sched-1', 'cron');
    expect(result.status).toBe('skipped');
  });

  it('rejects invalid cron expression on upsertSchedule', async () => {
    await expect(
      upsertSchedule(mgrActor, { agentType: 'pm_monitor', schedule: 'invalid cron' }),
    ).rejects.toThrow('Invalid cron expression');
  });

  it('executes manual schedule run and creates a background_agent_run audit event', async () => {
    const result = await runScheduleById(mgrActor, 'sched-1', 'manual');
    expect(result.status).toBe('success');
    expect(mockCreateAgentAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        eventType: 'background_agent_run',
        toolName: 'scheduler.pm_monitor',
      }),
    );
  });

  it('skips event hook when failure_monitor schedule is disabled/absent', async () => {
    state.schedule = null;
    const res = await triggerFailureMonitorOnRecordFinalized('org-1', 'rec-1');
    expect(res).toBeNull();
  });
});
