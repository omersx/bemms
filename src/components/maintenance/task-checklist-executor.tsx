"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { saveChecklistProgress } from "@/lib/actions/checklists"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Loader2, Save } from "lucide-react"

interface ChecklistRowInput {
  id: string
  order: number
  label: string
  inputType: string
  unit?: string | null
  isRequired?: boolean
  resultCode?: string | null
  measuredValue?: string | null
  notes?: string | null
}

export function TaskChecklistExecutor({
  taskId,
  rows,
}: {
  taskId: string
  rows: ChecklistRowInput[]
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [values, setValues] = useState<
    Record<string, { resultCode: string; measuredValue: string; notes: string }>
  >(() =>
    Object.fromEntries(
      rows.map((r) => [
        r.id,
        {
          resultCode: r.resultCode || "",
          measuredValue: r.measuredValue || "",
          notes: r.notes || "",
        },
      ])
    )
  )

  const handleSave = async () => {
    const itemsToSave = rows
      .map((r) => {
        const entry = values[r.id]
        if (!entry || (!entry.resultCode && !entry.measuredValue && !entry.notes)) return null
        return {
          templateItemId: r.id,
          resultCode: (entry.resultCode || undefined) as any,
          measuredValue: entry.measuredValue.trim() || undefined,
          unit: r.unit || undefined,
          notes: entry.notes.trim() || undefined,
        }
      })
      .filter(Boolean) as any[]

    if (itemsToSave.length === 0) {
      toast.error("Record at least one checklist item before saving.")
      return
    }

    const missingFailureNotes = itemsToSave.find(
      (i) => i.resultCode === "failed" && !i.notes
    )
    if (missingFailureNotes) {
      toast.error("Failed checklist items require explanatory notes.")
      return
    }

    setSaving(true)
    try {
      const res = await saveChecklistProgress(taskId, { items: itemsToSave })
      if (res?.success) {
        toast.success("Checklist results saved.")
        router.refresh()
      } else {
        toast.error((res as any)?.error || "Failed to save checklist results")
      }
    } catch {
      toast.error("Failed to save checklist results")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-4 border-t bg-muted/20 space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Record Checklist Execution
        </p>
        <Button size="sm" onClick={handleSave} disabled={saving} className="gap-1.5">
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          Save Checklist Results
        </Button>
      </div>

      <div className="space-y-2.5">
        {rows.map((row) => {
          const val = values[row.id] || { resultCode: "", measuredValue: "", notes: "" }
          return (
            <div
              key={row.id}
              className="grid gap-2 sm:grid-cols-12 items-center rounded-md border bg-card p-2.5 text-xs"
            >
              <div className="sm:col-span-5 font-medium">
                {row.order}. {row.label}
              </div>
              <div className="sm:col-span-2">
                <select
                  aria-label={`Result for ${row.label}`}
                  value={val.resultCode}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      [row.id]: { ...val, resultCode: e.target.value },
                    }))
                  }
                  className="w-full rounded border border-input bg-background px-2 py-1.5 text-xs"
                >
                  <option value="">Pending...</option>
                  <option value="passed">Passed</option>
                  <option value="failed">Failed</option>
                  <option value="not_applicable">N/A</option>
                  <option value="requires_follow_up">Follow-up</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <Input
                  placeholder={row.unit ? `Value (${row.unit})` : "Value"}
                  value={val.measuredValue}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      [row.id]: { ...val, measuredValue: e.target.value },
                    }))
                  }
                  className="h-8 text-xs"
                />
              </div>
              <div className="sm:col-span-3">
                <Input
                  placeholder={val.resultCode === "failed" ? "Failure note (required)" : "Notes"}
                  value={val.notes}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      [row.id]: { ...val, notes: e.target.value },
                    }))
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
