"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { createMaintenanceTask } from "@/lib/actions/maintenance-tasks"
import { PageHeader } from "@/components/shared/page-header"
import { MaintenanceNav } from "@/components/maintenance/maintenance-nav"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ArrowLeft, Loader2 } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"

interface DeviceOption {
  id: string
  name: string
  assetNumber: string
  organizationId: string
  hospitalId: string
  departmentId: string
  departmentName?: string
}

interface EngineerOption {
  id: string
  fullName: string
}

interface TemplateOption {
  id: string
  name: string
  activeVersionId: string
}

export function NewTaskForm({
  devices,
  engineers,
  templates,
}: {
  devices: DeviceOption[]
  engineers: EngineerOption[]
  templates: TemplateOption[]
}) {
  const t = useTranslations("maintenance.forms")
  const tTypes = useTranslations("maintenance.typeBadges")
  const tPrio = useTranslations("maintenance.priorityBadges")
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const [deviceId, setDeviceId] = useState(devices[0]?.id || "")
  const [title, setTitle] = useState("")
  const [maintenanceType, setMaintenanceType] = useState("corrective_maintenance")
  const [priorityCode, setPriorityCode] = useState("p3_normal")
  const [dueDate, setDueDate] = useState("")
  const [assignedEngineerUserId, setAssignedEngineerUserId] = useState("")
  const [checklistTemplateVersionId, setChecklistTemplateVersionId] = useState("")
  const [description, setDescription] = useState("")

  const selectedDevice = devices.find((d) => d.id === deviceId)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")

    if (!selectedDevice) {
      setError(t("selectDeviceError"))
      return
    }
    if (title.trim().length < 5) {
      setError(t("newTask.titleMinError"))
      return
    }

    setLoading(true)
    try {
      const res = await createMaintenanceTask({
        organizationId: selectedDevice.organizationId,
        hospitalId: selectedDevice.hospitalId,
        departmentId: selectedDevice.departmentId,
        deviceId: selectedDevice.id,
        maintenanceType: maintenanceType as any,
        title: title.trim(),
        description: description.trim() || undefined,
        assignedEngineerUserId: assignedEngineerUserId || undefined,
        priorityCode: priorityCode as any,
        dueDate: dueDate ? new Date(`${dueDate}T17:00:00.000Z`).toISOString() : undefined,
        checklistTemplateVersionId: checklistTemplateVersionId || undefined,
      })

      if (res?.success && res.data) {
        toast.success(t("newTask.createdToast"))
        router.push(`/maintenance/tasks/${res.data.id}`)
        router.refresh()
      } else {
        const msg = (res as any)?.error || t("newTask.createFailed")
        setError(msg)
        toast.error(msg)
      }
    } catch (err: any) {
      const msg = err?.message || t("newTask.createFailed")
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title={t("newTask.pageTitle")}
        description={t("newTask.pageDesc")}
      >
        <Button asChild variant="outline" size="sm">
          <Link href="/maintenance/tasks">
            <ArrowLeft className="w-4 h-4 me-1.5 rtl:rotate-180" />
            {t("newTask.backToTasks")}
          </Link>
        </Button>
      </PageHeader>

      <MaintenanceNav showNewTaskButton={false} />

      {error && (
        <div className="bg-destructive/10 text-destructive p-3 rounded-md text-sm">{error}</div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("newTask.detailsCard")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="deviceId">{t("newTask.deviceLabel")}</Label>
                <select
                  id="deviceId"
                  required
                  value={deviceId}
                  onChange={(e) => setDeviceId(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                >
                  <option value="">{t("selectDevicePlaceholder")}</option>
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.assetNumber}){d.departmentName ? ` — ${d.departmentName}` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label htmlFor="title">{t("newTask.titleLabel")}</Label>
                <Input
                  id="title"
                  required
                  minLength={5}
                  placeholder={t("newTask.titlePlaceholder")}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div>
                <Label htmlFor="maintenanceType">{t("newTask.typeLabel")}</Label>
                <select
                  id="maintenanceType"
                  value={maintenanceType}
                  onChange={(e) => setMaintenanceType(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                >
                  <option value="corrective_maintenance">{tTypes("corrective_maintenance")}</option>
                  <option value="preventive_maintenance">{tTypes("preventive_maintenance")}</option>
                  <option value="calibration">{tTypes("calibration")}</option>
                  <option value="electrical_safety_testing">{tTypes("electrical_safety_testing")}</option>
                  <option value="performance_testing">{tTypes("performance_testing")}</option>
                  <option value="inspection">{tTypes("inspection")}</option>
                  <option value="troubleshooting">{tTypes("troubleshooting")}</option>
                </select>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("newTask.assignmentCard")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="priorityCode">{t("newTask.priorityLabel")}</Label>
                <select
                  id="priorityCode"
                  value={priorityCode}
                  onChange={(e) => setPriorityCode(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                >
                  <option value="p1_critical">{tPrio("p1_critical")}</option>
                  <option value="p2_high">{tPrio("p2_high")}</option>
                  <option value="p3_normal">{tPrio("p3_normal")}</option>
                  <option value="p4_low">{tPrio("p4_low")}</option>
                </select>
              </div>

              <div>
                <Label htmlFor="assignedEngineerUserId">{t("newTask.assignEngineer")}</Label>
                <select
                  id="assignedEngineerUserId"
                  value={assignedEngineerUserId}
                  onChange={(e) => setAssignedEngineerUserId(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                >
                  <option value="">{t("newTask.unassignedDraft")}</option>
                  {engineers.map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label htmlFor="dueDate">{t("newTask.dueDate")}</Label>
                <Input
                  id="dueDate"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>

              {templates.length > 0 && (
                <div>
                  <Label htmlFor="checklistTemplateVersionId">{t("checklistTemplateOptional")}</Label>
                  <select
                    id="checklistTemplateVersionId"
                    value={checklistTemplateVersionId}
                    onChange={(e) => setChecklistTemplateVersionId(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                  >
                    <option value="">{t("noneOption")}</option>
                    {templates.map((tpl) => (
                      <option key={tpl.activeVersionId} value={tpl.activeVersionId}>
                        {tpl.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("newTask.instructionsCard")}</CardTitle>
          </CardHeader>
          <CardContent>
            <Textarea
              id="description"
              rows={3}
              placeholder={t("newTask.instructionsPlaceholder")}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </CardContent>
        </Card>

        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={() => router.back()}>
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={loading || devices.length === 0}>
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 me-2 animate-spin" /> {t("newTask.creating")}
              </>
            ) : (
              t("newTask.submit")
            )}
          </Button>
        </div>
      </form>
    </div>
  )
}
