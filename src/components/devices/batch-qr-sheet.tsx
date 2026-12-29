"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { QrCodeDisplay } from "./qr-code-display";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Printer, CalendarClock, CheckCircle2, Loader2, ArrowLeft } from "lucide-react";
import { createMaintenancePlansBatch } from "@/lib/actions/maintenance-plans";

interface BatchQrSheetProps {
  devices: any[];
  justCreated?: boolean;
  canCreatePm?: boolean;
}

export function BatchQrSheet({ devices, justCreated = false, canCreatePm = false }: BatchQrSheetProps) {
  const [origin, setOrigin] = useState("");
  const [pmOpen, setPmOpen] = useState(false);
  const [pmLoading, setPmLoading] = useState(false);

  const defaultStart = new Date();
  defaultStart.setMonth(defaultStart.getMonth() + 6);
  const [startDate, setStartDate] = useState(defaultStart.toISOString().split("T")[0]);
  const [interval, setInterval] = useState(6);
  const [unit, setUnit] = useState<"days" | "weeks" | "months" | "years">("months");
  const [staggerDays, setStaggerDays] = useState(7);

  useEffect(() => {
    if (typeof window !== "undefined") setOrigin(window.location.origin);
  }, []);

  const first = devices[0];
  const sameDeptId = first?.departmentId;
  const backHref = sameDeptId ? `/departments/${sameDeptId}` : "/devices";

  const handleBatchPm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!first) return;
    setPmLoading(true);
    try {
      const res = await createMaintenancePlansBatch({
        organizationId: first.organizationId,
        hospitalId: first.hospitalId,
        departmentId: first.departmentId,
        deviceIds: devices.map((d) => d.id),
        planTypeCode: "preventive_maintenance",
        calculationMethod: "fixed_calendar",
        frequencyInterval: Number(interval) || 6,
        frequencyUnit: unit,
        startBaselineDate: new Date(`${startDate}T09:00:00.000Z`).toISOString(),
        leadTimeDays: 30,
        staggerDays: Number(staggerDays) || 0,
      });
      if (res.success && res.data) {
        toast.success(`Created ${res.data.created.length} independent PM plan(s)!`);
        setPmOpen(false);
      } else {
        toast.error(res.error || "Failed to create PM plans");
      }
    } finally {
      setPmLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {justCreated && (
        <Card className="border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 print:hidden">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="text-sm font-semibold">
                  {devices.length} independent device profile{devices.length === 1 ? "" : "s"} registered
                </p>
                <p className="text-xs text-muted-foreground">
                  Print and stick each QR label directly on the device chassis (not the bed wall).
                </p>
              </div>
            </div>
            <Badge variant="outline" className="border-emerald-400/50 text-emerald-700 dark:text-emerald-300 self-start sm:self-auto">
              {devices.length} unique QR codes
            </Badge>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link href={backHref}>
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            {sameDeptId ? "Back to Department" : "Back to Devices"}
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          {canCreatePm && devices.length > 0 && (
            <Button type="button" variant="outline" size="sm" onClick={() => setPmOpen(true)} className="gap-1.5">
              <CalendarClock className="w-4 h-4" />
              Set Up PM Plans ({devices.length})
            </Button>
          )}
          <Button type="button" size="sm" onClick={() => window.print()} className="gap-1.5">
            <Printer className="w-4 h-4" />
            Print All Labels
          </Button>
        </div>
      </div>

      {/* Printable Sticker Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-2 print:gap-3">
        {devices.map((device) => {
          const qrRef = device.qrLabel?.opaqueReference;
          const scanUrl = qrRef ? `${origin || ""}/scan/${qrRef}` : "";
          const modelLabel = device.deviceModel?.modelName || device.modelNameFree || "";
          const locLabel = device.location?.name || device.exactLocationDescription || "";
          return (
            <div
              key={device.id}
              className="border-2 border-slate-900 rounded-lg p-3.5 bg-white text-slate-900 flex flex-col justify-between gap-2 break-inside-avoid"
            >
              <div className="border-b pb-1">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 truncate">
                  {device.hospital?.name || "Biomedical Engineering"}
                </p>
                <p className="text-sm font-bold truncate leading-tight">{device.name}</p>
                {modelLabel && (
                  <p className="text-[10px] text-slate-600 truncate">
                    {device.manufacturer?.name ? `${device.manufacturer.name} · ` : ""}{modelLabel}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 space-y-0.5 text-[10px] font-mono">
                  <p className="text-xs font-bold tracking-tight">{device.assetNumber}</p>
                  {device.serialNumber && (
                    <p className="text-slate-600 truncate">S/N: {device.serialNumber}</p>
                  )}
                  <p className="text-slate-500 font-sans truncate">
                    {[device.department?.name, locLabel].filter(Boolean).join(" · ") || "General"}
                  </p>
                </div>

                {qrRef ? (
                  <div className="p-1 bg-white shrink-0">
                    <QrCodeDisplay value={scanUrl || qrRef} size={72} showDownloadOptions={false} />
                  </div>
                ) : (
                  <div className="w-[72px] h-[72px] bg-slate-100 rounded flex items-center justify-center text-[10px] text-slate-400">
                    No QR
                  </div>
                )}
              </div>

              <div className="border-t pt-1 flex items-center justify-between text-[9px] text-slate-500">
                <span>Scan to inspect or report issue</span>
                <span className="font-mono">{qrRef ? qrRef.slice(0, 8) : device.internalCode}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Batch Staggered PM Plan Dialog */}
      <Dialog open={pmOpen} onOpenChange={setPmOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <form onSubmit={handleBatchPm} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Create PM Plans for {devices.length} Units</DialogTitle>
            </DialogHeader>
            <p className="text-xs text-muted-foreground">
              Creates <strong>{devices.length} independent PM plans</strong>—one per device. Use stagger days so all units aren&apos;t taken out of service on the same day.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="bpm-interval" className="text-xs">Every</Label>
                <Input
                  id="bpm-interval"
                  type="number"
                  min={1}
                  value={interval}
                  onChange={(e) => setInterval(Math.max(1, Number(e.target.value) || 1))}
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="bpm-unit" className="text-xs">Unit</Label>
                <select
                  id="bpm-unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as any)}
                  className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="days">Days</option>
                  <option value="weeks">Weeks</option>
                  <option value="months">Months</option>
                  <option value="years">Years</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="bpm-start" className="text-xs">First Unit Due Date</Label>
                <Input
                  id="bpm-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="mt-1"
                  required
                />
              </div>
              <div>
                <Label htmlFor="bpm-stagger" className="text-xs">Stagger Between Units (days)</Label>
                <Input
                  id="bpm-stagger"
                  type="number"
                  min={0}
                  max={90}
                  value={staggerDays}
                  onChange={(e) => setStaggerDays(Math.max(0, Number(e.target.value) || 0))}
                  className="mt-1"
                />
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" size="sm" onClick={() => setPmOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={pmLoading}>
                {pmLoading && <Loader2 className="w-3.5 h-3.5 me-1.5 animate-spin" />}
                Create {devices.length} PM Plans
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
