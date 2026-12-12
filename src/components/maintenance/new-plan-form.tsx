"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { createMaintenancePlan } from "@/lib/actions/maintenance-plans"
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

export function NewPlanForm({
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
  const tUnits = useTranslations("maintenance.plansPage.units")
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const today = new Date().toISOString().split("T")[0]
  const [deviceId, setDeviceId] = useState(devices[0]?.id || "")
  const [title, setTitle] = useState("")
  const [planTypeCode, setPlanTypeCode] = useState("preventive_maintenance")
  const [calculationMethod, setCalculationMethod] = useState("fixed_calendar")
  const [frequencyInterval, setFrequencyInterval] = useState(3)
  const [frequencyUnit, setFrequencyUnit] = useState("months")
  const [startBaselineDate, setStartBaselineDate] = useState(today)
  const [leadTimeDays, setLeadTimeDays] = useState(30)
  const [assignedEngineerUserId, setAssignedEngineerUserId] = useState("")
  const [checklistTemplateVersionId, setChecklistTemplateVersionId] = useState("")
  const [instructions, setInstructions] = useState("")

  const selectedDevice = devices.find((d) => d.id === deviceId)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")

    if (!selectedDevice) {
      setError(t("selectDeviceError"))
      return
    }

    setLoading(true)
    try {
      const res = await createMaintenancePlan({
        organizationId: selectedDevice.organizationId,
        hospitalId: selectedDevice.hospitalId,
        departmentId: selectedDevice.departmentId,
        deviceId: selectedDevice.id,
        planTypeCode: planTypeCode as any,
        title: title.trim() || undefined,
        calculationMethod: calculationMethod as any,
        frequencyInterval: Number(frequencyInterval) || 1,
        frequencyUnit: frequencyUnit as any,
        startBaselineDate: new Date(`${startBaselineDate}T09:00:00.000Z`).toISOString(),
        leadTimeDays: Number(leadTimeDays) || 30,
        assignedEngineerUserId: assignedEngineerUserId || undefined,
        checklistTemplateVersionId: checklistTemplateVersionId || undefined,
        instructions: instructions.trim() || undefined,
      })

      if (res?.success) {
        toast.success(t("newPlan.createdToast"))
        router.push("/maintenance/plans")
        router.refresh()
      } else {
        const msg = (res as any)?.error || t("newPlan.createFailed")
        setError(msg)
        toast.error(msg)
      }
    } catch (err: any) {
      const msg = err?.message || t("newPlan.createFailed")
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title={t("newPlan.pageTitle")}
        description={t("newPlan.pageDesc")}
      >
        <Button asChild variant="outline" size="sm">
          <Link href="/maintenance/plans">
            <ArrowLeft className="w-4 h-4 me-1.5 rtl:rotate-180" />
            {t("newPlan.backToPlans")}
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
              <CardTitle className="text-base">{t("newPlan.detailsCard")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="deviceId">{t("newPlan.deviceLabel")}</Label>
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
                <Label htmlFor="title">{t("newPlan.planTitle")}</Label>
                <Input
                  id="title"
                  placeholder={t("newPlan.planTitlePlaceholder")}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div>
                <Label htmlFor="planTypeCode">{t("newPlan.typeLabel")}</Label>
                <select
                  id="planTypeCode"
                  value={planTypeCode}
                  onChange={(e) => setPlanTypeCode(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                >
                  <option value="preventive_maintenance">{tTypes("preventive_maintenance")}</option>
                  <option value="calibration">{tTypes("calibration")}</option>
                  <option value="electrical_safety_testing">{tTypes("electrical_safety_testing")}</option>
                  <option value="performance_testing">{tTypes("performance_testing")}</option>
                  <option value="inspection">{tTypes("inspection")}</option>
                </select>
              </div>

              <div>
                <Label htmlFor="assignedEngineerUserId">{t("newPlan.defaultEngineer")}</Label>
                <select
                  id="assignedEngineerUserId"
                  value={assignedEngineerUserId}
                  onChange={(e) => setAssignedEngineerUserId(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                >
                  <option value="">{t("newPlan.unassignedGen")}</option>
                  {engineers.map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("newPlan.scheduleCard")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="frequencyInterval">{t("newPlan.everyLabel")}</Label>
                  <Input
                    id="frequencyInterval"
                    type="number"
                    min={1}
                    required
                    value={frequencyInterval}
                    onChange={(e) => setFrequencyInterval(Number(e.target.value))}
                  />
                </div>
                <div>
                  <Label htmlFor="frequencyUnit">{t("newPlan.unitLabel")}</Label>
                  <select
                    id="frequencyUnit"
                    value={frequencyUnit}
                    onChange={(e) => setFrequencyUnit(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                  >
                    <option value="days">{tUnits("days")}</option>
                    <option value="weeks">{tUnits("weeks")}</option>
                    <option value="months">{tUnits("months")}</option>
                    <option value="years">{tUnits("years")}</option>
                  </select>
                </div>
              </div>

              <div>
                <Label htmlFor="startBaselineDate">{t("newPlan.firstDueDate")}</Label>
                <Input
                  id="startBaselineDate"
                  type="date"
                  required
                  value={startBaselineDate}
                  onChange={(e) => setStartBaselineDate(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="leadTimeDays">{t("newPlan.leadTimeDays")}</Label>
                  <Input
                    id="leadTimeDays"
                    type="number"
                    min={1}
                    required
                    value={leadTimeDays}
                    onChange={(e) => setLeadTimeDays(Number(e.target.value))}
                  />
                </div>
                <div>
                  <Label htmlFor="calculationMethod">{t("newPlan.scheduleBasis")}</Label>
                  <select
                    id="calculationMethod"
                    value={calculationMethod}
                    onChange={(e) => setCalculationMethod(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                  >
                    <option value="fixed_calendar">{t("newPlan.fixedCalendar")}</option>
                    <option value="completion_based">{t("newPlan.completionBased")}</option>
                  </select>
                </div>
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
            <CardTitle className="text-base">{t("newPlan.instructionsCard")}</CardTitle>
          </CardHeader>
          <CardContent>
            <Textarea
              id="instructions"
              rows={3}
              placeholder={t("newPlan.instructionsPlaceholder")}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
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
                <Loader2 className="w-4 h-4 me-2 animate-spin" /> {t("newPlan.creating")}
              </>
            ) : (
              t("newPlan.submit")
            )}
          </Button>
        </div>
      </form>
    </div>
  )
}
