"use client"

import * as React from "react"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  startMaintenanceTask,
  markTaskWaiting,
  completeTaskWork,
  cancelMaintenanceTask,
} from "@/lib/actions/maintenance-tasks"
import {
  reviewMaintenanceRecord,
  releaseDeviceMaintenance,
  signMaintenanceRecord,
} from "@/lib/actions/signatures"
import {
  Play,
  Pause,
  CheckCheck,
  FileSignature,
  Eye,
  Sparkles,
  RotateCcw,
  Ban,
  Loader2,
  AlertCircle,
  ShieldCheck,
  Wrench,
} from "lucide-react"

interface TaskActionBarProps {
  taskId: string
  taskNumber: string
  statusCode: string
  deviceId: string
  resultRecordId?: string | null
  currentUserId?: string
  userRoles?: string[]
}

export function TaskActionBar({
  taskId,
  taskNumber,
  statusCode,
  deviceId,
  resultRecordId,
  currentUserId,
  userRoles,
}: TaskActionBarProps) {
  const canPerformSign =
    !userRoles || userRoles.some((r) => ["BIOMED_TECH", "BIOMED_ENG", "BIOMED_MGR"].includes(r))
  const canReviewOrRelease =
    !userRoles || userRoles.some((r) => ["BIOMED_ENG", "BIOMED_MGR"].includes(r))
  const t = useTranslations("maintenance.actionBar")
  const tFinal = useTranslations("maintenance.finalResult")
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  // Dialog States
  const [waitingDialogOpen, setWaitingDialogOpen] = useState(false)
  const [completeDialogOpen, setCompleteDialogOpen] = useState(false)
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false)
  const [releaseDialogOpen, setReleaseDialogOpen] = useState(false)
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false)
  const [signDialogOpen, setSignDialogOpen] = useState(false)

  // Form States - Mark Waiting
  const [waitingDependencyType, setWaitingDependencyType] = useState<
    "parts" | "requester" | "vendor" | "department_access"
  >("parts")
  const [waitingReason, setWaitingReason] = useState("")

  // Form States - Complete Work
  const [diagnosis, setDiagnosis] = useState("")
  const [rootCause, setRootCause] = useState("")
  const [workPerformed, setWorkPerformed] = useState("")
  const [findings, setFindings] = useState("")
  const [recommendations, setRecommendations] = useState("")
  const [finalResultCode, setFinalResultCode] = useState<string>("passed")
  const [finalDeviceStatusCode, setFinalDeviceStatusCode] = useState<string>("awaiting_release")

  // Form States - Review Work
  const [reviewDecision, setReviewDecision] = useState<"approve" | "reject">("approve")
  const [reviewNotes, setReviewNotes] = useState("")
  const [rejectionReason, setRejectionReason] = useState("")
  const [reviewPassword, setReviewPassword] = useState("")

  // Form States - Release Device
  const [releaseStatus, setReleaseStatus] = useState<"operational" | "operational_with_limitations">(
    "operational"
  )
  const [releaseNotes, setReleaseNotes] = useState("")
  const [releasePassword, setReleasePassword] = useState("")

  // Form States - Sign & Submit
  const [signPassword, setSignPassword] = useState("")
  const [signComments, setSignComments] = useState("")

  // Form States - Cancel Task
  const [cancellationReason, setCancellationReason] = useState("")

  // Handlers
  const handleStartWork = () => {
    setError(null)
    startTransition(async () => {
      const res = await startMaintenanceTask(taskId)
      if (res?.success) {
        router.refresh()
      } else {
        setError(res?.error || t("errors.startFailed"))
      }
    })
  }

  const handleMarkWaiting = (e: React.FormEvent) => {
    e.preventDefault()
    if (!waitingReason.trim() || waitingReason.trim().length < 5) {
      setError(t("errors.waitingMin"))
      return
    }

    setError(null)
    startTransition(async () => {
      const res = await markTaskWaiting(taskId, {
        waitingDependencyType,
        waitingReason: waitingReason.trim(),
      })
      if (res?.success) {
        setWaitingDialogOpen(false)
        setWaitingReason("")
        router.refresh()
      } else {
        setError(res?.error || t("errors.waitingFailed"))
      }
    })
  }

  const handleCompleteWork = (e: React.FormEvent) => {
    e.preventDefault()
    if (!workPerformed.trim() || workPerformed.trim().length < 10) {
      setError(t("errors.workPerformedMin"))
      return
    }

    setError(null)
    startTransition(async () => {
      const res = await completeTaskWork(taskId, {
        diagnosis: diagnosis.trim() || undefined,
        rootCause: rootCause.trim() || undefined,
        workPerformed: workPerformed.trim(),
        findings: findings.trim() || undefined,
        recommendations: recommendations.trim() || undefined,
        finalResultCode: finalResultCode as any,
        finalDeviceStatusCode: finalDeviceStatusCode as any,
      })
      if (res?.success) {
        setCompleteDialogOpen(false)
        router.refresh()
      } else {
        setError(res?.error || t("errors.completeFailed"))
      }
    })
  }

  const handleSignAndSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!signPassword) {
      setError(t("errors.signPasswordRequired"))
      return
    }

    setError(null)
    startTransition(async () => {
      const res = await signMaintenanceRecord(
        taskId,
        {
          diagnosis: diagnosis.trim() || undefined,
          rootCause: rootCause.trim() || undefined,
          workPerformed: workPerformed.trim() || t("defaultWorkPerformed"),
          findings: findings.trim() || undefined,
          recommendations: recommendations.trim() || undefined,
          finalResultCode: finalResultCode || "passed",
          finalDeviceStatusCode: finalDeviceStatusCode || "awaiting_release",
        },
        {
          signaturePurpose: "perform",
          authMethod: "password_reauth",
          password: signPassword,
          comments: signComments.trim() || undefined,
        }
      )

      if (res?.success) {
        setSignDialogOpen(false)
        setSignPassword("")
        setSignComments("")
        router.refresh()
      } else {
        setError(res?.error || t("errors.signFailed"))
      }
    })
  }

  const handleReviewWork = (e: React.FormEvent) => {
    e.preventDefault()
    if (!reviewPassword) {
      setError(t("errors.reviewPasswordRequired"))
      return
    }
    if (reviewDecision === "reject" && (!rejectionReason.trim() || rejectionReason.trim().length < 5)) {
      setError(t("errors.rejectionReasonMin"))
      return
    }

    setError(null)
    startTransition(async () => {
      const res = await reviewMaintenanceRecord(taskId, {
        decision: reviewDecision,
        reviewNotes: reviewNotes.trim() || undefined,
        rejectionReason: rejectionReason.trim() || undefined,
        password: reviewPassword,
      })
      if (res?.success) {
        setReviewDialogOpen(false)
        setReviewPassword("")
        setReviewNotes("")
        setRejectionReason("")
        router.refresh()
      } else {
        setError(res?.error || t("errors.reviewFailed"))
      }
    })
  }

  const handleReleaseDevice = (e: React.FormEvent) => {
    e.preventDefault()
    if (!releasePassword) {
      setError(t("errors.releasePasswordRequired"))
      return
    }

    setError(null)
    startTransition(async () => {
      const res = await releaseDeviceMaintenance(taskId, {
        finalDeviceStatusCode: releaseStatus,
        releaseNotes: releaseNotes.trim() || undefined,
        password: releasePassword,
      })
      if (res?.success) {
        setReleaseDialogOpen(false)
        setReleasePassword("")
        setReleaseNotes("")
        router.refresh()
      } else {
        setError(res?.error || t("errors.releaseFailed"))
      }
    })
  }

  const handleCancelTask = (e: React.FormEvent) => {
    e.preventDefault()
    if (!cancellationReason.trim() || cancellationReason.trim().length < 10) {
      setError(t("errors.cancelReasonMin"))
      return
    }

    setError(null)
    startTransition(async () => {
      const res = await cancelMaintenanceTask(taskId, {
        cancellationReason: cancellationReason.trim(),
      })
      if (res?.success) {
        setCancelDialogOpen(false)
        setCancellationReason("")
        router.refresh()
      } else {
        setError(res?.error || t("errors.cancelFailed"))
      }
    })
  }

  return (
    <div className="flex flex-col gap-2">
      {error && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setError(null)}
            className="ms-auto h-6 text-xs text-destructive hover:bg-transparent"
          >
            {t("dismiss")}
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {/* State: ASSIGNED -> Start Work */}
        {statusCode === "assigned" && (
          <Button
            type="button"
            size="sm"
            onClick={handleStartWork}
            disabled={isPending}
            className="bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5 shadow-sm"
          >
            {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {t("startWork")}
          </Button>
        )}

        {/* State: IN_PROGRESS -> Mark Waiting & Complete Work */}
        {statusCode === "in_progress" && (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setError(null)
                setWaitingDialogOpen(true)
              }}
              disabled={isPending}
              className="gap-1.5 border-amber-300 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40"
            >
              <Pause className="h-4 w-4" />
              {t("markWaiting")}
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => {
                setError(null)
                setCompleteDialogOpen(true)
              }}
              disabled={isPending}
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 shadow-sm"
            >
              <CheckCheck className="h-4 w-4" />
              {t("completeWork")}
            </Button>
          </>
        )}

        {/* State: WAITING_DEPENDENCY -> Resume Work */}
        {statusCode === "waiting_dependency" && (
          <Button
            type="button"
            size="sm"
            onClick={handleStartWork}
            disabled={isPending}
            className="bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5 shadow-sm"
          >
            {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
            {t("resumeWork")}
          </Button>
        )}

        {/* State: RETURNED_FOR_REWORK -> Resume Work */}
        {statusCode === "returned_for_rework" && (
          <>
            <Button
              type="button"
              size="sm"
              onClick={handleStartWork}
              disabled={isPending}
              className="bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5 shadow-sm"
            >
              {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
              {t("resumeWork")}
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => {
                setError(null)
                setCompleteDialogOpen(true)
              }}
              disabled={isPending}
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 shadow-sm"
            >
              <CheckCheck className="h-4 w-4" />
              {t("reCompleteWork")}
            </Button>
          </>
        )}

        {/* State: WORK_COMPLETE -> Sign & Submit Action */}
        {statusCode === "work_complete" && canPerformSign && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setError(null)
              setSignDialogOpen(true)
            }}
            disabled={isPending}
            className="bg-cyan-700 hover:bg-cyan-800 text-white gap-1.5 shadow-sm"
          >
            <FileSignature className="h-4 w-4" />
            {t("signAndSubmit")}
          </Button>
        )}

        {/* State: AWAITING_REVIEW -> Review Work */}
        {statusCode === "awaiting_review" && canReviewOrRelease && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setError(null)
              setReviewDialogOpen(true)
            }}
            disabled={isPending}
            className="bg-purple-600 hover:bg-purple-700 text-white gap-1.5 shadow-sm"
          >
            <Eye className="h-4 w-4" />
            {t("reviewWork")}
          </Button>
        )}

        {/* State: AWAITING_RELEASE -> Release Device */}
        {statusCode === "awaiting_release" && canReviewOrRelease && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setError(null)
              setReleaseDialogOpen(true)
            }}
            disabled={isPending}
            className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 shadow-sm"
          >
            <Sparkles className="h-4 w-4" />
            {t("releaseDevice")}
          </Button>
        )}

        {/* Optional Cancel Action for Active Stages */}
        {["draft", "assigned", "in_progress", "waiting_dependency"].includes(statusCode) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setError(null)
              setCancelDialogOpen(true)
            }}
            disabled={isPending}
            className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 text-xs"
          >
            <Ban className="h-3.5 w-3.5 me-1" />
            {t("cancelTask")}
          </Button>
        )}
      </div>

      {/* ── 1. Dialog: Mark Waiting ───────────────────────────────────────── */}
      <Dialog open={waitingDialogOpen} onOpenChange={setWaitingDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("waitingDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("waitingDialog.description")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleMarkWaiting} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="dependency-type">{t("waitingDialog.categoryLabel")}</Label>
              <Select
                value={waitingDependencyType}
                onValueChange={(val: any) => setWaitingDependencyType(val)}
              >
                <SelectTrigger id="dependency-type">
                  <SelectValue placeholder={t("waitingDialog.categoryPlaceholder")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="parts">{t("waitingDialog.types.parts")}</SelectItem>
                  <SelectItem value="vendor">{t("waitingDialog.types.vendor")}</SelectItem>
                  <SelectItem value="requester">{t("waitingDialog.types.requester")}</SelectItem>
                  <SelectItem value="department_access">{t("waitingDialog.types.department_access")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="waiting-reason">{t("waitingDialog.reasonLabel")}</Label>
              <Textarea
                id="waiting-reason"
                placeholder={t("waitingDialog.reasonPlaceholder")}
                value={waitingReason}
                onChange={(e) => setWaitingReason(e.target.value)}
                rows={3}
                required
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setWaitingDialogOpen(false)}
                disabled={isPending}
              >
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={isPending} className="bg-amber-600 hover:bg-amber-700 text-white">
                {isPending ? <Loader2 className="h-4 w-4 animate-spin me-1.5" /> : null}
                {t("waitingDialog.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── 2. Dialog: Complete Work ───────────────────────────────────────── */}
      <Dialog open={completeDialogOpen} onOpenChange={setCompleteDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("completeDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("completeDialog.description")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCompleteWork} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="work-performed">
                {t("completeDialog.workPerformedLabel")} <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id="work-performed"
                placeholder={t("completeDialog.workPerformedPlaceholder")}
                value={workPerformed}
                onChange={(e) => setWorkPerformed(e.target.value)}
                rows={3}
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="diagnosis">{t("completeDialog.diagnosisLabel")}</Label>
                <Input
                  id="diagnosis"
                  placeholder={t("completeDialog.diagnosisPlaceholder")}
                  value={diagnosis}
                  onChange={(e) => setDiagnosis(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="root-cause">{t("completeDialog.rootCauseLabel")}</Label>
                <Input
                  id="root-cause"
                  placeholder={t("completeDialog.rootCausePlaceholder")}
                  value={rootCause}
                  onChange={(e) => setRootCause(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="final-result-code">{t("completeDialog.finalResultLabel")}</Label>
                <Select value={finalResultCode} onValueChange={setFinalResultCode}>
                  <SelectTrigger id="final-result-code">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="passed">{tFinal("passed")}</SelectItem>
                    <SelectItem value="passed_with_limitations">{tFinal("passed_with_limitations")}</SelectItem>
                    <SelectItem value="failed">{tFinal("failed")}</SelectItem>
                    <SelectItem value="no_fault_found">{tFinal("no_fault_found")}</SelectItem>
                    <SelectItem value="decommission_recommended">{tFinal("decommission_recommended")}</SelectItem>
                    <SelectItem value="requires_external_service">{tFinal("requires_external_service")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="device-status-code">{t("completeDialog.deviceStatusLabel")}</Label>
                <Select value={finalDeviceStatusCode} onValueChange={setFinalDeviceStatusCode}>
                  <SelectTrigger id="device-status-code">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="awaiting_release">{t("completeDialog.deviceStatuses.awaiting_release")}</SelectItem>
                    <SelectItem value="operational">{t("completeDialog.deviceStatuses.operational")}</SelectItem>
                    <SelectItem value="operational_with_limitations">{t("completeDialog.deviceStatuses.operational_with_limitations")}</SelectItem>
                    <SelectItem value="under_repair">{t("completeDialog.deviceStatuses.under_repair")}</SelectItem>
                    <SelectItem value="out_of_service">{t("completeDialog.deviceStatuses.out_of_service")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="findings">{t("completeDialog.findingsLabel")}</Label>
              <Input
                id="findings"
                placeholder={t("completeDialog.findingsPlaceholder")}
                value={findings}
                onChange={(e) => setFindings(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="recommendations">{t("completeDialog.recommendationsLabel")}</Label>
              <Input
                id="recommendations"
                placeholder={t("completeDialog.recommendationsPlaceholder")}
                value={recommendations}
                onChange={(e) => setRecommendations(e.target.value)}
              />
            </div>

            <DialogFooter className="pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCompleteDialogOpen(false)}
                disabled={isPending}
              >
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={isPending} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                {isPending ? <Loader2 className="h-4 w-4 animate-spin me-1.5" /> : null}
                {t("completeDialog.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── 3. Dialog: Quick Sign & Submit ─────────────────────────────────── */}
      <Dialog open={signDialogOpen} onOpenChange={setSignDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary shrink-0" />
              <span>{t("signDialog.title")}</span>
            </DialogTitle>
            <DialogDescription>
              {t("signDialog.description")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSignAndSubmit} className="space-y-4 pt-2">
            <blockquote className="rounded-md border-s-2 border-primary/50 bg-muted/40 p-3 text-xs italic text-foreground/90">
              {t("signDialog.attestation")}
            </blockquote>

            <div className="space-y-1.5">
              <Label htmlFor="sign-comments">{t("signDialog.commentsLabel")}</Label>
              <Textarea
                id="sign-comments"
                placeholder={t("signDialog.commentsPlaceholder")}
                value={signComments}
                onChange={(e) => setSignComments(e.target.value)}
                rows={2}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sign-password">
                {t("signDialog.passwordLabel")} <span className="text-destructive">*</span>
              </Label>
              <Input
                id="sign-password"
                type="password"
                placeholder={t("signDialog.passwordPlaceholder")}
                value={signPassword}
                onChange={(e) => setSignPassword(e.target.value)}
                required
                autoFocus
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSignDialogOpen(false)}
                disabled={isPending}
              >
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={isPending} className="bg-cyan-700 hover:bg-cyan-800 text-white">
                {isPending ? <Loader2 className="h-4 w-4 animate-spin me-1.5" /> : <FileSignature className="h-4 w-4 me-1.5" />}
                {t("signDialog.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── 4. Dialog: Technical Review ────────────────────────────────────── */}
      <Dialog open={reviewDialogOpen} onOpenChange={setReviewDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Eye className="h-5 w-5 text-purple-600 shrink-0" />
              <span>{t("reviewDialog.title")}</span>
            </DialogTitle>
            <DialogDescription>
              {t("reviewDialog.description")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleReviewWork} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="review-decision">{t("reviewDialog.decisionLabel")}</Label>
              <Select
                value={reviewDecision}
                onValueChange={(val: any) => setReviewDecision(val)}
              >
                <SelectTrigger id="review-decision">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="approve">{t("reviewDialog.approveOption")}</SelectItem>
                  <SelectItem value="reject">{t("reviewDialog.rejectOption")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {reviewDecision === "approve" ? (
              <>
                <blockquote className="rounded-md border-s-2 border-purple-500 bg-purple-50/40 dark:bg-purple-950/20 p-3 text-xs italic text-foreground/90">
                  {t("reviewDialog.attestation")}
                </blockquote>
                <div className="space-y-1.5">
                  <Label htmlFor="review-notes">{t("reviewDialog.notesLabel")}</Label>
                  <Textarea
                    id="review-notes"
                    placeholder={t("reviewDialog.notesPlaceholder")}
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    rows={2}
                  />
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="rejection-reason">
                  {t("reviewDialog.rejectionLabel")} <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  id="rejection-reason"
                  placeholder={t("reviewDialog.rejectionPlaceholder")}
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  rows={3}
                  required
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="review-password">
                {t("reviewDialog.passwordLabel")} <span className="text-destructive">*</span>
              </Label>
              <Input
                id="review-password"
                type="password"
                placeholder={t("reviewDialog.passwordPlaceholder")}
                value={reviewPassword}
                onChange={(e) => setReviewPassword(e.target.value)}
                required
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setReviewDialogOpen(false)}
                disabled={isPending}
              >
                {t("cancel")}
              </Button>
              <Button
                type="submit"
                disabled={isPending}
                className={
                  reviewDecision === "approve"
                    ? "bg-purple-600 hover:bg-purple-700 text-white"
                    : "bg-rose-600 hover:bg-rose-700 text-white"
                }
              >
                {isPending ? <Loader2 className="h-4 w-4 animate-spin me-1.5" /> : null}
                {reviewDecision === "approve" ? t("reviewDialog.submitApprove") : t("reviewDialog.submitReject")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── 5. Dialog: Release Device ──────────────────────────────────────── */}
      <Dialog open={releaseDialogOpen} onOpenChange={setReleaseDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-emerald-600 shrink-0" />
              <span>{t("releaseDialog.title")}</span>
            </DialogTitle>
            <DialogDescription>
              {t("releaseDialog.description")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleReleaseDevice} className="space-y-4 pt-2">
            <blockquote className="rounded-md border-s-2 border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20 p-3 text-xs italic text-foreground/90">
              {t("releaseDialog.attestation")}
            </blockquote>

            <div className="space-y-1.5">
              <Label htmlFor="release-status">{t("releaseDialog.statusLabel")}</Label>
              <Select
                value={releaseStatus}
                onValueChange={(val: any) => setReleaseStatus(val)}
              >
                <SelectTrigger id="release-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="operational">{t("releaseDialog.operationalOption")}</SelectItem>
                  <SelectItem value="operational_with_limitations">{t("releaseDialog.limitedOption")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="release-notes">{t("releaseDialog.notesLabel")}</Label>
              <Textarea
                id="release-notes"
                placeholder={t("releaseDialog.notesPlaceholder")}
                value={releaseNotes}
                onChange={(e) => setReleaseNotes(e.target.value)}
                rows={2}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="release-password">
                {t("releaseDialog.passwordLabel")} <span className="text-destructive">*</span>
              </Label>
              <Input
                id="release-password"
                type="password"
                placeholder={t("releaseDialog.passwordPlaceholder")}
                value={releasePassword}
                onChange={(e) => setReleasePassword(e.target.value)}
                required
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setReleaseDialogOpen(false)}
                disabled={isPending}
              >
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={isPending} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                {isPending ? <Loader2 className="h-4 w-4 animate-spin me-1.5" /> : null}
                {t("releaseDialog.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── 6. Dialog: Cancel Task ─────────────────────────────────────────── */}
      <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Ban className="h-5 w-5 shrink-0" />
              <span>{t("cancelDialog.title")}</span>
            </DialogTitle>
            <DialogDescription>
              {t("cancelDialog.description")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCancelTask} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="cancel-reason">
                {t("cancelDialog.reasonLabel")} <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id="cancel-reason"
                placeholder={t("cancelDialog.reasonPlaceholder")}
                value={cancellationReason}
                onChange={(e) => setCancellationReason(e.target.value)}
                rows={3}
                required
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCancelDialogOpen(false)}
                disabled={isPending}
              >
                {t("cancelDialog.keep")}
              </Button>
              <Button type="submit" disabled={isPending} variant="destructive">
                {isPending ? <Loader2 className="h-4 w-4 animate-spin me-1.5" /> : null}
                {t("cancelDialog.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default TaskActionBar

