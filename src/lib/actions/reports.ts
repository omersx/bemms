'use server';

import { db } from '@/lib/db';
import { requireAuth, requirePermission } from '@/lib/auth/rbac';
import { queryPmComplianceStats } from '@/lib/actions/pm-compliance';
import { 
  devices, serviceTickets, maintenanceTasks, 
  maintenanceScheduleOccurrences, maintenanceCosts, maintenanceParts, maintenanceRecords,
  users, hospitals, departments, deviceCategories, manufacturers
} from '@/lib/db/schema';
import { eq, and, sql, gte, lte, desc, inArray, or, ne } from 'drizzle-orm';
import { z } from 'zod';
import {
  inventoryReportFiltersSchema,
  ticketPerformanceFiltersSchema,
  maintenanceComplianceFiltersSchema,
  costReportFiltersSchema,
  workloadReportFiltersSchema,
  deviceHistoryFiltersSchema
} from '@/lib/validators/reports';

const DEVICE_STATUS_LABELS: Record<string, string> = {
  operational: 'Operational',
  operational_with_limitations: 'Operational (Restricted)',
  under_maintenance: 'Under Maintenance',
  under_repair: 'Under Repair',
  waiting_for_parts: 'Waiting for Parts',
  awaiting_release: 'Awaiting Release',
  out_of_service: 'Out of Service',
  standby: 'In Storage / Standby',
  decommissioned: 'Decommissioned',
};

export async function getInventoryReport(filters: z.infer<typeof inventoryReportFiltersSchema>) {
  const user = await requireAuth();
  await requirePermission('REPORTS', 'VIEW');
  if (!user.organizationId) return [];

  const conditions: any[] = [
    eq(devices.organizationId, user.organizationId),
    ne(devices.lifecycleStatus, 'archived'),
  ];
  if (filters.hospitalId) conditions.push(eq(devices.hospitalId, filters.hospitalId));
  if (filters.departmentId) conditions.push(eq(devices.departmentId, filters.departmentId));
  if (filters.deviceCategoryId) conditions.push(eq(devices.deviceCategoryId, filters.deviceCategoryId));
  if (filters.status) conditions.push(eq(devices.currentStatusCode, filters.status as any));

  const groupBy = filters.groupBy || 'department';
  const groupByColumn = (() => {
    switch (groupBy) {
      case 'hospital': return devices.hospitalId;
      case 'department': return devices.departmentId;
      case 'category': return devices.deviceCategoryId;
      case 'status': return devices.currentStatusCode;
      case 'manufacturer': return devices.manufacturerId;
      default: return devices.departmentId;
    }
  })();

  const baseQuery = db.select({
    groupId: groupByColumn,
    totalCount: sql<number>`count(*)::int`,
    operationalCount: sql<number>`sum(case when ${devices.currentStatusCode} = 'operational' then 1 else 0 end)::int`,
    maintenanceCount: sql<number>`sum(case when ${devices.currentStatusCode} in ('under_maintenance', 'under_repair') then 1 else 0 end)::int`,
    outOfServiceCount: sql<number>`sum(case when ${devices.currentStatusCode} = 'out_of_service' then 1 else 0 end)::int`,
    decommissionedCount: sql<number>`sum(case when ${devices.currentStatusCode} = 'decommissioned' then 1 else 0 end)::int`,
  })
  .from(devices)
  .where(and(...conditions))
  .groupBy(groupByColumn);

  const results = await baseQuery;
  const ids = results.map((r) => r.groupId).filter((id): id is string => Boolean(id));

  let nameMap = new Map<string, string>();
  if (ids.length > 0 && groupBy !== 'status') {
    if (groupBy === 'department') {
      const rows = await db
        .select({ id: departments.id, name: departments.name })
        .from(departments)
        .where(inArray(departments.id, ids));
      nameMap = new Map(rows.map((r) => [r.id, r.name]));
    } else if (groupBy === 'hospital') {
      const rows = await db
        .select({ id: hospitals.id, name: hospitals.name })
        .from(hospitals)
        .where(inArray(hospitals.id, ids));
      nameMap = new Map(rows.map((r) => [r.id, r.name]));
    } else if (groupBy === 'category') {
      const rows = await db
        .select({ id: deviceCategories.id, name: deviceCategories.name })
        .from(deviceCategories)
        .where(inArray(deviceCategories.id, ids));
      nameMap = new Map(rows.map((r) => [r.id, r.name]));
    } else if (groupBy === 'manufacturer') {
      const rows = await db
        .select({ id: manufacturers.id, name: manufacturers.name })
        .from(manufacturers)
        .where(inArray(manufacturers.id, ids));
      nameMap = new Map(rows.map((r) => [r.id, r.name]));
    }
  }

  return results.map((r) => {
    const rawId = r.groupId ? String(r.groupId) : '';
    const groupName =
      groupBy === 'status'
        ? DEVICE_STATUS_LABELS[rawId] || rawId || 'Unknown'
        : (rawId && nameMap.get(rawId)) || (rawId || 'Unassigned');
    return {
      ...r,
      groupName,
    };
  });
}

