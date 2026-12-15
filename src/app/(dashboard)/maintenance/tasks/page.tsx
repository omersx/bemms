import { listMaintenanceTasks } from "@/lib/actions/maintenance-tasks"
import { PageHeader } from "@/components/shared/page-header"
import { MaintenanceNav } from "@/components/maintenance/maintenance-nav"
import { MaintenanceTaskList } from "@/components/maintenance/maintenance-task-list"
import { getTranslations } from "next-intl/server"

export default async function MaintenanceTasksPage() {
  const result = await listMaintenanceTasks({ page: 1, pageSize: 100 })
  const tasks = result?.success && Array.isArray(result.data) ? result.data : []
  const t = await getTranslations("maintenance")

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("tasksPage.title")}
        description={t("tasksPage.subtitle")}
      />

      <MaintenanceNav />

      <MaintenanceTaskList
        tasks={tasks}
        searchPlaceholder={t("tasksPage.searchPlaceholder")}
        showPriority={true}
      />
    </div>
  )
}

