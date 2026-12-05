import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Hoisted mocks for Vitest ───────────────────────────────────────────────────

const { mockSession, mockDeviceRecord, mockTxFindFirst, mockInsertValues, mockUpdateSet, mockDb } = vi.hoisted(() => {
  const session = {
    id: 'a0000000-0000-0000-0000-000000000099',
    email: 'engineer@bemms.local',
    fullName: 'Biomedical Manager John',
    organizationId: 'a0000000-0000-0000-0000-000000000001',
    roles: ['SYS_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG'],
  };

  const device = {
    id: 'a0000000-0000-0000-0000-000000000010',
    name: 'Infusion Pump Alaris GP',
    assetNumber: 'PUMP-ICU-04',
    serialNumber: 'SN-PUMP-8832',
    modelNameFree: 'Alaris GP Plus',
    internalCode: 'DEV-PUMP-04',
    opaqueReference: 'qr_pump_04',
    organizationId: 'a0000000-0000-0000-0000-000000000001',
    hospitalId: 'a0000000-0000-0000-0000-000000000002',
    departmentId: 'a0000000-0000-0000-0000-000000000003',
    locationId: 'a0000000-0000-0000-0000-000000000004',
    currentStatusCode: 'operational',
    operationalStatus: 'available',
    criticalityLevel: 'high',
    riskClassification: 'class_iib',
    purchaseCost: '15000.00',
    purchaseDate: '2025-01-10',
    technicalSpecifications: { voltage: '220V' },
  };

  const txFindFirst = vi.fn().mockResolvedValue(null);
  const insertValues = vi.fn().mockReturnValue({
    returning: vi.fn().mockImplementation(() => [{ ...device }]),
  });
  const updateSet = vi.fn().mockReturnValue({
    where: vi.fn().mockReturnValue({
      returning: vi.fn().mockImplementation(() => [{ ...device, currentStatusCode: 'under_maintenance' }]),
    }),
  });

  const db = {
    query: {
      devices: {
        findFirst: vi.fn().mockResolvedValue(device),
        findMany: vi.fn().mockResolvedValue([device]),
      },
      deviceCategories: {
        findMany: vi.fn().mockResolvedValue([{ id: 'a0000000-0000-0000-0000-000000000030', name: 'Infusion Pumps', code: 'PUMP' }]),
      },
      userAccessScopes: {
        findMany: vi.fn().mockResolvedValue([{ departmentId: 'a0000000-0000-0000-0000-000000000003' }]),
      },
    },
    insert: vi.fn(),
    update: vi.fn(),
    transaction: vi.fn().mockImplementation(async (callback: any) => {
      const tx = {
        query: {
          devices: {
            findFirst: txFindFirst,
          },
          deviceCategories: {
            findMany: vi.fn().mockResolvedValue([{ id: 'a0000000-0000-0000-0000-000000000030', name: 'Infusion Pumps', code: 'PUMP' }]),
          },
        },
        insert: vi.fn().mockReturnValue({
          values: insertValues,
        }),
        update: vi.fn().mockReturnValue({
          set: updateSet,
        }),
      };
      return callback(tx);
    }),
  };

  return { mockSession: session, mockDeviceRecord: device, mockTxFindFirst: txFindFirst, mockInsertValues: insertValues, mockUpdateSet: updateSet, mockDb: db };
});

vi.mock('@/lib/auth/rbac', () => ({
  requireAuth: vi.fn().mockImplementation(async () => mockSession),
  requireRole: vi.fn().mockImplementation(async (...roles: string[]) => {
    const hasRole = roles.some((r) => mockSession.roles.includes(r));
    if (!hasRole) throw new Error('Forbidden: insufficient permissions');
    return mockSession;
  }),
  requireScope: vi.fn().mockResolvedValue(true),
}));

vi.mock('@/lib/audit', () => ({
  createAuditLog: vi.fn().mockResolvedValue({ id: 'audit-log-1' }),
}));

vi.mock('../qr', () => ({
  generateInternalCode: vi.fn().mockReturnValue('DEV-VENT-2026-0001'),
  generateOpaqueReference: vi.fn().mockReturnValue('qr_opaque_ref_12345'),
}));

vi.mock('@/lib/db', () => ({
  db: mockDb,
}));

import { createDevice, changeDeviceStatus, transferDeviceLocation, decommissionDevice, getDevices, getDeviceProfile } from '../devices';

