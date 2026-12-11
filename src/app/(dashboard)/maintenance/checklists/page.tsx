import { auth } from "@/lib/auth"
import { hasRole } from "@/lib/auth/rbac"
import { listChecklistTemplates } from "@/lib/actions/checklists"
import { PageHeader } from "@/components/shared/page-header"
import { MaintenanceNav } from "@/components/maintenance/maintenance-nav"
import { MaintenanceTypeBadge } from "@/components/maintenance/maintenance-badges"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ClipboardCheck, ListChecks, Plus } from "lucide-react"
import Link from "next/link"
import { getTranslations } from "next-intl/server"

export const dynamic = "force-dynamic"

export default async function ChecklistTemplatesPage() {
  const session = await auth()
  const user = session?.user as { organizationId?: string | null; roles?: string[] } | undefined
  const roles = user?.roles || []
  const canCreate = hasRole(roles, "SYS_ADMIN", "ORG_ADMIN", "BIOMED_MGR", "BIOMED_ENG")

  const res = user?.organizationId
    ? await listChecklistTemplates(user.organizationId)
    : { success: true, data: [] }
  const templates = res?.success && Array.isArray(res.data) ? res.data : []
  const t = await getTranslations("maintenance")

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("checklistsPage.title")}
        description={t("checklistsPage.subtitle")}
      >
        {canCreate && (
          <Button asChild>
            <Link href="/maintenance/checklists/new">
              <Plus className="w-4 h-4 me-2" />
              {t("checklistsPage.newTemplate")}
            </Link>
          </Button>
        )}
      </PageHeader>

      <MaintenanceNav />

      {templates.length === 0 ? (
        <Card className="border-dashed">
          <CardHeader className="text-center pb-2">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <ClipboardCheck className="h-6 w-6" />
            </div>
            <CardTitle className="text-xl">{t("checklistsPage.emptyTitle")}</CardTitle>
            <CardDescription className="max-w-md mx-auto">
              {t("checklistsPage.emptyDesc")}
            </CardDescription>
          </CardHeader>
          {canCreate && (
            <CardContent className="flex flex-col items-center justify-center pb-8 pt-4">
              <Button asChild>
                <Link href="/maintenance/checklists/new" className="gap-2">
                  <Plus className="w-4 h-4" />
                  {t("checklistsPage.createTemplate")}
                </Link>
              </Button>
            </CardContent>
          )}
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {templates.map((tpl: any) => {
            const activeVersion = tpl.versions?.[0]
            const items: any[] = Array.isArray(activeVersion?.itemsJsonb) ? activeVersion.itemsJsonb : []

            return (
              <Card key={tpl.id} className="flex flex-col justify-between">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base font-semibold line-clamp-2">
                      {tpl.name}
                    </CardTitle>
                    <Badge variant="outline" className="shrink-0 font-mono text-xs">
                      v{activeVersion?.versionNumber || 1}
                    </Badge>
                  </div>
                  <CardDescription className="flex items-center gap-2 flex-wrap text-xs">
                    {tpl.code && <span className="font-mono">{tpl.code}</span>}
                    {tpl.maintenanceType && <MaintenanceTypeBadge type={tpl.maintenanceType} />}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-xs pt-0">
                  <div className="flex items-center gap-1.5 text-muted-foreground border-t pt-2.5">
                    <ListChecks className="w-4 h-4 text-primary" />
                    <span className="font-medium text-foreground">{items.length}</span>
                    <span>{t("checklistsPage.stepsCount")}</span>
                  </div>
                  {items.length > 0 && (
                    <ul className="space-y-1 text-muted-foreground">
                      {items.slice(0, 3).map((item: any, idx: number) => (
                        <li key={item.id || idx} className="truncate">
                          {idx + 1}. {item.label}
                        </li>
                      ))}
                      {items.length > 3 && (
                        <li className="text-[11px] italic">{t("checklistsPage.moreItems", { count: items.length - 3 })}</li>
                      )}
                    </ul>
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
