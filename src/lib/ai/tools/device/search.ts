/**
 * BEMMS AI Tool — Device Search
 *
 * Search medical devices by name, internal code, asset number, serial number,
 * manufacturer/brand, model, category, room/bed/location, status, or criticality
 * within the user's authorized scope.
 */

import { z } from 'zod';
import { eq, and, or, ilike, inArray, sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  devices, departments, hospitals, locations,
  deviceCategories, manufacturers, deviceModels,
} from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';

export const DEVICE_STATUS_CODES = [
  'operational',
  'operational_with_limitations',
  'under_maintenance',
  'under_repair',
  'waiting_for_parts',
  'awaiting_release',
  'out_of_service',
  'standby',
  'decommissioned',
] as const;

export const DEVICE_CRITICALITY_LEVELS = ['critical', 'high', 'medium', 'low'] as const;

export const DEVICE_ATTENTION_STATUS_CODES = [
  'out_of_service',
  'under_repair',
  'under_maintenance',
  'waiting_for_parts',
  'awaiting_release',
] as const;

const inputSchema = z.object({
  text: z.string().max(200).optional(),
  statusCode: z.string().max(50).optional(),
  manufacturerId: z.string().uuid().optional(),
  deviceModelId: z.string().uuid().optional(),
  deviceCategoryId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  hospitalId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  criticalityLevel: z.string().max(20).optional(),
  offset: z.number().int().min(0).max(10000).default(0),
  limit: z.number().int().min(1).max(50).default(10),
});

type DeviceSearchInput = z.infer<typeof inputSchema>;

interface DeviceSearchResult {
  devices: Array<{
    id: string;
    name: string;
    internalCode: string;
    assetNumber: string;
    serialNumber: string | null;
    currentStatusCode: string;
    criticalityLevel: string | null;
    manufacturer: string | null;
    model: string | null;
    category: string | null;
    department: string | null;
    hospital: string | null;
    location: string | null;
    locationType: string | null;
    nextPmDueDate: string | null;
    url: string;
  }>;
  totalFound: number;
  totalMatching: number;
  offset: number;
  truncated: boolean;
}

