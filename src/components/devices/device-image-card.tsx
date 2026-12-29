"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Camera,
  Upload,
  Trash2,
  Maximize2,
  Loader2,
  MoreVertical,
  ChevronDown,
  Layers,
} from "lucide-react";
import { DevicePhotoCropDialog } from "./device-photo-crop-dialog";
import { MAX_DEVICE_PHOTO_BYTES, MAX_RAW_CROP_INPUT_BYTES } from "@/lib/storage/photo-crop";

export interface ResolvedDevicePhoto {
  source: "unit" | "model";
  url: string;
  attachmentId?: string;
  fileName?: string;
}

interface DeviceImageCardProps {
  deviceId: string;
  deviceName: string;
  assetNumber: string;
  serialNumber?: string | null;
  statusCode: string;
  deviceModelId?: string | null;
  modelName?: string | null;
  photo: ResolvedDevicePhoto | null;
  canEdit: boolean;
}

export function DeviceImageCard({
  deviceId,
  deviceName,
  assetNumber,
  serialNumber,
  deviceModelId,
  modelName,
  photo,
  canEdit,
}: DeviceImageCardProps) {
  const router = useRouter();
  const cardRef = React.useRef<HTMLDivElement>(null);
  const imgWrapRef = React.useRef<HTMLDivElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const uploadAsModelRef = React.useRef(false);

  const [zoomOpen, setZoomOpen] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  const [imgError, setImgError] = React.useState(false);
  const [pendingCrop, setPendingCrop] = React.useState<{ file: File; asModel: boolean } | null>(null);

  React.useEffect(() => {
    setImgError(false);
  }, [photo?.url]);

  // Smooth GPU-composited scroll parallax on mobile (respects `prefers-reduced-motion`).
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;

    const update = () => {
      rafId = 0;
      const el = cardRef.current;
      const imgEl = imgWrapRef.current;
      if (!el || !imgEl) return;
      const isMobile = window.innerWidth < 1024;

      if (reducedMotion || !isMobile) {
        imgEl.style.transform = "";
        imgEl.style.opacity = "";
        return;
      }

      const rect = el.getBoundingClientRect();
      const travel = Math.max(rect.height, 1);
      const raw = (72 - rect.top) / travel;
      const progress = Math.min(1, Math.max(0, raw));

      // Subtle 18px parallax + gentle scale + soft fade
      const translateY = (progress * 18).toFixed(2);
      const scale = (1 + progress * 0.04).toFixed(3);
      const opacity = (1 - progress * 0.16).toFixed(3);
      imgEl.style.transform = `translate3d(0, ${translateY}px, 0) scale(${scale})`;
      imgEl.style.opacity = opacity;
    };

    const onScrollOrResize = () => {
      if (!rafId) rafId = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, []);

  const hasVisiblePhoto = Boolean(photo?.url && !imgError);
  const busy = uploading || removing;

  const triggerUpload = (asModel: boolean) => {
    uploadAsModelRef.current = asModel;
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (file.size > MAX_RAW_CROP_INPUT_BYTES) {
      toast.error("Please choose an image smaller than 25 MB.");
      return;
    }

    setPendingCrop({
      file,
      asModel: Boolean(uploadAsModelRef.current && deviceModelId),
    });
    uploadAsModelRef.current = false;
  };

  const uploadPhotoFile = async (fileToUpload: File, asModel: boolean) => {
    if (fileToUpload.size > MAX_DEVICE_PHOTO_BYTES) {
      toast.error("Please choose an image smaller than 5 MB.");
      return;
    }

    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", fileToUpload);
      if (asModel && deviceModelId) {
        fd.append("saveAsModelPhoto", "true");
      }

      const res = await fetch(`/api/devices/${deviceId}/photo`, {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to upload photo.");
        return;
      }

      toast.success(
        json.source === "model"
          ? `Saved as shared ${modelName || "Model"} photo.`
          : "Device photo uploaded.",
      );
      setPendingCrop(null);
      router.refresh();
    } catch {
      toast.error("Network error while uploading photo.");
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = async () => {
    if (!photo) return;
    const isModel = photo.source === "model";
    const msg = isModel
      ? `Remove the shared reference photo for "${modelName || "this model"}"? All units using it will revert to the empty placeholder.`
      : "Remove this device's photo?";
    if (!confirm(msg)) return;

    setRemoving(true);
    try {
      const endpoint =
        isModel && deviceModelId
          ? `/api/device-models/${deviceModelId}/photo`
          : `/api/devices/${deviceId}/photo/${photo.attachmentId}`;
      const res = await fetch(endpoint, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to remove photo.");
        return;
      }
      toast.success(isModel ? "Shared model photo removed." : "Device photo removed.");
      router.refresh();
    } catch {
      toast.error("Network error while removing photo.");
    } finally {
      setRemoving(false);
    }
  };

  return (
    <>
      {canEdit && (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          className="hidden"
        />
      )}

      {/* Minimal Edge-to-Edge Device Image Card (no footer bar) */}
      <Card ref={cardRef} className="overflow-hidden">
        <div className="relative w-full aspect-[16/10] lg:aspect-[4/3] bg-muted/40 overflow-hidden">
          {hasVisiblePhoto ? (
            <div
              ref={imgWrapRef}
              onClick={() => setZoomOpen(true)}
              className="w-full h-full cursor-zoom-in will-change-transform group"
              title={photo?.fileName || "Tap to view full size"}
            >
              <img
                src={photo!.url}
                alt={deviceName}
                onError={() => setImgError(true)}
                className="w-full h-full object-cover select-none transition-transform duration-300 lg:group-hover:scale-[1.02]"
                loading="eager"
              />
              <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/30 to-transparent" />
            </div>
          ) : (
            <div
              ref={imgWrapRef}
              className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center will-change-transform"
            >
              <div className="w-12 h-12 rounded-2xl border border-dashed border-border bg-background/80 flex items-center justify-center">
                <Camera className="w-5 h-5 text-muted-foreground" />
              </div>
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-foreground">No photo yet</p>
                <p className="text-[11px] text-muted-foreground max-w-[210px]">
                  {canEdit ? "JPG, PNG, or WebP" : "No reference photo attached"}
                </p>
              </div>
              {canEdit &&
                (deviceModelId ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" size="sm" disabled={busy} className="h-8 gap-1 text-xs mt-0.5">
                        {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                        <span>Add Photo</span>
                        <ChevronDown className="w-3 h-3 opacity-75" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="center" className="w-56">
                      <DropdownMenuItem onClick={() => triggerUpload(false)} className="gap-2 text-xs">
                        <Camera className="w-3.5 h-3.5" />
                        <div>
                          <p className="font-medium">This Unit Only</p>
                          <p className="text-[11px] text-muted-foreground">{assetNumber}</p>
                        </div>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => triggerUpload(true)} className="gap-2 text-xs">
                        <Layers className="w-3.5 h-3.5" />
                        <div>
                          <p className="font-medium">All {modelName || "Model"} Units</p>
                          <p className="text-[11px] text-muted-foreground">Shared catalog reference</p>
                        </div>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => triggerUpload(false)}
                    className="h-8 gap-1.5 text-xs mt-0.5"
                  >
                    {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    <span>Add Photo</span>
                  </Button>
                ))}
            </div>
          )}

          {/* Top-left subtle source badge */}
          {hasVisiblePhoto && (
            <Badge
              variant="outline"
              className="absolute top-2.5 start-2.5 text-[10px] font-medium bg-black/55 text-white border-white/15 backdrop-blur-sm"
            >
              {photo!.source === "model" ? "Model Reference" : "Unit Photo"}
            </Badge>
          )}

          {/* Top-right compact overlay controls: [Maximize] [⋮ Menu] */}
          {hasVisiblePhoto && (
            <div className="absolute top-2.5 end-2.5 flex items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setZoomOpen(true)}
                title="View full uncropped image"
                aria-label="View full image"
                className="h-8 w-8 rounded-full bg-black/55 text-white border border-white/15 hover:bg-black/75 hover:text-white backdrop-blur-sm"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </Button>

              {canEdit && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={busy}
                      title="Photo options"
                      aria-label="Photo options"
                      className="h-8 w-8 rounded-full bg-black/55 text-white border border-white/15 hover:bg-black/75 hover:text-white backdrop-blur-sm"
                    >
                      {busy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <MoreVertical className="w-4 h-4" />
                      )}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem onClick={() => triggerUpload(false)} className="gap-2 text-xs">
                      <Camera className="w-3.5 h-3.5" />
                      <div>
                        <p className="font-medium">Replace — This Unit Only</p>
                        <p className="text-[11px] text-muted-foreground">{assetNumber}</p>
                      </div>
                    </DropdownMenuItem>
                    {deviceModelId && (
                      <DropdownMenuItem onClick={() => triggerUpload(true)} className="gap-2 text-xs">
                        <Layers className="w-3.5 h-3.5" />
                        <div>
                          <p className="font-medium">Replace — All {modelName || "Model"} Units</p>
                          <p className="text-[11px] text-muted-foreground">Shared catalog reference</p>
                        </div>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={handleRemove}
                      className="gap-2 text-xs text-destructive focus:text-destructive"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove Photo</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* Crop / Frame Dialog */}
      <DevicePhotoCropDialog
        open={Boolean(pendingCrop)}
        file={pendingCrop?.file || null}
        targetKind={pendingCrop?.asModel ? "model" : "unit"}
        targetLabel={
          pendingCrop?.asModel
            ? `All ${modelName || "Model"} Units`
            : `This Unit (${assetNumber})`
        }
        onCancel={() => setPendingCrop(null)}
        onConfirm={(croppedFile) =>
          uploadPhotoFile(croppedFile, Boolean(pendingCrop?.asModel))
        }
        onUseOriginal={(origFile) =>
          uploadPhotoFile(origFile, Boolean(pendingCrop?.asModel))
        }
      />

      {/* Lightbox Zoom Dialog — shows full uncropped image */}
      <Dialog open={zoomOpen} onOpenChange={setZoomOpen}>
        <DialogContent className="sm:max-w-2xl p-4">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-sm font-semibold">
              {deviceName} — <span className="font-mono text-primary">{assetNumber}</span>
              {serialNumber ? <span className="text-muted-foreground font-mono font-normal"> · S/N {serialNumber}</span> : null}
            </DialogTitle>
          </DialogHeader>
          {hasVisiblePhoto && (
            <div className="rounded-xl border bg-muted/30 p-3 flex items-center justify-center max-h-[75vh] overflow-hidden">
              <img
                src={photo!.url}
                alt={deviceName}
                className="max-h-[68vh] w-auto object-contain rounded-lg"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
