"use client"

import { createDevice, createDevicesBatch } from "@/lib/actions/devices"
import { getDeviceCategories } from "@/lib/actions/device-categories"
import { getManufacturers } from "@/lib/actions/manufacturers"
import { getDeviceModels } from "@/lib/actions/device-models"
import { getHospitals } from "@/lib/actions/hospitals"
import { getDepartments } from "@/lib/actions/departments"
import { getLocations } from "@/lib/actions/locations"
import { PageHeader } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { useRouter } from "next/navigation"
import { useState, useEffect, useMemo, useRef } from "react"
import Link from "next/link"
import { QuickAddCategoryDialog } from "@/components/devices/quick-add-category-dialog"
import { QuickAddManufacturerDialog } from "@/components/devices/quick-add-manufacturer-dialog"
import { QuickAddModelDialog } from "@/components/devices/quick-add-model-dialog"
import { toast } from "sonner"
import { Loader2, ChevronDown, ChevronUp, Sparkles, Layers, Plus, Trash2, BedDouble, CheckCircle2 } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { cn } from "@/lib/utils"

interface NewDeviceFormProps {
  initialHospitalId?: string
  initialDepartmentId?: string
  initialMode?: "single" | "fleet"
}

interface FleetUnitRow {
  assetNumber: string
  serialNumber: string
  locationId: string
  exactLocationDescription: string
}

