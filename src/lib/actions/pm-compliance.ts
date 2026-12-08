import { db } from '@/lib/db';
import { maintenanceTasks } from '@/lib/db/schema';
import {
  buildPmComplianceSummary,
  type PmComplianceSummary,
} from '@/lib/utils/pm-compliance';
import { and, eq, gte, lte, sql } from 'drizzle-orm';

export interface PmComplianceQueryFilters {
  organizationId: string;
  hospitalId?: string;
  departmentId?: string;
  startDate?: Date;
  endDate?: Date;
}

export async function queryPmComplianceStats(
  filters: PmComplianceQueryFilters
): Promise<PmComplianceSummary> {
  const conditions: any[] = [
    eq(maintenanceTasks.organizationId, filters.organizationId),
    eq(maintenanceTasks.maintenanceType, 'preventive_maintenance' as any),
  ];
  if (filters.hospitalId) conditions.push(eq(maintenanceTasks.hospitalId, filters.hospitalId));
  if (filters.departmentId) conditions.push(eq(maintenanceTasks.departmentId, filters.departmentId as any));
  if (filters.startDate) conditions.push(gte(maintenanceTasks.dueDate, filters.startDate));
  if (filters.endDate) conditions.push(lte(maintenanceTasks.dueDate, filters.endDate));

  // Mutually exclusive buckets: any status counted as completed must also be excluded from overdue
  const results = await db
    .select({
      totalScheduled: sql<number>`count(*)::int`,
      completed: sql<number>`coalesce(sum(case when ${maintenanceTasks.statusCode} in ('closed', 'work_complete', 'awaiting_review', 'awaiting_release') then 1 else 0 end), 0)::int`,
      overdue: sql<number>`coalesce(sum(case when ${maintenanceTasks.statusCode} not in ('closed', 'cancelled', 'work_complete', 'awaiting_review', 'awaiting_release') and ${maintenanceTasks.dueDate} < now() then 1 else 0 end), 0)::int`,
    })
    .from(maintenanceTasks)
    .where(and(...conditions));

  const row = results[0] || { totalScheduled: 0, completed: 0, overdue: 0 };
  return buildPmComplianceSummary(
    Number(row.totalScheduled) || 0,
    Number(row.completed) || 0,
    Number(row.overdue) || 0
  );
}
