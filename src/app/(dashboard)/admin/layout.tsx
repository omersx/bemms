import { isCopilotEnabled } from "@/lib/actions/ai-knowledge";
import { AdminLayoutClient } from "@/components/admin/admin-layout-client";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const copilotEnabled = await isCopilotEnabled();

  return (
    <AdminLayoutClient copilotEnabled={copilotEnabled}>
      {children}
    </AdminLayoutClient>
  );
}
