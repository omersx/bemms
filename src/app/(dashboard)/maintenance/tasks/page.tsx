import { listMaintenanceTasks } from "@/lib/actions/maintenance-tasks"
import { PageHeader } from "@/components/shared/page-header"
import { DataTable } from "@/components/shared/data-table"
import { MaintenanceNav } from "@/components/maintenance/maintenance-nav"
import {
  MaintenanceStatusBadge,
  MaintenanceTypeBadge,
  PriorityBadge,
} from "@/components/maintenance/maintenance-badges"
import { Button } from "@/components/ui/button"
import { Plus } from "lucide-react"
import Link from "next/link"
import { getTranslations } from "next-intl/server"

export default async function MaintenanceTasksPage() {
  const result = await listMaintenanceTasks({ page: 1, pageSize: 100 })
  const tasks = result?.success && Array.isArray(result.data) ? result.data : []
  const t = await getTranslations("maintenance")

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
      header: t("columns.maintenanceType"),
      render: (item: any) => (
        <MaintenanceTypeBadge type={item.maintenanceType} />
      ),
    },
    {
      key: "priorityCode",
      header: t("columns.priority"),
      render: (item: any) => (
        <PriorityBadge priority={item.priorityCode} showIcon />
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
        title={t("tasksPage.title")}
        description={t("tasksPage.subtitle")}
      />

      <MaintenanceNav />

      <DataTable
        data={tasks}
        columns={columns}
        searchable={true}
        searchKey="title"
        searchPlaceholder={t("tasksPage.searchPlaceholder")}
        emptyMessage={t("tasks.noTasks")}
      />
    </div>
  )
}