async function executeDeviceSearch(
  input: DeviceSearchInput,
  actor: SessionUser,
): Promise<ToolResult<DeviceSearchResult>> {
  try {
    const scope = await resolveUserKnowledgeScope(actor);
    if (!scope.organizationId) {
      return { success: false, error: 'No organization context' };
    }

    // Fail closed when a non-unrestricted user has no hospital or department scopes
    if (!scope.isUnrestricted && scope.hospitalIds.length === 0 && scope.departmentIds.length === 0) {
      return {
        success: true,
        data: { devices: [], totalFound: 0, totalMatching: 0, offset: input.offset, truncated: false },
        sourceRecordIds: [],
      };
    }

    const conditions: SQL[] = [
      eq(devices.organizationId, scope.organizationId),
      eq(devices.lifecycleStatus, 'active'),
    ];

    if (!scope.isUnrestricted) {
      if (scope.hospitalIds.length > 0) {
        conditions.push(inArray(devices.hospitalId, scope.hospitalIds));
      }
      if (scope.departmentIds.length > 0) {
        conditions.push(inArray(devices.departmentId, scope.departmentIds));
      }
    }

    if (input.statusCode) {
      if (!(DEVICE_STATUS_CODES as readonly string[]).includes(input.statusCode)) {
        return {
          success: false,
          error: `Invalid statusCode "${input.statusCode}". Valid values: ${DEVICE_STATUS_CODES.join(', ')}`,
        };
      }
      conditions.push(eq(devices.currentStatusCode, input.statusCode as typeof DEVICE_STATUS_CODES[number]));
    }

    if (input.criticalityLevel) {
      if (!(DEVICE_CRITICALITY_LEVELS as readonly string[]).includes(input.criticalityLevel)) {
        return {
          success: false,
          error: `Invalid criticalityLevel "${input.criticalityLevel}". Valid values: ${DEVICE_CRITICALITY_LEVELS.join(', ')}`,
        };
      }
      conditions.push(eq(devices.criticalityLevel, input.criticalityLevel as typeof DEVICE_CRITICALITY_LEVELS[number]));
    }

    if (input.manufacturerId) conditions.push(eq(devices.manufacturerId, input.manufacturerId));
    if (input.deviceModelId) conditions.push(eq(devices.deviceModelId, input.deviceModelId));
    if (input.deviceCategoryId) conditions.push(eq(devices.deviceCategoryId, input.deviceCategoryId));
    if (input.departmentId) conditions.push(eq(devices.departmentId, input.departmentId));
    if (input.hospitalId) conditions.push(eq(devices.hospitalId, input.hospitalId));
    if (input.locationId) conditions.push(eq(devices.locationId, input.locationId));

    // Text search across device identifiers, brand, model, category, and room/bed/location
    if (input.text && input.text.trim().length > 0) {
      const pattern = `%${input.text.trim()}%`;
      conditions.push(
        or(
          ilike(devices.name, pattern),
          ilike(devices.internalCode, pattern),
          ilike(devices.assetNumber, pattern),
          ilike(devices.serialNumber, pattern),
          ilike(devices.modelNameFree, pattern),
          ilike(devices.exactLocationDescription, pattern),
          ilike(manufacturers.name, pattern),
          ilike(deviceModels.modelName, pattern),
          ilike(deviceCategories.name, pattern),
          ilike(locations.name, pattern),
        )!,
      );
    }

    const whereClause = and(...conditions);

    const [countRow] = await db
      .select({ totalMatching: sql<number>`count(*)::int` })
      .from(devices)
      .leftJoin(manufacturers, eq(devices.manufacturerId, manufacturers.id))
      .leftJoin(deviceModels, eq(devices.deviceModelId, deviceModels.id))
      .leftJoin(deviceCategories, eq(devices.deviceCategoryId, deviceCategories.id))
      .leftJoin(locations, eq(devices.locationId, locations.id))
      .where(whereClause);

    const totalMatching = Number(countRow?.totalMatching ?? 0);

    const rows = await db
      .select({
        id: devices.id,
        name: devices.name,
        internalCode: devices.internalCode,
        assetNumber: devices.assetNumber,
        serialNumber: devices.serialNumber,
        currentStatusCode: devices.currentStatusCode,
        criticalityLevel: devices.criticalityLevel,
        nextPmDueDate: devices.nextPmDueDate,
        modelNameFree: devices.modelNameFree,
        exactLocationDescription: devices.exactLocationDescription,
        manufacturerName: manufacturers.name,
        modelName: deviceModels.modelName,
        categoryName: deviceCategories.name,
        departmentName: departments.name,
        hospitalName: hospitals.name,
        locationName: locations.name,
        locationType: locations.locationType,
      })
      .from(devices)
      .leftJoin(manufacturers, eq(devices.manufacturerId, manufacturers.id))
      .leftJoin(deviceModels, eq(devices.deviceModelId, deviceModels.id))
      .leftJoin(deviceCategories, eq(devices.deviceCategoryId, deviceCategories.id))
      .leftJoin(departments, eq(devices.departmentId, departments.id))
      .leftJoin(hospitals, eq(devices.hospitalId, hospitals.id))
      .leftJoin(locations, eq(devices.locationId, locations.id))
      .where(whereClause)
      .orderBy(devices.name, devices.assetNumber)
      .limit(input.limit)
      .offset(input.offset);

    const result: DeviceSearchResult = {
      devices: rows.map((r) => ({
        id: r.id,
        name: r.name,
        internalCode: r.internalCode,
        assetNumber: r.assetNumber,
        serialNumber: r.serialNumber,
        currentStatusCode: r.currentStatusCode,
        criticalityLevel: r.criticalityLevel,
        manufacturer: r.manufacturerName,
        model: r.modelName || r.modelNameFree || null,
        category: r.categoryName,
        department: r.departmentName,
        hospital: r.hospitalName,
        location: r.locationName || r.exactLocationDescription || null,
        locationType: r.locationType ?? null,
        nextPmDueDate: r.nextPmDueDate,
        url: `/devices/${r.id}`,
      })),
      totalFound: rows.length,
      totalMatching,
      offset: input.offset,
      truncated: input.offset + rows.length < totalMatching,
    };

    return {
      success: true,
      data: result,
      sourceRecordIds: rows.map((r) => r.id),
    };
  } catch (error: any) {
    return { success: false, error: error.message || 'Device search failed' };
  }
}

const deviceSearchTool: ToolDefinition<DeviceSearchInput, DeviceSearchResult> = {
  name: 'device.search',
  description:
    'Search medical devices/equipment by name, internal code, asset number, serial number, brand/manufacturer, ' +
    'model, category, room/bed/location, status, department, hospital, or criticality level. ' +
    'Supports pagination (limit up to 50 + offset) and returns totalMatching/truncated plus resolved model and bed/location.',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeDeviceSearch,
};

registerTool(deviceSearchTool);
export { deviceSearchTool };