function parseEndDate(raw: string): Date {
  const d = new Date(raw);
  if (!isNaN(d.getTime()) && !raw.includes('T')) {
    d.setUTCHours(23, 59, 59, 999);
  }
  return d;
}

export async function getTicketPerformanceReport(filters: z.infer<typeof ticketPerformanceFiltersSchema>) {
  const user = await requireAuth();
  await requirePermission('REPORTS', 'VIEW');
  if (!user.organizationId) return null;

  const conditions: any[] = [eq(serviceTickets.organizationId, user.organizationId)];
  if (filters.hospitalId) conditions.push(eq(serviceTickets.hospitalId, filters.hospitalId));
  if (filters.departmentId) conditions.push(eq(serviceTickets.departmentId, filters.departmentId));
  if (filters.startDate) conditions.push(gte(serviceTickets.reportedAt, new Date(filters.startDate)));
  if (filters.endDate) conditions.push(lte(serviceTickets.reportedAt, parseEndDate(filters.endDate)));

  const results = await db.select({
    total: sql<number>`count(*)::int`,
    openCount: sql<number>`sum(case when ${serviceTickets.statusCode} not in ('resolved', 'closed', 'cancelled') then 1 else 0 end)::int`,
    closedCount: sql<number>`sum(case when ${serviceTickets.statusCode} in ('resolved', 'closed') then 1 else 0 end)::int`,
    avgResponseTime: sql<number>`coalesce(avg(extract(epoch from (${serviceTickets.acceptedAt} - ${serviceTickets.reportedAt})) / 3600), 0)::float`,
    avgResolutionTime: sql<number>`coalesce(avg(extract(epoch from (${serviceTickets.resolvedAt} - ${serviceTickets.reportedAt})) / 3600), 0)::float`,
    priorityP1: sql<number>`sum(case when ${serviceTickets.priorityCode} = 'p1_critical' then 1 else 0 end)::int`,
    priorityP2: sql<number>`sum(case when ${serviceTickets.priorityCode} = 'p2_high' then 1 else 0 end)::int`,
    priorityP3: sql<number>`sum(case when ${serviceTickets.priorityCode} = 'p3_normal' then 1 else 0 end)::int`,
    priorityP4: sql<number>`sum(case when ${serviceTickets.priorityCode} = 'p4_low' then 1 else 0 end)::int`,
  })
  .from(serviceTickets)
  .where(and(...conditions));

  return results[0] || null;
}

export async function getMaintenanceComplianceReport(filters: z.infer<typeof maintenanceComplianceFiltersSchema>) {
  const user = await requireAuth();
  await requirePermission('REPORTS', 'VIEW');
  if (!user.organizationId) return { totalScheduled: 0, completed: 0, overdue: 0, other: 0, complianceRate: null };

  return queryPmComplianceStats({
    organizationId: user.organizationId,
    hospitalId: filters.hospitalId,
    departmentId: filters.departmentId,
    startDate: filters.startDate ? new Date(filters.startDate) : undefined,
    endDate: filters.endDate ? parseEndDate(filters.endDate) : undefined,
  });
}

