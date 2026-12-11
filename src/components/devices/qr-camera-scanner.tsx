"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import {
  Camera,
  CameraOff,
  QrCode,
  Loader2,
  Upload,
  SwitchCamera,
  Zap,
  ZapOff,
  AlertCircle,
  FileImage,
} from "lucide-react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import {
  computeResponsiveQrBox,
  createSingleScanGuard,
  getQrScanNavigationTarget,
  parseQrCameraError,
} from "@/lib/utils/qr-scanner"
import { playQrBeep, unlockAudio } from "@/lib/utils/sound"
import { useLocale } from "next-intl"

interface CameraDevice {
  id: string
  label: string
}

export function QrCameraScanner() {
  const router = useRouter()
  const locale = useLocale()
  const isArabic = locale === "ar"
  const [isScanning, setIsScanning] = React.useState(false)
  const [isStarting, setIsStarting] = React.useState(false)
  const [isNavigating, setIsNavigating] = React.useState(false)
  const [isProcessingFile, setIsProcessingFile] = React.useState(false)
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null)
  const [cameras, setCameras] = React.useState<CameraDevice[]>([])
  const [currentCameraIndex, setCurrentCameraIndex] = React.useState(0)
  const [hasTorch, setHasTorch] = React.useState(false)
  const [isTorchOn, setIsTorchOn] = React.useState(false)

  const scannerInstanceRef = React.useRef<any>(null)
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const scanGuardRef = React.useRef(createSingleScanGuard())
  const handleScanSuccessRef = React.useRef<(decodedText: string) => void>(() => {})

  // Unconditionally stop, clear, and reset inline styles left by Html5Qrcode
  const stopAndClearScanner = React.useCallback(async () => {
    const scanner = scannerInstanceRef.current
    scannerInstanceRef.current = null

    if (scanner) {
      try {
        if (scanner.isScanning) {
          await scanner.stop()
        }
      } catch {
        // ignore stop errors when camera is already closing
      }
      try {
        await scanner.clear()
      } catch {
        // ignore clear errors
      }
    }

    if (typeof document !== "undefined") {
      const readerEl = document.getElementById("bemms-qr-reader")
      if (readerEl) {
        readerEl.removeAttribute("style")
        readerEl.innerHTML = ""
      }
    }
  }, [])

  // Handle successful QR detection (single-shot lock avoids multi-frame triggers)
  const handleScanSuccess = React.useCallback(
    (decodedText: string) => {
      if (!scanGuardRef.current.tryAcquire(decodedText)) {
        return
      }

      // Immediately release camera hardware regardless of React state closure
      void stopAndClearScanner()
      setIsScanning(false)
      setIsStarting(false)
      setIsTorchOn(false)
      setIsNavigating(true)

      // Single audio + toast feedback
      playQrBeep()
      toast.success(isArabic ? "تم اكتشاف رمز QR بنجاح!" : "QR Code detected!", {
        id: "bemms-qr-detected",
      })

      router.push(getQrScanNavigationTarget(decodedText))
    },
    [router, isArabic, stopAndClearScanner]
  )

  React.useEffect(() => {
    handleScanSuccessRef.current = handleScanSuccess
  }, [handleScanSuccess])

  // Request camera permission synchronously inside the user gesture before starting Html5Qrcode
  const requestCameraPermission = async (): Promise<void> => {
    if (typeof window !== "undefined" && !window.isSecureContext) {
      throw new Error("HTTPS required: secure context missing")
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera API not supported in this browser")
    }

    let preflightStream: MediaStream | null = null
    try {
      preflightStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      })
    } catch (err: any) {
      if (err?.name === "OverconstrainedError" || err?.name === "NotFoundError") {
        preflightStream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        })
      } else {
        throw err
      }
    } finally {
      preflightStream?.getTracks().forEach((track) => track.stop())
    }
  }

  // Start camera scanning with direct Html5Qrcode API
  const startCamera = async (cameraConfig?: any) => {
    setErrorMsg(null)
    setIsNavigating(false)
    setIsStarting(true)
    scanGuardRef.current.reset()
    unlockAudio()

    try {
      // Trigger browser permission dialog directly inside the click gesture
      if (!cameraConfig) {
        await requestCameraPermission()
      }

      const { Html5Qrcode } = await import("html5-qrcode")

      // Clean up any lingering instance
      await stopAndClearScanner()

      const html5QrCode = new Html5Qrcode("bemms-qr-reader")
      scannerInstanceRef.current = html5QrCode

      // Discover cameras on device for switcher support
      let detectedCameras: CameraDevice[] = []
      try {
        const list = await Html5Qrcode.getCameras()
        if (list && list.length > 0) {
          detectedCameras = list.map((cam, idx) => ({
            id: cam.id,
            label: cam.label || `Camera ${idx + 1}`,
          }))
          setCameras(detectedCameras)
        }
      } catch {
        // Camera enumeration may fail if device hides labels; proceed with constraint start
      }

      const scanConfig = {
        fps: 15,
        qrbox: (vw: number, vh: number) => computeResponsiveQrBox(vw, vh),
        aspectRatio: 1.0,
      }

      // Default to rear/environment camera on phones, falling back to front/first camera if needed
      const primaryConfig = cameraConfig || { facingMode: "environment" }
      try {
        await html5QrCode.start(
          primaryConfig,
          scanConfig,
          (decodedText) => handleScanSuccessRef.current(decodedText),
          () => {
            // Frame-by-frame parse failures are expected until QR is aligned
          }
        )
      } catch (startErr: any) {
        const errName = startErr?.name || ""
        const shouldFallback =
          !cameraConfig &&
          (errName === "OverconstrainedError" ||
            errName === "NotFoundError" ||
            String(startErr).includes("NotFoundError") ||
            String(startErr).includes("OverconstrainedError"))

        if (!shouldFallback) {
          throw startErr
        }

        const fallbackConfig = detectedCameras[0]?.id || { facingMode: "user" }
        await html5QrCode.start(
          fallbackConfig,
          scanConfig,
          (decodedText) => handleScanSuccessRef.current(decodedText),
          () => {}
        )
      }

      // Only transition to active scanning if a scan hasn't already completed synchronously
      if (!scanGuardRef.current.isLocked()) {
        setIsScanning(true)
      }
      setIsStarting(false)

      // Check for torch capability
      try {
        const capabilities: any = html5QrCode.getRunningTrackCapabilities()
        setHasTorch(Boolean(capabilities?.torch))
      } catch {
        setHasTorch(false)
      }
    } catch (err: unknown) {
      console.error("Camera start error:", err)
      setErrorMsg(parseQrCameraError(err, isArabic))
      setIsScanning(false)
      setIsStarting(false)
    }
  }

  // Stop camera and release hardware
  const stopCamera = async () => {
    scanGuardRef.current.reset()
    await stopAndClearScanner()
    setIsScanning(false)
    setIsStarting(false)
    setIsNavigating(false)
    setIsTorchOn(false)
  }

  // Switch between available cameras
  const switchCamera = async () => {
    if (cameras.length < 2) return

    const nextIndex = (currentCameraIndex + 1) % cameras.length
    setCurrentCameraIndex(nextIndex)
    const nextCamera = cameras[nextIndex]

    await stopCamera()
    await startCamera({ deviceId: { exact: nextCamera.id } })
  }

  // Toggle flashlight / torch
  const toggleTorch = async () => {
    if (!scannerInstanceRef.current || !hasTorch) return

    try {
      const nextTorchState = !isTorchOn
      await scannerInstanceRef.current.applyVideoConstraints({
        advanced: [{ torch: nextTorchState }],
      })
      setIsTorchOn(nextTorchState)
    } catch (err) {
      console.error("Torch error:", err)
      toast.error(isArabic ? "تعذر تشغيل أو إيقاف الفلاش على هذا الجهاز" : "Could not toggle flashlight on this device")
    }
  }

  // Process uploaded QR code image
  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    setIsProcessingFile(true)
    setIsNavigating(false)
    setErrorMsg(null)
    scanGuardRef.current.reset()
    unlockAudio()

    try {
      const { Html5Qrcode } = await import("html5-qrcode")

      // Use a dedicated scanner instance for file decoding
      const fileScanner = new Html5Qrcode("bemms-qr-file-runner")
      const decodedText = await fileScanner.scanFile(file, false)
      await fileScanner.clear()

      handleScanSuccessRef.current(decodedText)
    } catch (err: any) {
      console.error("File scan error:", err)
      toast.error(isArabic ? "لم يتم العثور على رمز QR في هذه الصورة. يرجى تجربة صورة أوضح." : "No QR code detected in this photo. Please try a clearer image.")
    } finally {
      setIsProcessingFile(false)
      if (event.target) {
        event.target.value = ""
      }
    }
  }

  // Cleanup on unmount + reset scan state if restored from browser cache
  React.useEffect(() => {
    const handlePageShow = () => {
      scanGuardRef.current.reset()
      setIsNavigating(false)
    }
    window.addEventListener("pageshow", handlePageShow)

    return () => {
      window.removeEventListener("pageshow", handlePageShow)
      void stopAndClearScanner()
    }
  }, [stopAndClearScanner])

  return (
    <div className="space-y-4">
      {/* Hidden container for file-based decoding */}
      <div id="bemms-qr-file-runner" className="hidden" />

      {/* Hidden file input for gallery upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileUpload}
      />

      {/* Scanner Viewport Card — grows naturally when idle/error so buttons never clip */}
      <div
        className={cn(
          "relative w-full max-w-sm mx-auto bg-muted/40 rounded-2xl flex flex-col items-center justify-center border-2 border-dashed border-border/80 overflow-hidden shadow-sm",
          isScanning ? "aspect-square" : "min-h-[340px]"
        )}
      >
        {/* Outer absolute wrapper prevents Html5Qrcode's inline position:relative from pushing card content down */}
        <div
          className={
            isScanning
              ? "w-full h-full relative"
              : "absolute inset-0 w-full h-full opacity-0 pointer-events-none"
          }
        >
          <div
            id="bemms-qr-reader"
            className="w-full h-full [&_video]:!w-full [&_video]:!h-full [&_video]:!object-cover"
          />
        </div>

        {isScanning ? (
          <>
            {/* Custom High-Tech Medical HUD Overlay */}
            <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-between p-6 z-10">
              {/* Top status badge */}
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-background/85 backdrop-blur-md text-xs font-medium text-foreground border shadow-sm">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                {isArabic ? "قم بمحاذاة رمز QR داخل الإطار" : "Align QR within frame"}
              </div>

              {/* Target Reticle with 4 Corner Brackets */}
              <div className="relative w-56 h-56 flex items-center justify-center">
                {/* Top-Left Corner */}
                <span className="absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-primary rounded-tl-lg" />
                {/* Top-Right Corner */}
                <span className="absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-primary rounded-tr-lg" />
                {/* Bottom-Left Corner */}
                <span className="absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-primary rounded-bl-lg" />
                {/* Bottom-Right Corner */}
                <span className="absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-primary rounded-br-lg" />

                {/* Animated Laser Scanning Beam */}
                <div className="absolute left-2 right-2 h-0.5 bg-gradient-to-r from-transparent via-primary to-transparent shadow-[0_0_8px_hsl(var(--primary))] animate-scan-laser" />
              </div>

              {/* Bottom hint */}
              <p className="text-[11px] text-white/90 bg-black/60 backdrop-blur-sm px-2.5 py-1 rounded-md font-medium text-center">
                {isArabic ? "التركيز التلقائي لـ BEMMS مفعّل" : "BEMMS Auto-Focus Active"}
              </p>
            </div>
          </>
        ) : isNavigating ? (
          <div className="relative z-10 flex flex-col items-center justify-center p-6 text-center gap-3 w-full">
            <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shadow-inner shrink-0">
              <Loader2 className="w-7 h-7 animate-spin" />
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-base text-foreground">
                {isArabic ? "تم مسح الرمز بنجاح!" : "QR Code Scanned"}
              </p>
              <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
                {isArabic ? "جاري فتح ملف الجهاز..." : "Opening device service profile..."}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={stopCamera}
              className="mt-1 text-xs"
            >
              {isArabic ? "إلغاء / مسح رمز آخر" : "Scan Another"}
            </Button>
          </div>
        ) : (
          <div className="relative z-10 flex flex-col items-center justify-center p-6 text-center gap-3 w-full">
            <div className="h-14 w-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shadow-inner shrink-0">
              <QrCode className="w-7 h-7" />
            </div>

            <div className="space-y-1">
              <p className="font-semibold text-base text-foreground">{isArabic ? "ماسح رمز QR بالكاميرا" : "Camera QR Scanner"}</p>
              <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
                {isArabic ? "وجّه الكاميرا نحو ملصق QR الخاص بالجهاز الطبي لفتح ملف الخدمة المباشر." : "Position the BEMMS equipment QR code within camera view to open its service profile."}
              </p>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 text-xs text-red-700 dark:text-red-300 text-start bg-red-500/10 dark:bg-red-950/50 p-3 rounded-lg border border-red-500/25 dark:border-red-500/35 w-full max-w-xs"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <p className="leading-relaxed">{errorMsg}</p>
              </div>
            )}

            {/* Primary Actions: Enable Camera on Top, Upload Image Below */}
            <div className="flex flex-col gap-2.5 w-full max-w-xs pt-1">
              <Button
                type="button"
                variant="default"
                size="default"
                onClick={() => startCamera()}
                disabled={isStarting || isProcessingFile}
                className="w-full gap-2 font-medium h-11 shadow-sm"
              >
                {isStarting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {isArabic ? "جاري تشغيل الكاميرا..." : "Starting Camera..."}
                  </>
                ) : isNavigating ? (
          <div className="relative z-10 flex flex-col items-center justify-center p-6 text-center gap-3 w-full">
            <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shadow-inner shrink-0">
              <Loader2 className="w-7 h-7 animate-spin" />
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-base text-foreground">
                {isArabic ? "تم مسح الرمز بنجاح!" : "QR Code Scanned"}
              </p>
              <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
                {isArabic ? "جاري فتح ملف الجهاز..." : "Opening device service profile..."}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={stopCamera}
              className="mt-1 text-xs"
            >
              {isArabic ? "إلغاء / مسح رمز آخر" : "Scan Another"}
            </Button>
          </div>
        ) : (
                  <>
                    <Camera className="w-4 h-4" />
                    {isArabic ? "تشغيل الكاميرا" : "Enable Camera"}
                  </>
                )}
              </Button>

              <div className="relative w-full my-0.5">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-border/60" />
                </div>
                <div className="relative flex justify-center text-[10px] uppercase tracking-wider">
                  <span className="bg-muted/80 px-2 text-muted-foreground font-medium rounded">
                    {isArabic ? "أو" : "or"}
                  </span>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="default"
                onClick={() => fileInputRef.current?.click()}
                disabled={isStarting || isProcessingFile}
                className="w-full gap-2 font-medium h-10 border-border/80 hover:bg-background/80"
              >
                {isProcessingFile ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {isArabic ? "جاري فحص الصورة..." : "Scanning Image..."}
                  </>
                ) : isNavigating ? (
          <div className="relative z-10 flex flex-col items-center justify-center p-6 text-center gap-3 w-full">
            <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shadow-inner shrink-0">
              <Loader2 className="w-7 h-7 animate-spin" />
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-base text-foreground">
                {isArabic ? "تم مسح الرمز بنجاح!" : "QR Code Scanned"}
              </p>
              <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
                {isArabic ? "جاري فتح ملف الجهاز..." : "Opening device service profile..."}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={stopCamera}
              className="mt-1 text-xs"
            >
              {isArabic ? "إلغاء / مسح رمز آخر" : "Scan Another"}
            </Button>
          </div>
        ) : (
                  <>
                    <Upload className="w-4 h-4 text-primary" />
                    {isArabic ? "رفع صورة رمز QR" : "Upload QR Image"}
                  </>
                )}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Live Controls Toolbar (While Camera is Active) */}
      {isScanning && (
        <div className="flex items-center justify-center gap-2 max-w-sm mx-auto flex-wrap">
          {/* Switch Camera Button (if multiple cameras available) */}
          {cameras.length > 1 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={switchCamera}
              className="gap-1.5 text-xs h-9"
              title={isArabic ? "تبديل الكاميرا" : "Switch camera"}
            >
              <SwitchCamera className="w-3.5 h-3.5" />
              {isArabic ? "تبديل الكاميرا" : "Switch Camera"}
            </Button>
          )}

          {/* Flashlight / Torch Button (if supported) */}
          {hasTorch && (
            <Button
              type="button"
              variant={isTorchOn ? "default" : "outline"}
              size="sm"
              onClick={toggleTorch}
              className="gap-1.5 text-xs h-9"
              title={isTorchOn ? (isArabic ? "إيقاف الفلاش" : "Turn off flashlight") : (isArabic ? "تشغيل الفلاش" : "Turn on flashlight")}
            >
              {isTorchOn ? <ZapOff className="w-3.5 h-3.5" /> : <Zap className="w-3.5 h-3.5" />}
              {isTorchOn ? (isArabic ? "إيقاف الفلاش" : "Flash Off") : (isArabic ? "تشغيل الفلاش" : "Flash On")}
            </Button>
          )}

          {/* Upload Photo Button */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={isProcessingFile}
            className="gap-1.5 text-xs h-9"
            title={isArabic ? "فحص من ملف صورة" : "Scan from image file"}
          >
            {isProcessingFile ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isNavigating ? (
          <div className="relative z-10 flex flex-col items-center justify-center p-6 text-center gap-3 w-full">
            <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shadow-inner shrink-0">
              <Loader2 className="w-7 h-7 animate-spin" />
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-base text-foreground">
                {isArabic ? "تم مسح الرمز بنجاح!" : "QR Code Scanned"}
              </p>
              <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
                {isArabic ? "جاري فتح ملف الجهاز..." : "Opening device service profile..."}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={stopCamera}
              className="mt-1 text-xs"
            >
              {isArabic ? "إلغاء / مسح رمز آخر" : "Scan Another"}
            </Button>
          </div>
        ) : (
              <FileImage className="w-3.5 h-3.5" />
            )}
            {isArabic ? "رفع صورة" : "Upload Image"}
          </Button>

          {/* Stop Camera Button */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={stopCamera}
            className="gap-1.5 text-xs h-9 text-destructive border-destructive/30 hover:bg-destructive/10"
          >
            <CameraOff className="w-3.5 h-3.5" />
            {isArabic ? "إيقاف الكاميرا" : "Stop Camera"}
          </Button>
        </div>
      )}
    </div>
  )
}
