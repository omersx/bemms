"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  acceptTicket,
  resolveTicket,
  closeTicket,
  holdTicketForParts,
  resumeTicketWork,
  reopenTicket,
  updateTicketDeviceStatus,
  requestTicketClarification,
} from "@/lib/actions/tickets"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  ShieldCheck,
  CheckCircle,
  XCircle,
  PlayCircle,
  Lock,
  Package,
  Wrench,
  RotateCcw,
  AlertTriangle,
  MessageCircleQuestion,
} from "lucide-react"
import { useTranslations } from "next-intl"

interface TicketActionButtonsProps {
  ticketId: string
  statusCode: string
  hasDevice: boolean
  ticketNumber?: string
  currentDeviceStatus?: string
}

export function TicketActionButtons({
  ticketId,
  statusCode,
  hasDevice,
  ticketNumber,
  currentDeviceStatus,
}: TicketActionButtonsProps) {
  const canAccept = ["new", "acknowledged", "in_triage", "waiting_requester"].includes(statusCode)
  const canRequestClarification = ["new", "acknowledged", "in_triage", "in_progress"].includes(statusCode)

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {canAccept && (
        <AcceptButton ticketId={ticketId} />
      )}
      {canRequestClarification && (
        <RequestClarificationDialog ticketId={ticketId} ticketNumber={ticketNumber} />
      )}
      {statusCode === "in_progress" && (
        <>
          {hasDevice && (
            <UpdateDeviceStatusDialog
              ticketId={ticketId}
              ticketNumber={ticketNumber}
              currentDeviceStatus={currentDeviceStatus}
            />
          )}
          <ResolveDialog ticketId={ticketId} hasDevice={hasDevice} ticketNumber={ticketNumber} />
        </>
      )}
      {statusCode === "waiting_parts_vendor" && (
        <>
          <ResumeWorkButton ticketId={ticketId} />
          {hasDevice && (
            <UpdateDeviceStatusDialog
              ticketId={ticketId}
              ticketNumber={ticketNumber}
              currentDeviceStatus={currentDeviceStatus}
            />
          )}
          <ResolveDialog ticketId={ticketId} hasDevice={hasDevice} ticketNumber={ticketNumber} />
        </>
      )}
      {statusCode === "resolved" && (
        <>
          <CloseDialog ticketId={ticketId} ticketNumber={ticketNumber} />
          <ReopenDialog ticketId={ticketId} ticketNumber={ticketNumber} />
        </>
      )}
      {["closed", "cancelled"].includes(statusCode) && (
        <ReopenDialog ticketId={ticketId} ticketNumber={ticketNumber} />
      )}
    </div>
  )
}

// ── 1-Click Accept Button ───────────────────────────────────────────────────

function AcceptButton({ ticketId }: { ticketId: string }) {
  const router = useRouter()
  const t = useTranslations("tickets.workflow.accept")
  const [loading, setLoading] = useState(false)

  const handleAccept = async () => {
    setLoading(true)
    const result = await acceptTicket(ticketId)

    if (result?.success) {
      toast.success(t("success"))
      router.refresh()
    } else {
      toast.error((result as any)?.error || t("error"))
    }
    setLoading(false)
  }

  return (
    <Button
      size="sm"
      onClick={handleAccept}
      disabled={loading}
      className="gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium shadow-xs"
    >
      <CheckCircle className="w-4 h-4" />
      <span>{loading ? t("loading") : t("button")}</span>
    </Button>
  )
}

// ── Resolve Dialog (with Electronic Signature) ──────────────────────────────────

