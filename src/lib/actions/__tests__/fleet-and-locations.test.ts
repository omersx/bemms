import { describe, it, expect, vi, beforeEach } from 'vitest';

const IDS = {
  org: 'a0000000-0000-0000-0000-000000000001',
  hosp: 'a0000000-0000-0000-0000-000000000002',
  dept: 'a0000000-0000-0000-0000-000000000003',
  loc1: 'a0000000-0000-0000-0000-000000000004',
  mfr: 'a0000000-0000-0000-0000-000000000005',
  cat: 'a0000000-0000-0000-0000-000000000006',
  model: 'a0000000-0000-0000-0000-000000000007',
  user: 'a0000000-0000-0000-0000-000000000099',
};

const { mockState, mockDb } = vi.hoisted(() => {
  const state = {
    session: {
      id: 'a0000000-0000-0000-0000-000000000099',
      organizationId: 'a0000000-0000-0000-0000-000000000001',
      roles: ['BIOMED_MGR'] as string[],
    },
    inserted: [] as any[],
    txDeviceFindFirst: vi.fn().mockResolvedValue(null),
    existingLocations: [] as any[],
    activeDevicesInLoc: [] as any[],
    existingModel: null as any,
  };

  let seq = 1;
  const makeInsert = () =>
    vi.fn().mockImplementation(() => ({
      values: vi.fn().mockImplementation((val: any) => {
        state.inserted.push(val);
        return {
          returning: vi.fn().mockResolvedValue([{ id: `00000000-0000-0000-0000-${String(seq++).padStart(12, '0')}`, ...val }]),
        };
      }),
    }));

  const db: any = {
    query: {
      departments: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'a0000000-0000-0000-0000-000000000003',
          hospitalId: 'a0000000-0000-0000-0000-000000000002',
          organizationId: 'a0000000-0000-0000-0000-000000000001',
        }),
      },
      locations: {
        findFirst: vi.fn().mockImplementation(async () => state.existingLocations[0] || null),
        findMany: vi.fn().mockImplementation(async () => state.existingLocations),
      },
      devices: {
        findMany: vi.fn().mockImplementation(async () => state.activeDevicesInLoc),
        findFirst: vi.fn().mockResolvedValue(null),
      },
      manufacturers: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'a0000000-0000-0000-0000-000000000005',
          organizationId: 'a0000000-0000-0000-0000-000000000001',
        }),
      },
      deviceModels: {
        findFirst: vi.fn().mockImplementation(async () => state.existingModel),
        findMany: vi.fn().mockResolvedValue([]),
      },
      deviceCategories: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'a0000000-0000-0000-0000-000000000006', name: 'Patient Monitor', code: 'MON', criticalityLevel: 'high', riskClassification: 'class_iib' },
        ]),
      },
    },
    insert: makeInsert(),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{ id: 'a0000000-0000-0000-0000-000000000004', status: 'archived' }]),
        }),
      }),
    }),
    transaction: vi.fn().mockImplementation(async (cb: any) =>
      cb({
        query: {
          devices: { findFirst: state.txDeviceFindFirst },
          deviceCategories: db.query.deviceCategories,
          deviceModels: { findFirst: vi.fn().mockResolvedValue({ id: 'a0000000-0000-0000-0000-000000000007', modelName: 'MX750' }) },
        },
        insert: makeInsert(),
        update: db.update,
      })
    ),
  };

  return { mockState: state, mockDb: db };
});

vi.mock('@/lib/auth/rbac', () => ({
  requireAuth: vi.fn().mockImplementation(async () => mockState.session),
  requireRole: vi.fn().mockImplementation(async (...roles: string[]) => {
    if (!roles.some((r) => mockState.session.roles.includes(r))) {
      throw new Error('Insufficient role permissions');
    }
    return mockState.session;
  }),
  requireScope: vi.fn().mockResolvedValue(true),
  getScopedHospitalIds: vi.fn().mockResolvedValue(null),
}));

