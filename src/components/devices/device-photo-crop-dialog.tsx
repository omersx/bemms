"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  RotateCw,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  Loader2,
  Crop,
  Move,
} from "lucide-react";
import {
  MAX_DEVICE_PHOTO_BYTES,
  CROP_OUTPUT_WIDTH,
  CROP_OUTPUT_HEIGHT,
  DEFAULT_CROP_STATE,
  MIN_CROP_ZOOM,
  MAX_CROP_ZOOM,
  clamp,
  computeCoverCrop,
  applyPanDelta,
  rotate90Clockwise,
  type CropState,
} from "@/lib/storage/photo-crop";

interface DevicePhotoCropDialogProps {
  open: boolean;
  file: File | null;
  targetLabel: string;
  targetKind: "unit" | "model";
  onCancel: () => void;
  onConfirm: (croppedFile: File) => Promise<void> | void;
  onUseOriginal: (originalFile: File) => Promise<void> | void;
}

const PREVIEW_LOGICAL_W = 640;
const PREVIEW_LOGICAL_H = 480; // exact 4:3 matching 1200x900 output

function drawCropToCanvas(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
  state: CropState,
) {
  const metrics = computeCoverCrop({
    naturalWidth: img.naturalWidth,
    naturalHeight: img.naturalHeight,
    frameWidth: width,
    frameHeight: height,
    state,
  });

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(width / 2 + metrics.panX, height / 2 + metrics.panY);
  ctx.rotate((state.rotation * Math.PI) / 180);
  ctx.scale(metrics.scale, metrics.scale);
  ctx.drawImage(
    img,
    -img.naturalWidth / 2,
    -img.naturalHeight / 2,
    img.naturalWidth,
    img.naturalHeight,
  );
  ctx.restore();
}