function ResolveDialog({ ticketId, hasDevice, ticketNumber }: { ticketId: string; hasDevice: boolean; ticketNumber?: string }) {
  const router = useRouter()
  const tWorkflow = useTranslations("tickets.workflow")
  const t = useTranslations("tickets.workflow.resolve")
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [summary, setSummary] = useState("")
  const [deviceStatus, setDeviceStatus] = useState("operational")
  const [limitationsNote, setLimitationsNote] = useState("")
  const [showCosts, setShowCosts] = useState(false)
  const [partsCost, setPartsCost] = useState("")
  const [laborCost, setLaborCost] = useState("")
  const [partName, setPartName] = useState("")
  const [password, setPassword] = useState("")
  const [comments, setComments] = useState("")

  const ticketLabel = ticketNumber
    ? tWorkflow("ticketPrefix", { number: ticketNumber })
    : tWorkflow("serviceTicketFallback")

  const handleResolve = async () => {
    if (summary.trim().length < 10) {
      toast.error(t("summaryError"))
      return
    }

    if (!password) {
      toast.error(t("passwordError"))
      return
    }

    const parsedParts = partsCost ? parseFloat(partsCost) : undefined
    const parsedLabor = laborCost ? parseFloat(laborCost) : undefined

    setLoading(true)
    const result = await resolveTicket(ticketId, {
      resolutionSummary: summary.trim(),
      finalDeviceStatusCode: deviceStatus,
      limitationsNote: deviceStatus === "operational_with_limitations" ? limitationsNote.trim() || undefined : undefined,
      partsCostUsd: parsedParts !== undefined && !isNaN(parsedParts) && parsedParts >= 0 ? parsedParts : undefined,
      laborCostUsd: parsedLabor !== undefined && !isNaN(parsedLabor) && parsedLabor >= 0 ? parsedLabor : undefined,
      partName: partName.trim() || undefined,
      signaturePassword: password,
      signatureComments: comments.trim() || undefined,
    })

    if (result?.success) {
      toast.success(t("success"))
      setOpen(false)
      setSummary("")
      setLimitationsNote("")
      setShowCosts(false)
      setPartsCost("")
      setLaborCost("")
      setPartName("")
      setPassword("")
      setComments("")
      router.refresh()
    } else {
      toast.error((result as any)?.error || t("error"))
    }
    setLoading(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5 border-emerald-600/40 text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/30">
          <CheckCircle className="w-4 h-4 text-emerald-600" />
          {t("button")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
            <DialogTitle>{t("title")}</DialogTitle>
          </div>
          <DialogDescription>
            {t("description", { ticketLabel })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Resolution Description */}
          <div>
            <Label htmlFor="resolutionSummary">{t("summaryLabel")}</Label>
            <Textarea
              id="resolutionSummary"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={t("summaryPlaceholder")}
              rows={3}
              className="mt-1.5"
            />
            <p className="text-xs text-muted-foreground mt-1">
              {t("summaryHelp")}
            </p>
          </div>

          {/* Final Device Status */}
          {hasDevice && (
            <div className="space-y-3">
              <div>
                <Label htmlFor="finalDeviceStatus">{t("deviceStatusLabel")}</Label>
                <Select value={deviceStatus} onValueChange={setDeviceStatus}>
                  <SelectTrigger id="finalDeviceStatus" className="w-full mt-1.5 text-xs sm:text-sm">
                    <SelectValue placeholder={t("deviceStatusPlaceholder")} />
                  </SelectTrigger>
                  <SelectContent className="max-w-[calc(100vw-3rem)]">
                    <SelectItem value="operational">{t("statuses.operational")}</SelectItem>
                    <SelectItem value="operational_with_limitations">{t("statuses.operational_with_limitations")}</SelectItem>
                    <SelectItem value="awaiting_release">{t("statuses.awaiting_release")}</SelectItem>
                    <SelectItem value="standby">{t("statuses.standby")}</SelectItem>
                    <SelectItem value="out_of_service">{t("statuses.out_of_service")}</SelectItem>
                    <SelectItem value="decommissioned">{t("statuses.decommissioned")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Limitations Note — shown only when operational_with_limitations */}
              {deviceStatus === "operational_with_limitations" && (
                <div className="rounded-md bg-amber-50/70 dark:bg-amber-950/40 p-3 border border-amber-200/80 dark:border-amber-800 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>{t("limitationsTitle")}</span>
                  </div>
                  <Textarea
                    value={limitationsNote}
                    onChange={(e) => setLimitationsNote(e.target.value)}
                    placeholder={t("limitationsPlaceholder")}
                    rows={2}
                    className="text-sm bg-white dark:bg-zinc-900"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {t("limitationsHelp")}
                  </p>
                </div>
              )}

              {/* Out of Service / Decommissioned Warning */}
              {(deviceStatus === "out_of_service" || deviceStatus === "decommissioned") && (
                <div className="rounded bg-rose-50 dark:bg-rose-950/40 p-2.5 border border-rose-300 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200">
                  <AlertTriangle className="w-3.5 h-3.5 inline me-1 text-rose-600" />
                  <strong>{t("noticeLabel")}</strong>{" "}
                  {deviceStatus === "decommissioned"
                    ? t("decommissionedNotice")
                    : t("outOfServiceNotice")}
                </div>
              )}

              <p className="text-xs text-muted-foreground">
                {t("tipPrefix")} <strong>{t("tipAction")}</strong> {t("tipSuffix")}
              </p>
            </div>
          )}

          {/* Optional Repair Cost Entry (collapsed by default to keep resolution simple) */}
          <div className="border rounded-md p-2.5 bg-muted/20">
            <button
              type="button"
              onClick={() => setShowCosts(!showCosts)}
              className="text-xs font-medium text-primary hover:underline flex items-center justify-between w-full"
            >
              <span>{showCosts ? t("hideCosts") : t("showCosts")}</span>
            </button>
            {showCosts && (
              <div className="grid grid-cols-2 gap-2.5 mt-2.5">
                <div>
                  <Label htmlFor="resolvePartsCost" className="text-xs">{t("partsCost")}</Label>
                  <Input
                    id="resolvePartsCost"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={partsCost}
                    onChange={(e) => setPartsCost(e.target.value)}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <Label htmlFor="resolveLaborCost" className="text-xs">{t("laborCost")}</Label>
                  <Input
                    id="resolveLaborCost"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={laborCost}
                    onChange={(e) => setLaborCost(e.target.value)}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div className="col-span-2">
                  <Label htmlFor="resolvePartName" className="text-xs">{t("partReplaced")}</Label>
                  <Input
                    id="resolvePartName"
                    placeholder={t("partPlaceholder")}
                    value={partName}
                    onChange={(e) => setPartName(e.target.value)}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Legal Attestation Statement */}
          <div className="rounded-md bg-emerald-50/50 dark:bg-emerald-950/30 p-3 border border-emerald-200/60 text-xs text-emerald-950 dark:text-emerald-200">
            <span className="font-semibold block mb-1">{t("attestationTitle")}</span>
            <p className="italic text-muted-foreground">
              {t("attestationQuote")}
            </p>
          </div>

          {/* Signature Re-Authentication Password */}
          <div>
            <Label htmlFor="resolvePassword" className="flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-muted-foreground" />
              {t("passwordLabel")}
            </Label>
            <Input
              id="resolvePassword"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t("passwordPlaceholder")}
              className="mt-1.5"
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              {t("passwordHelp")}
            </p>
          </div>

          {/* Optional Comments */}
          <div>
            <Label htmlFor="resolveComments">{t("commentsLabel")}</Label>
            <Input
              id="resolveComments"
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder={t("commentsPlaceholder")}
              className="mt-1.5 text-sm"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={loading}>
            {tWorkflow("cancel")}
          </Button>
          <Button
            onClick={handleResolve}
            disabled={loading || summary.trim().length < 10 || !password}
            className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
          >
            <ShieldCheck className="w-4 h-4" />
            {loading ? t("signing") : t("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Close Dialog (with Electronic Signature) ────────────────────────────────────

function CloseDialog({ ticketId, ticketNumber }: { ticketId: string; ticketNumber?: string }) {
  const router = useRouter()
  const tWorkflow = useTranslations("tickets.workflow")
  const t = useTranslations("tickets.workflow.close")
  const tResolve = useTranslations("tickets.workflow.resolve")
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [reason, setReason] = useState("")
  const [password, setPassword] = useState("")
  const [comments, setComments] = useState("")

  const ticketLabel = ticketNumber
    ? tWorkflow("ticketPrefix", { number: ticketNumber })
    : tWorkflow("serviceTicketFallback")

  const handleClose = async () => {
    if (!password) {
      toast.error(tResolve("passwordError"))
      return
    }

    setLoading(true)
    const result = await closeTicket(ticketId, {
      closureReason: reason.trim() || undefined,
      signaturePassword: password,
      signatureComments: comments.trim() || undefined,
    })

    if (result?.success) {
      toast.success(t("success"))
      setOpen(false)
      setReason("")
      setPassword("")
      setComments("")
      router.refresh()
    } else {
      toast.error((result as any)?.error || t("error"))
    }
    setLoading(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <XCircle className="w-4 h-4" />
          {t("button")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <XCircle className="w-5 h-5 text-muted-foreground" />
            <DialogTitle>{t("title")}</DialogTitle>
          </div>
          <DialogDescription>
            {t("description", { ticketLabel })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Legal Attestation Statement */}
          <div className="rounded-md bg-muted/50 p-3 border text-xs">
            <span className="font-semibold block mb-1">{tResolve("attestationTitle")}</span>
            <p className="italic text-muted-foreground">
              {t("attestationQuote")}
            </p>
          </div>

          <div>
            <Label htmlFor="closureReason">{t("reasonLabel")}</Label>
            <Textarea
              id="closureReason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("reasonPlaceholder")}
              rows={2}
              className="mt-1.5"
            />
          </div>

          <div>
            <Label htmlFor="closePassword" className="flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-muted-foreground" />
              {tResolve("passwordLabel")}
            </Label>
            <Input
              id="closePassword"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={tResolve("passwordPlaceholder")}
              className="mt-1.5"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={loading}>
            {tWorkflow("cancel")}
          </Button>
          <Button
            onClick={handleClose}
            disabled={loading || !password}
            className="gap-1.5"
          >
            <ShieldCheck className="w-4 h-4" />
            {loading ? t("signing") : t("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Wait for Parts Dialog ───────────────────────────────────────────────────────

function WaitForPartsDialog({ ticketId, ticketNumber }: { ticketId: string; ticketNumber?: string }) {
  const router = useRouter()
  const tWorkflow = useTranslations("tickets.workflow")
  const t = useTranslations("tickets.workflow.holdParts")
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [reason, setReason] = useState("")
  const [partDescription, setPartDescription] = useState("")

  const ticketLabel = ticketNumber
    ? tWorkflow("ticketPrefix", { number: ticketNumber })
    : tWorkflow("serviceTicketFallback")

  const handleHold = async () => {
    if (!reason.trim()) {
      toast.error(t("reasonError"))
      return
    }

    setLoading(true)
    const result = await holdTicketForParts(ticketId, {
      waitingReason: reason.trim(),
      partDescription: partDescription.trim() || undefined,
    })

    if (result?.success) {
      toast.success(t("success"))
      setOpen(false)
      setReason("")
      setPartDescription("")
      router.refresh()
    } else {
      toast.error((result as any)?.error || t("error"))
    }
    setLoading(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5 border-amber-300 text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300 dark:hover:bg-amber-950/40">
          <Package className="w-4 h-4 text-amber-600" />
          {t("button")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Package className="w-5 h-5 text-amber-600" />
            <DialogTitle>{t("title")}</DialogTitle>
          </div>
          <DialogDescription>
            {t("description", { ticketLabel })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div>
            <Label htmlFor="partReason">{t("reasonLabel")}</Label>
            <Input
              id="partReason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("reasonPlaceholder")}
              className="mt-1.5"
            />
          </div>

          <div>
            <Label htmlFor="partDetails">{t("detailsLabel")}</Label>
            <Textarea
              id="partDetails"
              value={partDescription}
              onChange={(e) => setPartDescription(e.target.value)}
              placeholder={t("detailsPlaceholder")}
              rows={2}
              className="mt-1.5"
            />
          </div>

          <div className="rounded-md bg-amber-50/60 dark:bg-amber-950/30 p-3 border border-amber-200 text-xs text-amber-900 dark:text-amber-200">
            <p className="font-medium">{t("noticeTitle")}</p>
            <p className="text-muted-foreground mt-0.5">
              {t("noticeDescPrefix")} <strong>{t("noticeDescBadge")}</strong> {t("noticeDescSuffix")}
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={loading}>
            {tWorkflow("cancel")}
          </Button>
          <Button
            onClick={handleHold}
            disabled={loading || !reason.trim()}
            className="bg-amber-600 hover:bg-amber-700 text-white gap-1.5"
          >
            <Package className="w-4 h-4" />
            {loading ? t("updating") : t("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Resume Work Button ─────────────────────────────────────────────────────────

export function ResumeWorkButton({ ticketId }: { ticketId: string }) {
  const router = useRouter()
  const t = useTranslations("tickets.workflow.resume")
  const [loading, setLoading] = useState(false)

  const handleResume = async () => {
    setLoading(true)
    const result = await resumeTicketWork(ticketId)
    if (result?.success) {
      toast.success(t("success"))
      router.refresh()
    } else {
      toast.error((result as any)?.error || t("error"))
    }
    setLoading(false)
  }

  return (
    <Button
      size="sm"
      onClick={handleResume}
      disabled={loading}
      className="bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5 shadow-sm"
    >
      <PlayCircle className="w-4 h-4" />
      {loading ? t("loading") : t("button")}
    </Button>
  )
}

// ── Update Device Status Dialog (Interim Progress) ───────────────────────────

function UpdateDeviceStatusDialog({
  ticketId,
  ticketNumber,
  currentDeviceStatus = "under_repair",
}: {
  ticketId: string
  ticketNumber?: string
  currentDeviceStatus?: string
}) {
  const router = useRouter()
  const tWorkflow = useTranslations("tickets.workflow")
  const t = useTranslations("tickets.workflow.updateStatus")
  const tResolve = useTranslations("tickets.workflow.resolve")
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [deviceStatus, setDeviceStatus] = useState(currentDeviceStatus || "under_repair")
  const [notes, setNotes] = useState("")
  const [partName, setPartName] = useState("")
  const [supplierDetails, setSupplierDetails] = useState("")
  const [limitationsNote, setLimitationsNote] = useState("")

  const ticketLabel = ticketNumber
    ? tWorkflow("ticketPrefix", { number: ticketNumber })
    : tWorkflow("serviceTicketFallback")

  const isWaiting = deviceStatus === "waiting_for_parts"

  const handleUpdate = async () => {
    if (isWaiting && partName.trim().length < 3) {
      toast.error(t("partNameError"))
      return
    }

    if (!isWaiting && notes.trim().length < 3) {
      toast.error(t("noteError"))
      return
    }

    setLoading(true)
    const isLimited = deviceStatus === "operational_with_limitations"
    const result = await updateTicketDeviceStatus(ticketId, {
      deviceStatusCode: deviceStatus,
      notes: isWaiting ? (notes.trim() || t("waitingPrefix", { part: partName.trim() })) : notes.trim(),
      partName: isWaiting ? partName.trim() : undefined,
      supplierDetails: isWaiting && supplierDetails.trim() ? supplierDetails.trim() : undefined,
      limitationsNote: isLimited ? limitationsNote.trim() || undefined : undefined,
    })

    if (result?.success) {
      if (isWaiting) {
        toast.success(t("successHold"))
      } else {
        toast.success(t("success"))
      }
      setOpen(false)
      setNotes("")
      setPartName("")
      setSupplierDetails("")
      setLimitationsNote("")
      router.refresh()
    } else {
      toast.error((result as any)?.error || t("error"))
    }
    setLoading(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800">
          <Wrench className="w-4 h-4 text-slate-500" />
          {t("button")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Wrench className="w-5 h-5 text-slate-700 dark:text-slate-300" />
            <DialogTitle>{t("title")}</DialogTitle>
          </div>
          <DialogDescription>
            {t("description", { ticketLabel })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div>
            <Label htmlFor="activeDeviceStatus">{t("statusLabel")}</Label>
            <Select value={deviceStatus} onValueChange={setDeviceStatus}>
              <SelectTrigger id="activeDeviceStatus" className="w-full mt-1.5 text-xs sm:text-sm">
                <SelectValue placeholder={t("statusPlaceholder")} />
              </SelectTrigger>
              <SelectContent className="max-w-[calc(100vw-3rem)]">
                <SelectItem value="under_repair">{t("statuses.under_repair")}</SelectItem>
                <SelectItem value="waiting_for_parts">{t("statuses.waiting_for_parts")}</SelectItem>
                <SelectItem value="under_maintenance">{t("statuses.under_maintenance")}</SelectItem>
                <SelectItem value="operational_with_limitations">{t("statuses.operational_with_limitations")}</SelectItem>
                <SelectItem value="out_of_service">{t("statuses.out_of_service")}</SelectItem>
                <SelectItem value="standby">{t("statuses.standby")}</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground mt-1">
              {t("statusHelp")}
            </p>
          </div>

          {isWaiting ? (
            <div className="space-y-3 pt-1">
              <div className="rounded-md bg-amber-50/70 dark:bg-amber-950/40 p-3 border border-amber-200 text-xs text-amber-950 dark:text-amber-200 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
                  <Package className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{t("partsWorkflowTitle")}</span>
                </div>
                <p className="text-muted-foreground">
                  {t("partsWorkflowPrefix")} <strong>{t("partsWorkflowBadge")}</strong>. {t("partsWorkflowSuffix")}
                </p>
              </div>

              <div>
                <Label htmlFor="partName">{t("partNameLabel")}</Label>
                <Input
                  id="partName"
                  value={partName}
                  onChange={(e) => setPartName(e.target.value)}
                  placeholder={t("partNamePlaceholder")}
                  className="mt-1.5 text-sm"
                />
              </div>

              <div>
                <Label htmlFor="supplierDetails">{t("supplierLabel")}</Label>
                <Input
                  id="supplierDetails"
                  value={supplierDetails}
                  onChange={(e) => setSupplierDetails(e.target.value)}
                  placeholder={t("supplierPlaceholder")}
                  className="mt-1.5 text-sm"
                />
              </div>

              <div>
                <Label htmlFor="progressNote">{t("extraNotesLabel")}</Label>
                <Textarea
                  id="progressNote"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("extraNotesPlaceholder")}
                  rows={2}
                  className="mt-1.5 text-sm"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Operational with Limitations — contextual card */}
              {deviceStatus === "operational_with_limitations" && (
                <div className="rounded-md bg-amber-50/70 dark:bg-amber-950/40 p-3 border border-amber-200/80 dark:border-amber-800 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>{tResolve("limitationsTitle")}</span>
                  </div>
                  <Textarea
                    value={limitationsNote}
                    onChange={(e) => setLimitationsNote(e.target.value)}
                    placeholder={tResolve("limitationsPlaceholder")}
                    rows={2}
                    className="text-sm bg-white dark:bg-zinc-900"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {t("limitationsHelp")}
                  </p>
                </div>
              )}

              {/* Out of Service — contextual warning */}
              {deviceStatus === "out_of_service" && (
                <div className="rounded bg-rose-50 dark:bg-rose-950/40 p-2.5 border border-rose-300 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200">
                  <AlertTriangle className="w-3.5 h-3.5 inline me-1 text-rose-600" />
                  <strong>{t("warningLabel")}</strong> {t("outOfServiceWarningPrefix")}{" "}
                  <strong>{t("outOfServiceWarningAction")}</strong> {t("outOfServiceWarningSuffix")}
                </div>
              )}

              <div>
                <Label htmlFor="progressNote">{t("noteLabel")}</Label>
                <Textarea
                  id="progressNote"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("notePlaceholder")}
                  rows={3}
                  className="mt-1.5 text-sm"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  {t("noteHelp")}
                </p>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={loading}>
            {tWorkflow("cancel")}
          </Button>
          <Button
            onClick={handleUpdate}
            disabled={loading || (isWaiting ? partName.trim().length < 3 : notes.trim().length < 3)}
            className={`gap-1.5 ${isWaiting ? "bg-amber-600 hover:bg-amber-700 text-white" : ""}`}
          >
            {isWaiting ? <Package className="w-4 h-4" /> : null}
            {loading ? t("saving") : isWaiting ? t("submitHold") : t("submitSave")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Reopen / Resume Work Dialog ────────────────────────────────────────────────

function ReopenDialog({ ticketId, ticketNumber }: { ticketId: string; ticketNumber?: string }) {
  const router = useRouter()
  const tWorkflow = useTranslations("tickets.workflow")
  const t = useTranslations("tickets.workflow.reopen")
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [reason, setReason] = useState("")

  const ticketLabel = ticketNumber
    ? tWorkflow("ticketPrefix", { number: ticketNumber })
    : tWorkflow("serviceTicketFallback")

  const handleReopen = async () => {
    if (reason.trim().length < 5) {
      toast.error(t("reasonError"))
      return
    }

    setLoading(true)
    const result = await reopenTicket(ticketId, {
      reopenReason: reason.trim(),
    })

    if (result?.success) {
      toast.success(t("success"))
      setOpen(false)
      setReason("")
      router.refresh()
    } else {
      toast.error((result as any)?.error || t("error"))
    }
    setLoading(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5 border-amber-500/40 text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/30">
          <RotateCcw className="w-4 h-4 text-amber-600" />
          {t("button")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <RotateCcw className="w-5 h-5 text-amber-600" />
            <DialogTitle>{t("title")}</DialogTitle>
          </div>
          <DialogDescription>
            {t("description", { ticketLabel })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="rounded-md bg-amber-50/70 dark:bg-amber-950/40 p-3 border border-amber-200/80 text-xs text-amber-950 dark:text-amber-200">
            <p>
              {t("noticePrefix")} <strong>{t("noticeStatus1")}</strong>
              {t("noticeMiddle")} <strong>{t("noticeStatus2")}</strong>.
            </p>
          </div>

          <div>
            <Label htmlFor="reopenReason">{t("reasonLabel")}</Label>
            <Textarea
              id="reopenReason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("reasonPlaceholder")}
              rows={3}
              className="mt-1.5 text-sm"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={loading}>
            {tWorkflow("cancel")}
          </Button>
          <Button
            onClick={handleReopen}
            disabled={loading || reason.trim().length < 5}
            className="bg-amber-600 hover:bg-amber-700 text-white gap-1.5"
          >
            <RotateCcw className="w-4 h-4" />
            {loading ? t("reopening") : t("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Request Clarification Dialog (Waiting for Requester) ───────────────────────

function RequestClarificationDialog({
  ticketId,
  ticketNumber,
}: {
  ticketId: string
  ticketNumber?: string
}) {
  const router = useRouter()
  const tWorkflow = useTranslations("tickets.workflow")
  const t = useTranslations("tickets.workflow.clarification")
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [question, setQuestion] = useState("")

  const ticketLabel = ticketNumber
    ? tWorkflow("ticketPrefix", { number: ticketNumber })
    : tWorkflow("serviceTicketFallback")

  const handleRequest = async () => {
    if (question.trim().length < 5) {
      toast.error(t("questionError"))
      return
    }

    setLoading(true)
    const result = await requestTicketClarification(ticketId, {
      question: question.trim(),
    })

    if (result?.success) {
      toast.success(t("success"))
      setOpen(false)
      setQuestion("")
      router.refresh()
    } else {
      toast.error((result as any)?.error || t("error"))
    }
    setLoading(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30"
        >
          <MessageCircleQuestion className="w-4 h-4 text-amber-600" />
          {t("button")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <MessageCircleQuestion className="w-5 h-5 text-amber-600" />
            <DialogTitle>{t("title")}</DialogTitle>
          </div>
          <DialogDescription>
            {t("description", { ticketLabel })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div>
            <Label htmlFor="clarificationQuestion">{t("questionLabel")}</Label>
            <Textarea
              id="clarificationQuestion"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={t("questionPlaceholder")}
              rows={3}
              className="mt-1.5 text-sm"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={loading}>
            {tWorkflow("cancel")}
          </Button>
          <Button
            onClick={handleRequest}
            disabled={loading || question.trim().length < 5}
            className="bg-amber-600 hover:bg-amber-700 text-white gap-1.5"
          >
            <MessageCircleQuestion className="w-4 h-4" />
            {loading ? t("sending") : t("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}


