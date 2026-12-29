import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { ResolvedScope } from '../knowledge/scope';
import type { SessionUser } from '@/lib/auth/types';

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

import { deviceSearchTool } from '../tools/device/search';
import { deviceFleetSummaryTool } from '../tools/device/fleet-summary';
import { locationListTool } from '../tools/location/list';
import { ticketSearchTool } from '../tools/ticket/search';
import {
  BUILTIN_READ_TOOL_NAMES,
  prepareBuiltinReadTools,
  buildBuiltinToolsSystemPromptSection,
} from '../orchestrator/builtin-tools';

const mockActor = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'eng@bemms.test',
  name: 'Engineer',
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

describe('device.search fleet & location upgrades', () => {
  it('returns model/location fallbacks, locationType, totalMatching, offset, and truncated', async () => {
    mockSelectResults.push([{ totalMatching: 12 }]);
    mockSelectResults.push([
      {
        id: 'dev-1',
        name: 'Patient Monitor IntelliVue',
        internalCode: 'DEV-001',
        assetNumber: 'HOSP-ICU-002',
        serialNumber: 'MX75-99210',
        currentStatusCode: 'waiting_for_parts',
        criticalityLevel: 'high',
        nextPmDueDate: '2027-03-01',
        modelNameFree: 'MX750',
        exactLocationDescription: 'ICU Bed 01',
        manufacturerName: 'Philips Healthcare',
        modelName: null,
        categoryName: 'Patient Monitor',
        departmentName: 'ICU',
        hospitalName: 'singa hospital',
        locationName: null,
        locationType: null,
      },
      {
        id: 'dev-2',
        name: 'Mechanical Ventilator',
        internalCode: 'DEV-002',
        assetNumber: 'HOSP-ICU-001',
        serialNumber: 'PB980-88412',
        currentStatusCode: 'operational',
        criticalityLevel: 'high',
        nextPmDueDate: null,
        modelNameFree: 'Fallback Ignored',
        exactLocationDescription: 'Fallback Ignored',
        manufacturerName: 'Medtronic',
        modelName: 'Puritan Bennett 980',
        categoryName: 'Ventilator',
        departmentName: 'ICU',
        hospitalName: 'singa hospital',
        locationName: 'ICU Bed 01',
        locationType: 'bed',
      },
    ]);

    const res = await deviceSearchTool.execute(
      { text: 'ICU Bed 01', offset: 0, limit: 2 },
      mockActor,
    );

    expect(res.success).toBe(true);
    expect(res.data?.totalFound).toBe(2);
    expect(res.data?.totalMatching).toBe(12);
    expect(res.data?.truncated).toBe(true);
    expect(res.data?.devices[0].model).toBe('MX750');
    expect(res.data?.devices[0].location).toBe('ICU Bed 01');
    expect(res.data?.devices[1].model).toBe('Puritan Bennett 980');
    expect(res.data?.devices[1].locationType).toBe('bed');
  });

  it('rejects invalid statusCode and criticalityLevel before querying Postgres', async () => {
    const badStatus = await deviceSearchTool.execute({ statusCode: 'broken', limit: 10, offset: 0 }, mockActor);
    expect(badStatus.success).toBe(false);
    expect(badStatus.error).toContain('Invalid statusCode');

    const badCrit = await deviceSearchTool.execute({ criticalityLevel: 'extreme', limit: 10, offset: 0 }, mockActor);
    expect(badCrit.success).toBe(false);
    expect(badCrit.error).toContain('Invalid criticalityLevel');
  });

  it('fails closed when a non-unrestricted user has no hospital or department scopes', async () => {
    mockScope.isUnrestricted = false;
    const res = await deviceSearchTool.execute({ limit: 10, offset: 0 }, mockActor);
    expect(res.success).toBe(true);
    expect(res.data?.devices).toEqual([]);
    expect(res.data?.totalMatching).toBe(0);
    expect(selectCallIndex).toBe(0);
  });
});

describe('location.list tool', () => {
  it('returns rooms/beds with deviceCount and attentionCount', async () => {
    mockSelectResults.push([
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'ICU Bed 01',
        code: 'ICU-ICU-BED-01',
        locationType: 'bed',
        status: 'active',
        departmentId: '22222222-2222-4222-8222-222222222222',
        departmentName: 'ICU',
        hospitalId: '33333333-3333-4333-8333-333333333333',
        hospitalName: 'singa hospital',
        deviceCount: 4,
        attentionCount: 1,
      },
    ]);

    const res = await locationListTool.execute(
      { locationType: 'bed', status: 'active', limit: 50 },
      mockActor,
    );

    expect(res.success).toBe(true);
    expect(res.data?.totalFound).toBe(1);
    expect(res.data?.locations[0]).toMatchObject({
      name: 'ICU Bed 01',
      locationType: 'bed',
      deviceCount: 4,
      attentionCount: 1,
    });
  });

  it('fails closed when scoped user has no access scopes', async () => {
    mockScope.isUnrestricted = false;
    const res = await locationListTool.execute({ status: 'active', limit: 50 }, mockActor);
    expect(res.success).toBe(true);
    expect(res.data?.locations).toEqual([]);
    expect(selectCallIndex).toBe(0);
  });
});