export function DevicePhotoCropDialog({
  open,
  file,
  targetLabel,
  targetKind,
  onCancel,
  onConfirm,
  onUseOriginal,
}: DevicePhotoCropDialogProps) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const dragRef = React.useRef<{ x: number; y: number } | null>(null);

  const [state, setState] = React.useState<CropState>(DEFAULT_CROP_STATE);
  const [imgLoaded, setImgLoaded] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const [submitting, setSubmitting] = React.useState<"crop" | "original" | null>(null);

  // Load selected image file safely and revoke object URL on cleanup
  React.useEffect(() => {
    if (!open || !file) {
      imgRef.current = null;
      setImgLoaded(false);
      setLoadError(null);
      setState(DEFAULT_CROP_STATE);
      return;
    }

    let cancelled = false;
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      setState(DEFAULT_CROP_STATE);
      setLoadError(null);
      setImgLoaded(true);
    };
    img.onerror = () => {
      if (cancelled) return;
      setLoadError("Could not read this image file. Please try a JPG, PNG, or WebP photo.");
      setImgLoaded(false);
    };
    img.src = objectUrl;

    return () => {
      cancelled = true;
      URL.revokeObjectURL(objectUrl);
    };
  }, [open, file]);

  // Repaint WYSIWYG 4:3 preview canvas on every state change
  React.useEffect(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !imgLoaded) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawCropToCanvas(ctx, img, canvas.width, canvas.height, state);
  }, [state, imgLoaded]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!imgLoaded || submitting) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current || !imgRef.current || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const scaleX = canvasRef.current.width / Math.max(1, rect.width);
    const scaleY = canvasRef.current.height / Math.max(1, rect.height);
    const deltaX = (e.clientX - dragRef.current.x) * scaleX;
    const deltaY = (e.clientY - dragRef.current.y) * scaleY;
    dragRef.current = { x: e.clientX, y: e.clientY };

    const img = imgRef.current;
    setState((prev) => ({
      ...prev,
      ...applyPanDelta({
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        frameWidth: PREVIEW_LOGICAL_W,
        frameHeight: PREVIEW_LOGICAL_H,
        state: prev,
        deltaX,
        deltaY,
      }),
    }));
  };

  const endDrag = () => {
    dragRef.current = null;
    setDragging(false);
  };

  // Non-passive wheel zoom listener so scrolling over the canvas zooms cleanly without scrolling the page
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !open || !imgLoaded || submitting) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.1 : -0.1;
      setState((prev) => ({
        ...prev,
        zoom: clamp(Number((prev.zoom + step).toFixed(2)), MIN_CROP_ZOOM, MAX_CROP_ZOOM),
      }));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [open, imgLoaded, submitting]);

  const handleRotate = () => {
    setState((prev) => ({
      ...prev,
      rotation: rotate90Clockwise(prev.rotation),
      panNormX: 0,
      panNormY: 0,
    }));
  };

  const handleCropSave = async () => {
    const img = imgRef.current;
    if (!img || !file) return;
    setSubmitting("crop");
    try {
      const exportCanvas = document.createElement("canvas");
      exportCanvas.width = CROP_OUTPUT_WIDTH;
      exportCanvas.height = CROP_OUTPUT_HEIGHT;
      const ctx = exportCanvas.getContext("2d");
      if (!ctx) throw new Error("Canvas context unavailable");

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      drawCropToCanvas(ctx, img, CROP_OUTPUT_WIDTH, CROP_OUTPUT_HEIGHT, state);

      const blob = await new Promise<Blob>((resolve, reject) => {
        exportCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Failed to export cropped image"))),
          "image/jpeg",
          0.88,
        );
      });

      const baseName = file.name.replace(/\.[^/.]+$/, "") || "device-photo";
      const croppedFile = new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
      await onConfirm(croppedFile);
    } finally {
      setSubmitting(null);
    }
  };

  const handleUseOriginal = async () => {
    if (!file) return;
    setSubmitting("original");
    try {
      await onUseOriginal(file);
    } finally {
      setSubmitting(null);
    }
  };

  const originalTooLarge = Boolean(file && file.size > MAX_DEVICE_PHOTO_BYTES);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !submitting) onCancel(); }}>
      <DialogContent className="sm:max-w-lg p-4 sm:p-5 gap-4">
        <DialogHeader className="space-y-1.5 text-start">
          <div className="flex flex-wrap items-center gap-2 pe-6">
            <DialogTitle className="text-base flex items-center gap-1.5">
              <Crop className="w-4 h-4 text-primary" />
              Adjust Device Photo
            </DialogTitle>
            <Badge variant={targetKind === "model" ? "secondary" : "outline"} className="text-[10px] font-medium">
              {targetLabel}
            </Badge>
          </div>
          <DialogDescription className="text-xs">
            Drag to center the device and zoom to fit the 4:3 card frame. Output is auto-sized to 1200×900 JPEG.
          </DialogDescription>
        </DialogHeader>

        {/* Interactive 4:3 Crop Stage */}
        <div className="space-y-3">
          <div className="relative w-full aspect-[4/3] rounded-xl border overflow-hidden bg-slate-950 select-none">
            {loadError ? (
              <div className="w-full h-full flex items-center justify-center p-4 text-center text-xs text-destructive">
                {loadError}
              </div>
            ) : (
              <>
                <canvas
                  ref={canvasRef}
                  width={PREVIEW_LOGICAL_W}
                  height={PREVIEW_LOGICAL_H}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  className={`w-full h-full block touch-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
                />
                {!imgLoaded && (
                  <div className="absolute inset-0 flex items-center justify-center bg-muted/40">
                    <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
                  </div>
                )}

                {/* Subtle rule-of-thirds crop guide overlay */}
                {imgLoaded && (
                  <div
                    className={`pointer-events-none absolute inset-0 transition-opacity duration-150 ${
                      dragging ? "opacity-80" : "opacity-30"
                    }`}
                  >
                    <div className="absolute inset-y-0 left-1/3 w-px bg-white/70" />
                    <div className="absolute inset-y-0 left-2/3 w-px bg-white/70" />
                    <div className="absolute inset-x-0 top-1/3 h-px bg-white/70" />
                    <div className="absolute inset-x-0 top-2/3 h-px bg-white/70" />
                  </div>
                )}

                {/* Subtle drag hint pill */}
                {imgLoaded && !dragging && (
                  <span className="pointer-events-none absolute bottom-2 start-2 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] text-white backdrop-blur-sm">
                    <Move className="w-3 h-3" />
                    Drag to position
                  </span>
                )}
              </>
            )}
          </div>

          {/* Compact Control Row: Zoom + Rotate + Reset */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-2 flex-1 min-w-[160px]">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                disabled={!imgLoaded || state.zoom <= MIN_CROP_ZOOM}
                onClick={() =>
                  setState((prev) => ({
                    ...prev,
                    zoom: clamp(Number((prev.zoom - 0.15).toFixed(2)), MIN_CROP_ZOOM, MAX_CROP_ZOOM),
                  }))
                }
                aria-label="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </Button>
              <input
                type="range"
                aria-label="Zoom level"
                min={MIN_CROP_ZOOM}
                max={MAX_CROP_ZOOM}
                step={0.01}
                value={state.zoom}
                disabled={!imgLoaded}
                onChange={(e) =>
                  setState((prev) => ({ ...prev, zoom: Number(e.target.value) }))
                }
                className="flex-1 h-1.5 accent-primary cursor-pointer"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                disabled={!imgLoaded || state.zoom >= MAX_CROP_ZOOM}
                onClick={() =>
                  setState((prev) => ({
                    ...prev,
                    zoom: clamp(Number((prev.zoom + 0.15).toFixed(2)), MIN_CROP_ZOOM, MAX_CROP_ZOOM),
                  }))
                }
                aria-label="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </Button>
              <span className="font-mono text-[11px] text-muted-foreground w-9 text-end tabular-nums">
                {state.zoom.toFixed(1)}×
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1 text-xs"
                disabled={!imgLoaded || Boolean(submitting)}
                onClick={handleRotate}
                title="Rotate 90° clockwise"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Rotate
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 gap-1 text-xs"
                disabled={!imgLoaded || Boolean(submitting)}
                onClick={() => setState(DEFAULT_CROP_STATE)}
                title="Reset crop"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </Button>
            </div>
          </div>

          {originalTooLarge && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              Original file is over 5 MB — click <strong>Crop &amp; Save</strong> to automatically resize &amp; compress it.
            </p>
          )}
        </div>

        <DialogFooter className="flex-col-reverse sm:flex-row gap-2 sm:justify-between pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={Boolean(submitting) || originalTooLarge || !file}
            onClick={handleUseOriginal}
            className="text-xs"
          >
            {submitting === "original" && <Loader2 className="w-3.5 h-3.5 me-1.5 animate-spin" />}
            Use Original
          </Button>

          <div className="flex items-center gap-2 justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={Boolean(submitting)}
              onClick={onCancel}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!imgLoaded || Boolean(submitting)}
              onClick={handleCropSave}
              className="gap-1.5"
            >
              {submitting === "crop" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Crop className="w-3.5 h-3.5" />
              )}
              Crop &amp; Save
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
