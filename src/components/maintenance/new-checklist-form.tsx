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
import { useTranslations } from "next-intl"

interface ChecklistItemDraft {
  id: string
  label: string
  inputType: "pass_fail" | "measurement" | "text"
  unit: string
  isRequired: boolean
}

export function NewChecklistForm({ organizationId }: { organizationId: string }) {
  const t = useTranslations("maintenance.forms")
  const tTypes = useTranslations("maintenance.typeBadges")
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const [name, setName] = useState("")
  const [code, setCode] = useState("")
  const [maintenanceType, setMaintenanceType] = useState("preventive_maintenance")
  const [items, setItems] = useState<ChecklistItemDraft[]>([
    { id: "item-1", label: t("newChecklist.defaultStep1"), inputType: "pass_fail", unit: "", isRequired: true },
    { id: "item-2", label: t("newChecklist.defaultStep2"), inputType: "measurement", unit: "Ohm", isRequired: true },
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
      setError(t("newChecklist.nameMinError"))
      return
    }
    const validItems = items.filter((i) => i.label.trim().length >= 3)
    if (validItems.length === 0) {
      setError(t("newChecklist.itemsMinError"))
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
        toast.success(t("newChecklist.createdToast"))
        router.push("/maintenance/checklists")
        router.refresh()
      } else {
        const msg = (res as any)?.error || t("newChecklist.createFailed")
        setError(msg)
        toast.error(msg)
      }
    } catch (err: any) {
      const msg = err?.message || t("newChecklist.createFailed")
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title={t("newChecklist.pageTitle")}
        description={t("newChecklist.pageDesc")}
      >
        <Button asChild variant="outline" size="sm">
          <Link href="/maintenance/checklists">
            <ArrowLeft className="w-4 h-4 me-1.5 rtl:rotate-180" />
            {t("newChecklist.backToChecklists")}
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
            <CardTitle className="text-base">{t("newChecklist.detailsCard")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3">
            <div className="md:col-span-2">
              <Label htmlFor="tpl-name">{t("newChecklist.templateName")}</Label>
              <Input
                id="tpl-name"
                required
                minLength={3}
                placeholder={t("newChecklist.templateNamePlaceholder")}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="tpl-code">{t("newChecklist.templateCode")}</Label>
              <Input
                id="tpl-code"
                dir="ltr"
                placeholder={t("newChecklist.templateCodePlaceholder")}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="tpl-type">{t("newChecklist.typeLabel")}</Label>
              <select
                id="tpl-type"
                value={maintenanceType}
                onChange={(e) => setMaintenanceType(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1"
              >
                <option value="preventive_maintenance">{tTypes("preventive_maintenance")}</option>
                <option value="calibration">{tTypes("calibration")}</option>
                <option value="electrical_safety_testing">{tTypes("electrical_safety_testing")}</option>
                <option value="performance_testing">{tTypes("performance_testing")}</option>
                <option value="inspection">{tTypes("inspection")}</option>
              </select>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">{t("newChecklist.itemsCard", { count: items.length })}</CardTitle>
            <Button type="button" variant="outline" size="sm" onClick={addItem} className="gap-1.5">
              <Plus className="w-4 h-4" />
              {t("newChecklist.addStep")}
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {items.map((item, idx) => (
              <div
                key={item.id}
                className="grid gap-3 sm:grid-cols-12 items-end border rounded-lg p-3 bg-muted/20"
              >
                <div className="sm:col-span-6">
                  <Label className="text-xs">{t("newChecklist.stepRequirement", { number: idx + 1 })}</Label>
                  <Input
                    required
                    minLength={3}
                    placeholder={t("newChecklist.stepPlaceholder")}
                    value={item.label}
                    onChange={(e) => updateItem(idx, { label: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Label className="text-xs">{t("newChecklist.inputType")}</Label>
                  <select
                    value={item.inputType}
                    onChange={(e) => updateItem(idx, { inputType: e.target.value as any })}
                    className="w-full rounded-md border border-input bg-background px-2.5 py-2 text-sm h-9"
                  >
                    <option value="pass_fail">{t("newChecklist.typePassFail")}</option>
                    <option value="measurement">{t("newChecklist.typeMeasurement")}</option>
                    <option value="text">{t("newChecklist.typeText")}</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-xs">{t("newChecklist.unitLabel")}</Label>
                  <Input
                    placeholder={t("newChecklist.unitPlaceholder")}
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
                    title={t("newChecklist.removeStepTitle")}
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
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 me-2 animate-spin" /> {t("newChecklist.saving")}
              </>
            ) : (
              t("newChecklist.submit")
            )}
          </Button>
        </div>
      </form>
    </div>
  )
}
