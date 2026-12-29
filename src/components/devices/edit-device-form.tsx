"use client"

import { updateDevice, getDeviceById } from "@/lib/actions/devices"
import { getLocations } from "@/lib/actions/locations"
import { getManufacturers } from "@/lib/actions/manufacturers"
import { getDeviceModels } from "@/lib/actions/device-models"
import { getDeviceCategories } from "@/lib/actions/device-categories"
import { QuickAddModelDialog } from "@/components/devices/quick-add-model-dialog"
import { PageHeader } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useRouter } from "next/navigation"
import { useState, useEffect, useMemo } from "react"
import { toast } from "sonner"

export function EditDeviceForm({ id }: { id: string }) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [device, setDevice] = useState<any>(null)
  const [locations, setLocations] = useState<any[]>([])
  const [manufacturers, setManufacturers] = useState<any[]>([])
  const [models, setModels] = useState<any[]>([])
  const [categories, setCategories] = useState<any[]>([])

  const [selectedLocationId, setSelectedLocationId] = useState("")
  const [selectedManufacturerId, setSelectedManufacturerId] = useState("")
  const [selectedModelId, setSelectedModelId] = useState("")
  const [modelNameFree, setModelNameFree] = useState("")

  useEffect(() => {
    async function load() {
      const res = await getDeviceById(id)
      if (res?.success && res.data) {
        const dev: any = res.data
        setDevice(dev)
        setSelectedLocationId(dev.locationId || "")
        setSelectedManufacturerId(dev.manufacturerId || "")
        setSelectedModelId(dev.deviceModelId || "")
        setModelNameFree(dev.modelNameFree || "")

        const [locRes, mfrRes, modelRes, catRes] = await Promise.all([
          getLocations({ departmentId: dev.departmentId }),
          getManufacturers(dev.organizationId),
          getDeviceModels({ organizationId: dev.organizationId }),
          getDeviceCategories(),
        ])
        if (locRes?.success && Array.isArray(locRes.data)) setLocations(locRes.data)
        if (mfrRes?.success && Array.isArray(mfrRes.data)) setManufacturers(mfrRes.data)
        if (modelRes?.success && Array.isArray(modelRes.data)) setModels(modelRes.data)
        if (catRes?.success && Array.isArray(catRes.data)) setCategories(catRes.data)
      } else if (res && !res.success) {
        setError((res as any).error || "Failed to load device")
      }
    }
    load()
  }, [id])

  const filteredModels = useMemo(() => {
    if (!selectedManufacturerId) return models
    return models.filter((m) => m.manufacturerId === selectedManufacturerId)
  }, [models, selectedManufacturerId])

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setLoading(true)
    setError("")
    const fd = new FormData(e.currentTarget)
    const data: any = {}
    fd.forEach((v, k) => {
      if (v !== "") data[k] = v
    })
    data.locationId = selectedLocationId || null
    data.manufacturerId = selectedManufacturerId || null
    data.deviceModelId = selectedModelId || null
    data.modelNameFree = modelNameFree || ""

    const result = await updateDevice(id, data)
    if (result?.success) {
      toast.success("Device updated")
      router.push(`/devices/${id}`)
      router.refresh()
    } else {
      const msg = (result as any)?.error || "Failed to update device"
      setError(msg)
      toast.error(msg)
    }
    setLoading(false)
  }

  if (error && !device) return <div className="p-8 text-center text-destructive">{error}</div>
  if (!device) return <div className="p-8 text-center text-muted-foreground">Loading...</div>

  return (
    <div className="space-y-6">
      <PageHeader title={`Edit: ${device.name}`} description={`${device.internalCode}`} />
      {error && <div className="bg-destructive/10 text-destructive p-3 rounded-md text-sm">{error}</div>}

      <form onSubmit={handleSubmit}>
        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>Device Identity</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="name">Device Name</Label>
                <Input id="name" name="name" defaultValue={device.name} />
              </div>
              <div>
                <Label htmlFor="assetNumber">Asset Number</Label>
                <Input id="assetNumber" name="assetNumber" defaultValue={device.assetNumber} />
              </div>
              <div>
                <Label htmlFor="serialNumber">Serial Number</Label>
                <Input id="serialNumber" name="serialNumber" defaultValue={device.serialNumber || ""} />
              </div>
              <div>
                <Label htmlFor="manufacturerId">Manufacturer</Label>
                <select
                  id="manufacturerId"
                  value={selectedManufacturerId}
                  onChange={(e) => {
                    setSelectedManufacturerId(e.target.value)
                    setSelectedModelId("")
                  }}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="">Select manufacturer...</option>
                  {manufacturers.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <Label htmlFor="deviceModelId">Catalog Model</Label>
                  <QuickAddModelDialog
                    manufacturers={manufacturers}
                    categories={categories}
                    defaultManufacturerId={selectedManufacturerId}
                    defaultCategoryId={device.deviceCategoryId}
                    onSuccess={(newModel) => {
                      setModels((prev) => [newModel, ...prev])
                      setSelectedManufacturerId(newModel.manufacturerId)
                      setSelectedModelId(newModel.id)
                      setModelNameFree(newModel.modelName)
                    }}
                  />
                </div>
                <select
                  id="deviceModelId"
                  value={selectedModelId}
                  onChange={(e) => {
                    const idVal = e.target.value
                    setSelectedModelId(idVal)
                    const m = models.find((x) => x.id === idVal)
                    if (m) {
                      setSelectedManufacturerId(m.manufacturerId)
                      setModelNameFree(m.modelName)
                    }
                  }}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="">None / custom text below</option>
                  {filteredModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.modelName}{m.modelNumber ? ` (${m.modelNumber})` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="modelNameFree">Model Name (Text Fallback)</Label>
                <Input
                  id="modelNameFree"
                  name="modelNameFree"
                  value={modelNameFree}
                  onChange={(e) => setModelNameFree(e.target.value)}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Classification &amp; Location</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="criticalityLevel">Criticality Level</Label>
                <select id="criticalityLevel" name="criticalityLevel" defaultValue={device.criticalityLevel || "medium"}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
              <div>
                <Label htmlFor="riskClassification">Risk Classification</Label>
                <select id="riskClassification" name="riskClassification" defaultValue={device.riskClassification || ""}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                  <option value="">Select...</option>
                  <option value="class_i">Class I</option>
                  <option value="class_iia">Class IIa</option>
                  <option value="class_iib">Class IIb</option>
                  <option value="class_iii">Class III</option>
                </select>
              </div>
              <div>
                <Label htmlFor="locationId">Room / Bed</Label>
                <select
                  id="locationId"
                  value={selectedLocationId}
                  onChange={(e) => setSelectedLocationId(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="">Main Dept Area / Unassigned</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} ({loc.locationType})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="exactLocationDescription">Exact Note (Optional)</Label>
                <Input
                  id="exactLocationDescription"
                  name="exactLocationDescription"
                  defaultValue={device.exactLocationDescription || ""}
                  placeholder="e.g. Left rail, Charging station"
                />
              </div>
            </CardContent>
          </Card>

          <Card className="md:col-span-2">
            <CardHeader><CardTitle>Warranty</CardTitle></CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-3">
              <div>
                <Label htmlFor="warrantyStartDate">Warranty Start</Label>
                <Input id="warrantyStartDate" name="warrantyStartDate" type="date" defaultValue={device.warrantyStartDate || ""} />
              </div>
              <div>
                <Label htmlFor="warrantyEndDate">Warranty End</Label>
                <Input id="warrantyEndDate" name="warrantyEndDate" type="date" defaultValue={device.warrantyEndDate || ""} />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex justify-end gap-3 mt-6">
          <Button type="button" variant="outline" onClick={() => router.back()}>Cancel</Button>
          <Button type="submit" disabled={loading}>
            {loading ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </form>
    </div>
  )
}
