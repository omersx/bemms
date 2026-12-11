import { listMaintenanceTasks } from "@/lib/actions/maintenance-tasks"
import { PageHeader } from "@/components/shared/page-header"
import { DataTable } from "@/components/shared/data-table"
import { MaintenanceNav } from "@/components/maintenance/maintenance-nav"
import {
  MaintenanceStatusBadge,
  MaintenanceTypeBadge,
} from "@/components/maintenance/maintenance-badges"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Plus,
  ArrowRight,
} from "lucide-react"
import Link from "next/link"
import { getTranslations } from "next-intl/server"

export default async function MaintenanceDashboardPage() {
  const result = await listMaintenanceTasks({ page: 1, pageSize: 50 })
  const tasks = result?.success && Array.isArray(result.data) ? result.data : []
  const t = await getTranslations("maintenance")

  // Calculate KPI metrics from maintenance tasks
  const inProgressCount = tasks.filter(
    (t: any) => t.statusCode === "in_progress"
  ).length

  const awaitingReviewCount = tasks.filter(
    (t: any) =>
      t.statusCode === "awaiting_review" ||
      t.statusCode === "work_complete" ||
      t.statusCode === "awaiting_release"
  ).length

  const now = new Date()
  const sevenDaysFromNow = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)

  const dueSoonOrOverdueCount = tasks.filter((t: any) => {
    if (t.statusCode === "closed" || t.statusCode === "cancelled") return false
    if (!t.dueDate) return false
    const due = new Date(t.dueDate)
    return due <= sevenDaysFromNow
  }).length

  const closedThisMonthCount = tasks.filter((t: any) => {
    if (t.statusCode !== "closed") return false
    const taskDate = t.completedAt ? new Date(t.completedAt) : new Date(t.updatedAt)
    return (
      taskDate.getMonth() === now.getMonth() &&
      taskDate.getFullYear() === now.getFullYear()
    )
  }).length

  const columns = [
    {
      key: "taskNumber",
      header: t("columns.taskNumber"),
      render: (item: any) => (
        <Link
          href={`/maintenance/tasks/${item.id}`}
          className="text-primary hover:underline font-mono text-sm font-medium"
        >
          {item.taskNumber}
        </Link>
      ),
    },
    {
      key: "title",
      header: t("columns.title"),
      render: (item: any) => (
        <Link
          href={`/maintenance/tasks/${item.id}`}
          className="font-medium hover:underline line-clamp-1"
        >
          {item.title}
        </Link>
      ),
    },
    {
      key: "device",
      header: t("columns.device"),
      render: (item: any) => (
        <div>
          <span className="text-sm font-medium">
            {item.device?.name || t("columns.noDevice")}
          </span>
          {item.device?.assetNumber && (
            <span className="text-xs text-muted-foreground block">
              {t("columns.assetPrefix")} {item.device.assetNumber}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "maintenanceType",
      header: t("columns.type"),
      render: (item: any) => (
        <MaintenanceTypeBadge type={item.maintenanceType} />
      ),
    },
    {
      key: "statusCode",
      header: t("columns.status"),
      render: (item: any) => (
        <MaintenanceStatusBadge status={item.statusCode} showIcon />
      ),
    },
    {
      key: "assignee",
      header: t("columns.assignee"),
      render: (item: any) => (
        <span className="text-sm">
          {item.assignedEngineer?.fullName || t("tasks.unassigned")}
        </span>
      ),
    },
    {
      key: "dueDate",
      header: t("columns.dueDate"),
      render: (item: any) => (
        <span className="text-xs text-muted-foreground">
          {item.dueDate ? new Date(item.dueDate).toLocaleDateString() : "—"}
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
      />

      <MaintenanceNav />

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              {t("dashboard.tasksInProgress")}
            </CardTitle>
            <Activity className="h-4 w-4 text-indigo-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{inProgressCount}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {t("dashboard.tasksInProgressDesc")}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              {t("dashboard.awaitingReview")}
            </CardTitle>
            <Clock className="h-4 w-4 text-purple-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{awaitingReviewCount}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {t("dashboard.awaitingReviewDesc")}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              {t("dashboard.dueSoon")}
            </CardTitle>
            <AlertTriangle className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{dueSoonOrOverdueCount}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {t("dashboard.dueSoonDesc")}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              {t("dashboard.closedThisMonth")}
            </CardTitle>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{closedThisMonthCount}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {t("dashboard.closedThisMonthDesc")}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">{t("dashboard.recentTasks")}</h2>
            <p className="text-sm text-muted-foreground">
              {t("dashboard.recentTasksDesc")}
            </p>
          </div>
          <Link href="/maintenance/tasks">
            <Button variant="ghost" size="sm">
              {t("dashboard.viewAll")}
              <ArrowRight className="w-4 h-4 ms-1 rtl:rotate-180" />
            </Button>
          </Link>
        </div>

        <DataTable
          data={tasks.slice(0, 10)}
          columns={columns}
          searchable={true}
          searchKey="title"
          searchPlaceholder={t("dashboard.searchPlaceholder")}
          emptyMessage={t("tasks.noTasks")}
        />
      </div>
    </div>
  )
}

