'use server';

import { db } from '@/lib/db';
import { requireAuth, requireRole } from '@/lib/auth/rbac';
import { queryPmComplianceStats } from '@/lib/actions/pm-compliance';
import { 
  devices, serviceTickets, maintenanceTasks, 
  maintenanceScheduleOccurrences, userAccessScopes, users,
  departments, organizations, hospitals, roles,
  userRoleAssignments
} from '@/lib/db/schema';
import { eq, and, sql, isNull, inArray, notInArray, or, desc, lt, gte, ne, not } from 'drizzle-orm';

export async function getDashboardStats() {
  const user = await requireAuth();
  const orgId = user.organizationId;
  if (!orgId) return null;

  const [stats, pmSummary] = await Promise.all([
    db.execute(sql`
      SELECT
        (SELECT COUNT(*) FROM devices WHERE organization_id = ${orgId} AND lifecycle_status != 'archived') as "totalDevices",
        (SELECT COUNT(*) FROM devices WHERE organization_id = ${orgId} AND current_status_code = 'operational' AND lifecycle_status != 'archived') as "activeDevices",
        (SELECT COUNT(*) FROM devices WHERE organization_id = ${orgId} AND current_status_code = 'out_of_service' AND lifecycle_status != 'archived') as "outOfService",
        (SELECT COUNT(*) FROM service_tickets WHERE organization_id = ${orgId} AND status_code NOT IN ('resolved', 'closed', 'cancelled')) as "openTickets",
        (SELECT COUNT(*) FROM service_tickets WHERE organization_id = ${orgId} AND status_code NOT IN ('resolved', 'closed', 'cancelled') AND priority_code = 'p1_critical') as "criticalTickets",
        (SELECT COUNT(*) FROM maintenance_schedule_occurrences mso JOIN maintenance_plans mp ON mso.maintenance_plan_id = mp.id WHERE mp.organization_id = ${orgId} AND mso.due_state IN ('scheduled', 'due_soon', 'due_today', 'overdue')) as "maintenanceDue",
        (SELECT COUNT(*) FROM maintenance_schedule_occurrences mso JOIN maintenance_plans mp ON mso.maintenance_plan_id = mp.id WHERE mp.organization_id = ${orgId} AND mso.due_state = 'overdue') as "maintenanceOverdue"
    `),
    queryPmComplianceStats({ organizationId: orgId }),
  ]);

  const s = stats.rows[0] as any;
  const due = Number(s.maintenanceDue) || 0;
  const overdue = Number(s.maintenanceOverdue) || 0;

  return {
    totalDevices: Number(s.totalDevices) || 0,
    activeDevices: Number(s.activeDevices) || 0,
    outOfService: Number(s.outOfService) || 0,
    openTickets: Number(s.openTickets) || 0,
    criticalTickets: Number(s.criticalTickets) || 0,
    maintenanceDue: due,
    maintenanceOverdue: overdue,
    pmComplianceRate: pmSummary.complianceRate,
  };
}

export async function getMyTickets(limit = 5) {
  const user = await requireAuth();
  const orgId = user.organizationId;
  if (!orgId) return [];

  // Get user's assigned department scopes
  const userScopes = await db.query.userAccessScopes.findMany({
    where: eq(userAccessScopes.userId, user.id),
  });
  const deptIds = userScopes.map((s) => s.departmentId).filter(Boolean) as string[];

  // Staff should only see tickets they reported, or tickets within their assigned department
  const scopeCondition = deptIds.length > 0
    ? or(
        eq(serviceTickets.reportedByUserId, user.id),
        inArray(serviceTickets.departmentId, deptIds)
      )
    : eq(serviceTickets.reportedByUserId, user.id);

  const tickets = await db.query.serviceTickets.findMany({
    where: and(
      eq(serviceTickets.organizationId, orgId),
      scopeCondition
    ),
    with: {
      device: true,
      assignedEngineer: true,
    },
    orderBy: [desc(serviceTickets.updatedAt), desc(serviceTickets.reportedAt)],
    limit
  });

  return tickets.map(t => ({
    id: t.id,
    ticketNumber: t.ticketNumber,
    title: t.title,
    statusCode: t.statusCode,
    priorityCode: t.priorityCode,
    reportedAt: t.reportedAt,
    updatedAt: t.updatedAt,
    deviceName: t.device?.name,
    deviceAssetNumber: t.device?.assetNumber,
    assignedEngineerName: t.assignedEngineer?.fullName || null,
  }));
}

