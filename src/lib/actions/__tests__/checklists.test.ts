import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockSession, mockDb } = vi.hoisted(() => {
  const session = {
    id: 'user-eng-1',
    email: 'eng@bemms.local',
    fullName: 'Biomed Eng',
    organizationId: '00000000-0000-0000-0000-000000000001',
    roles: ['BIOMED_ENG'],
  };

  const insertReturning = vi.fn()
    .mockResolvedValueOnce([{ id: 'tpl-1', name: 'Ventilator PM', organizationId: session.organizationId }])
    .mockResolvedValueOnce([{ id: 'ver-1', versionNumber: 1, itemsJsonb: [] }]);

  const db = {
    query: {
      checklistTemplates: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'tpl-1',
            name: 'Ventilator PM',
            versions: [{ id: 'ver-1', versionNumber: 1, itemsJsonb: [{ id: 'item-1', label: 'Check power', inputType: 'pass_fail', isRequired: true, itemOrder: 1 }] }],
          },
        ]),
      },
      maintenanceTasks: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'task-1',
          organizationId: session.organizationId,
          hospitalId: '00000000-0000-0000-0000-000000000002',
          checklistTemplateVersion: {
            itemsJsonb: [{ id: 'item-1', label: 'Check power', inputType: 'pass_fail', isRequired: true, itemOrder: 1 }],
          },
        }),
      },
      maintenanceChecklistResults: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    },
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: insertReturning,
      }),
    }),
  };

  return { mockSession: session, mockDb: db };
});

vi.mock('@/lib/auth/rbac', () => ({
  requireAuth: vi.fn().mockImplementation(async () => mockSession),
  requireScope: vi.fn().mockResolvedValue(true),
}));

vi.mock('@/lib/audit', () => ({
  createAuditLog: vi.fn().mockResolvedValue({ id: 'audit-1' }),
}));

vi.mock('@/lib/db', () => ({
  db: mockDb,
}));

import { createChecklistTemplate, listChecklistTemplates, saveChecklistProgress } from '../checklists';

describe('ISS-20: Checklist Templates & Execution', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates a checklist template with version 1 items', async () => {
    const res = await createChecklistTemplate({
      organizationId: '00000000-0000-0000-0000-000000000001',
      name: 'Ventilator PM',
      maintenanceType: 'preventive_maintenance',
      items: [
        { id: 'item-1', label: 'Check power cable', inputType: 'pass_fail', isRequired: true, itemOrder: 1 },
      ],
    });

    expect(res.success).toBe(true);
    expect(mockDb.insert).toHaveBeenCalledTimes(2);
  });

  it('lists active checklist templates and saves task checklist execution results', async () => {
    const listRes = await listChecklistTemplates('00000000-0000-0000-0000-000000000001');
    expect(listRes.success).toBe(true);
    expect(listRes.data).toHaveLength(1);

    const saveRes = await saveChecklistProgress('task-1', {
      items: [{ templateItemId: 'item-1', resultCode: 'passed', notes: 'OK' }],
    });
    expect(saveRes.success).toBe(true);
  });
});
