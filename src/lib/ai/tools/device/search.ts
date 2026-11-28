/**
 * BEMMS AI Tool — Device Search
 *
 * Search medical devices by name, internal code, asset number, status,
 * manufacturer, category, or department within the user's authorized scope.
 */

import { z } from 'zod';
import { eq, and, or, ilike, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  devices, departments, hospitals, locations,
  deviceCategories, manufacturers, deviceModels,
} from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';

const inputSchema = z.object({
  text: z.string().max(200).optional(),
  statusCode: z.string().max(50).optional(),
  manufacturerId: z.string().uuid().optional(),
  deviceCategoryId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  hospitalId: z.string().uuid().optional(),
  criticalityLevel: z.string().max(20).optional(),
  limit: z.number().int().min(1).max(20).default(10),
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
    nextPmDueDate: string | null;
    url: string;
  }>;
  totalFound: number;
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

    const conditions = [eq(devices.organizationId, scope.organizationId)];

    // Scope restrictions
    if (!scope.isUnrestricted) {
      if (scope.hospitalIds.length > 0) {
        conditions.push(inArray(devices.hospitalId, scope.hospitalIds));
      }
      if (scope.departmentIds.length > 0) {
        conditions.push(inArray(devices.departmentId, scope.departmentIds));
      }
    }

    // Filter by status
    if (input.statusCode) {
      conditions.push(eq(devices.currentStatusCode, input.statusCode as any));
    }

    // Filter by manufacturer
    if (input.manufacturerId) {
      conditions.push(eq(devices.manufacturerId, input.manufacturerId));
    }

    // Filter by category
    if (input.deviceCategoryId) {
      conditions.push(eq(devices.deviceCategoryId, input.deviceCategoryId));
    }

    // Filter by department
    if (input.departmentId) {
      conditions.push(eq(devices.departmentId, input.departmentId));
    }

    // Filter by hospital
    if (input.hospitalId) {
      conditions.push(eq(devices.hospitalId, input.hospitalId));
    }

    // Filter by criticality
    if (input.criticalityLevel) {
      conditions.push(eq(devices.criticalityLevel, input.criticalityLevel as any));
    }

    // Text search across name, internal code, asset number, serial number
    if (input.text) {
      const pattern = `%${input.text}%`;
      conditions.push(
        or(
          ilike(devices.name, pattern),
          ilike(devices.internalCode, pattern),
          ilike(devices.assetNumber, pattern),
          ilike(devices.serialNumber, pattern),
        )!,
      );
    }

    // Exclude archived/decommissioned
    conditions.push(eq(devices.lifecycleStatus, 'active'));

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
        manufacturerName: manufacturers.name,
        modelName: deviceModels.modelName,
        categoryName: deviceCategories.name,
        departmentName: departments.name,
        hospitalName: hospitals.name,
        locationName: locations.name,
      })
      .from(devices)
      .leftJoin(manufacturers, eq(devices.manufacturerId, manufacturers.id))
      .leftJoin(deviceModels, eq(devices.deviceModelId, deviceModels.id))
      .leftJoin(deviceCategories, eq(devices.deviceCategoryId, deviceCategories.id))
      .leftJoin(departments, eq(devices.departmentId, departments.id))
      .leftJoin(hospitals, eq(devices.hospitalId, hospitals.id))
      .leftJoin(locations, eq(devices.locationId, locations.id))
      .where(and(...conditions))
      .orderBy(devices.name)
      .limit(input.limit);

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
        model: r.modelName,
        category: r.categoryName,
        department: r.departmentName,
        hospital: r.hospitalName,
        location: r.locationName,
        nextPmDueDate: r.nextPmDueDate,
        url: `/devices/${r.id}`,
      })),
      totalFound: rows.length,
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
    'Search medical devices/equipment by name, internal code, asset number, status, manufacturer, category, ' +
    'department, hospital, or criticality level. Returns device details with location and maintenance info.',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeDeviceSearch,
};

registerTool(deviceSearchTool);
export { deviceSearchTool };
