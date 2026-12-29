import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/auth/rbac";
import { getDevicesForBatchQr } from "@/lib/actions/devices";
import { PageHeader } from "@/components/shared/page-header";
import { BatchQrSheet } from "@/components/devices/batch-qr-sheet";

export const dynamic = "force-dynamic";

export default async function BatchQrPage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string; created?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const params = await searchParams;
  const ids = typeof params.ids === "string" ? params.ids.split(",").filter(Boolean) : [];
  const justCreated = params.created === "1";

  const roles = (session.user as { roles?: string[] }).roles || [];
  const canCreatePm = hasRole(roles, "SYS_ADMIN", "ORG_ADMIN", "BIOMED_MGR", "BIOMED_ENG");

  const result = await getDevicesForBatchQr(ids);
  const devices = result.success && Array.isArray(result.data) ? result.data : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Batch QR Label Sheet"
        description={`Printable unique QR labels for ${devices.length} device${devices.length === 1 ? "" : "s"}`}
      />

      {devices.length === 0 ? (
        <div className="p-8 text-center text-muted-foreground border border-dashed rounded-xl">
          No authorized devices found for this batch sheet.
        </div>
      ) : (
        <BatchQrSheet devices={devices} justCreated={justCreated} canCreatePm={canCreatePm} />
      )}
    </div>
  );
}
