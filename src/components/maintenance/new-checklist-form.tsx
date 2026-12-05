"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { createChecklistTemplate } from "@/lib/actions/checklists"
import { PageHeader } from "@/components/shared/page-header"
import { MaintenanceNav } from "@/components/maintenance/maintenance-nav"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ArrowLeft, Loader2, Plus, Trash2 } from "lucide-react"
import Link from "next/link"

interface ChecklistItemDraft {
  id: string
  label: string
  inputType: "pass_fail" | "measurement" | "text"
  unit: string
  isRequired: boolean
}

export function NewChecklistForm({ organizationId }: { organizationId: string }) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const [name, setName] = useState("")
  const [code, setCode] = useState("")
  const [maintenanceType, setMaintenanceType] = useState("preventive_maintenance")
  const [items, setItems] = useState<ChecklistItemDraft[]>([
    { id: "item-1", label: "Visual inspection of chassis, cables, and connectors", inputType: "pass_fail", unit: "", isRequired: true },
    { id: "item-2", label: "Electrical safety ground resistance check", inputType: "measurement", unit: "Ohm", isRequired: true },
  ])

  const addItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `item-${prev.length + 1}-${Date.now()}`,
        label: "",
        inputType: "pass_fail",
        unit: "",
        isRequired: true,
      },
    ])
  }

  const removeItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx))
  }

  const updateItem = (idx: number, patch: Partial<ChecklistItemDraft>) => {
    setItems((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")

    if (name.trim().length < 3) {
      setError("Template name must be at least 3 characters.")
      return
    }
    const validItems = items.filter((i) => i.label.trim().length >= 3)
    if (validItems.length === 0) {
      setError("Add at least one checklist item (minimum 3 characters).")
      return
    }

    setLoading(true)
    try {
      const res = await createChecklistTemplate({
        organizationId,
        name: name.trim(),
        code: code.trim() || undefined,
        maintenanceType: maintenanceType as any,
        items: validItems.map((item, idx) => ({
          id: item.id,
          label: item.label.trim(),
          inputType: item.inputType,
          unit: item.unit.trim() || undefined,
          isRequired: item.isRequired,
          itemOrder: idx + 1,
        })),
      })

      if (res?.success) {
        toast.success("Checklist template created.")
        router.push("/maintenance/checklists")
        router.refresh()
      } else {
        const msg = (res as any)?.error || "Failed to create checklist template"
        setError(msg)
        toast.error(msg)
      }
    } catch (err: any) {
      const msg = err?.message || "Failed to create checklist template"
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="New Checklist Template"
        description="Define standardized pass/fail and measurement steps for PM and calibration work orders"
      >
        <Button asChild variant="outline" size="sm">
          <Link href="/maintenance/checklists">
            <ArrowLeft className="w-4 h-4 me-1.5 rtl:rotate-180" />
            Back to Checklists
          </Link>
        </Button>
      </PageHeader>

      <MaintenanceNav showNewTaskButton={false} />

      {error && (
        <div className="bg-destructive/10 text-destructive p-3 rounded-md text-sm">{error}</div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Template Details</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3">
            <div className="md:col-span-2">
              <Label htmlFor="tpl-name">Template Name *</Label>
              <Input
                id="tpl-name"
                required
                minLength={3}
                placeholder="e.g. Ventilator Quarterly PM & Safety Checklist"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="tpl-code">Template Code</Label>
              <Input
                id="tpl-code"
                placeholder="e.g. CHK-VENT-PM"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="tpl-type">Maintenance Type</Label>
              <select
                id="tpl-type"
                value={maintenanceType}
                onChange={(e) => setMaintenanceType(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
              >
                <option value="preventive_maintenance">Preventive Maintenance</option>
                <option value="calibration">Calibration</option>
                <option value="electrical_safety_testing">Electrical Safety Testing</option>
                <option value="performance_testing">Performance Testing</option>
                <option value="inspection">Inspection</option>
              </select>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Checklist Items ({items.length})</CardTitle>
            <Button type="button" variant="outline" size="sm" onClick={addItem} className="gap-1.5">
              <Plus className="w-4 h-4" />
              Add Step
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {items.map((item, idx) => (
              <div
                key={item.id}
                className="grid gap-3 sm:grid-cols-12 items-end border rounded-lg p-3 bg-muted/20"
              >
                <div className="sm:col-span-6">
                  <Label className="text-xs">Step {idx + 1} Requirement *</Label>
                  <Input
                    required
                    minLength={3}
                    placeholder="Inspection or measurement step..."
                    value={item.label}
                    onChange={(e) => updateItem(idx, { label: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Label className="text-xs">Input Type</Label>
                  <select
                    value={item.inputType}
                    onChange={(e) => updateItem(idx, { inputType: e.target.value as any })}
                    className="w-full rounded-md border border-input bg-background px-2.5 py-2 text-sm h-9"
                  >
                    <option value="pass_fail">Pass / Fail</option>
                    <option value="measurement">Measurement</option>
                    <option value="text">Text Observation</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-xs">Unit</Label>
                  <Input
                    placeholder="e.g. V, mA"
                    value={item.unit}
                    disabled={item.inputType !== "measurement"}
                    onChange={(e) => updateItem(idx, { unit: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={items.length <= 1}
                    onClick={() => removeItem(idx)}
                    title="Remove step"
                  >
                    <Trash2 className="w-4 h-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={() => router.back()}>
            Cancel
          </Button>
          <Button type="submit" disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 me-2 animate-spin" /> Saving Template...
              </>
            ) : (
              "Save Checklist Template"
            )}
          </Button>
        </div>
      </form>
    </div>
  )
}
