"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Loader2 } from "lucide-react";
import { createDeviceModel } from "@/lib/actions/device-models";

interface QuickAddModelDialogProps {
  manufacturers: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  defaultManufacturerId?: string;
  defaultCategoryId?: string;
  onSuccess?: (newModel: any) => void;
  triggerLabel?: string;
}

export function QuickAddModelDialog({
  manufacturers,
  categories,
  defaultManufacturerId = "",
  defaultCategoryId = "",
  onSuccess,
  triggerLabel = "New Model",
}: QuickAddModelDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [manufacturerId, setManufacturerId] = useState(defaultManufacturerId);
  const [deviceCategoryId, setDeviceCategoryId] = useState(defaultCategoryId);
  const [modelName, setModelName] = useState("");
  const [modelNumber, setModelNumber] = useState("");
  const [criticality, setCriticality] = useState("");
  const [riskClass, setRiskClass] = useState("");
  const [pmIntervalDays, setPmIntervalDays] = useState("");

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setManufacturerId(defaultManufacturerId || manufacturers[0]?.id || "");
      setDeviceCategoryId(defaultCategoryId || "");
      setError("");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!manufacturerId) {
      setError("Please select a manufacturer.");
      return;
    }
    if (!modelName.trim()) {
      setError("Model name is required.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const res = await createDeviceModel({
        manufacturerId,
        deviceCategoryId: deviceCategoryId || null,
        modelName: modelName.trim(),
        modelNumber: modelNumber.trim() || null,
        defaultCriticalityLevel: criticality || null,
        defaultRiskClassification: riskClass || null,
        defaultPmIntervalDays: pmIntervalDays ? Number(pmIntervalDays) : null,
      });

      if (res.success && (res as any).data) {
        onSuccess?.((res as any).data);
        router.refresh();
        setOpen(false);
        setModelName("");
        setModelNumber("");
        setCriticality("");
        setRiskClass("");
        setPmIntervalDays("");
      } else {
        setError((res as any).error || "Failed to save model.");
      }
    } catch (err: any) {
      setError(err?.message || "Unexpected error occurred.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-8 gap-1 text-xs shrink-0">
          <Plus className="w-3.5 h-3.5" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[460px]">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add Device Model</DialogTitle>
          </DialogHeader>

          {error && (
            <div className="bg-destructive/10 text-destructive text-xs p-2.5 rounded-md border border-destructive/20">
              {error}
            </div>
          )}

          <div className="grid gap-3">
            <div>
              <Label htmlFor="dm-mfr" className="text-xs">Manufacturer *</Label>
              <select
                id="dm-mfr"
                value={manufacturerId}
                onChange={(e) => setManufacturerId(e.target.value)}
                required
                className="w-full mt-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">Select manufacturer...</option>
                {manufacturers.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="dm-name" className="text-xs">Model Name *</Label>
                <Input
                  id="dm-name"
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  placeholder="e.g. IntelliVue MX750"
                  className="mt-1"
                  required
                />
              </div>
              <div>
                <Label htmlFor="dm-number" className="text-xs">Model # (Optional)</Label>
                <Input
                  id="dm-number"
                  value={modelNumber}
                  onChange={(e) => setModelNumber(e.target.value)}
                  placeholder="e.g. 866064"
                  className="mt-1 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="dm-cat" className="text-xs">Default Category (Optional)</Label>
              <select
                id="dm-cat"
                value={deviceCategoryId}
                onChange={(e) => setDeviceCategoryId(e.target.value)}
                className="w-full mt-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">None</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <Label htmlFor="dm-crit" className="text-xs">Criticality</Label>
                <select
                  id="dm-crit"
                  value={criticality}
                  onChange={(e) => setCriticality(e.target.value)}
                  className="w-full mt-1 rounded-md border border-input bg-background px-2 py-2 text-xs"
                >
                  <option value="">Auto</option>
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
              <div>
                <Label htmlFor="dm-risk" className="text-xs">Risk Class</Label>
                <select
                  id="dm-risk"
                  value={riskClass}
                  onChange={(e) => setRiskClass(e.target.value)}
                  className="w-full mt-1 rounded-md border border-input bg-background px-2 py-2 text-xs"
                >
                  <option value="">Auto</option>
                  <option value="class_i">Class I</option>
                  <option value="class_iia">Class IIa</option>
                  <option value="class_iib">Class IIb</option>
                  <option value="class_iii">Class III</option>
                </select>
              </div>
              <div>
                <Label htmlFor="dm-pm" className="text-xs">PM (days)</Label>
                <Input
                  id="dm-pm"
                  type="number"
                  min={1}
                  max={3650}
                  value={pmIntervalDays}
                  onChange={(e) => setPmIntervalDays(e.target.value)}
                  placeholder="180"
                  className="mt-1 text-xs"
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={loading}>
              {loading && <Loader2 className="w-3.5 h-3.5 me-1.5 animate-spin" />}
              Save Model
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
