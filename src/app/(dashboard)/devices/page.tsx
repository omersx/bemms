import { auth } from "@/lib/auth"
import { hasRole } from "@/lib/auth/rbac"
import { getDevices } from "@/lib/actions/devices"
import { getDeviceCategories } from "@/lib/actions/device-categories"
import { getDepartments } from "@/lib/actions/departments"
import { PageHeader } from "@/components/shared/page-header"
import { DataTable } from "@/components/shared/data-table"
import { DeviceStatusBadge, CriticalityBadge } from "@/components/devices/device-badges"
import { DeviceFiltersBar } from "@/components/devices/device-filters-bar"
import { Button } from "@/components/ui/button"
import { Plus, QrCode } from "lucide-react"
import Link from "next/link"
import { getTranslations } from "next-intl/server"

export const dynamic = 'force-dynamic'

export default async function DevicesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; departmentId?: string; categoryId?: string; search?: string }>
}) {
  const resolvedParams = await searchParams
  const status = typeof resolvedParams.status === "string" ? resolvedParams.status : undefined
  const departmentId = typeof resolvedParams.departmentId === "string" ? resolvedParams.departmentId : undefined
  const categoryId = typeof resolvedParams.categoryId === "string" ? resolvedParams.categoryId : undefined
  const search = typeof resolvedParams.search === "string" ? resolvedParams.search : undefined

  const session = await auth()
  const sessionUser = session?.user as { roles?: string[]; organizationId?: string | null } | undefined
  const roles = sessionUser?.roles || []
  const canAddDevice = hasRole(roles, 'SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG')
  const isDepartmentScopedOnly =
    hasRole(roles, 'STAFF', 'DEPT_MGR') &&
    !hasRole(roles, 'SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG', 'BIOMED_TECH', 'AUDITOR')

  const [result, deptsResult, catsResult] = await Promise.all([
    getDevices({ status, departmentId, categoryId, search, pageSize: 100 }),
    !isDepartmentScopedOnly && sessionUser?.organizationId
      ? getDepartments({ organizationId: sessionUser.organizationId })
      : Promise.resolve({ success: true, data: [] }),
    getDeviceCategories(sessionUser?.organizationId || undefined),
  ])

  const devicesList = (result?.success && Array.isArray(result.data)) ? result.data : []
  const departmentsList = (deptsResult?.success && Array.isArray(deptsResult.data))
    ? (deptsResult.data as { id: string; name: string }[])
    : []
  const categoriesList = (catsResult?.success && Array.isArray(catsResult.data))
    ? (catsResult.data as { id: string; name: string }[])
    : []
  const t = await getTranslations("devices")
  const tc = await getTranslations("common")

  const columns = [
    { key: "internalCode", header: t("columns.code"), render: (item: any) => (
      <Link href={`/devices/${item.id}`} className="text-primary hover:underline font-mono text-sm">
        {item.internalCode}
      </Link>
    )},
    { key: "name", header: t("columns.name"), render: (item: any) => (
      <Link href={`/devices/${item.id}`} className="font-medium hover:underline">
        {item.name}
      </Link>
    )},
    { key: "assetNumber", header: t("columns.assetNumber") },
    { key: "category", header: t("columns.category"), render: (item: any) => item.deviceCategory?.name || "—" },
    { key: "manufacturer", header: t("columns.manufacturer"), render: (item: any) => {
      const mfr = item.manufacturer?.name || ""
      const model = item.deviceModel?.modelName || item.modelNameFree || ""
      return [mfr, model].filter(Boolean).join(" • ") || "—"
    }},
    { key: "department", header: t("columns.department"), render: (item: any) => (
      <span className="text-sm">
        {[item.hospital?.name, item.department?.name].filter(Boolean).join(" / ") || "—"}
      </span>
    )},
    { key: "location", header: t("columns.location"), render: (item: any) => item.location?.name || item.exactLocationDescription || "—" },
    { key: "status", header: t("columns.status"), render: (item: any) => <DeviceStatusBadge status={item.currentStatusCode} /> },
    { key: "criticality", header: t("columns.criticality"), render: (item: any) => <CriticalityBadge level={item.criticalityLevel} /> },
    { key: "actions", header: "", render: (item: any) => (
      <div className="flex gap-1">
        <Button asChild variant="ghost" size="sm" title={t("qr.printQr")}>
          <Link href={`/devices/${item.id}/qr`}>
            <QrCode className="w-4 h-4" />
          </Link>
        </Button>
      </div>
    )},
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("inventoryTitle")}
        description={t("inventorySubtitle")}
      >
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href="/scan">
              <QrCode className="w-4 h-4 me-2" />
              {t("qr.scanQr")}
            </Link>
          </Button>
          {canAddDevice && (
            <Button asChild>
              <Link href="/devices/new">
                <Plus className="w-4 h-4 me-2" />
                {t("addDevice")}
              </Link>
            </Button>
          )}
        </div>
      </PageHeader>

      <DeviceFiltersBar
        departments={departmentsList}
        categories={categoriesList}
        currentStatus={status}
        currentDepartmentId={departmentId}
        currentCategoryId={categoryId}
        showDepartmentFilter={!isDepartmentScopedOnly}
      />

      <DataTable
        data={devicesList}
        columns={columns}
        searchKey="name"
        searchPlaceholder={t("searchPlaceholder")}
      />
    </div>
  )
}


