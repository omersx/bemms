"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { X } from "lucide-react"

interface DeviceFiltersBarProps {
  departments: { id: string; name: string }[]
  categories?: { id: string; name: string }[]
  currentStatus?: string
  currentDepartmentId?: string
  currentCategoryId?: string
  showDepartmentFilter?: boolean
}

const STATUS_OPTIONS = [
  { value: "operational", label: "Operational" },
  { value: "operational_with_limitations", label: "Operational (Restricted)" },
  { value: "under_maintenance", label: "Under Maintenance" },
  { value: "under_repair", label: "Under Repair" },
  { value: "waiting_for_parts", label: "Waiting for Parts" },
  { value: "awaiting_release", label: "Awaiting Release" },
  { value: "out_of_service", label: "Out of Service" },
  { value: "standby", label: "In Storage / Standby" },
  { value: "decommissioned", label: "Decommissioned" },
]

export function DeviceFiltersBar({
  departments,
  categories = [],
  currentStatus = "",
  currentDepartmentId = "",
  currentCategoryId = "",
  showDepartmentFilter = true,
}: DeviceFiltersBarProps) {
  const router = useRouter()
  const searchParams = useSearchParams()

  const updateFilter = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString())
    if (value) {
      params.set(key, value)
    } else {
      params.delete(key)
    }
    const qs = params.toString()
    router.push(qs ? `/devices?${qs}` : "/devices")
  }

  const clearFilters = () => {
    router.push("/devices")
  }

  const hasActiveFilters = Boolean(currentStatus || currentDepartmentId || currentCategoryId)

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label="Filter by status"
        value={currentStatus}
        onChange={(e) => updateFilter("status", e.target.value)}
        className="h-9 rounded-md border border-input bg-background px-3 text-sm"
      >
        <option value="">All Statuses</option>
        {STATUS_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      {categories.length > 0 && (
        <select
          aria-label="Filter by device type"
          value={currentCategoryId}
          onChange={(e) => updateFilter("categoryId", e.target.value)}
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All Types</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>
      )}

      {showDepartmentFilter && departments.length > 0 && (
        <select
          aria-label="Filter by department"
          value={currentDepartmentId}
          onChange={(e) => updateFilter("departmentId", e.target.value)}
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All Departments</option>
          {departments.map((dept) => (
            <option key={dept.id} value={dept.id}>
              {dept.name}
            </option>
          ))}
        </select>
      )}

      {hasActiveFilters && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={clearFilters}
          className="h-9 gap-1 text-muted-foreground"
        >
          <X className="w-3.5 h-3.5" />
          Clear Filters
        </Button>
      )}
    </div>
  )
}
