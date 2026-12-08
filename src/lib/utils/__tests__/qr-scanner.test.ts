import { describe, it, expect } from "vitest";
import {
  computeResponsiveQrBox,
  createSingleScanGuard,
  getQrScanNavigationTarget,
  parseQrCameraError,
} from "../qr-scanner";

describe("qr-scanner helpers", () => {
  it("parses NotAllowedError and string permission rejections into clear messages", () => {
    const domErr = Object.assign(new Error("Permission dismissed"), {
      name: "NotAllowedError",
    });
    expect(parseQrCameraError(domErr, false)).toContain("Camera permission was denied");
    expect(parseQrCameraError("NotAllowedError: Permission denied", true)).toContain(
      "تم رفض إذن الكاميرا",
    );
  });

  it("handles missing camera and in-use errors", () => {
    const notFound = Object.assign(new Error("Requested device not found"), {
      name: "NotFoundError",
    });
    expect(parseQrCameraError(notFound, false)).toContain("No camera was found");

    const inUse = Object.assign(new Error("Could not start video source"), {
      name: "NotReadableError",
    });
    expect(parseQrCameraError(inUse, false)).toContain("in use");
  });

  it("falls back cleanly for unknown or non-empty messages", () => {
    expect(parseQrCameraError(undefined, false)).toContain("Failed to start camera");
    expect(parseQrCameraError("Custom hardware timeout", false)).toBe(
      "Custom hardware timeout",
    );
  });

  it("extracts scan routes, opaque references, and fallback search targets", () => {
    expect(getQrScanNavigationTarget("https://bemms.app/scan/dv_abc123?src=qr")).toBe(
      "/scan/dv_abc123",
    );
    expect(getQrScanNavigationTarget("dv_xyz789")).toBe("/scan/dv_xyz789");
    expect(getQrScanNavigationTarget("HOSP-ICU-002")).toBe(
      "/devices?search=HOSP-ICU-002",
    );
  });

  it("computes responsive qrbox dimensions bounded within viewfinder size", () => {
    expect(computeResponsiveQrBox(400, 400)).toEqual({ width: 240, height: 240 });
    expect(computeResponsiveQrBox(240, 260)).toEqual({ width: 168, height: 168 });
    expect(computeResponsiveQrBox(100, 120)).toEqual({ width: 80, height: 80 });
  });

  it("enforces single-scan locking across rapid duplicate frames until reset", () => {
    const guard = createSingleScanGuard();
    expect(guard.tryAcquire("   ")).toBe(false);
    expect(guard.tryAcquire("https://bemms.app/scan/dv_123")).toBe(true);
    expect(guard.isLocked()).toBe(true);
    expect(guard.tryAcquire("https://bemms.app/scan/dv_123")).toBe(false);
    expect(guard.tryAcquire("dv_456")).toBe(false);

    guard.reset();
    expect(guard.isLocked()).toBe(false);
    expect(guard.tryAcquire("dv_456")).toBe(true);
  });
});