export function NewDeviceForm({
  initialHospitalId,
  initialDepartmentId,
  initialMode = "single",
}: NewDeviceFormProps) {
  const router = useRouter()
  const t = useTranslations("devices")
  const tc = useTranslations("common")
  const locale = useLocale()
  const isArabic = locale === "ar"

  const [mode, setMode] = useState<"single" | "fleet">(initialMode)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [fieldError, setFieldError] = useState<{ field?: string; message?: string }>({})

  const [deviceName, setDeviceName] = useState("")
  const [categories, setCategories] = useState<any[]>([])
  const [selectedCategoryId, setSelectedCategoryId] = useState("")
  const [manufacturers, setManufacturers] = useState<any[]>([])
  const [selectedManufacturerId, setSelectedManufacturerId] = useState("")
  const [models, setModels] = useState<any[]>([])
  const [selectedModelId, setSelectedModelId] = useState("")
  const [modelNameFree, setModelNameFree] = useState("")
  const [criticalityLevel, setCriticalityLevel] = useState("")
  const [riskClassification, setRiskClassification] = useState("")

  const [hospitals, setHospitals] = useState<any[]>([])
  const [selectedHospitalId, setSelectedHospitalId] = useState("")
  const [departments, setDepartments] = useState<any[]>([])
  const [selectedDepartmentId, setSelectedDepartmentId] = useState("")
  const [locations, setLocations] = useState<any[]>([])
  const [selectedLocationId, setSelectedLocationId] = useState("")
  const [organizationId, setOrganizationId] = useState("")
  const [loadingDepts, setLoadingDepts] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(initialMode === "fleet")
  const [detectedCategoryName, setDetectedCategoryName] = useState("")
  const [lastSavedDevice, setLastSavedDevice] = useState<{ id: string; assetNumber: string; label: string } | null>(null)
  const addAnotherRef = useRef(false)
  const assetInputRef = useRef<HTMLInputElement>(null)
  const serialInputRef = useRef<HTMLInputElement>(null)
  const exactLocInputRef = useRef<HTMLInputElement>(null)

  // Fleet generator state
  const [fleetQty, setFleetQty] = useState(5)
  const [assetPrefix, setAssetPrefix] = useState("AST-")
  const [assetStart, setAssetStart] = useState(1)
  const [assetPad, setAssetPad] = useState(3)
  const [fleetUnits, setFleetUnits] = useState<FleetUnitRow[]>(() =>
    Array.from({ length: 5 }, (_, i) => ({
      assetNumber: `AST-${String(i + 1).padStart(3, "0")}`,
      serialNumber: "",
      locationId: "",
      exactLocationDescription: "",
    }))
  )

  useEffect(() => {
    async function loadData() {
      try {
        const [catRes, mfrRes, modelRes, hospRes] = await Promise.all([
          getDeviceCategories(),
          getManufacturers(),
          getDeviceModels(),
          getHospitals(),
        ])
        if (catRes?.success && catRes.data) setCategories(catRes.data as any[])
        if (mfrRes?.success && mfrRes.data) setManufacturers(mfrRes.data as any[])
        if (modelRes?.success && modelRes.data) setModels(modelRes.data as any[])
        if (hospRes?.success && Array.isArray(hospRes.data)) {
          const hospList = hospRes.data as any[]
          setHospitals(hospList)
          const targetHosp =
            (initialHospitalId && hospList.find((h) => h.id === initialHospitalId)) ||
            hospList[0]
          if (targetHosp) {
            setSelectedHospitalId(targetHosp.id)
            setOrganizationId(targetHosp.organizationId)
            setLoadingDepts(true)
            const deptRes = await getDepartments({ hospitalId: targetHosp.id })
            if (deptRes?.success && Array.isArray(deptRes.data)) {
              const deptList = deptRes.data as any[]
              setDepartments(deptList)
              const targetDept =
                (initialDepartmentId && deptList.find((d) => d.id === initialDepartmentId)) ||
                undefined
              if (targetDept) {
                setSelectedDepartmentId(targetDept.id)
                setAssetPrefix(`${targetDept.code || "DEV"}-`)
                setFleetUnits((prev) =>
                  prev.map((u, i) => ({
                    ...u,
                    assetNumber: `${targetDept.code || "DEV"}-${String(i + 1).padStart(3, "0")}`,
                  }))
                )
              }
            }
            setLoadingDepts(false)
          }
        }
      } catch (err) {
        console.error("Failed to load initial data:", err)
      }
    }
    loadData()
  }, [initialHospitalId, initialDepartmentId])

  useEffect(() => {
    if (!selectedDepartmentId) {
      setLocations([])
      setSelectedLocationId("")
      return
    }
    getLocations({ departmentId: selectedDepartmentId })
      .then((res) => {
        if (res?.success && Array.isArray(res.data)) {
          setLocations(res.data as any[])
        } else {
          setLocations([])
        }
      })
      .catch(() => setLocations([]))
  }, [selectedDepartmentId])

  const filteredModels = useMemo(() => {
    if (!selectedManufacturerId) return models
    return models.filter((m: any) => m.manufacturerId === selectedManufacturerId)
  }, [models, selectedManufacturerId])

  const handleHospitalChange = async (hospitalId: string) => {
    setSelectedHospitalId(hospitalId)
    setSelectedDepartmentId("")
    setSelectedLocationId("")
    setLocations([])
    if (!hospitalId) {
      setDepartments([])
      setOrganizationId("")
      return
    }
    const hosp = hospitals.find((h: any) => h.id === hospitalId)
    if (hosp) setOrganizationId(hosp.organizationId)
    setLoadingDepts(true)
    try {
      const deptRes = await getDepartments({ hospitalId })
      if (deptRes?.success && deptRes.data) setDepartments(deptRes.data as any[])
      else setDepartments([])
    } catch {
      setDepartments([])
    } finally {
      setLoadingDepts(false)
    }
  }

  const handleDepartmentChange = (deptId: string) => {
    setSelectedDepartmentId(deptId)
    setSelectedLocationId("")
    const dept = departments.find((d: any) => d.id === deptId)
    if (dept?.code && mode === "fleet" && (assetPrefix === "AST-" || assetPrefix.endsWith("-"))) {
      const nextPrefix = `${dept.code}-`
      setAssetPrefix(nextPrefix)
      applyAssetPattern(nextPrefix, assetStart, assetPad)
    }
  }

  const handleNameChange = (val: string) => {
    setDeviceName(val)
    if (!val.trim()) {
      setDetectedCategoryName("")
      return
    }
    const lower = val.toLowerCase()
    const matched = categories.find((c: any) => {
      const catLower = c.name.toLowerCase()
      const codeLower = (c.code || "").toLowerCase()
      return lower.includes(catLower) || catLower.includes(lower) || lower.includes(codeLower)
    })
    if (matched) {
      setSelectedCategoryId(matched.id)
      setDetectedCategoryName(matched.name)
    } else {
      setDetectedCategoryName("")
    }
  }

  const handleModelSelect = (modelId: string) => {
    setSelectedModelId(modelId)
    const model = models.find((m: any) => m.id === modelId)
    if (!model) return
    setSelectedManufacturerId(model.manufacturerId)
    setModelNameFree(model.modelName)
    if (model.deviceCategoryId) {
      setSelectedCategoryId(model.deviceCategoryId)
      const cat = categories.find((c: any) => c.id === model.deviceCategoryId)
      if (cat) setDetectedCategoryName(cat.name)
    }
    if (model.defaultCriticalityLevel) setCriticalityLevel(model.defaultCriticalityLevel)
    if (model.defaultRiskClassification) setRiskClassification(model.defaultRiskClassification)
    if (!deviceName.trim() && model.deviceCategory?.name) {
      setDeviceName(model.deviceCategory.name)
    }
  }

  // Fleet helpers
  const applyAssetPattern = (prefix = assetPrefix, start = assetStart, pad = assetPad) => {
    setFleetUnits((prev) =>
      prev.map((row, i) => ({
        ...row,
        assetNumber: `${prefix}${String(start + i).padStart(pad, "0")}`,
      }))
    )
  }

  const handleQtyChange = (nextQtyRaw: number) => {
    const qty = Math.min(50, Math.max(1, nextQtyRaw || 1))
    setFleetQty(qty)
    setFleetUnits((prev) => {
      const copy = [...prev]
      while (copy.length < qty) {
        const idx = copy.length
        copy.push({
          assetNumber: `${assetPrefix}${String(assetStart + idx).padStart(assetPad, "0")}`,
          serialNumber: "",
          locationId: "",
          exactLocationDescription: "",
        })
      }
      return copy.slice(0, qty)
    })
  }

  const autoAssignBeds = () => {
    const beds = locations.filter((l: any) => l.locationType === "bed" || l.locationType === "bay")
    const pool = beds.length > 0 ? beds : locations
    if (pool.length === 0) {
      toast.info("No rooms or beds configured in this department yet.")
      return
    }
    setFleetUnits((prev) =>
      prev.map((row, i) => ({
        ...row,
        locationId: pool[i]?.id || "",
        exactLocationDescription: pool[i]?.name || row.exactLocationDescription,
      }))
    )
    toast.success(`Assigned ${Math.min(pool.length, fleetUnits.length)} location(s)`)
  }

  const updateUnitRow = (index: number, patch: Partial<FleetUnitRow>) => {
    setFleetUnits((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  const addUnitRow = () => {
    if (fleetUnits.length >= 50) return
    const idx = fleetUnits.length
    setFleetUnits((prev) => [
      ...prev,
      {
        assetNumber: `${assetPrefix}${String(assetStart + idx).padStart(assetPad, "0")}`,
        serialNumber: "",
        locationId: "",
        exactLocationDescription: "",
      },
    ])
    setFleetQty(idx + 1)
  }

  const removeUnitRow = (index: number) => {
    if (fleetUnits.length <= 1) return
    setFleetUnits((prev) => prev.filter((_, i) => i !== index))
    setFleetQty((q) => Math.max(1, q - 1))
  }

  const duplicateCheck = useMemo(() => {
    const assetCounts = new Map<string, number>()
    const serialCounts = new Map<string, number>()
    for (const u of fleetUnits) {
      const a = u.assetNumber.trim().toLowerCase()
      if (a) assetCounts.set(a, (assetCounts.get(a) || 0) + 1)
      const s = u.serialNumber.trim().toLowerCase()
      if (s) serialCounts.set(s, (serialCounts.get(s) || 0) + 1)
    }
    const dupAssets = Array.from(assetCounts.entries()).filter(([, c]) => c > 1).map(([k]) => k)
    const dupSerials = Array.from(serialCounts.entries()).filter(([, c]) => c > 1).map(([k]) => k)
    const emptyAsset = fleetUnits.some((u) => !u.assetNumber.trim())
    return { assetCounts, serialCounts, dupAssets, dupSerials, emptyAsset, hasError: dupAssets.length > 0 || dupSerials.length > 0 || emptyAsset }
  }, [fleetUnits])

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setLoading(true)
    setError("")
    setFieldError({})

    if (!organizationId) { setError("Please select a hospital first."); setLoading(false); return }
    if (!selectedDepartmentId) { setError("Please select a department."); setLoading(false); return }

    const fd = new FormData(e.currentTarget)
    const shared: any = {
      organizationId,
      hospitalId: selectedHospitalId,
      departmentId: selectedDepartmentId,
      name: deviceName.trim(),
    }
    if (selectedCategoryId) shared.deviceCategoryId = selectedCategoryId
    if (selectedManufacturerId) shared.manufacturerId = selectedManufacturerId
    if (selectedModelId) shared.deviceModelId = selectedModelId
    if (modelNameFree.trim()) shared.modelNameFree = modelNameFree.trim()
    if (criticalityLevel) shared.criticalityLevel = criticalityLevel
    if (riskClassification) shared.riskClassification = riskClassification

    for (const key of ["purchaseDate", "installationDate", "purchaseCost", "currency", "warrantyStartDate", "warrantyEndDate"]) {
      const val = fd.get(key)
      if (typeof val === "string" && val.trim()) shared[key] = val.trim()
    }

    try {
      if (mode === "fleet") {
        if (duplicateCheck.hasError) {
          setError("Please fix empty or duplicate asset/serial numbers before saving.")
          setLoading(false)
          return
        }
        const res = await createDevicesBatch({
          ...shared,
          units: fleetUnits.map((u) => ({
            assetNumber: u.assetNumber.trim(),
            serialNumber: u.serialNumber.trim() || null,
            locationId: u.locationId || null,
            exactLocationDescription: u.exactLocationDescription.trim() || null,
          })),
        })
        if (res?.success && Array.isArray((res as any).data)) {
          const created = (res as any).data as any[]
          toast.success(`Registered ${created.length} devices with unique QR codes!`)
          const ids = created.map((d) => d.id).join(",")
          router.push(`/devices/qr-batch?ids=${ids}&created=1`)
        } else {
          const msg = (res as any)?.error || "Failed to register devices"
          setError(msg)
          toast.error(msg)
        }
      } else {
        const assetNumber = String(fd.get("assetNumber") || "").trim()
        const serialNumber = String(fd.get("serialNumber") || "").trim()
        const exactLoc = String(fd.get("exactLocationDescription") || "").trim()
        const selectedLocObj = locations.find((l: any) => l.id === selectedLocationId)
        const result = await createDevice({
          ...shared,
          assetNumber,
          ...(serialNumber ? { serialNumber } : {}),
          locationId: selectedLocationId || null,
          exactLocationDescription: exactLoc || selectedLocObj?.name || undefined,
        })
        if (result?.success) {
          const saved = (result as any).data
          if (addAnotherRef.current) {
            const mfrName = manufacturers.find((m: any) => m.id === selectedManufacturerId)?.name || ""
            const savedLabel = [mfrName, modelNameFree.trim()].filter(Boolean).join(" • ") || saved.name
            setLastSavedDevice({ id: saved.id, assetNumber, label: savedLabel })
            toast.success(`Saved ${assetNumber} (${savedLabel}) — ready for next unit`)
            // Keep Hospital, Department, Category, Clean Name, Criticality & Risk Class.
            // Clear unit-specific Brand, Model, Asset #, Serial #, and Room/Bed.
            setSelectedManufacturerId("")
            setSelectedModelId("")
            setModelNameFree("")
            setSelectedLocationId("")
            if (assetInputRef.current) {
              assetInputRef.current.value = ""
              assetInputRef.current.focus()
            }
            if (serialInputRef.current) serialInputRef.current.value = ""
            if (exactLocInputRef.current) exactLocInputRef.current.value = ""
            addAnotherRef.current = false
          } else {
            toast.success("Device registered successfully!")
            router.push(`/devices/${saved.id}`)
          }
        } else {
          const errMsg = (result as any)?.error || "Failed to create device"
          const errField = (result as any)?.field
          setError(errMsg)
          if (errField) setFieldError({ field: errField, message: errMsg })
          toast.error(errMsg)
        }
      }
    } catch (err: any) {
      const errMsg = err.message || "An unexpected error occurred"
      setError(errMsg)
      toast.error(errMsg)
    } finally {
      addAnotherRef.current = false
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6 max-w-5xl pb-24 lg:pb-8">
      <PageHeader
        title={t("addDevice")}
        description={
          isArabic
            ? "تسجيل جهاز واحد أو مجموعة أجهزة متماثلة بملفات ورموز QR مستقلة"
            : "Register one device or multiple identical units with separate profiles & QR codes"
        }
      />

      {/* Simple Single vs Multiple Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border bg-card">
        <div className="inline-flex p-1 rounded-lg bg-muted border w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setMode("single")}
            className={cn(
              "flex-1 sm:flex-none px-4 py-2 rounded-md text-xs sm:text-sm font-medium transition-colors",
              mode === "single" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            )}
          >
            Single Device
          </button>
          <button
            type="button"
            onClick={() => { setMode("fleet"); setShowAdvanced(true) }}
            className={cn(
              "flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md text-xs sm:text-sm font-medium transition-colors",
              mode === "fleet" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Layers className="w-4 h-4" />
            Multiple Units
          </button>
        </div>
        <p className="text-xs text-muted-foreground">
          {mode === "fleet"
            ? "Enter shared details once — each unit gets its own Asset #, Serial #, Bed, Profile & QR."
            : "Tip: Use Multiple Units when adding 2+ identical monitors, ventilators, or pumps."}
        </p>
      </div>

      {lastSavedDevice && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/25 px-3.5 py-2.5 text-xs sm:text-sm">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              Saved <strong className="font-mono">{lastSavedDevice.assetNumber}</strong> ({lastSavedDevice.label}). Hospital, department, type &amp; name kept for the next brand.
            </span>
          </div>
          <Link href={`/devices/${lastSavedDevice.id}`} className="text-primary font-medium hover:underline shrink-0">
            View unit →
          </Link>
        </div>
      )}

      {error && (
        <div className="bg-destructive/10 text-destructive border border-destructive/20 p-3 rounded-md text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <input type="hidden" name="organizationId" value={organizationId} />

        {/* ── Card 1: Shared Info & Location ── */}
        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {mode === "fleet" ? "1. Shared Device Info" : isArabic ? "بيانات الجهاز الأساسية" : "Device Information"}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="name">{t("form.name")} *</Label>
                <Input
                  id="name"
                  name="name"
                  value={deviceName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g. Patient Monitor IntelliVue"
                  required
                />
                {mode === "fleet" && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Keep the name clean (don&apos;t put &ldquo;Bed 01&rdquo; in the name—assign the bed below).
                  </p>
                )}
                {detectedCategoryName && (
                  <p className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 mt-1.5 font-medium">
                    <Sparkles className="w-3.5 h-3.5" />
                    {isArabic ? `النوع المكتشف تلقائياً: ${detectedCategoryName}` : `Category: ${detectedCategoryName}`}
                  </p>
                )}
              </div>

              {mode === "single" && (
                <>
                  <div>
                    <Label htmlFor="assetNumber">{t("columns.assetNumber")} *</Label>
                    <Input
                      ref={assetInputRef}
                      id="assetNumber"
                      name="assetNumber"
                      placeholder="e.g. HOSP-ICU-006"
                      required
                      className={fieldError.field === "assetNumber" ? "border-destructive focus-visible:ring-destructive" : undefined}
                    />
                    {fieldError.field === "assetNumber" && fieldError.message && (
                      <p className="text-xs text-destructive mt-1">{fieldError.message}</p>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="serialNumber">{t("form.serialNumber")} ({isArabic ? "اختياري" : "Optional"})</Label>
                    <Input
                      ref={serialInputRef}
                      id="serialNumber"
                      name="serialNumber"
                      placeholder="Manufacturer serial #"
                      className={fieldError.field === "serialNumber" ? "border-destructive focus-visible:ring-destructive" : undefined}
                    />
                    {fieldError.field === "serialNumber" && fieldError.message && (
                      <p className="text-xs text-destructive mt-1">{fieldError.message}</p>
                    )}
                  </div>
                </>
              )}

              {mode === "fleet" && (
                <div className="grid grid-cols-1 gap-3 pt-1">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <Label htmlFor="mfr-fleet">Manufacturer</Label>
                      <QuickAddManufacturerDialog
                        onSuccess={(newMfr) => {
                          setManufacturers((prev) => [newMfr, ...prev])
                          setSelectedManufacturerId(newMfr.id)
                        }}
                      />
                    </div>
                    <select
                      id="mfr-fleet"
                      value={selectedManufacturerId}
                      onChange={(e) => {
                        setSelectedManufacturerId(e.target.value)
                        setSelectedModelId("")
                      }}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    >
                      <option value="">Select manufacturer...</option>
                      {manufacturers.map((m: any) => (
                        <option key={m.id} value={m.id}>{m.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <Label htmlFor="model-fleet">Model (Catalog)</Label>
                      <QuickAddModelDialog
                        manufacturers={manufacturers}
                        categories={categories}
                        defaultManufacturerId={selectedManufacturerId}
                        defaultCategoryId={selectedCategoryId}
                        onSuccess={(newModel) => {
                          setModels((prev) => [newModel, ...prev])
                          handleModelSelect(newModel.id)
                        }}
                      />
                    </div>
                    <select
                      id="model-fleet"
                      value={selectedModelId}
                      onChange={(e) => handleModelSelect(e.target.value)}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    >
                      <option value="">Select or type below...</option>
                      {filteredModels.map((m: any) => (
                        <option key={m.id} value={m.id}>
                          {m.modelName}{m.modelNumber ? ` (${m.modelNumber})` : ""}
                        </option>
                      ))}
                    </select>
                    {!selectedModelId && (
                      <Input
                        value={modelNameFree}
                        onChange={(e) => setModelNameFree(e.target.value)}
                        placeholder="Or type model name (e.g. MX750)"
                        className="mt-2 text-sm"
                      />
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{mode === "fleet" ? "2. Hospital & Department" : "Location"}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="hospitalId">Hospital *</Label>
                <select
                  id="hospitalId" name="hospitalId" required
                  value={selectedHospitalId}
                  onChange={(e) => handleHospitalChange(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="">Select hospital...</option>
                  {hospitals.map((h: any) => (
                    <option key={h.id} value={h.id}>{h.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <Label htmlFor="departmentId">Department *</Label>
                  {loadingDepts && (
                    <span className="flex items-center text-xs text-muted-foreground gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" /> Loading...
                    </span>
                  )}
                </div>
                <select
                  id="departmentId" name="departmentId" required
                  value={selectedDepartmentId}
                  onChange={(e) => handleDepartmentChange(e.target.value)}
                  disabled={!selectedHospitalId || loadingDepts}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm disabled:opacity-50"
                >
                  <option value="">
                    {loadingDepts ? "Loading..." : !selectedHospitalId
                      ? "Select a hospital first..." : departments.length === 0
                      ? "No departments found" : "Select department..."}
                  </option>
                  {departments.map((d: any) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>

              {mode === "single" && (
                <>
                  {locations.length > 0 && (
                    <div>
                      <Label htmlFor="locationId">Room / Bed</Label>
                      <select
                        id="locationId"
                        value={selectedLocationId}
                        onChange={(e) => setSelectedLocationId(e.target.value)}
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      >
                        <option value="">Main Dept Area / Unassigned</option>
                        {locations.map((loc: any) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.name} ({loc.locationType})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div>
                    <Label htmlFor="exactLocationDescription">
                      {locations.length > 0 ? "Exact Note (Optional)" : "Exact Location / Bed (Optional)"}
                    </Label>
                    <Input
                      ref={exactLocInputRef}
                      id="exactLocationDescription"
                      name="exactLocationDescription"
                      placeholder={locations.length > 0 ? "e.g. Left rail, Charging station" : "e.g. ICU Bed 01"}
                    />
                  </div>
                </>
              )}

              {mode === "fleet" && (
                <div className="p-3 rounded-lg bg-muted/40 border text-xs text-muted-foreground space-y-1">
                  <p className="font-medium text-foreground">
                    {locations.length > 0
                      ? `${locations.length} room(s)/bed(s) ready in this department`
                      : "No structured beds configured yet in this department"}
                  </p>
                  <p>
                    {locations.length > 0
                      ? 'Assign each unit to its bed in the table below, or click "Auto-assign Beds".'
                      : "You can still type bed labels like \"ICU Bed 01\" in each row below, or ask an Admin / Biomedical Manager to add beds in the department page."}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ── Card 3 (Fleet Mode): Individual Units Table ── */}
        {mode === "fleet" && (
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">
                    3. Individual Units ({fleetUnits.length})
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Each row creates a separate device profile, unique QR label, and independent history.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {locations.length > 0 && (
                    <Button type="button" variant="outline" size="sm" onClick={autoAssignBeds} className="gap-1.5 text-xs">
                      <BedDouble className="w-3.5 h-3.5" />
                      Auto-assign Beds
                    </Button>
                  )}
                  <Button type="button" variant="outline" size="sm" onClick={addUnitRow} className="gap-1.5 text-xs">
                    <Plus className="w-3.5 h-3.5" />
                    Add Row
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Quick Asset Tag Generator */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-lg bg-muted/40 border">
                <div>
                  <Label htmlFor="fleet-qty" className="text-xs">Quantity (1–50)</Label>
                  <Input
                    id="fleet-qty"
                    type="number"
                    min={1}
                    max={50}
                    value={fleetQty}
                    onChange={(e) => handleQtyChange(Number(e.target.value))}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <Label htmlFor="fleet-prefix" className="text-xs">Asset Prefix</Label>
                  <Input
                    id="fleet-prefix"
                    value={assetPrefix}
                    onChange={(e) => {
                      setAssetPrefix(e.target.value)
                      applyAssetPattern(e.target.value, assetStart, assetPad)
                    }}
                    className="mt-1 h-8 font-mono text-xs"
                  />
                </div>
                <div>
                  <Label htmlFor="fleet-start" className="text-xs">Start #</Label>
                  <Input
                    id="fleet-start"
                    type="number"
                    min={1}
                    value={assetStart}
                    onChange={(e) => {
                      const val = Math.max(1, Number(e.target.value) || 1)
                      setAssetStart(val)
                      applyAssetPattern(assetPrefix, val, assetPad)
                    }}
                    className="mt-1 h-8 font-mono text-xs"
                  />
                </div>
                <div>
                  <Label htmlFor="fleet-pad" className="text-xs">Digits</Label>
                  <select
                    id="fleet-pad"
                    value={assetPad}
                    onChange={(e) => {
                      const val = Number(e.target.value)
                      setAssetPad(val)
                      applyAssetPattern(assetPrefix, assetStart, val)
                    }}
                    className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 font-mono text-xs"
                  >
                    <option value={2}>01, 02</option>
                    <option value={3}>001, 002</option>
                    <option value={4}>0001, 0002</option>
                  </select>
                </div>
              </div>

              {duplicateCheck.hasError && (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {duplicateCheck.emptyAsset && "Every row needs an Asset Number. "}
                  {duplicateCheck.dupAssets.length > 0 && `Duplicate Asset #: ${duplicateCheck.dupAssets.join(", ")}. `}
                  {duplicateCheck.dupSerials.length > 0 && `Duplicate Serial #: ${duplicateCheck.dupSerials.join(", ")}.`}
                </div>
              )}

              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 border-b text-muted-foreground">
                    <tr>
                      <th className="py-2 px-3 text-start w-10">#</th>
                      <th className="py-2 px-3 text-start min-w-[160px]">Asset Number *</th>
                      <th className="py-2 px-3 text-start min-w-[160px]">Serial Number (optional)</th>
                      <th className="py-2 px-3 text-start min-w-[180px]">Room / Bed</th>
                      <th className="py-2 px-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {fleetUnits.map((unit, idx) => {
                      const assetKey = unit.assetNumber.trim().toLowerCase()
                      const serialKey = unit.serialNumber.trim().toLowerCase()
                      const assetInvalid = !assetKey || (duplicateCheck.assetCounts.get(assetKey) || 0) > 1
                      const serialInvalid = Boolean(serialKey) && (duplicateCheck.serialCounts.get(serialKey) || 0) > 1
                      return (
                        <tr key={idx}>
                          <td className="py-2 px-3 text-muted-foreground font-mono">{idx + 1}</td>
                          <td className="py-2 px-3">
                            <Input
                              value={unit.assetNumber}
                              onChange={(e) => updateUnitRow(idx, { assetNumber: e.target.value })}
                              className={cn("h-8 font-mono text-xs", assetInvalid && "border-destructive")}
                              required
                            />
                          </td>
                          <td className="py-2 px-3">
                            <Input
                              value={unit.serialNumber}
                              onChange={(e) => updateUnitRow(idx, { serialNumber: e.target.value })}
                              placeholder="Pending commissioning"
                              className={cn("h-8 font-mono text-xs", serialInvalid && "border-destructive")}
                            />
                          </td>
                          <td className="py-2 px-3">
                            {locations.length > 0 ? (
                              <select
                                value={unit.locationId}
                                onChange={(e) => {
                                  const loc = locations.find((l: any) => l.id === e.target.value)
                                  updateUnitRow(idx, {
                                    locationId: e.target.value,
                                    exactLocationDescription: loc?.name || "",
                                  })
                                }}
                                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                              >
                                <option value="">Main Dept Area</option>
                                {locations.map((loc: any) => (
                                  <option key={loc.id} value={loc.id}>{loc.name}</option>
                                ))}
                              </select>
                            ) : (
                              <Input
                                value={unit.exactLocationDescription}
                                onChange={(e) => updateUnitRow(idx, { exactLocationDescription: e.target.value })}
                                placeholder={`e.g. Bed ${String(idx + 1).padStart(2, "0")}`}
                                className="h-8 text-xs"
                              />
                            )}
                          </td>
                          <td className="py-2 px-2 text-end">
                            {fleetUnits.length > 1 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                onClick={() => removeUnitRow(idx)}
                                title="Remove row"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── Optional Advanced Details Toggle ── */}
        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced(!showAdvanced)}
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors py-1 font-medium"
          >
            {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            {showAdvanced ? "Hide" : "Show"} Advanced Details
            <span className="text-xs text-muted-foreground/75 font-normal">(category, risk class, warranty...)</span>
          </button>

          {showAdvanced && (
            <div className="grid gap-6 md:grid-cols-2 mt-4">
              <Card>
                <CardHeader><CardTitle className="text-base">Type &amp; Classification (Optional)</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <Label htmlFor="deviceCategoryId">Device Type</Label>
                      <QuickAddCategoryDialog
                        onSuccess={(newCat) => {
                          setCategories((prev) => [newCat, ...prev])
                          setSelectedCategoryId(newCat.id)
                          setDetectedCategoryName(newCat.name)
                        }}
                      />
                    </div>
                    <select
                      id="deviceCategoryId"
                      name="deviceCategoryId"
                      value={selectedCategoryId}
                      onChange={(e) => {
                        setSelectedCategoryId(e.target.value)
                        const c = categories.find((cat: any) => cat.id === e.target.value)
                        setDetectedCategoryName(c ? c.name : "")
                      }}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    >
                      <option value="">Auto-assign (Default: General Medical Equipment)</option>
                      {categories.map((c: any) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>

                  {mode === "single" && (
                    <>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <Label htmlFor="manufacturerId">Manufacturer</Label>
                          <QuickAddManufacturerDialog
                            onSuccess={(newMfr) => {
                              setManufacturers((prev) => [newMfr, ...prev])
                              setSelectedManufacturerId(newMfr.id)
                            }}
                          />
                        </div>
                        <select
                          id="manufacturerId"
                          name="manufacturerId"
                          value={selectedManufacturerId}
                          onChange={(e) => {
                            setSelectedManufacturerId(e.target.value)
                            setSelectedModelId("")
                          }}
                          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        >
                          <option value="">Select manufacturer...</option>
                          {manufacturers.map((m: any) => (
                            <option key={m.id} value={m.id}>
                              {m.name} {m.country ? `(${m.country})` : ""}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <Label htmlFor="deviceModelId">Model</Label>
                          <QuickAddModelDialog
                            manufacturers={manufacturers}
                            categories={categories}
                            defaultManufacturerId={selectedManufacturerId}
                            defaultCategoryId={selectedCategoryId}
                            onSuccess={(newModel) => {
                              setModels((prev) => [newModel, ...prev])
                              handleModelSelect(newModel.id)
                            }}
                          />
                        </div>
                        <select
                          id="deviceModelId"
                          value={selectedModelId}
                          onChange={(e) => handleModelSelect(e.target.value)}
                          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        >
                          <option value="">Select or type below...</option>
                          {filteredModels.map((m: any) => (
                            <option key={m.id} value={m.id}>
                              {m.modelName}{m.modelNumber ? ` (${m.modelNumber})` : ""}
                            </option>
                          ))}
                        </select>
                        {!selectedModelId && (
                          <Input
                            id="modelNameFree"
                            name="modelNameFree"
                            value={modelNameFree}
                            onChange={(e) => setModelNameFree(e.target.value)}
                            placeholder="Or type model name/number"
                            className="mt-2"
                          />
                        )}
                      </div>
                    </>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="criticalityLevel">Criticality</Label>
                      <select
                        id="criticalityLevel"
                        value={criticalityLevel}
                        onChange={(e) => setCriticalityLevel(e.target.value)}
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      >
                        <option value="">Auto</option>
                        <option value="critical">Critical</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                      </select>
                    </div>
                    <div>
                      <Label htmlFor="riskClassification">Risk Class</Label>
                      <select
                        id="riskClassification"
                        value={riskClassification}
                        onChange={(e) => setRiskClassification(e.target.value)}
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      >
                        <option value="">Auto</option>
                        <option value="class_i">Class I</option>
                        <option value="class_iia">Class IIa</option>
                        <option value="class_iib">Class IIb</option>
                        <option value="class_iii">Class III</option>
                      </select>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    {mode === "fleet" ? "Shared Purchase & Warranty (Optional)" : "Purchase & Warranty (Optional)"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="purchaseDate">Purchase Date</Label>
                      <Input id="purchaseDate" name="purchaseDate" type="date" />
                    </div>
                    <div>
                      <Label htmlFor="installationDate">Installation Date</Label>
                      <Input id="installationDate" name="installationDate" type="date" />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="purchaseCost">{mode === "fleet" ? "Unit Cost" : "Purchase Cost"}</Label>
                      <Input id="purchaseCost" name="purchaseCost" type="number" step="0.01" placeholder="0.00" />
                    </div>
                    <div>
                      <Label htmlFor="currency">Currency</Label>
                      <Input id="currency" name="currency" defaultValue="USD" placeholder="USD" />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="warrantyStartDate">Warranty Start</Label>
                      <Input id="warrantyStartDate" name="warrantyStartDate" type="date" />
                    </div>
                    <div>
                      <Label htmlFor="warrantyEndDate">Warranty End Date</Label>
                      <Input id="warrantyEndDate" name="warrantyEndDate" type="date" />
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
          <div className="text-xs text-muted-foreground">
            {mode === "fleet" && (
              <Badge variant="outline" className="font-normal">
                Creates {fleetUnits.length} separate profiles + {fleetUnits.length} QR codes
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2.5">
            <Button type="button" variant="outline" onClick={() => router.back()}>{tc("buttons.cancel")}</Button>
            {mode === "single" && (
              <Button
                type="submit"
                variant="secondary"
                disabled={loading}
                onClick={() => { addAnotherRef.current = true }}
                className="min-h-[44px] px-4"
              >
                {loading && addAnotherRef.current ? (
                  <><Loader2 className="w-4 h-4 me-2 animate-spin" /> {t("form.creating")}</>
                ) : (
                  <>Save &amp; Add Another</>
                )}
              </Button>
            )}
            <Button
              type="submit"
              disabled={loading || (mode === "fleet" && duplicateCheck.hasError)}
              onClick={() => { addAnotherRef.current = false }}
              className="min-h-[44px] px-6"
            >
              {loading && !addAnotherRef.current ? (
                <><Loader2 className="w-4 h-4 me-2 animate-spin" /> {t("form.creating")}</>
              ) : mode === "fleet" ? (
                `Register ${fleetUnits.length} Devices & QR Codes`
              ) : (
                t("form.save")
              )}
            </Button>
          </div>
        </div>
      </form>
    </div>
  )
}