export async function getStaffDepartmentStats() {
  const user = await requireAuth();
  const orgId = user.organizationId;
  if (!orgId) return null;

  // Get user's assigned department scopes
  const userScopes = await db.query.userAccessScopes.findMany({
    where: eq(userAccessScopes.userId, user.id),
  });
  const deptIds = userScopes.map((s) => s.departmentId).filter(Boolean) as string[];

  let departmentInfo: { id: string; name: string; hospitalName?: string } | null = null;

  if (deptIds.length > 0) {
    const dept = await db.query.departments.findFirst({
      where: eq(departments.id, deptIds[0]),
      with: {
        hospital: true,
      },
    });
    if (dept) {
      departmentInfo = {
        id: dept.id,
        name: dept.name,
        hospitalName: (dept as any).hospital?.name || undefined,
      };
    }
  }

  let totalDevices = 0;
  let activeDevices = 0;
  let outOfService = 0;

  if (deptIds.length > 0) {
    const [devCounts] = await db
      .select({
        total: sql<number>`count(*)::int`,
        active: sql<number>`count(*) filter (where ${devices.currentStatusCode} = 'operational')::int`,
        oos: sql<number>`count(*) filter (where ${devices.currentStatusCode} IN ('out_of_service', 'decommissioned'))::int`,
      })
      .from(devices)
      .where(
        and(
          eq(devices.organizationId, orgId),
          inArray(devices.departmentId, deptIds)
        )
      );

    totalDevices = devCounts?.total || 0;
    activeDevices = devCounts?.active || 0;
    outOfService = devCounts?.oos || 0;
  }

  let openTickets = 0;
  let criticalTickets = 0;

  const ticketCondition = deptIds.length > 0
    ? and(
        eq(serviceTickets.organizationId, orgId),
        or(
          eq(serviceTickets.reportedByUserId, user.id),
          inArray(serviceTickets.departmentId, deptIds)
        ),
        notInArray(serviceTickets.statusCode, ['resolved', 'closed', 'cancelled'])
      )
    : and(
        eq(serviceTickets.organizationId, orgId),
        eq(serviceTickets.reportedByUserId, user.id),
        notInArray(serviceTickets.statusCode, ['resolved', 'closed', 'cancelled'])
      );

  const [ticketCounts] = await db
    .select({
      open: sql<number>`count(*)::int`,
      critical: sql<number>`count(*) filter (where ${serviceTickets.priorityCode} = 'p1_critical')::int`,
    })
    .from(serviceTickets)
    .where(ticketCondition);

  openTickets = ticketCounts?.open || 0;
  criticalTickets = ticketCounts?.critical || 0;

  return {
    department: departmentInfo,
    totalDevices,
    activeDevices,
    outOfService,
    openTickets,
    criticalTickets,
  };
}

export async function getDepartmentAlerts() {
  const user = await requireAuth();
  const orgId = user.organizationId;
  if (!orgId) return [];

  const userScopes = await db.query.userAccessScopes.findMany({
    where: eq(userAccessScopes.userId, user.id)
  });
  const deptIds = userScopes.map(s => s.departmentId).filter(Boolean) as string[];

  if (deptIds.length === 0) {
    if (user.roles.includes('SYS_ADMIN') || user.roles.includes('ORG_ADMIN') || user.roles.includes('HOSP_ADMIN') || user.roles.includes('BIOMED_MGR')) {
      const dev = await db.query.devices.findMany({
        where: and(
          eq(devices.organizationId, orgId),
          ne(devices.currentStatusCode, 'operational')
        ),
        with: {
          department: true,
        },
        limit: 10
      });
      return dev.map(d => ({
        id: d.id,
        name: d.name,
        assetNumber: d.assetNumber,
        currentStatusCode: d.currentStatusCode,
        departmentName: d.department?.name,
        locationDescription: d.exactLocationDescription
      }));
    }
    return [];
  }

  const dev = await db.query.devices.findMany({
    where: and(
      eq(devices.organizationId, orgId),
      inArray(devices.departmentId, deptIds),
      ne(devices.currentStatusCode, 'operational')
    ),
    with: {
      department: true,
    },
    limit: 10
  });

  return dev.map(d => ({
    id: d.id,
    name: d.name,
    assetNumber: d.assetNumber,
    currentStatusCode: d.currentStatusCode,
    departmentName: d.department?.name,
    locationDescription: d.exactLocationDescription
  }));
}

