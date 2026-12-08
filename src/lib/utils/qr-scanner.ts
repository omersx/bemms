export interface QrBoxSize {
  width: number;
  height: number;
}

/**
 * Ensures continuous camera frames only trigger scan-success side effects once
 * until explicitly reset (e.g. when restarting the camera or uploading a file).
 */
export interface SingleScanGuard {
  tryAcquire: (decodedText: string) => boolean;
  reset: () => void;
  isLocked: () => boolean;
}

export function createSingleScanGuard(): SingleScanGuard {
  let locked = false;
  return {
    tryAcquire(decodedText: string): boolean {
      if (locked || !decodedText.trim()) return false;
      locked = true;
      return true;
    },
    reset(): void {
      locked = false;
    },
    isLocked(): boolean {
      return locked;
    },
  };
}

/**
 * Extracts a normalized navigation target from scanned QR payload text.
 */
export function getQrScanNavigationTarget(decodedText: string): string {
  const cleanText = decodedText.trim();

  if (cleanText.includes("/scan/")) {
    const parts = cleanText.split("/scan/");
    const code = parts[parts.length - 1].split("?")[0].replace(/\/$/, "");
    return `/scan/${code}`;
  }

  if (cleanText.startsWith("dv_")) {
    return `/scan/${cleanText}`;
  }

  return `/devices?search=${encodeURIComponent(cleanText)}`;
}

/**
 * Computes a safe square scan box within html5-qrcode's viewfinder bounds so
 * compact mobile viewports never trigger a qrbox > viewfinder size exception.
 */
export function computeResponsiveQrBox(
  viewfinderWidth: number,
  viewfinderHeight: number,
): QrBoxSize {
  const minEdge = Math.max(80, Math.min(viewfinderWidth, viewfinderHeight));
  const size = Math.min(240, Math.max(80, Math.floor(minEdge * 0.7)));
  return { width: size, height: size };
}

/**
 * Normalizes Error objects and string rejections from MediaDevices / html5-qrcode
 * into actionable bilingual messages for the QR scanner card.
 */
export function parseQrCameraError(err: unknown, isArabic = false): string {
  const errorName =
    typeof err === "object" && err !== null && "name" in err
      ? String((err as { name?: unknown }).name ?? "")
      : "";
  const errorMessage =
    typeof err === "string"
      ? err
      : typeof err === "object" && err !== null && "message" in err
        ? String((err as { message?: unknown }).message ?? "")
        : "";

  const combined = `${errorName} ${errorMessage}`.toLowerCase();

  if (combined.includes("https") || combined.includes("secure context")) {
    return isArabic
      ? "يتطلب تشغيل الكاميرا اتصالاً آمناً (HTTPS). يمكنك رفع صورة رمز QR أدناه."
      : "Camera access requires a secure HTTPS connection. You can upload a QR image below.";
  }

  if (
    errorName === "NotAllowedError" ||
    errorName === "PermissionDeniedError" ||
    combined.includes("permission") ||
    combined.includes("denied") ||
    combined.includes("notallowederror")
  ) {
    return isArabic
      ? "تم رفض إذن الكاميرا. يرجى السماح بالوصول للكاميرا من إعدادات المتصفح أو رفع صورة رمز QR أدناه."
      : "Camera permission was denied. Please allow camera access in your browser settings or upload a QR image below.";
  }

  if (
    errorName === "NotFoundError" ||
    errorName === "DevicesNotFoundError" ||
    combined.includes("requested device not found") ||
    combined.includes("no camera")
  ) {
    return isArabic
      ? "لم يتم العثور على كاميرا متاحة على هذا الجهاز. يرجى رفع صورة رمز QR أدناه."
      : "No camera was found on this device. Please upload a QR image below.";
  }

  if (
    errorName === "NotReadableError" ||
    errorName === "TrackStartError" ||
    combined.includes("in use") ||
    combined.includes("notreadableerror")
  ) {
    return isArabic
      ? "الكاميرا قيد الاستخدام حالياً بواسطة تطبيق آخر. أغلقه وحاول مجدداً أو ارفع صورة أدناه."
      : "Camera is currently in use by another app or tab. Close it and retry, or upload a QR image below.";
  }

  if (errorMessage.trim()) {
    return errorMessage.trim();
  }

  return isArabic
    ? "تعذر تشغيل الكاميرا. يرجى التحقق من أذونات الكاميرا أو رفع صورة أدناه."
    : "Failed to start camera. Please check camera permissions or upload an image below.";
}
