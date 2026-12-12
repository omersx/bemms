import { redirect } from "next/navigation"
import { auth } from "@/lib/auth"
import { hasRole } from "@/lib/auth/rbac"
import { AccessDenied } from "@/components/shared/access-denied"
import { NewChecklistForm } from "@/components/maintenance/new-checklist-form"
import { getTranslations } from "next-intl/server"

export const dynamic = "force-dynamic"

export default async function NewChecklistTemplatePage() {
  const session = await auth()
  if (!session?.user) {
    redirect("/login")
  }

  const user = session.user as { organizationId?: string | null; roles?: string[] }
  const roles = user.roles || []
  if (!hasRole(roles, "SYS_ADMIN", "ORG_ADMIN", "BIOMED_MGR", "BIOMED_ENG")) {
    return <AccessDenied requiredPermission="PM_CALIBRATION:CREATE" />
  }

  if (!user.organizationId) {
    const t = await getTranslations("maintenance.taskDetail")
    return <div className="p-8 text-center text-muted-foreground">{t("noOrgAssigned")}</div>
  }

  return <NewChecklistForm organizationId={user.organizationId} />
}