describe('Devices Server Actions (Integration)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDb.query.devices.findFirst.mockResolvedValue(mockDeviceRecord);
    mockTxFindFirst.mockResolvedValue(null);
  });

  describe('createDevice', () => {
    it('validates required fields and creates device with opaque QR code reference', async () => {
      const payload = {
        organizationId: 'a0000000-0000-0000-0000-000000000001',
        hospitalId: 'a0000000-0000-0000-0000-000000000002',
        departmentId: 'a0000000-0000-0000-0000-000000000003',
        name: 'Syringe Pump BD Alaris',
        modelNameFree: 'CC Plus',
        serialNumber: 'BD-SN-11002',
        assetNumber: 'PUMP-SYR-01',
        criticalityLevel: 'medium' as const,
        riskClassification: 'class_iia' as const,
      };

      const result: any = await createDevice(payload);
      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
    });

    it('rejects duplicate assetNumber with field-level error (ISS-03)', async () => {
      mockTxFindFirst.mockResolvedValueOnce({
        id: 'existing-id',
        name: 'Patient Monitor IntelliVue',
        internalCode: 'DEV-2026-0002',
        assetNumber: 'HOSP-ICU-002',
      });

      const result: any = await createDevice({
        organizationId: 'a0000000-0000-0000-0000-000000000001',
        hospitalId: 'a0000000-0000-0000-0000-000000000002',
        departmentId: 'a0000000-0000-0000-0000-000000000003',
        name: 'QA Test Infusion Pump',
        assetNumber: 'HOSP-ICU-002',
      });

      expect(result.success).toBe(false);
      expect(result.field).toBe('assetNumber');
      expect(result.error).toContain('HOSP-ICU-002');
      expect(result.error).toContain('Patient Monitor IntelliVue');
    });

    it('rejects device registration when assetNumber or name is missing', async () => {
      const result: any = await createDevice({
        organizationId: 'a0000000-0000-0000-0000-000000000001',
      });
      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  describe('changeDeviceStatus', () => {
    it('updates device status and requires a reason for audit history', async () => {
      const result: any = await changeDeviceStatus('a0000000-0000-0000-0000-000000000010', {
        newStatusCode: 'under_maintenance',
        reason: 'Scheduled preventive maintenance due',
      });

      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
    });

    it('rejects update if reason is missing or empty', async () => {
      const result: any = await changeDeviceStatus('a0000000-0000-0000-0000-000000000010', {
        newStatusCode: 'out_of_service',
        reason: '',
      });

      expect(result.success).toBe(false);
    });
  });

  describe('transferDeviceLocation', () => {
    it('successfully transfers device location to new department and room (ISS-10)', async () => {
      const result: any = await transferDeviceLocation('a0000000-0000-0000-0000-000000000010', {
        destinationHospitalId: 'a0000000-0000-0000-0000-000000000002',
        destinationDepartmentId: 'a0000000-0000-0000-0000-000000000005',
        exactLocationDescription: 'QA Bay 3',
        transferReason: 'department_change',
        notes: 'Moved to ICU Bay 3',
      });

      expect(result.success).toBe(true);
      expect(mockUpdateSet).toHaveBeenCalledWith(
        expect.objectContaining({ exactLocationDescription: 'QA Bay 3' })
      );
      expect(mockInsertValues).toHaveBeenCalledWith(
        expect.objectContaining({ notes: 'Location: QA Bay 3 — Moved to ICU Bay 3' })
      );
    });
  });

  describe('decommissionDevice', () => {
    it('decommissions device with recorded justification and disposal method', async () => {
      const result: any = await decommissionDevice('a0000000-0000-0000-0000-000000000010', {
        reason: 'Beyond economic repair, parts obsolete by manufacturer',
        disposition: 'electronic_waste_recycling',
      });

      expect(result.success).toBe(true);
      expect(mockUpdateSet).toHaveBeenCalledWith(
        expect.objectContaining({
          currentStatusCode: 'decommissioned',
          lifecycleStatus: 'decommissioned',
        })
      );
    });

    it('removes decommission action once device is decommissioned while preserving profile history (ISS-12)', async () => {
      mockDb.query.devices.findFirst.mockResolvedValueOnce({
        ...mockDeviceRecord,
        currentStatusCode: 'decommissioned',
        lifecycleStatus: 'decommissioned',
      });

      const res = await getDeviceProfile(mockDeviceRecord.id);
      expect(res.success).toBe(true);
      expect(res.data?.allowedActions).not.toContain('decommission');
      expect(res.data?.allowedActions).not.toContain('report_problem');
      expect(res.data?.visibleSections).toContain('status-history');
    });
  });

  describe('ISS-02: Department Scope & Financial Field Isolation', () => {
    it('returns empty list when STAFF has no department scope', async () => {
      const originalRoles = mockSession.roles;
      mockSession.roles = ['STAFF'];
      mockDb.query.userAccessScopes.findMany.mockResolvedValueOnce([]);

      const res: any = await getDevices();
      expect(res.success).toBe(true);
      expect(res.data).toEqual([]);
      expect(mockDb.query.devices.findMany).not.toHaveBeenCalled();
      mockSession.roles = originalRoles;
    });

    it('passes status filter and ignores invalid status values safely (ISS-05)', async () => {
      await getDevices({ status: 'out_of_service' });
      expect(mockDb.query.devices.findMany).toHaveBeenCalledTimes(1);

      mockDb.query.devices.findMany.mockClear();
      await getDevices({ status: 'non_existent_status' });
      expect(mockDb.query.devices.findMany).toHaveBeenCalledTimes(1);
    });

    it('denies cross-department getDeviceProfile for STAFF and strips purchaseCost in own department', async () => {
      const originalRoles = mockSession.roles;
      mockSession.roles = ['STAFF'];

      // Out-of-scope department -> FORBIDDEN
      mockDb.query.userAccessScopes.findMany.mockResolvedValueOnce([{ departmentId: 'dept-other' }]);
      const forbiddenRes = await getDeviceProfile(mockDeviceRecord.id);
      expect(forbiddenRes.success).toBe(false);
      expect(forbiddenRes.code).toBe('FORBIDDEN');

      // In-scope department -> allowed, purchaseCost stripped
      mockDb.query.userAccessScopes.findMany.mockResolvedValueOnce([{ departmentId: mockDeviceRecord.departmentId }]);
      const allowedRes = await getDeviceProfile(mockDeviceRecord.id);
      expect(allowedRes.success).toBe(true);
      expect(allowedRes.data?.device.purchaseCost).toBeNull();
      expect(allowedRes.data?.profileLevel).toBe('staff');

      mockSession.roles = originalRoles;
    });
  });
});
