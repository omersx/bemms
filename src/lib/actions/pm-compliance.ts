import { db } from '@/lib/db';
import { maintenanceTasks } from '@/lib/db/schema';
import { computePmComplianceRate, type PmComplianceSummary } from '@/lib/utils/pm-compliance';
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

  const results = await db
    .select({
      totalScheduled: sql<number>`count(*)::int`,
      completed: sql<number>`sum(case when ${maintenanceTasks.statusCode} in ('closed', 'work_complete', 'awaiting_review', 'awaiting_release') then 1 else 0 end)::int`,
      overdue: sql<number>`sum(case when ${maintenanceTasks.statusCode} not in ('closed', 'cancelled') and ${maintenanceTasks.dueDate} < now() then 1 else 0 end)::int`,
    })
    .from(maintenanceTasks)
    .where(and(...conditions));

  const row = results[0] || { totalScheduled: 0, completed: 0, overdue: 0 };
  const totalScheduled = Number(row.totalScheduled) || 0;
  const completed = Number(row.completed) || 0;
  const overdue = Number(row.overdue) || 0;

  return {
    totalScheduled,
    completed,
    overdue,
    complianceRate: computePmComplianceRate(totalScheduled, completed),
  };
}
