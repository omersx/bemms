import { getDeviceById } from "@/lib/actions/devices"
import { getActiveQrLabel } from "@/lib/actions/qr"
import { PageHeader } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { DeviceQrCard } from "@/components/devices/device-qr-card"
import { AccessDenied } from "@/components/shared/access-denied"
import { getTranslations } from "next-intl/server"

export const dynamic = "force-dynamic"

export default async function DeviceQrPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <QrContent deviceId={id} />
}

async function QrContent({ deviceId }: { deviceId: string }) {
  const [deviceResult, qrResult, t] = await Promise.all([
    getDeviceById(deviceId),
    getActiveQrLabel(deviceId),
    getTranslations("devices"),
  ])

  if ((deviceResult as any)?.code === "FORBIDDEN") {
    return <AccessDenied requiredPermission="DEVICES:VIEW" />
  }

  const device = deviceResult?.success ? deviceResult.data : null
  const qrLabel = qrResult?.success ? qrResult.data : null

  if (!device) {
    return <div className="p-8 text-center text-muted-foreground">{t("qr.deviceNotFound")}</div>
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("qr.pageTitle", { name: device.name })}
        description={t("qr.pageDescription", {
          internalCode: device.internalCode || "",
          assetNumber: device.assetNumber || "",
        })}
      >
        <Link href={`/devices/${deviceId}`} className="print:hidden">
          <Button variant="outline" size="sm">
            <ArrowLeft className="w-4 h-4 me-2 rtl:rotate-180" /> {t("qr.backToDevice")}
          </Button>
        </Link>
      </PageHeader>

      <DeviceQrCard
        device={{
          id: device.id,
          name: device.name,
          internalCode: device.internalCode,
          assetNumber: device.assetNumber,
          hospital: (device as any).hospital,
          department: (device as any).department,
        }}
        qrLabel={qrLabel || null}
      />
    </div>
  )
}
