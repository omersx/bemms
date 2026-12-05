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
      setError("Please select a medical device.")
      return
    }
    if (title.trim().length < 5) {
      setError("Work order title must be at least 5 characters.")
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
        toast.success("Work order created.")
        router.push(`/maintenance/tasks/${res.data.id}`)
        router.refresh()
      } else {
        const msg = (res as any)?.error || "Failed to create work order"
        setError(msg)
        toast.error(msg)
      }
    } catch (err: any) {
      const msg = err?.message || "Failed to create work order"
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Create Work Order"
        description="Open a preventive, corrective, inspection, or calibration maintenance work order"
      >
        <Button asChild variant="outline" size="sm">
          <Link href="/maintenance/tasks">
            <ArrowLeft className="w-4 h-4 me-1.5 rtl:rotate-180" />
            Back to Work Orders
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
              <CardTitle className="text-base">Work Order Details</CardTitle>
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
                <Label htmlFor="title">Title *</Label>
                <Input
                  id="title"
                  required
                  minLength={5}
                  placeholder="e.g. Annual Electrical Safety & Calibration Check"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div>
                <Label htmlFor="maintenanceType">Maintenance Type *</Label>
                <select
                  id="maintenanceType"
                  value={maintenanceType}
                  onChange={(e) => setMaintenanceType(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                >
                  <option value="corrective_maintenance">Corrective Maintenance</option>
                  <option value="preventive_maintenance">Preventive Maintenance</option>
                  <option value="calibration">Calibration</option>
                  <option value="electrical_safety_testing">Electrical Safety Testing</option>
                  <option value="performance_testing">Performance Testing</option>
                  <option value="inspection">Inspection</option>
                  <option value="troubleshooting">Troubleshooting</option>
                </select>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Assignment &amp; Schedule</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="priorityCode">Priority *</Label>
                <select
                  id="priorityCode"
                  value={priorityCode}
                  onChange={(e) => setPriorityCode(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                >
                  <option value="p1_critical">P1 Critical</option>
                  <option value="p2_high">P2 High</option>
                  <option value="p3_normal">P3 Normal</option>
                  <option value="p4_low">P4 Low</option>
                </select>
              </div>

              <div>
                <Label htmlFor="assignedEngineerUserId">Assign Engineer</Label>
                <select
                  id="assignedEngineerUserId"
                  value={assignedEngineerUserId}
                  onChange={(e) => setAssignedEngineerUserId(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
                >
                  <option value="">Unassigned (Draft)</option>
                  {engineers.map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label htmlFor="dueDate">Due Date</Label>
                <Input
                  id="dueDate"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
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
            <CardTitle className="text-base">Work Instructions / Scope</CardTitle>
          </CardHeader>
          <CardContent>
            <Textarea
              id="description"
              rows={3}
              placeholder="Describe the work to be performed..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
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
                <Loader2 className="w-4 h-4 me-2 animate-spin" /> Creating...
              </>
            ) : (
              "Create Work Order"
            )}
          </Button>
        </div>
      </form>
    </div>
  )
}
