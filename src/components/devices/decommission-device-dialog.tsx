"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { AlertTriangle, Archive } from "lucide-react"
import { decommissionDevice } from "@/lib/actions/devices"

interface DecommissionDeviceDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  deviceId: string
  deviceName: string
  onSuccess: () => void
}

export function DecommissionDeviceDialog({
  open,
  onOpenChange,
  deviceId,
  deviceName,
  onSuccess,
}: DecommissionDeviceDialogProps) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [reason, setReason] = useState("")
  const [disposition, setDisposition] = useState("retired_archived")

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (reason.trim().length < 10) {
      toast.error("Please enter a reason of at least 10 characters.")
      return
    }

    setLoading(true)
    try {
      const res = await decommissionDevice(deviceId, {
        reason: reason.trim(),
        disposition,
      })
      if (!res?.success) {
        toast.error((res as any)?.error || "Failed to decommission device")
        return
      }
      toast.success("Device decommissioned and removed from active inventory.")
      setReason("")
      onSuccess()
      onOpenChange(false)
      router.refresh()
    } catch (error) {
      console.error(error)
      toast.error("Failed to decommission device")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Archive className="w-5 h-5" />
              Decommission / Archive Device
            </DialogTitle>
            <DialogDescription>
              Retire <strong>{deviceName}</strong> from active clinical inventory. All service tickets, maintenance records, and electronic signatures remain permanently preserved for audit traceability.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <div className="flex items-start gap-2.5 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                Historical records cannot be hard-deleted. Decommissioning sets the device status to <strong>Decommissioned</strong> and hides it from default active inventory lists.
              </span>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="disposition">Disposition</Label>
              <Select value={disposition} onValueChange={setDisposition}>
                <SelectTrigger id="disposition">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="retired_archived">Retired / Archived</SelectItem>
                  <SelectItem value="beyond_economic_repair">Beyond Economic Repair</SelectItem>
                  <SelectItem value="electronic_waste_recycling">Electronic Waste / Disposal</SelectItem>
                  <SelectItem value="duplicate_or_test_record">Duplicate or Test Record Cleanup</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="decommission-reason">Justification / Reason (min 10 chars) *</Label>
              <Textarea
                id="decommission-reason"
                placeholder="Explain why this equipment is being decommissioned or archived..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                minLength={10}
              />
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={loading}>
              {loading ? "Decommissioning..." : "Confirm Decommission"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
