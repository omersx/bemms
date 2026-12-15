import Link from "next/link"
import { getLocale, getTranslations } from "next-intl/server"
import { DataTable, type ColumnDef } from "@/components/shared/data-table"
import {
  MaintenanceStatusBadge,
  MaintenanceTypeBadge,
  PriorityBadge,
} from "@/components/maintenance/maintenance-badges"
import { ArrowRight, Calendar, Monitor, User } from "lucide-react"

interface MaintenanceTaskListProps {
  tasks: any[]
  searchPlaceholder: string
  showPriority?: boolean
}

/**
 * Responsive maintenance work-order list that renders sleek mobile cards below `md`
 * and the full multi-column table on `md+` screens.
 */
export async function MaintenanceTaskList({
  tasks,
  searchPlaceholder,
  showPriority = false,
}: MaintenanceTaskListProps) {
  const [t, locale] = await Promise.all([
    getTranslations("maintenance"),
    getLocale(),
  ])
  const dateLocale = locale === "ar" ? "ar-EG" : "en-US"

  const columns: ColumnDef<any>[] = [
    {
      key: "taskNumber",
      header: t("columns.taskNumber"),
      render: (item: any) => (
        <Link
          href={`/maintenance/tasks/${item.id}`}
          dir="ltr"
          className="text-primary hover:underline font-mono text-sm font-medium whitespace-nowrap inline-block"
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
              {t("columns.assetPrefix")}{" "}
              <span dir="ltr" className="font-mono inline-block">
                {item.device.assetNumber}
              </span>
            </span>
          )}
        </div>
      ),
    },
    {
      key: "maintenanceType",
      header: showPriority ? t("columns.maintenanceType") : t("columns.type"),
      render: (item: any) => (
        <MaintenanceTypeBadge type={item.maintenanceType} />
      ),
    },
    ...(showPriority
      ? [
          {
            key: "priorityCode",
            header: t("columns.priority"),
            render: (item: any) => (
              <PriorityBadge priority={item.priorityCode} showIcon />
            ),
          },
        ]
      : []),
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
        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {item.dueDate ? new Date(item.dueDate).toLocaleDateString(dateLocale) : "—"}
        </span>
      ),
    },
  ]

  const renderMobileCard = (item: any) => (
    <Link
      href={`/maintenance/tasks/${item.id}`}
      className="block rounded-xl border bg-card p-3.5 shadow-xs space-y-2.5 transition-colors hover:border-primary/40 active:bg-muted/30"
    >
      {/* Top row: Task number + Status / Priority badges */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span dir="ltr" className="font-mono text-xs font-bold text-primary">
          {item.taskNumber}
        </span>
        <div className="flex items-center gap-1.5 flex-wrap">
          {showPriority && item.priorityCode && (
            <PriorityBadge priority={item.priorityCode} showIcon />
          )}
          <MaintenanceStatusBadge status={item.statusCode} showIcon />
        </div>
      </div>

      {/* Title */}
      <h3 className="font-semibold text-sm text-foreground leading-snug line-clamp-2">
        {item.title}
      </h3>

      {/* Device & Maintenance Type */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <Monitor className="w-3.5 h-3.5 shrink-0 text-primary/80" />
          <span className="font-medium text-foreground truncate">
            {item.device?.name || t("columns.noDevice")}
          </span>
          {item.device?.assetNumber && (
            <span dir="ltr" className="font-mono text-[11px] shrink-0">
              ({item.device.assetNumber})
            </span>
          )}
        </div>
        <MaintenanceTypeBadge type={item.maintenanceType} showIcon />
      </div>

      {/* Footer: Assignee + Due Date + Arrow */}
      <div className="pt-2 border-t border-border/60 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5 min-w-0">
          <User className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            {item.assignedEngineer?.fullName || t("tasks.unassigned")}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1">
            <Calendar className="w-3 h-3" />
            <span>
              {item.dueDate
                ? new Date(item.dueDate).toLocaleDateString(dateLocale)
                : "—"}
            </span>
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-primary rtl:rotate-180" />
        </div>
      </div>
    </Link>
  )

  return (
    <DataTable
      data={tasks}
      columns={columns}
      searchable={true}
      searchKey="title"
      searchPlaceholder={searchPlaceholder}
      emptyMessage={t("tasks.noTasks")}
      renderMobileCard={renderMobileCard}
    />
  )
}
