import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockSession, mockCreateTask, mockDb } = vi.hoisted(() => {
  const session = {
    id: 'user-admin-1',
    email: 'admin@bemms.local',
    fullName: 'System Admin',
    organizationId: '00000000-0000-0000-0000-000000000001',
    roles: ['SYS_ADMIN'],
  };

  const createdPlan = {
    id: 'plan-1',
    organizationId: '00000000-0000-0000-0000-000000000001',
    hospitalId: '00000000-0000-0000-0000-000000000002',
    departmentId: '00000000-0000-0000-0000-000000000003',
    deviceId: '00000000-0000-0000-0000-000000000010',
    planTypeCode: 'preventive_maintenance',
    title: 'Quarterly ICU Ventilator PM',
    nextDueDate: new Date(),
    assignedEngineerUserId: null,
    checklistTemplateVersionId: null,
    instructions: null,
  };

  const insertReturning = vi.fn()
    .mockResolvedValueOnce([createdPlan])
    .mockResolvedValueOnce([{ id: 'occ-1' }]);

  const db = {
    query: {
      devices: {
        findFirst: vi.fn().mockResolvedValue({
          id: '00000000-0000-0000-0000-000000000010',
          name: 'ICU Ventilator',
          departmentId: '00000000-0000-0000-0000-000000000003',
          nextPmDueDate: null,
        }),
      },
      maintenancePlans: {
        findMany: vi.fn().mockResolvedValue([createdPlan]),
      },
    },
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: insertReturning,
      }),
    }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([]),
      }),
    }),
  };

  return {
    mockSession: session,
    mockCreateTask: vi.fn().mockResolvedValue({ success: true, data: { id: 'task-1' } }),
    mockDb: db,
  };
});

vi.mock('@/lib/auth/rbac', () => ({
  requireAuth: vi.fn().mockImplementation(async () => mockSession),
  requireRole: vi.fn().mockImplementation(async () => mockSession),
  requireScope: vi.fn().mockResolvedValue(true),
}));

vi.mock('@/lib/audit', () => ({
  createAuditLog: vi.fn().mockResolvedValue({ id: 'audit-1' }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('../maintenance-tasks', () => ({
  createMaintenanceTask: mockCreateTask,
}));

vi.mock('@/lib/db', () => ({
  db: mockDb,
}));

import { createMaintenancePlan, listMaintenancePlans } from '../maintenance-plans';

describe('ISS-11 & ISS-17: Maintenance Plans', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates a PM plan, creates an initial occurrence, and generates a due task within lead time', async () => {
    const dueSoon = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();

    const res = await createMaintenancePlan({
      organizationId: '00000000-0000-0000-0000-000000000001',
      hospitalId: '00000000-0000-0000-0000-000000000002',
      departmentId: '00000000-0000-0000-0000-000000000003',
      deviceId: '00000000-0000-0000-0000-000000000010',
      planTypeCode: 'preventive_maintenance',
      title: 'Quarterly ICU Ventilator PM',
      calculationMethod: 'fixed_calendar',
      frequencyInterval: 3,
      frequencyUnit: 'months',
      startBaselineDate: dueSoon,
      leadTimeDays: 30,
    });

    expect(res.success).toBe(true);
    expect(mockCreateTask).toHaveBeenCalledTimes(1);
    expect(mockDb.insert).toHaveBeenCalledTimes(2);
  });

  it('listMaintenancePlans returns plans from database instead of hardcoded samples', async () => {
    const res = await listMaintenancePlans();
    expect(res.success).toBe(true);
    expect(res.data).toHaveLength(1);
    expect(mockDb.query.maintenancePlans.findMany).toHaveBeenCalledTimes(1);
  });
});
