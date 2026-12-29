import { redirect } from "next/navigation"
import { auth } from "@/lib/auth"
import { hasRole } from "@/lib/auth/rbac"
import { AccessDenied } from "@/components/shared/access-denied"
import { NewDeviceForm } from "@/components/devices/new-device-form"

export default async function NewDevicePage({
  searchParams,
}: {
  searchParams: Promise<{ hospitalId?: string; departmentId?: string; mode?: string }>
}) {
  const session = await auth()
  if (!session?.user) {
    redirect("/login")
  }

  const roles = (session.user as { roles?: string[] }).roles || []
  if (!hasRole(roles, "SYS_ADMIN", "ORG_ADMIN", "BIOMED_MGR", "BIOMED_ENG")) {
    return <AccessDenied requiredPermission="DEVICES:CREATE" />
  }

  const params = await searchParams
  return (
    <NewDeviceForm
      initialHospitalId={typeof params.hospitalId === "string" ? params.hospitalId : undefined}
      initialDepartmentId={typeof params.departmentId === "string" ? params.departmentId : undefined}
      initialMode={params.mode === "fleet" ? "fleet" : "single"}
    />
  )
}