vi.mock('@/lib/audit', () => ({
  createAuditLog: vi.fn().mockResolvedValue({ id: 'audit-1' }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: mockDb,
}));

import { createLocation, createLocationsBatch, archiveLocation } from '../locations';
import { createDeviceModel } from '../device-models';
import { createDevicesBatch } from '../devices';

describe('Fleet locations, device models, and batch registration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.session.roles = ['BIOMED_MGR'];
    mockState.inserted.length = 0;
    mockState.existingLocations = [];
    mockState.activeDevicesInLoc = [];
    mockState.existingModel = null;
    mockState.txDeviceFindFirst.mockResolvedValue(null);
  });

  describe('Rooms / Beds RBAC (Admins + BIOMED_MGR only)', () => {
    it('blocks BIOMED_ENG from creating rooms/beds', async () => {
      mockState.session.roles = ['BIOMED_ENG'];
      await expect(
        createLocation({
          organizationId: IDS.org,
          hospitalId: IDS.hosp,
          departmentId: IDS.dept,
          locationType: 'bed',
          name: 'ICU Bed 01',
        })
      ).rejects.toThrow(/Insufficient role permissions/i);
    });

    it('allows BIOMED_MGR to batch-create beds and skips existing names', async () => {
      mockState.existingLocations = [{ name: 'ICU Bed 02' }];
      const res: any = await createLocationsBatch({
        organizationId: IDS.org,
        hospitalId: IDS.hosp,
        departmentId: IDS.dept,
        locationType: 'bed',
        prefix: 'ICU Bed',
        startNumber: 1,
        count: 3,
        padding: 2,
      });

      expect(res.success).toBe(true);
      expect(res.data.created.map((r: any) => r.name)).toEqual(['ICU Bed 01', 'ICU Bed 03']);
      expect(res.data.skipped).toEqual(['ICU Bed 02']);
    });

    it('blocks archiving a bed while active devices are still assigned to it', async () => {
      mockState.existingLocations = [{
        id: IDS.loc1,
        organizationId: IDS.org,
        hospitalId: IDS.hosp,
        departmentId: IDS.dept,
        name: 'ICU Bed 01',
      }];
      mockState.activeDevicesInLoc = [{ id: 'dev-1', assetNumber: 'HOSP-ICU-001' }];

      const res: any = await archiveLocation(IDS.loc1);
      expect(res.success).toBe(false);
      expect(res.error).toContain('1 active device(s)');
    });
  });

  describe('Device Models catalog', () => {
    it('rejects duplicate model name under the same manufacturer', async () => {
      mockState.existingModel = { id: IDS.model, modelName: 'MX750' };
      const res: any = await createDeviceModel({
        organizationId: IDS.org,
        manufacturerId: IDS.mfr,
        modelName: 'MX750',
      });
      expect(res.success).toBe(false);
      expect(res.error).toContain('already exists');
    });

    it('creates a catalog model with category defaults', async () => {
      const res: any = await createDeviceModel({
        organizationId: IDS.org,
        manufacturerId: IDS.mfr,
        deviceCategoryId: IDS.cat,
        modelName: 'MX750',
        defaultCriticalityLevel: 'high',
        defaultRiskClassification: 'class_iib',
        defaultPmIntervalDays: 180,
      });
      expect(res.success).toBe(true);
    });
  });

  describe('createDevicesBatch', () => {
    it('rejects duplicate asset numbers within the submitted batch', async () => {
      const res: any = await createDevicesBatch({
        organizationId: IDS.org,
        hospitalId: IDS.hosp,
        departmentId: IDS.dept,
        name: 'Patient Monitor IntelliVue',
        units: [
          { assetNumber: 'ICU-MON-001', serialNumber: 'SN-1' },
          { assetNumber: 'icu-mon-001', serialNumber: 'SN-2' },
        ],
      });
      expect(res.success).toBe(false);
      expect(res.field).toBe('assetNumber');
    });

    it('rejects duplicate serial numbers within the submitted batch', async () => {
      const res: any = await createDevicesBatch({
        organizationId: IDS.org,
        hospitalId: IDS.hosp,
        departmentId: IDS.dept,
        name: 'Patient Monitor IntelliVue',
        units: [
          { assetNumber: 'ICU-MON-001', serialNumber: 'MX-100' },
          { assetNumber: 'ICU-MON-002', serialNumber: 'mx-100' },
        ],
      });
      expect(res.success).toBe(false);
      expect(res.field).toBe('serialNumber');
    });

    it('creates separate device profiles, unique QR tokens, status and location history per unit', async () => {
      const res: any = await createDevicesBatch({
        organizationId: IDS.org,
        hospitalId: IDS.hosp,
        departmentId: IDS.dept,
        name: 'Patient Monitor IntelliVue',
        manufacturerId: IDS.mfr,
        deviceModelId: IDS.model,
        units: [
          { assetNumber: 'ICU-MON-001', serialNumber: 'MX-001', exactLocationDescription: 'ICU Bed 01' },
          { assetNumber: 'ICU-MON-002', serialNumber: 'MX-002', exactLocationDescription: 'ICU Bed 02' },
          { assetNumber: 'ICU-MON-003', serialNumber: null, exactLocationDescription: 'ICU Bed 03' },
        ],
      });

      expect(res.success).toBe(true);
      expect(res.data).toHaveLength(3);
      const qrs = new Set(res.data.map((d: any) => d.opaqueReference));
      expect(qrs.size).toBe(3);
      // 3 devices × 4 inserts (device + qr + statusHistory + locationHistory) = 12 inserts
      expect(mockState.inserted).toHaveLength(12);
    });
  });
});
