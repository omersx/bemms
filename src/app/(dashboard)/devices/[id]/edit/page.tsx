import { redirect } from "next/navigation"
import { auth } from "@/lib/auth"
import { hasRole } from "@/lib/auth/rbac"
import { AccessDenied } from "@/components/shared/access-denied"
import { EditDeviceForm } from "@/components/devices/edit-device-form"

export default async function EditDevicePage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const session = await auth()
  if (!session?.user) {
    redirect("/login")
  }

  const roles = (session.user as { roles?: string[] }).roles || []
  if (!hasRole(roles, "SYS_ADMIN", "ORG_ADMIN", "BIOMED_MGR", "BIOMED_ENG")) {
    return <AccessDenied requiredPermission="DEVICES:EDIT" />
  }

  const { id } = await params
  return <EditDeviceForm id={id} />
}
