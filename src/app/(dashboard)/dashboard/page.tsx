import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { hasRole } from '@/lib/auth/rbac';
import {
  getDashboardStats,
  getMyTickets,
  getDepartmentAlerts,
  getStaffDepartmentStats,
  getTriageQueue,
  getMyAssignedWork,
  getMaintenanceDueSummary,
  getAwaitingReview,
  getDevicesOutOfService,
  getAdminAlerts,
} from '@/lib/actions/dashboard';
import { StatCard } from '@/components/dashboard/stat-card';
import { ActionButtons } from '@/components/dashboard/action-buttons';
import { RoundWidget } from '@/components/dashboard/round-widget';
import { TicketListCompact } from '@/components/dashboard/ticket-list-compact';
import { MaintenanceDueList } from '@/components/dashboard/maintenance-due-list';
import { AvailabilityAlerts } from '@/components/dashboard/availability-alerts';
import { AdminAlerts } from '@/components/dashboard/admin-alerts';
import { Card, CardContent } from '@/components/ui/card';
import Link from 'next/link';
import {
  Monitor, TicketCheck, Wrench, AlertTriangle,
  ShieldAlert, ClipboardCheck, Clock, MessageCircle, Building2,
} from 'lucide-react';
import { getTranslations } from 'next-intl/server';

export const dynamic = 'force-dynamic';

function formatGreetingName(fullName?: string | null): string {
  if (!fullName) return 'there';
  const clean = fullName.trim().replace(/\s+/g, ' ');
  const parts = clean.split(' ');
  if (!parts[0]) return 'there';

  const isTitle = /^(eng\.?|dr\.?|mr\.?|mrs\.?|ms\.?|prof\.?)$/i.test(parts[0]);
  if (isTitle && parts.length > 1) {
    const rawTitle = parts[0].toLowerCase();
    const title = rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1);
    const formattedTitle = title.endsWith('.') ? title : `${title}.`;
    const firstName = parts[1].charAt(0).toUpperCase() + parts[1].slice(1);
    return `${formattedTitle} ${firstName}`;
  }

  return parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
}

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const user = session.user as {
    id: string;
    fullName: string;
    roles: string[];
    organizationId: string | null;
  };

  const roles = user.roles || [];
  const displayName = formatGreetingName(user.fullName);

  const isBME = hasRole(roles, 'BIOMED_ENG', 'BIOMED_TECH', 'BIOMED_MGR');
  const isManager = hasRole(roles, 'BIOMED_MGR', 'HOSP_ADMIN', 'ORG_ADMIN');
  const isAdmin = hasRole(roles, 'SYS_ADMIN', 'ORG_ADMIN');
  const isStaff = hasRole(roles, 'STAFF', 'DEPT_MGR');

  const [t, tCommon] = await Promise.all([
    getTranslations('dashboard'),
    getTranslations('common'),
  ]);

  const [stats, staffDeptStats] = await Promise.all([
    getDashboardStats(),
    isStaff ? getStaffDepartmentStats() : Promise.resolve(null),
  ]);

  const roleLabels = roles
    .map((r) => {
      const key = `roleCodes.${r}`;
      return typeof (tCommon as any).has === 'function' && (tCommon as any).has(key)
        ? tCommon(key as any)
        : r.replace(/_/g, ' ');
    })
    .join(' · ');

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Greeting */}
      <div>
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
          {t('welcomeBack', { name: displayName })}
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          {roleLabels}
        </p>
      </div>

      {/* Staff Dashboard */}
      {isStaff && <StaffDashboard stats={stats} userId={user.id} deptStats={staffDeptStats} t={t} />}

      {/* BME Dashboard */}
      {isBME && !isManager && <BMEDashboard stats={stats} t={t} />}

      {/* Manager Dashboard */}
      {isManager && <ManagerDashboard stats={stats} t={t} />}

      {/* Admin Dashboard */}
      {isAdmin && <AdminDashboard stats={stats} t={t} />}

      {/* Fallback if no specific role matched */}
      {!isStaff && !isBME && !isManager && !isAdmin && (
        <GenericDashboard stats={stats} t={t} />
      )}
    </div>
  );
}

