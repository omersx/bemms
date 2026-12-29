/**
 * BEMMS AI Tool — Device Fleet Summary
 *
 * Aggregates active medical devices via SQL GROUP BY so the AI can accurately
 * summarize identical multi-unit fleets, mixed-brand categories, brand shares,
 * and bed/room station loads without hitting list pagination caps.
 */

import { z } from 'zod';
import { eq, and, inArray, desc, sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  devices,
  departments,
  locations,
  deviceCategories,
  manufacturers,
  deviceModels,
} from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import { DEVICE_STATUS_CODES } from './search';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';

export const FLEET_GROUP_BY = ['model', 'category', 'brand', 'location'] as const;

const inputSchema = z.object({
  groupBy: z.enum(FLEET_GROUP_BY).default('model'),
  hospitalId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  deviceCategoryId: z.string().uuid().optional(),
  manufacturerId: z.string().uuid().optional(),
  deviceModelId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  statusCode: z.string().max(50).optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

type FleetSummaryInput = z.infer<typeof inputSchema>;

interface FleetSummaryGroup {
  key: string;
  label: string;
  secondaryLabel: string | null;
  totalUnits: number;
  operationalCount: number;
  attentionCount: number;
  distinctBrands: number;
  distinctModels: number;
}

interface FleetSummaryResult {
  groupBy: (typeof FLEET_GROUP_BY)[number];
  totalDevices: number;
  totalOperational: number;
  totalAttention: number;
  totalGroups: number;
  truncated: boolean;
  groups: FleetSummaryGroup[];
}

async function executeFleetSummary(
  input: FleetSummaryInput,
  actor: SessionUser,
): Promise<ToolResult<FleetSummaryResult>> {
  try {
    const scope = await resolveUserKnowledgeScope(actor);
    if (!scope.organizationId) {
      return { success: false, error: 'No organization context' };
    }

    if (!scope.isUnrestricted && scope.hospitalIds.length === 0 && scope.departmentIds.length === 0) {
      return {
        success: true,
        data: {
          groupBy: input.groupBy,
          totalDevices: 0,
          totalOperational: 0,
          totalAttention: 0,
          totalGroups: 0,
          truncated: false,
          groups: [],
        },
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

    if (input.hospitalId) conditions.push(eq(devices.hospitalId, input.hospitalId));
    if (input.departmentId) conditions.push(eq(devices.departmentId, input.departmentId));
    if (input.deviceCategoryId) conditions.push(eq(devices.deviceCategoryId, input.deviceCategoryId));
    if (input.manufacturerId) conditions.push(eq(devices.manufacturerId, input.manufacturerId));
    if (input.deviceModelId) conditions.push(eq(devices.deviceModelId, input.deviceModelId));
    if (input.locationId) conditions.push(eq(devices.locationId, input.locationId));

    const whereClause = and(...conditions);

    // 1. Overall totals across all matching active devices
    const [totalsRow] = await db
      .select({
        totalDevices: sql<number>`count(*)::int`,
        totalOperational: sql<number>`count(CASE WHEN ${devices.currentStatusCode} = 'operational' THEN 1 END)::int`,
        totalAttention: sql<number>`count(CASE WHEN ${devices.currentStatusCode} IN ('out_of_service', 'under_repair', 'under_maintenance', 'waiting_for_parts', 'awaiting_release') THEN 1 END)::int`,
      })
      .from(devices)
      .where(whereClause);

    const totalDevices = Number(totalsRow?.totalDevices ?? 0);
    const totalOperational = Number(totalsRow?.totalOperational ?? 0);
    const totalAttention = Number(totalsRow?.totalAttention ?? 0);

    if (totalDevices === 0) {
      return {
        success: true,
        data: {
          groupBy: input.groupBy,
          totalDevices: 0,
          totalOperational: 0,
          totalAttention: 0,
          totalGroups: 0,
          truncated: false,
          groups: [],
        },
        sourceRecordIds: [],
      };
    }

    // 2. Grouping expressions
    const modelLabelExpr = sql<string>`COALESCE(NULLIF(BTRIM(${deviceModels.modelName}), ''), NULLIF(BTRIM(${devices.modelNameFree}), ''), 'Unspecified model')`;
    const brandLabelExpr = sql<string>`COALESCE(${manufacturers.name}, 'Unknown brand')`;
    const locationLabelExpr = sql<string>`COALESCE(NULLIF(BTRIM(${locations.name}), ''), NULLIF(BTRIM(${devices.exactLocationDescription}), ''), 'Main Dept Area')`;

    let keyExpr: SQL<string>;
    let labelExpr: SQL<string>;
    let secondaryExpr: SQL<string | null> | null = null;

    if (input.groupBy === 'category') {
      keyExpr = sql<string>`COALESCE(${devices.deviceCategoryId}::text, 'uncategorized')`;
      labelExpr = sql<string>`COALESCE(${deviceCategories.name}, 'Uncategorized')`;
    } else if (input.groupBy === 'brand') {
      keyExpr = sql<string>`COALESCE(${devices.manufacturerId}::text, 'unknown_brand')`;
      labelExpr = brandLabelExpr;
    } else if (input.groupBy === 'location') {
      keyExpr = sql<string>`COALESCE(${devices.locationId}::text, 'text:' || LOWER(${locationLabelExpr}) || ':' || ${devices.departmentId}::text)`;
      labelExpr = locationLabelExpr;
      secondaryExpr = sql<string | null>`${departments.name}`;
    } else {
      // 'model'
      keyExpr = sql<string>`COALESCE(${devices.deviceModelId}::text, 'text:' || LOWER(${modelLabelExpr}) || ':' || COALESCE(${devices.manufacturerId}::text, 'none'))`;
      labelExpr = modelLabelExpr;
      secondaryExpr = sql<string | null>`${manufacturers.name}`;
    }

    const groupByCols: SQL[] = secondaryExpr ? [keyExpr, labelExpr, secondaryExpr] : [keyExpr, labelExpr];

    // Count distinct groups
    const [groupCountRow] = await db
      .select({ totalGroups: sql<number>`count(DISTINCT ${keyExpr})::int` })
      .from(devices)
      .leftJoin(manufacturers, eq(devices.manufacturerId, manufacturers.id))
      .leftJoin(deviceModels, eq(devices.deviceModelId, deviceModels.id))
      .leftJoin(deviceCategories, eq(devices.deviceCategoryId, deviceCategories.id))
      .leftJoin(locations, eq(devices.locationId, locations.id))
      .leftJoin(departments, eq(devices.departmentId, departments.id))
      .where(whereClause);

    const totalGroups = Number(groupCountRow?.totalGroups ?? 0);

    const rows = await db
      .select({
        key: keyExpr,
        label: labelExpr,
        secondaryLabel: secondaryExpr ?? sql<string | null>`CAST(NULL AS text)`,
        totalUnits: sql<number>`count(*)::int`,
        operationalCount: sql<number>`count(CASE WHEN ${devices.currentStatusCode} = 'operational' THEN 1 END)::int`,
        attentionCount: sql<number>`count(CASE WHEN ${devices.currentStatusCode} IN ('out_of_service', 'under_repair', 'under_maintenance', 'waiting_for_parts', 'awaiting_release') THEN 1 END)::int`,
        distinctBrands: sql<number>`count(DISTINCT ${devices.manufacturerId})::int`,
        distinctModels: sql<number>`count(DISTINCT COALESCE(${devices.deviceModelId}::text, NULLIF(LOWER(BTRIM(${devices.modelNameFree})), '')))::int`,
      })
      .from(devices)
      .leftJoin(manufacturers, eq(devices.manufacturerId, manufacturers.id))
      .leftJoin(deviceModels, eq(devices.deviceModelId, deviceModels.id))
      .leftJoin(deviceCategories, eq(devices.deviceCategoryId, deviceCategories.id))
      .leftJoin(locations, eq(devices.locationId, locations.id))
      .leftJoin(departments, eq(devices.departmentId, departments.id))
      .where(whereClause)
      .groupBy(...groupByCols)
      .orderBy(desc(sql`count(*)`), labelExpr)
      .limit(input.limit);

    const groups: FleetSummaryGroup[] = rows.map((r) => ({
      key: r.key,
      label: r.label,
      secondaryLabel: r.secondaryLabel ?? null,
      totalUnits: Number(r.totalUnits ?? 0),
      operationalCount: Number(r.operationalCount ?? 0),
      attentionCount: Number(r.attentionCount ?? 0),
      distinctBrands: Number(r.distinctBrands ?? 0),
      distinctModels: Number(r.distinctModels ?? 0),
    }));

    return {
      success: true,
      data: {
        groupBy: input.groupBy,
        totalDevices,
        totalOperational,
        totalAttention,
        totalGroups,
        truncated: groups.length < totalGroups,
        groups,
      },
      sourceRecordIds: groups
        .map((g) => g.key)
        .filter((k) => /^[0-9a-f-]{36}$/i.test(k)),
    };
  } catch (error: any) {
    return { success: false, error: error.message || 'Fleet summary failed' };
  }
}

const deviceFleetSummaryTool: ToolDefinition<FleetSummaryInput, FleetSummaryResult> = {
  name: 'device.fleet_summary',
  description:
    'Aggregate active medical devices by model, category (device type), brand (manufacturer), or location (bed/room). ' +
    'Returns exact fleet counts, operationalCount, attentionCount, distinctBrands, and distinctModels without pagination loss.',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeFleetSummary,
};

registerTool(deviceFleetSummaryTool);
export { deviceFleetSummaryTool };