export async function getCostReport(filters: z.infer<typeof costReportFiltersSchema>) {
  const user = await requireAuth();
  await requirePermission('REPORTS', 'VIEW');
  if (!user.organizationId) return { totalCost: 0, byCostType: [] };

  const costConditions: any[] = [eq(maintenanceTasks.organizationId, user.organizationId)];
  if (filters.hospitalId) costConditions.push(eq(maintenanceTasks.hospitalId, filters.hospitalId));
  if (filters.startDate) costConditions.push(gte(maintenanceCosts.recordedAt, new Date(filters.startDate)));
  if (filters.endDate) costConditions.push(lte(maintenanceCosts.recordedAt, parseEndDate(filters.endDate)));

  const partConditions: any[] = [eq(maintenanceTasks.organizationId, user.organizationId)];
  if (filters.hospitalId) partConditions.push(eq(maintenanceTasks.hospitalId, filters.hospitalId));
  if (filters.startDate) partConditions.push(gte(maintenanceParts.createdAt, new Date(filters.startDate)));
  if (filters.endDate) partConditions.push(lte(maintenanceParts.createdAt, parseEndDate(filters.endDate)));

  const [costRows, partRows] = await Promise.all([
    db.select({
      costType: maintenanceCosts.costType,
      totalAmount: sql<number>`coalesce(sum(${maintenanceCosts.amount}), 0)::int`,
      count: sql<number>`count(*)::int`,
    })
    .from(maintenanceCosts)
    .innerJoin(maintenanceTasks, eq(maintenanceCosts.maintenanceTaskId, maintenanceTasks.id))
    .where(and(...costConditions))
    .groupBy(maintenanceCosts.costType),

    db.select({
      totalAmount: sql<number>`coalesce(sum(coalesce(${maintenanceParts.unitCost}, 0) * ${maintenanceParts.quantity}), 0)::int`,
      count: sql<number>`count(*)::int`,
    })
    .from(maintenanceParts)
    .innerJoin(maintenanceTasks, eq(maintenanceParts.maintenanceTaskId, maintenanceTasks.id))
    .where(and(...partConditions, sql`${maintenanceParts.unitCost} IS NOT NULL AND ${maintenanceParts.unitCost} > 0`)),
  ]);

  const byTypeMap = new Map<string, { costType: string; totalAmount: number; count: number }>();
  for (const row of costRows) {
    byTypeMap.set(row.costType, {
      costType: row.costType,
      totalAmount: Number(row.totalAmount) || 0,
      count: Number(row.count) || 0,
    });
  }

  const partSummary = partRows[0];
  if (partSummary && Number(partSummary.totalAmount) > 0) {
    const existing = byTypeMap.get('part') || { costType: 'part', totalAmount: 0, count: 0 };
    existing.totalAmount += Number(partSummary.totalAmount) || 0;
    existing.count += Number(partSummary.count) || 0;
    byTypeMap.set('part', existing);
  }

  const byCostType = Array.from(byTypeMap.values());
  const totalCost = byCostType.reduce((acc, r) => acc + (r.totalAmount || 0), 0);

  return { totalCost, byCostType };
}

