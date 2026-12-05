"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { AlertTriangle, QrCode, Edit, ArrowLeftRight, Activity, Archive } from "lucide-react"
import Link from "next/link"
import { TransferDeviceDialog } from "./transfer-device-dialog"
import { ChangeStatusDialog } from "./change-status-dialog"
import { DecommissionDeviceDialog } from "./decommission-device-dialog"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

export interface DeviceActionButtonsProps {
  deviceId: string;
  deviceName: string;
  currentHospital: string;
  currentDepartment: string;
  currentLocation?: string;
  currentStatus: string;
  allowedActions?: string[];
}

export function DeviceActionButtons({
  deviceId,
  deviceName,
  currentHospital,
  currentDepartment,
  currentLocation,
  currentStatus,
  allowedActions = ["report_problem", "view_qr", "edit", "transfer", "change_status"],
}: DeviceActionButtonsProps) {
  const router = useRouter()
  const t = useTranslations('devices')
  const tTickets = useTranslations('tickets')
  const tCommon = useTranslations('common')
  const [transferOpen, setTransferOpen] = React.useState(false)
  const [statusOpen, setStatusOpen] = React.useState(false)
  const [decommissionOpen, setDecommissionOpen] = React.useState(false)

  const canReport = allowedActions.includes("report_problem")
  const canViewQr = allowedActions.includes("view_qr")
  const canEdit = allowedActions.includes("edit")
  const canTransfer = allowedActions.includes("transfer")
  const canChangeStatus = allowedActions.includes("change_status")
  const canDecommission = allowedActions.includes("decommission")

  const handleRefresh = () => {
    router.refresh()
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {canReport && (
          <Link href={`/tickets/create?deviceId=${deviceId}&source=device_profile`}>
            <Button
              variant="default"
              size="sm"
              className="bg-amber-600 hover:bg-amber-700 text-white font-medium"
            >
              <AlertTriangle className="w-4 h-4 me-1.5" />
              {tTickets('reportProblem')}
            </Button>
          </Link>
        )}

        {canViewQr && (
          <Link href={`/devices/${deviceId}/qr`}>
            <Button variant="outline" size="sm">
              <QrCode className="w-4 h-4 me-1.5" />
              {t('detail.qrCode')}
            </Button>
          </Link>
        )}

        {canEdit && (
          <Link href={`/devices/${deviceId}/edit`}>
            <Button variant="outline" size="sm">
              <Edit className="w-4 h-4 me-1.5" />
              {tCommon('buttons.edit')}
            </Button>
          </Link>
        )}

        {canTransfer && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setTransferOpen(true)}
          >
            <ArrowLeftRight className="w-4 h-4 me-1.5" />
            {t('transfer.title')}
          </Button>
        )}

        {canChangeStatus && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setStatusOpen(true)}
          >
            <Activity className="w-4 h-4 me-1.5" />
            {t('changeStatus.title')}
          </Button>
        )}

        {canDecommission && (
          <Button
            variant="outline"
            size="sm"
            className="text-destructive border-destructive/40 hover:bg-destructive/10"
            onClick={() => setDecommissionOpen(true)}
          >
            <Archive className="w-4 h-4 me-1.5" />
            Decommission
          </Button>
        )}
      </div>

      {/* Transfer Dialog */}
      <TransferDeviceDialog
        open={transferOpen}
        onOpenChange={setTransferOpen}
        deviceId={deviceId}
        deviceName={deviceName}
        currentHospital={currentHospital}
        currentDepartment={currentDepartment}
        currentLocation={currentLocation}
        onSuccess={handleRefresh}
      />

      {/* Status Change Dialog */}
      <ChangeStatusDialog
        open={statusOpen}
        onOpenChange={setStatusOpen}
        deviceId={deviceId}
        deviceName={deviceName}
        currentStatus={currentStatus}
        onSuccess={handleRefresh}
      />

      {/* Decommission / Archive Dialog */}
      <DecommissionDeviceDialog
        open={decommissionOpen}
        onOpenChange={setDecommissionOpen}
        deviceId={deviceId}
        deviceName={deviceName}
        onSuccess={handleRefresh}
      />
    </>
  )
}
