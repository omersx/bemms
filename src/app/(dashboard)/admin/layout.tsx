import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/auth/rbac";
import { isCopilotEnabled } from "@/lib/actions/ai-knowledge";
import { AdminLayoutClient } from "@/components/admin/admin-layout-client";
import { AccessDenied } from "@/components/shared/access-denied";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  const userRoles = (session.user as { roles?: string[] }).roles || [];
  if (!isAdminRole(userRoles)) {
    return <AccessDenied requiredPermission="ADMIN:VIEW" />;
  }

  const copilotEnabled = await isCopilotEnabled();

  return (
    <AdminLayoutClient copilotEnabled={copilotEnabled}>
      {children}
    </AdminLayoutClient>
  );
}
