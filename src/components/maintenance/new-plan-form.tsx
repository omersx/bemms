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
      setError("Please select a medical device.")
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
        toast.success("Preventive maintenance plan created.")
        router.push("/maintenance/plans")
        router.refresh()
      } else {
        const msg = (res as any)?.error || "Failed to create PM plan"
        setError(msg)
        toast.error(msg)
      }
    } catch (err: any) {
      const msg = err?.message || "Failed to create PM plan"
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="New Preventive Maintenance Plan"
        description="Schedule recurring PM, calibration, or safety testing for an inventory device"
      >
        <Button asChild variant="outline" size="sm">
          <Link href="/maintenance/plans">
            <ArrowLeft className="w-4 h-4 me-1.5 rtl:rotate-180" />
            Back to Plans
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
              <CardTitle className="text-base">Equipment &amp; Plan Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="deviceId">Device *</Label>
                <select
                  id="deviceId"
                  required
                  value={deviceId}
                  onChange={(e) => setDeviceId(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                >
                  <option value="">Select a device...</option>
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.assetNumber}){d.departmentName ? ` — ${d.departmentName}` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label htmlFor="title">Plan Title</Label>
                <Input
                  id="title"
                  placeholder="e.g. Quarterly ICU Ventilator PM & Calibration"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div>
                <Label htmlFor="planTypeCode">Maintenance Type *</Label>
                <select
                  id="planTypeCode"
                  value={planTypeCode}
                  onChange={(e) => setPlanTypeCode(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                >
                  <option value="preventive_maintenance">Preventive Maintenance (PM)</option>
                  <option value="calibration">Calibration</option>
                  <option value="electrical_safety_testing">Electrical Safety Testing</option>
                  <option value="performance_testing">Performance Testing</option>
                  <option value="inspection">Routine Inspection</option>
                </select>
              </div>

              <div>
                <Label htmlFor="assignedEngineerUserId">Default Assigned Engineer</Label>
                <select
                  id="assignedEngineerUserId"
                  value={assignedEngineerUserId}
                  onChange={(e) => setAssignedEngineerUserId(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                >
                  <option value="">Unassigned (assign on generation)</option>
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
              <CardTitle className="text-base">Recurrence &amp; Schedule</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="frequencyInterval">Every *</Label>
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
                  <Label htmlFor="frequencyUnit">Unit *</Label>
                  <select
                    id="frequencyUnit"
                    value={frequencyUnit}
                    onChange={(e) => setFrequencyUnit(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                  >
                    <option value="days">Days</option>
                    <option value="weeks">Weeks</option>
                    <option value="months">Months</option>
                    <option value="years">Years</option>
                  </select>
                </div>
              </div>

              <div>
                <Label htmlFor="startBaselineDate">First Due Date *</Label>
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
                  <Label htmlFor="leadTimeDays">Lead Time (Days) *</Label>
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
                  <Label htmlFor="calculationMethod">Schedule Basis *</Label>
                  <select
                    id="calculationMethod"
                    value={calculationMethod}
                    onChange={(e) => setCalculationMethod(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                  >
                    <option value="fixed_calendar">Fixed Calendar</option>
                    <option value="completion_based">Completion Based</option>
                  </select>
                </div>
              </div>

              {templates.length > 0 && (
                <div>
                  <Label htmlFor="checklistTemplateVersionId">Checklist Template (Optional)</Label>
                  <select
                    id="checklistTemplateVersionId"
                    value={checklistTemplateVersionId}
                    onChange={(e) => setChecklistTemplateVersionId(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                  >
                    <option value="">None</option>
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
            <CardTitle className="text-base">Procedure Notes / Instructions</CardTitle>
          </CardHeader>
          <CardContent>
            <Textarea
              id="instructions"
              rows={3}
              placeholder="Optional PM procedure notes, safety precautions, or calibration tolerances..."
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </CardContent>
        </Card>

        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={() => router.back()}>
            Cancel
          </Button>
          <Button type="submit" disabled={loading || devices.length === 0}>
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 me-2 animate-spin" /> Creating Plan...
              </>
            ) : (
              "Create PM Plan"
            )}
          </Button>
        </div>
      </form>
    </div>
  )
}