// ── Staff Dashboard ─────────────────────────────────────────────────────
async function StaffDashboard({
  stats,
  userId,
  deptStats,
  t,
}: {
  stats: any;
  userId: string;
  deptStats: any;
  t: any;
}) {
  const [myTickets, alerts] = await Promise.all([
    getMyTickets(5),
    getDepartmentAlerts(),
  ]);

  const responseNeededTickets = myTickets.filter((t: any) => t.statusCode === 'waiting_requester');

  return (
    <>
      {/* Department Context Badge */}
      {deptStats?.department && (
        <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200/80 dark:border-sky-900/60 text-sky-900 dark:text-sky-200 text-xs font-medium">
          <Building2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
          <span className="font-semibold">{deptStats.department.name}</span>
          {deptStats.department.hospitalName && (
            <span className="text-muted-foreground font-normal">· {deptStats.department.hospitalName}</span>
          )}
        </div>
      )}

      {/* Quick Actions */}
      <ActionButtons role="staff" />

      {/* Action Required: Response Requested on Tickets */}
      {responseNeededTickets.length > 0 && (
        <Card className="border-amber-300 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/20 shadow-sm overflow-hidden">
          <CardContent className="p-4 flex items-start gap-3">
            <MessageCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <h4 className="font-semibold text-sm text-amber-900 dark:text-amber-200">
                {t('responseRequired.title', { count: responseNeededTickets.length })}
              </h4>
              <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                {t('responseRequired.description')}
              </p>
              <div className="mt-2 space-y-1">
                {responseNeededTickets.map((ticket: any) => (
                  <Link
                    key={ticket.id}
                    href={`/tickets/${ticket.id}`}
                    className="block p-2 rounded-lg bg-card/80 border border-amber-200 dark:border-amber-800 text-xs hover:border-amber-400 transition"
                  >
                    <span dir="ltr" className="font-mono font-bold inline-block">{ticket.ticketNumber}</span>: {ticket.title}{' '}
                    <span className="inline-flex items-center gap-1 font-medium text-primary">
                      <span className="rtl:rotate-180 inline-block">→</span> {t('responseRequired.tapToReply')}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Department Availability Alerts */}
      {alerts.length > 0 && (
        <AvailabilityAlerts devices={alerts} />
      )}

      {/* My Tickets */}
      <TicketListCompact
        tickets={myTickets}
        title={t('recentTickets.title')}
        emptyMessage={t('recentTickets.noTickets')}
        variant="staff"
        allowClearClosed
        userId={userId}
      />

      {/* Stats row - scoped to staff's department */}
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={t('stats.openTickets')}
          value={deptStats?.openTickets ?? 0}
          icon={<TicketCheck className="h-4 w-4 text-orange-500" />}
          href="/tickets"
        />
        <StatCard
          title={t('stats.devicesAvailable')}
          value={deptStats?.activeDevices ?? 0}
          icon={<Monitor className="h-4 w-4 text-green-500" />}
          href="/my-department"
        />
      </div>
    </>
  );
}

// ── BME Dashboard ────────────────────────────────────────────────────────
async function BMEDashboard({ stats, t }: { stats: any; t: any }) {
  const [triage, assigned, maintenanceDue, review, outOfService] =
    await Promise.all([
      getTriageQueue(5),
      getMyAssignedWork(5),
      getMaintenanceDueSummary(),
      getAwaitingReview(5),
      getDevicesOutOfService(5),
    ]);

  return (
    <>
      {/* Critical alert cards */}
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        {(stats?.criticalTickets || 0) > 0 && (
          <StatCard
            title={t('stats.criticalTickets')}
            value={stats.criticalTickets}
            icon={<ShieldAlert className="h-4 w-4 text-red-500" />}
            href="/tickets?priority=p1_critical"
          />
        )}
        <StatCard
          title={t('stats.untriaged')}
          value={triage.length}
          icon={<AlertTriangle className="h-4 w-4 text-amber-500" />}
          href="/tickets/triage"
        />
        <StatCard
          title={t('stats.dueOverdue')}
          value={`${maintenanceDue.due_today + maintenanceDue.overdue}`}
          icon={<Clock className={`h-4 w-4 ${maintenanceDue.overdue > 0 ? 'text-red-500' : 'text-yellow-500'}`} />}
          href="/maintenance/tasks?due=today"
          trend={maintenanceDue.overdue > 0 ? `${maintenanceDue.overdue} overdue` : undefined}
        />
        <StatCard
          title={t('stats.outOfService')}
          value={stats?.outOfService || 0}
          icon={<AlertTriangle className="h-4 w-4 text-red-500" />}
          href="/devices?status=out_of_service"
        />
      </div>

      {/* Quick Actions */}
      <ActionButtons role="bme" triageCount={triage.length} />

      {/* Daily Round Widget */}
      <RoundWidget />

      {/* Assigned Work */}
      <TicketListCompact
        tickets={assigned
          .filter((a) => a.type === 'ticket')
          .map((a) => ({
            id: a.id,
            ticketNumber: a.number,
            title: a.title,
            statusCode: a.statusCode,
            priorityCode: a.priorityCode,
            reportedAt: a.date || new Date(),
            deviceName: a.deviceName,
          }))}
        title={t('recentTickets.assignedTickets')}
        emptyMessage={t('recentTickets.noAssignedTickets')}
      />

      {/* Maintenance Due */}
      <MaintenanceDueList
        tasks={assigned
          .filter((a) => a.type === 'task')
          .map((a) => ({
            id: a.id,
            taskNumber: a.number,
            title: a.title,
            statusCode: a.statusCode,
            dueDate: a.date || null,
            deviceName: a.deviceName,
            maintenanceType: 'preventive_maintenance',
          }))}
        title={t('bmeLists.myMaintenanceTasks')}
      />

      {/* Awaiting Review */}
      {review.length > 0 && (
        <MaintenanceDueList
          tasks={review}
          title={t('bmeLists.awaitingReviewCount', { count: review.length })}
        />
      )}

      {/* Out of Service Devices */}
      {outOfService.length > 0 && (
        <AvailabilityAlerts devices={outOfService} />
      )}
    </>
  );
}

// ── Manager Dashboard ────────────────────────────────────────────────────
async function ManagerDashboard({ stats, t }: { stats: any; t: any }) {
  const [triage, review, maintenanceDue, outOfService] = await Promise.all([
    getTriageQueue(5),
    getAwaitingReview(5),
    getMaintenanceDueSummary(),
    getDevicesOutOfService(10),
  ]);

  const complianceRate: number | null =
    stats?.pmComplianceRate !== undefined && stats?.pmComplianceRate !== null
      ? Number(stats.pmComplianceRate)
      : null;
  const complianceDisplay = complianceRate !== null ? `${Math.round(complianceRate)}%` : '—';

  return (
    <>
      {/* Exception-first metric cards */}
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={t('stats.criticalTickets')}
          value={stats?.criticalTickets || 0}
          icon={<ShieldAlert className="h-4 w-4 text-red-500" />}
          href="/tickets?priority=p1_critical"
        />
        <StatCard
          title={t('stats.overdueMaintenance')}
          value={maintenanceDue.overdue}
          icon={<Clock className={`h-4 w-4 ${maintenanceDue.overdue > 0 ? 'text-red-500' : 'text-green-500'}`} />}
          href="/maintenance/tasks?due=overdue"
        />
        <StatCard
          title={t('stats.outOfService')}
          value={stats?.outOfService || 0}
          icon={<AlertTriangle className="h-4 w-4 text-red-500" />}
          href="/devices?status=out_of_service"
        />
        <StatCard
          title={t('stats.pmCompliance')}
          value={complianceDisplay}
          icon={<ClipboardCheck className={`h-4 w-4 ${complianceRate === null ? 'text-muted-foreground' : complianceRate >= 90 ? 'text-green-500' : 'text-amber-500'}`} />}
          href="/reports/maintenance"
        />
      </div>

      {/* Overall stats */}
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={t('stats.totalDevices')}
          value={stats?.totalDevices || 0}
          icon={<Monitor className="h-4 w-4 text-blue-500" />}
          href="/devices"
        />
        <StatCard
          title={t('stats.openTickets')}
          value={stats?.openTickets || 0}
          icon={<TicketCheck className="h-4 w-4 text-orange-500" />}
          href="/tickets?status=open"
        />
        <StatCard
          title={t('stats.untriaged')}
          value={triage.length}
          icon={<AlertTriangle className="h-4 w-4 text-amber-500" />}
          href="/tickets/triage"
        />
        <StatCard
          title={t('stats.awaitingReview')}
          value={review.length}
          icon={<Wrench className="h-4 w-4 text-purple-500" />}
          href="/maintenance/tasks?status=awaiting_review"
        />
      </div>

      {/* Daily Round Widget */}
      <RoundWidget />

      {/* Triage Queue */}
      {triage.length > 0 && (
        <TicketListCompact
          tickets={triage}
          title={t('recentTickets.triageQueue')}
          emptyMessage={t('recentTickets.allTriaged')}
        />
      )}

      {/* Awaiting Review */}
      {review.length > 0 && (
        <MaintenanceDueList
          tasks={review}
          title={t('bmeLists.awaitingReviewRelease')}
        />
      )}

      {/* Out of Service */}
      {outOfService.length > 0 && (
        <AvailabilityAlerts devices={outOfService} />
      )}
    </>
  );
}

// ── Admin Dashboard ──────────────────────────────────────────────────────
async function AdminDashboard({ stats, t }: { stats: any; t: any }) {
  const adminAlerts = await getAdminAlerts();
  const adminComplianceRate: number | null =
    stats?.pmComplianceRate !== undefined && stats?.pmComplianceRate !== null
      ? Number(stats.pmComplianceRate)
      : null;
  const adminComplianceDisplay =
    adminComplianceRate !== null ? `${Math.round(adminComplianceRate)}%` : '—';

  return (
    <>
      {/* Admin Alerts */}
      <AdminAlerts alerts={adminAlerts} />

      {/* System Overview */}
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={t('stats.totalDevices')}
          value={stats?.totalDevices || 0}
          icon={<Monitor className="h-4 w-4 text-blue-500" />}
          href="/devices"
        />
        <StatCard
          title={t('stats.openTickets')}
          value={stats?.openTickets || 0}
          icon={<TicketCheck className="h-4 w-4 text-orange-500" />}
          href="/tickets"
        />
        <StatCard
          title={t('stats.outOfService')}
          value={stats?.outOfService || 0}
          icon={<AlertTriangle className="h-4 w-4 text-red-500" />}
          href="/devices?status=out_of_service"
        />
        <StatCard
          title={t('stats.pmCompliance')}
          value={adminComplianceDisplay}
          icon={<ClipboardCheck className="h-4 w-4 text-green-500" />}
          href="/reports/maintenance"
        />
      </div>

      {/* Quick Actions */}
      <ActionButtons role="admin" />
    </>
  );
}

// ── Generic Fallback ─────────────────────────────────────────────────────
function GenericDashboard({ stats, t }: { stats: any; t: any }) {
  return (
    <>
      <ActionButtons role="staff" />
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={t('stats.totalDevices')}
          value={stats?.totalDevices || 0}
          icon={<Monitor className="h-4 w-4 text-blue-500" />}
          href="/devices"
        />
        <StatCard
          title={t('stats.openTickets')}
          value={stats?.openTickets || 0}
          icon={<TicketCheck className="h-4 w-4 text-orange-500" />}
          href="/tickets"
        />
      </div>
    </>
  );
}
