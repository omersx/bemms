import { auth } from "@/lib/auth"
import { hasRole } from "@/lib/auth/rbac"
import { listMaintenancePlans } from "@/lib/actions/maintenance-plans"
import { PageHeader } from "@/components/shared/page-header"
import { MaintenanceNav } from "@/components/maintenance/maintenance-nav"
import {
  MaintenancePlanStatusBadge,
  DueStateBadge,
} from "@/components/maintenance/maintenance-badges"
import { GeneratePmTasksButton } from "@/components/maintenance/generate-pm-tasks-button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import {
  Calendar,
  ClipboardList,
  Monitor,
  Plus,
  RotateCw,
  User,
} from "lucide-react"
import Link from "next/link"
import { getTranslations } from "next-intl/server"

export const dynamic = "force-dynamic"

function getLiveDueState(nextDueDate: Date | string, latestOccurrenceDueState?: string): string {
  if (latestOccurrenceDueState && latestOccurrenceDueState !== "scheduled") {
    return latestOccurrenceDueState
  }
  const due = new Date(nextDueDate)
  const now = new Date()
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const startDue = new Date(due.getFullYear(), due.getMonth(), due.getDate())
  const diffDays = Math.round((startDue.getTime() - startToday.getTime()) / (24 * 60 * 60 * 1000))
  if (diffDays < 0) return "overdue"
  if (diffDays === 0) return "due_today"
  if (diffDays <= 7) return "due_soon"
  return "scheduled"
}

export default async function MaintenancePlansPage() {
  const session = await auth()
  const roles = (session?.user as { roles?: string[] } | undefined)?.roles || []
  const canManagePlans = hasRole(roles, "SYS_ADMIN", "ORG_ADMIN", "BIOMED_MGR", "BIOMED_ENG")

  const result = await listMaintenancePlans()
  const plans = result?.success && Array.isArray(result.data) ? result.data : []
  const t = await getTranslations("maintenance")

  const resolveUnitLabel = (unit?: string) => {
    const normalized = unit ? unit.toLowerCase() : ""
    const key = `plansPage.units.${normalized}`
    if (normalized && typeof (t as any).has === "function" && (t as any).has(key)) {
      return t(key as any)
    }
    return unit || ""
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("plansPage.title")}
        description={t("plansPage.subtitle")}
      >
        {canManagePlans && (
          <div className="flex flex-wrap items-center gap-2">
            <GeneratePmTasksButton />
            <Button asChild>
              <Link href="/maintenance/plans/new">
                <Plus className="w-4 h-4 me-2" />
                {t("plansPage.newPlan")}
              </Link>
            </Button>
          </div>
        )}
      </PageHeader>

      <MaintenanceNav />

      {plans.length === 0 ? (
        <Card className="border-dashed">
          <CardHeader className="text-center pb-2">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Calendar className="h-6 w-6" />
            </div>
            <CardTitle className="text-lg">{t("plansPage.emptyTitle")}</CardTitle>
            <CardDescription className="max-w-md mx-auto">
              {t("plansPage.emptyDesc")}
            </CardDescription>
          </CardHeader>
          {canManagePlans && (
            <CardContent className="flex justify-center pb-8 pt-4">
              <Button asChild>
                <Link href="/maintenance/plans/new">
                  <Plus className="w-4 h-4 me-2" />
                  {t("plansPage.createPlan")}
                </Link>
              </Button>
            </CardContent>
          )}
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {plans.map((plan: any) => {
            const latestOccurrence = plan.occurrences?.[0]
            const dueState = getLiveDueState(plan.nextDueDate, latestOccurrence?.dueState)
            const frequencyLabel = `${t("plansPage.every")} ${plan.frequencyInterval} ${resolveUnitLabel(plan.frequencyUnit)}`

            return (
              <Card key={plan.id} className="flex flex-col justify-between hover:shadow-md transition-shadow">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base font-semibold line-clamp-2">
                      {plan.title || t("plansPage.defaultTitle")}
                    </CardTitle>
                    <MaintenancePlanStatusBadge status={plan.status} />
                  </div>
                  <CardDescription className="flex items-center gap-1.5 text-xs flex-wrap">
                    <Monitor className="w-3.5 h-3.5 shrink-0" />
                    {plan.device ? (
                      <Link
                        href={`/devices/${plan.device.id}`}
                        className="text-primary hover:underline font-medium"
                      >
                        {plan.device.name}
                      </Link>
                    ) : (
                      <span>{t("plansPage.unknownDevice")}</span>
                    )}
                    {plan.device?.assetNumber && (
                      <span className="text-muted-foreground font-mono">
                        ({plan.device.assetNumber})
                      </span>
                    )}
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-3 text-sm flex-1">
                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-border">
                    <div className="space-y-1">
                      <span className="text-muted-foreground flex items-center gap-1">
                        <RotateCw className="w-3 h-3" /> {t("plans.frequency")}
                      </span>
                      <span className="font-medium text-foreground">{frequencyLabel}</span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-muted-foreground flex items-center gap-1">
                        <Calendar className="w-3 h-3" /> {t("plans.nextDue")}
                      </span>
                      <span className="font-medium text-foreground">
                        {new Date(plan.nextDueDate).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-border text-xs gap-2">
                    <div className="flex items-center gap-1 text-muted-foreground min-w-0">
                      <User className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {plan.assignedEngineer?.fullName || t("tasks.unassigned")}
                      </span>
                    </div>
                    <DueStateBadge dueState={dueState} showIcon />
                  </div>

                  {latestOccurrence?.generatedTaskId && (
                    <div className="pt-2 border-t border-border">
                      <Link
                        href={`/maintenance/tasks/${latestOccurrence.generatedTaskId}`}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                      >
                        <ClipboardList className="w-3.5 h-3.5" />
                        {t("plansPage.openActiveWorkOrder")}
                      </Link>
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