describe('device.fleet_summary tool', () => {
  it('aggregates counts, operational/attention split, distinctBrands/Models, and truncation', async () => {
    mockSelectResults.push([{ totalDevices: 10, totalOperational: 8, totalAttention: 2 }]);
    mockSelectResults.push([{ totalGroups: 2 }]);
    mockSelectResults.push([
      {
        key: '44444444-4444-4444-8444-444444444444',
        label: 'Patient Monitor',
        secondaryLabel: null,
        totalUnits: 6,
        operationalCount: 5,
        attentionCount: 1,
        distinctBrands: 4,
        distinctModels: 5,
      },
    ]);

    const res = await deviceFleetSummaryTool.execute(
      { groupBy: 'category', limit: 1 },
      mockActor,
    );

    expect(res.success).toBe(true);
    expect(res.data).toEqual({
      groupBy: 'category',
      totalDevices: 10,
      totalOperational: 8,
      totalAttention: 2,
      totalGroups: 2,
      truncated: true,
      groups: [
        {
          key: '44444444-4444-4444-8444-444444444444',
          label: 'Patient Monitor',
          secondaryLabel: null,
          totalUnits: 6,
          operationalCount: 5,
          attentionCount: 1,
          distinctBrands: 4,
          distinctModels: 5,
        },
      ],
    });
    expect(res.sourceRecordIds).toEqual(['44444444-4444-4444-8444-444444444444']);
  });

  it('returns empty structure cleanly when zero active devices match', async () => {
    mockSelectResults.push([{ totalDevices: 0, totalOperational: 0, totalAttention: 0 }]);
    const res = await deviceFleetSummaryTool.execute({ groupBy: 'model', limit: 20 }, mockActor);
    expect(res.success).toBe(true);
    expect(res.data?.totalDevices).toBe(0);
    expect(res.data?.groups).toEqual([]);
  });

  it('rejects invalid statusCode and fails closed with no scope', async () => {
    const bad = await deviceFleetSummaryTool.execute({ groupBy: 'brand', statusCode: 'invalid', limit: 10 }, mockActor);
    expect(bad.success).toBe(false);
    expect(bad.error).toContain('Invalid statusCode');

    mockScope.isUnrestricted = false;
    const empty = await deviceFleetSummaryTool.execute({ groupBy: 'location', limit: 10 }, mockActor);
    expect(empty.success).toBe(true);
    expect(empty.data?.totalDevices).toBe(0);
  });
});

describe('ticket.search unit disambiguation', () => {
  it('returns asset number, serial number, model, and bed/location on matching tickets', async () => {
    mockSelectResults.push([{ totalMatching: 1 }]);
    mockSelectResults.push([
      {
        id: 'tck-99',
        ticketNumber: 'TCK-202612-0099',
        title: 'NIBP cuff leak',
        description: 'Monitor fails cuff test',
        statusCode: 'in_progress',
        priorityCode: 'p2_high',
        ticketType: 'device_problem',
        reportedImpact: 'device_not_usable',
        deviceId: 'dev-99',
        deviceName: 'Patient Monitor IntelliVue',
        deviceAssetNumber: 'HOSP-ICU-MON-003',
        deviceSerialNumber: 'MX75-99213',
        deviceModelName: 'MX750',
        deviceModelNameFree: null,
        deviceLocationName: 'ICU Bed 03',
        deviceExactLocation: null,
        ticketExactLocation: null,
        departmentName: 'ICU',
        hospitalName: 'singa hospital',
        assignedEngineerName: 'Eng. Tariq',
        reportedByName: 'Nurse Lina',
        triagedByName: null,
        resolvedByName: null,
        closedByName: null,
        reportedAt: new Date('2026-12-28T10:00:00.000Z'),
        triagedAt: null,
        resolvedAt: null,
        closedAt: null,
      },
    ]);

    const res = await ticketSearchTool.execute({ limit: 10, offset: 0, sortBy: 'newest' }, mockActor);
    expect(res.success).toBe(true);
    expect(res.data?.tickets[0]).toMatchObject({
      deviceAssetNumber: 'HOSP-ICU-MON-003',
      deviceSerialNumber: 'MX75-99213',
      deviceModel: 'MX750',
      deviceLocation: 'ICU Bed 03',
    });
  });
});

describe('builtin-tools registration', () => {
  it('exposes device_fleet_summary and location_list as read-only built-in tools', () => {
    expect(BUILTIN_READ_TOOL_NAMES).toContain('device_fleet_summary');
    expect(BUILTIN_READ_TOOL_NAMES).toContain('location_list');

    const entries = prepareBuiltinReadTools();
    const names = entries.map((e) => e.llmTool.name);
    expect(names).toContain('device_fleet_summary');
    expect(names).toContain('location_list');

    const prompt = buildBuiltinToolsSystemPromptSection(entries);
    expect(prompt).toContain('device_fleet_summary');
    expect(prompt).toContain('location_list');
    expect(prompt).toContain('assetNumber');
  });
});
