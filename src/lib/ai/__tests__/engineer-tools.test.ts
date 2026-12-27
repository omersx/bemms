import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResolvedScope } from '../knowledge/scope';
import type { SessionUser } from '@/lib/auth/types';

const mockSelectResults: unknown[] = [];
const makeChain = (resultIndex: number) => {
  const result = mockSelectResults[resultIndex] ?? [];
  const chain: Record<string, unknown> = {};
  for (const method of ['from', 'leftJoin', 'innerJoin', 'where', 'groupBy', 'orderBy', 'limit', 'offset']) {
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

import { engineerListTool } from '../tools/engineer/list';
import { engineerActivityTool } from '../tools/engineer/activity';
import { maintenanceRecordsTool } from '../tools/maintenance/records';

const mockActor = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'admin@bemms.test',
  name: 'Admin',
  organizationId: '00000000-0000-4000-8000-000000000002',
  roles: ['SYS_ADMIN'],
} as unknown as SessionUser;

const ENGINEER_ID = '33333333-3333-4333-8333-333333333333';

beforeEach(() => {
  mockSelectResults.length = 0;
  selectCallIndex = 0;
  mockScope.isUnrestricted = true;
  mockScope.hospitalIds = [];
  mockScope.departmentIds = [];
});

describe('engineer.list tool', () => {
  it('returns safe engineer fields without exposing phone or auth secrets', async () => {
    mockSelectResults.push([
      {
        id: ENGINEER_ID,
        fullName: 'Eng. Sara Ali',
        employeeIdentifier: 'ENG-007',
        userJobTitle: 'Staff',
        profileId: 'prof-1',
        profileJobTitle: 'Senior Biomedical Engineer',
        specialization: 'ICU Monitoring',
        dutyStatus: 'on_duty',
        shiftHours: '08:00 AM - 04:00 PM',
        hospitalId: 'hosp-1',
        hospitalName: 'Main Hospital',
      },
    ]);

    const result = await engineerListTool.execute(
      { text: 'Sara', onlyWithEngineerProfile: false, limit: 20 },
      mockActor,
    );

    expect(result.success).toBe(true);
    expect(result.data?.totalFound).toBe(1);
    expect(result.data?.engineers[0]).toEqual({
      id: ENGINEER_ID,
      fullName: 'Eng. Sara Ali',
      employeeIdentifier: 'ENG-007',
      jobTitle: 'Senior Biomedical Engineer',
      specialization: 'ICU Monitoring',
      dutyStatus: 'on_duty',
      shiftHours: '08:00 AM - 04:00 PM',
      hospitalId: 'hosp-1',
      hospital: 'Main Hospital',
      hasEngineerProfile: true,
    });
    expect(result.data?.engineers[0]).not.toHaveProperty('passwordHash');
    expect(result.data?.engineers[0]).not.toHaveProperty('mobileNumber');
  });
});

describe('engineer.activity tool', () => {
  it('returns error when target engineer is outside the organization', async () => {
    mockSelectResults.push([]); // engineer lookup returns empty

    const result = await engineerActivityTool.execute({ engineerId: ENGINEER_ID, limit: 10 }, mockActor);
    expect(result.success).toBe(false);
    expect(result.error).toContain('Engineer not found');
  });

  it('rejects invalid date boundaries cleanly', async () => {
    const result = await engineerActivityTool.execute(
      { engineerId: ENGINEER_ID, dateFrom: 'bad-date', limit: 10 },
      mockActor,
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('Invalid dateFrom');
  });

  it('merges and sorts activity across tickets, records, and signatures newest-first', async () => {
    // 0: engineer lookup
    mockSelectResults.push([{ id: ENGINEER_ID, fullName: 'Eng. Sara Ali', jobTitle: 'Biomedical Engineer' }]);
    // 1: tickets
    mockSelectResults.push([
      {
        id: 'tck-1',
        ticketNumber: 'TCK-202612-01',
        title: 'Monitor power fault',
        statusCode: 'resolved',
        deviceId: 'dev-1',
        deviceName: 'Patient Monitor',
        reportedByUserId: 'other-user',
        triagedByUserId: null,
        assignedEngineerUserId: ENGINEER_ID,
        resolvedByUserId: ENGINEER_ID,
        closedByUserId: null,
        reportedAt: new Date('2026-12-20T08:00:00Z'),
        triagedAt: null,
        assignedAt: new Date('2026-12-20T09:00:00Z'),
        resolvedAt: new Date('2026-12-21T10:00:00Z'),
        closedAt: null,
        updatedAt: new Date('2026-12-21T10:00:00Z'),
      },
    ]);
    // 2: maintenance_records
    mockSelectResults.push([
      {
        id: 'rec-1',
        recordNumber: 'MR-202612-01',
        maintenanceType: 'corrective_maintenance',
        finalResultCode: 'passed',
        deviceId: 'dev-1',
        deviceName: 'Patient Monitor',
        completedAt: new Date('2026-12-22T12:00:00Z'),
      },
    ]);
    // 3: electronic_signatures
    mockSelectResults.push([
      {
        id: 'sig-1',
        entityType: 'maintenance_record',
        entityId: 'rec-1',
        signaturePurpose: 'perform',
        signatureStatus: 'active',
        signedAt: new Date('2026-12-22T12:05:00Z'),
      },
    ]);

    const result = await engineerActivityTool.execute(
      {
        engineerId: ENGINEER_ID,
        types: ['ticket', 'maintenance_record', 'signature'],
        limit: 10,
      },
      mockActor,
    );

    expect(result.success).toBe(true);
    expect(result.data?.totalReturned).toBe(3);
    expect(result.data?.activities.map((a) => `${a.type}:${a.action}`)).toEqual([
      'signature:Signed (perform)',
      'maintenance_record:Logged maintenance record',
      'ticket:Resolved ticket',
    ]);
  });
});

describe('maintenance.records tool', () => {
  it('returns performer name and attached active electronic signatures', async () => {
    mockSelectResults.push([
      {
        id: 'rec-1',
        recordNumber: 'MR-202612-01',
        maintenanceType: 'preventive_maintenance',
        technicalCategory: null,
        finalResultCode: 'passed',
        finalDeviceStatusCode: 'operational',
        isFinalized: true,
        deviceId: 'dev-1',
        deviceName: 'Infusion Pump',
        deviceCode: 'HOSP-ICU-003',
        taskNumber: 'MT-202612-01',
        performedByName: 'Eng. Sara Ali',
        diagnosis: 'Annual PM',
        workPerformed: 'Replaced battery and calibrated flow rate',
        completedAt: new Date('2026-12-22T11:00:00Z'),
      },
    ]);
    mockSelectResults.push([
      {
        entityId: 'rec-1',
        signaturePurpose: 'perform',
        signerNameSnapshot: 'Eng. Sara Ali',
        signerRoleSnapshot: 'BIOMED_ENGINEER',
        signedAt: new Date('2026-12-22T11:05:00Z'),
      },
    ]);

    const result = await maintenanceRecordsTool.execute({ deviceId: 'dev-1', limit: 10 }, mockActor);
    expect(result.success).toBe(true);
    expect(result.data?.totalFound).toBe(1);
    expect(result.data?.records[0].performedBy).toBe('Eng. Sara Ali');
    expect(result.data?.records[0].signers).toEqual([
      {
        purpose: 'perform',
        signerName: 'Eng. Sara Ali',
        signerRole: 'BIOMED_ENGINEER',
        signedAt: '2026-12-22T11:05:00.000Z',
      },
    ]);
  });
});