export async function getWorkloadReport(filters: z.infer<typeof workloadReportFiltersSchema>) {
  const user = await requireAuth();
  await requirePermission('REPORTS', 'VIEW');
  if (!user.organizationId) return [];

  const taskConditions: any[] = [eq(maintenanceTasks.organizationId, user.organizationId)];
  if (filters.hospitalId) taskConditions.push(eq(maintenanceTasks.hospitalId, filters.hospitalId));

  const ticketConditions: any[] = [eq(serviceTickets.organizationId, user.organizationId)];
  if (filters.hospitalId) ticketConditions.push(eq(serviceTickets.hospitalId, filters.hospitalId));
  if (filters.departmentId) ticketConditions.push(eq(serviceTickets.departmentId, filters.departmentId));

  const [taskRows, ticketRows] = await Promise.all([
    db.select({
      engineerId: maintenanceTasks.assignedEngineerUserId,
      assignedCount: sql<number>`count(*)::int`,
      completedCount: sql<number>`sum(case when ${maintenanceTasks.statusCode} in ('closed', 'work_complete', 'awaiting_review', 'awaiting_release') then 1 else 0 end)::int`,
      inProgressCount: sql<number>`sum(case when ${maintenanceTasks.statusCode} in ('assigned', 'in_progress') then 1 else 0 end)::int`,
      priorityP1Count: sql<number>`sum(case when ${maintenanceTasks.priorityCode} = 'p1_critical' then 1 else 0 end)::int`,
      pmCount: sql<number>`sum(case when ${maintenanceTasks.maintenanceType} = 'preventive_maintenance' then 1 else 0 end)::int`,
    })
    .from(maintenanceTasks)
    .where(and(...taskConditions, sql`${maintenanceTasks.assignedEngineerUserId} IS NOT NULL`))
    .groupBy(maintenanceTasks.assignedEngineerUserId),

    db.select({
      engineerId: serviceTickets.assignedEngineerUserId,
      assignedCount: sql<number>`count(*)::int`,
      completedCount: sql<number>`sum(case when ${serviceTickets.statusCode} in ('resolved', 'closed') then 1 else 0 end)::int`,
      inProgressCount: sql<number>`sum(case when ${serviceTickets.statusCode} in ('in_triage', 'in_progress', 'waiting_requester', 'waiting_parts_vendor') then 1 else 0 end)::int`,
      priorityP1Count: sql<number>`sum(case when ${serviceTickets.priorityCode} = 'p1_critical' then 1 else 0 end)::int`,
    })
    .from(serviceTickets)
    .where(and(...ticketConditions, sql`${serviceTickets.assignedEngineerUserId} IS NOT NULL`))
    .groupBy(serviceTickets.assignedEngineerUserId),
  ]);

  const byEngineer = new Map<
    string,
    {
      engineerId: string;
      assignedCount: number;
      completedCount: number;
      inProgressCount: number;
      priorityP1Count: number;
      pmCount: number;
    }
  >();

  for (const row of taskRows) {
    if (!row.engineerId) continue;
    byEngineer.set(row.engineerId, {
      engineerId: row.engineerId,
      assignedCount: Number(row.assignedCount) || 0,
      completedCount: Number(row.completedCount) || 0,
      inProgressCount: Number(row.inProgressCount) || 0,
      priorityP1Count: Number(row.priorityP1Count) || 0,
      pmCount: Number(row.pmCount) || 0,
    });
  }

  for (const row of ticketRows) {
    if (!row.engineerId) continue;
    const existing = byEngineer.get(row.engineerId) || {
      engineerId: row.engineerId,
      assignedCount: 0,
      completedCount: 0,
      inProgressCount: 0,
      priorityP1Count: 0,
      pmCount: 0,
    };
    existing.assignedCount += Number(row.assignedCount) || 0;
    existing.completedCount += Number(row.completedCount) || 0;
    existing.inProgressCount += Number(row.inProgressCount) || 0;
    existing.priorityP1Count += Number(row.priorityP1Count) || 0;
    byEngineer.set(row.engineerId, existing);
  }

  return Array.from(byEngineer.values());
}

export async function getDeviceHistoryReport(filters: z.infer<typeof deviceHistoryFiltersSchema>) {
  const user = await requireAuth();
  await requirePermission('REPORTS', 'VIEW');
  if (!user.organizationId) return { tickets: [], tasks: [] };

  if (!filters.deviceId) {
    throw new Error('Device ID is required for device history report');
  }

  const [tickets, tasks] = await Promise.all([
    db.query.serviceTickets.findMany({
      where: and(
        eq(serviceTickets.deviceId, filters.deviceId),
        eq(serviceTickets.organizationId, user.organizationId),
      ),
      orderBy: [desc(serviceTickets.reportedAt)],
    }),
    db.query.maintenanceTasks.findMany({
      where: and(
        eq(maintenanceTasks.deviceId, filters.deviceId),
        eq(maintenanceTasks.organizationId, user.organizationId),
      ),
      orderBy: [desc(maintenanceTasks.createdAt)],
    }),
  ]);

  return { tickets, tasks };
}

