/**
 * BEMMS AI Tool — Location List
 *
 * Lists rooms, bays, beds, areas, stores, and workshops within the user's
 * authorized scope, including active device and attention counts per station.
 */

import { z } from 'zod';
import { eq, and, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import { locations, departments, hospitals, devices } from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';

export const AI_LOCATION_TYPES = [
  'building',
  'floor',
  'room',
  'bay',
  'bed',
  'area',
  'workshop',
  'store',
  'other',
] as const;

const inputSchema = z.object({
  hospitalId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  locationType: z.enum(AI_LOCATION_TYPES).optional(),
  text: z.string().max(100).optional(),
  status: z.enum(['active', 'inactive', 'archived']).default('active'),
  limit: z.number().int().min(1).max(100).default(50),
});

type LocationListInput = z.infer<typeof inputSchema>;

interface LocationListResult {
  locations: Array<{
    id: string;
    name: string;
    code: string | null;
    locationType: string;
    status: string | null;
    departmentId: string;
    department: string | null;
    hospitalId: string;
    hospital: string | null;
    deviceCount: number;
    attentionCount: number;
  }>;
  totalFound: number;
}

async function executeLocationList(
  input: LocationListInput,
  actor: SessionUser,
): Promise<ToolResult<LocationListResult>> {
  try {
    const scope = await resolveUserKnowledgeScope(actor);
    if (!scope.organizationId) {
      return { success: false, error: 'No organization context' };
    }

    if (!scope.isUnrestricted && scope.hospitalIds.length === 0 && scope.departmentIds.length === 0) {
      return {
        success: true,
        data: { locations: [], totalFound: 0 },
        sourceRecordIds: [],
      };
    }

    const conditions: SQL[] = [
      eq(locations.organizationId, scope.organizationId),
      eq(locations.status, input.status as any),
    ];

    if (!scope.isUnrestricted) {
      if (scope.hospitalIds.length > 0) {
        conditions.push(inArray(locations.hospitalId, scope.hospitalIds));
      }
      if (scope.departmentIds.length > 0) {
        conditions.push(inArray(locations.departmentId, scope.departmentIds));
      }
    }

    if (input.hospitalId) conditions.push(eq(locations.hospitalId, input.hospitalId));
    if (input.departmentId) conditions.push(eq(locations.departmentId, input.departmentId));
    if (input.locationType) conditions.push(eq(locations.locationType, input.locationType));
    if (input.text && input.text.trim().length > 0) {
      const pattern = `%${input.text.trim()}%`;
      conditions.push(
        or(
          ilike(locations.name, pattern),
          ilike(locations.code, pattern),
        )!,
      );
    }

    const rows = await db
      .select({
        id: locations.id,
        name: locations.name,
        code: locations.code,
        locationType: locations.locationType,
        status: locations.status,
        departmentId: locations.departmentId,
        departmentName: departments.name,
        hospitalId: locations.hospitalId,
        hospitalName: hospitals.name,
        deviceCount: sql<number>`count(${devices.id})::int`,
        attentionCount: sql<number>`count(CASE WHEN ${devices.currentStatusCode} IN ('out_of_service', 'under_repair', 'under_maintenance', 'waiting_for_parts', 'awaiting_release') THEN 1 END)::int`,
      })
      .from(locations)
      .leftJoin(departments, eq(locations.departmentId, departments.id))
      .leftJoin(hospitals, eq(locations.hospitalId, hospitals.id))
      .leftJoin(
        devices,
        and(
          eq(devices.locationId, locations.id),
          eq(devices.lifecycleStatus, 'active'),
        ),
      )
      .where(and(...conditions))
      .groupBy(locations.id, departments.name, hospitals.name)
      .orderBy(departments.name, locations.name)
      .limit(input.limit);

    const result: LocationListResult = {
      locations: rows.map((r) => ({
        id: r.id,
        name: r.name,
        code: r.code ?? null,
        locationType: r.locationType,
        status: r.status ?? null,
        departmentId: r.departmentId,
        department: r.departmentName ?? null,
        hospitalId: r.hospitalId,
        hospital: r.hospitalName ?? null,
        deviceCount: Number(r.deviceCount ?? 0),
        attentionCount: Number(r.attentionCount ?? 0),
      })),
      totalFound: rows.length,
    };

    return {
      success: true,
      data: result,
      sourceRecordIds: rows.map((r) => r.id),
    };
  } catch (error: any) {
    return { success: false, error: error.message || 'Location list failed' };
  }
}

const locationListTool: ToolDefinition<LocationListInput, LocationListResult> = {
  name: 'location.list',
  description:
    'List rooms, bays, beds, areas, stores, and workshops within the user\'s authorized scope. ' +
    'Supports filtering by hospital, department, locationType (e.g., "bed", "bay", "room"), or name text, ' +
    'and returns active deviceCount and attentionCount for each station.',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeLocationList,
};

registerTool(locationListTool);
export { locationListTool };