export async function getTriageQueue(limit = 5) {
  const user = await requireAuth();
  const orgId = user.organizationId;
  if (!orgId) return [];

  const tickets = await db.query.serviceTickets.findMany({
    where: and(
      eq(serviceTickets.organizationId, orgId),
      eq(serviceTickets.statusCode, 'new')
    ),
    with: {
      device: true,
    },
    orderBy: [desc(serviceTickets.priorityCode), desc(serviceTickets.reportedAt)],
    limit
  });

  return tickets.map(t => ({
    id: t.id,
    ticketNumber: t.ticketNumber,
    title: t.title,
    statusCode: t.statusCode,
    priorityCode: t.priorityCode,
    reportedAt: t.reportedAt,
    deviceName: t.device?.name
  }));
}

export async function getMyAssignedWork(limit = 10) {
  const user = await requireAuth();
  const orgId = user.organizationId;
  if (!orgId) return [];

  const [tix, tsk] = await Promise.all([
    db.query.serviceTickets.findMany({
      where: and(
        eq(serviceTickets.organizationId, orgId),
        eq(serviceTickets.assignedEngineerUserId, user.id),
        not(inArray(serviceTickets.statusCode, ['resolved', 'closed', 'cancelled']))
      ),
      with: { device: true },
      limit
    }),
    db.query.maintenanceTasks.findMany({
      where: and(
        eq(maintenanceTasks.organizationId, orgId),
        eq(maintenanceTasks.assignedEngineerUserId, user.id),
        not(inArray(maintenanceTasks.statusCode, ['work_complete', 'awaiting_review', 'awaiting_release', 'closed', 'cancelled']))
      ),
      with: { device: true },
      limit
    })
  ]);

  const assigned = [
    ...tix.map(t => ({
      id: t.id,
      number: t.ticketNumber,
      title: t.title,
      statusCode: t.statusCode,
      priorityCode: t.priorityCode,
      date: t.reportedAt,
      deviceName: t.device?.name,
      type: 'ticket' as const
    })),
    ...tsk.map(t => ({
      id: t.id,
      number: t.taskNumber,
      title: t.title,
      statusCode: t.statusCode,
      priorityCode: t.priorityCode || 'p3_normal',
      date: t.dueDate,
      deviceName: t.device?.name,
      type: 'task' as const
    }))
  ].sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()).slice(0, limit);

  return assigned;
}

export async function getMaintenanceDueSummary() {
  const user = await requireAuth();
  const orgId = user.organizationId;
  if (!orgId) return { due_today: 0, due_soon: 0, overdue: 0 };

  const summary = await db.execute(sql`
    SELECT
      (SELECT COUNT(*) FROM maintenance_schedule_occurrences mso JOIN maintenance_plans mp ON mso.maintenance_plan_id = mp.id WHERE mp.organization_id = ${orgId} AND mso.due_state = 'due_today') as "due_today",
      (SELECT COUNT(*) FROM maintenance_schedule_occurrences mso JOIN maintenance_plans mp ON mso.maintenance_plan_id = mp.id WHERE mp.organization_id = ${orgId} AND mso.due_state = 'due_soon') as "due_soon",
      (SELECT COUNT(*) FROM maintenance_schedule_occurrences mso JOIN maintenance_plans mp ON mso.maintenance_plan_id = mp.id WHERE mp.organization_id = ${orgId} AND mso.due_state = 'overdue') as "overdue"
  `);

  const s = summary.rows[0] as any;
  return {
    due_today: Number(s.due_today) || 0,
    due_soon: Number(s.due_soon) || 0,
    overdue: Number(s.overdue) || 0,
  };
}

