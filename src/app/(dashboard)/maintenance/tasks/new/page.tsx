import { redirect } from "next/navigation"
import { auth } from "@/lib/auth"
import { hasRole } from "@/lib/auth/rbac"
import { AccessDenied } from "@/components/shared/access-denied"
import { getDevices } from "@/lib/actions/devices"
import { getAssignableEngineers } from "@/lib/actions/users"
import { listChecklistTemplates } from "@/lib/actions/checklists"
import { NewTaskForm } from "@/components/maintenance/new-task-form"

export const dynamic = "force-dynamic"

export default async function NewMaintenanceTaskPage() {
  const session = await auth()
  if (!session?.user) {
    redirect("/login")
  }

  const user = session.user as { organizationId?: string | null; roles?: string[] }
  const roles = user.roles || []
  if (!hasRole(roles, "SYS_ADMIN", "ORG_ADMIN", "BIOMED_MGR", "BIOMED_ENG", "BIOMED_TECH")) {
    return <AccessDenied requiredPermission="MAINTENANCE:CREATE" />
  }

  const [devicesRes, engineersRes, templatesRes] = await Promise.all([
    getDevices({ pageSize: 100 }),
    getAssignableEngineers(),
    user.organizationId
      ? listChecklistTemplates(user.organizationId)
      : Promise.resolve({ success: true, data: [] }),
  ])

  const devicesList =
    devicesRes?.success && Array.isArray(devicesRes.data)
      ? devicesRes.data.map((d: any) => ({
          id: d.id,
          name: d.name,
          assetNumber: d.assetNumber,
          organizationId: d.organizationId,
          hospitalId: d.hospitalId,
          departmentId: d.departmentId,
          departmentName: d.department?.name || undefined,
        }))
      : []

  const engineersList =
    engineersRes?.success && Array.isArray(engineersRes.data)
      ? engineersRes.data.map((e: any) => ({ id: e.id, fullName: e.fullName }))
      : []

  const templatesList =
    templatesRes?.success && Array.isArray(templatesRes.data)
      ? templatesRes.data
          .filter((t: any) => t.versions?.[0]?.id)
          .map((t: any) => ({
            id: t.id,
            name: t.name,
            activeVersionId: t.versions[0].id,
          }))
      : []

  return (
    <NewTaskForm
      devices={devicesList}
      engineers={engineersList}
      templates={templatesList}
    />
  )
}