export async function getAwaitingReview(limit = 5) {
  const user = await requireAuth();
  const orgId = user.organizationId;
  if (!orgId) return [];

  const tasks = await db.query.maintenanceTasks.findMany({
    where: and(
      eq(maintenanceTasks.organizationId, orgId),
      inArray(maintenanceTasks.statusCode, ['awaiting_review', 'awaiting_release'])
    ),
    with: {
      device: true,
    },
    orderBy: [desc(maintenanceTasks.updatedAt)],
    limit
  });

  return tasks.map(t => ({
    id: t.id,
    taskNumber: t.taskNumber,
    title: t.title,
    statusCode: t.statusCode,
    dueDate: t.dueDate,
    deviceName: t.device?.name,
    maintenanceType: t.maintenanceType
  }));
}

export async function getDevicesOutOfService(limit = 10) {
  const user = await requireAuth();
  const orgId = user.organizationId;
  if (!orgId) return [];

  const dev = await db.query.devices.findMany({
    where: and(
      eq(devices.organizationId, orgId),
      eq(devices.currentStatusCode, 'out_of_service')
    ),
    with: {
      department: true,
    },
    limit
  });

  return dev.map(d => ({
    id: d.id,
    name: d.name,
    assetNumber: d.assetNumber,
    currentStatusCode: d.currentStatusCode,
    departmentName: d.department?.name,
    locationDescription: d.exactLocationDescription
  }));
}

export async function getAdminAlerts() {
  const user = await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  const orgId = user.organizationId;
  if (!orgId) return { usersWithoutRoles: 0, pendingInvitations: 0, departmentsWithoutManager: 0 };

  const res = await db.execute(sql`
    SELECT
      (SELECT COUNT(*) FROM users u LEFT JOIN user_role_assignments ura ON u.id = ura.user_id WHERE u.organization_id = ${orgId} AND ura.id IS NULL) as "usersWithoutRoles",
      (SELECT COUNT(*) FROM users WHERE organization_id = ${orgId} AND account_status = 'invited') as "pendingInvitations",
      (SELECT COUNT(*) FROM departments WHERE organization_id = ${orgId} AND manager_user_id IS NULL AND status = 'active') as "departmentsWithoutManager"
  `);
  
  const s = res.rows[0] as any;
  return {
    usersWithoutRoles: Number(s.usersWithoutRoles) || 0,
    pendingInvitations: Number(s.pendingInvitations) || 0,
    departmentsWithoutManager: Number(s.departmentsWithoutManager) || 0,
  };
}

export async function getAdminDashboardStats() {
  const user = await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  const orgId = user.organizationId;

  const [
    orgCountRes,
    hospCountRes,
    deptCountRes,
    deviceCountRes,
    userCountRes,
    activeUserCountRes,
    roleCountRes,
  ] = await Promise.all([
    db.select({ count: sql<number>`count(*)` }).from(organizations),
    orgId
      ? db.select({ count: sql<number>`count(*)` }).from(hospitals).where(eq(hospitals.organizationId, orgId))
      : db.select({ count: sql<number>`count(*)` }).from(hospitals),
    orgId
      ? db.select({ count: sql<number>`count(*)` }).from(departments).where(eq(departments.organizationId, orgId))
      : db.select({ count: sql<number>`count(*)` }).from(departments),
    orgId
      ? db.select({ count: sql<number>`count(*)` }).from(devices).where(eq(devices.organizationId, orgId))
      : db.select({ count: sql<number>`count(*)` }).from(devices),
    orgId
      ? db.select({ count: sql<number>`count(*)` }).from(users).where(eq(users.organizationId, orgId))
      : db.select({ count: sql<number>`count(*)` }).from(users),
    orgId
      ? db.select({ count: sql<number>`count(*)` }).from(users).where(and(eq(users.organizationId, orgId), eq(users.accountStatus, 'active')))
      : db.select({ count: sql<number>`count(*)` }).from(users).where(eq(users.accountStatus, 'active')),
    db.select({ count: sql<number>`count(*)` }).from(roles),
  ]);

  return {
    totalOrganizations: Number(orgCountRes[0]?.count) || 0,
    totalHospitals: Number(hospCountRes[0]?.count) || 0,
    totalDepartments: Number(deptCountRes[0]?.count) || 0,
    totalDevices: Number(deviceCountRes[0]?.count) || 0,
    totalUsers: Number(userCountRes[0]?.count) || 0,
    activeUsers: Number(activeUserCountRes[0]?.count) || 0,
    totalRoles: Number(roleCountRes[0]?.count) || 0,
  };
}


