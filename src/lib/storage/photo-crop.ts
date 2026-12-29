/**
 * Pure geometry helpers for the 4:3 device photo cropper.
 *
 * Pan offsets are stored normalized in `[-1, 1]` relative to the maximum
 * allowable pan on each axis, guaranteeing identical framing across any
 * preview canvas size and the exported `1200 x 900` JPEG.
 */

export type CropRotation = 0 | 90 | 180 | 270;

export interface CropState {
  zoom: number; // [1, 3]
  rotation: CropRotation;
  panNormX: number; // [-1, 1]
  panNormY: number; // [-1, 1]
}

export interface CoverCropMetrics {
  scale: number;
  effectiveWidth: number;
  effectiveHeight: number;
  drawnWidth: number;
  drawnHeight: number;
  maxPanX: number;
  maxPanY: number;
  panX: number;
  panY: number;
}

export const MAX_DEVICE_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_RAW_CROP_INPUT_BYTES = 25 * 1024 * 1024; // 25 MB before canvas compression

export const CROP_OUTPUT_WIDTH = 1200;
export const CROP_OUTPUT_HEIGHT = 900;
export const CROP_ASPECT_RATIO = CROP_OUTPUT_WIDTH / CROP_OUTPUT_HEIGHT; // 4:3
export const MIN_CROP_ZOOM = 1;
export const MAX_CROP_ZOOM = 3;

export const DEFAULT_CROP_STATE: CropState = {
  zoom: 1,
  rotation: 0,
  panNormX: 0,
  panNormY: 0,
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function rotate90Clockwise(rotation: CropRotation): CropRotation {
  return (((rotation + 90) % 360) as CropRotation);
}

/**
 * Compute exact cover-mode scale, rotated bounding box, and clamped pixel pan
 * offsets so the image always fills `frameWidth x frameHeight` with zero gaps.
 */
export function computeCoverCrop(params: {
  naturalWidth: number;
  naturalHeight: number;
  frameWidth: number;
  frameHeight: number;
  state: CropState;
}): CoverCropMetrics {
  const { naturalWidth, naturalHeight, frameWidth, frameHeight, state } = params;
  const safeW = Math.max(1, naturalWidth);
  const safeH = Math.max(1, naturalHeight);
  const safeFrameW = Math.max(1, frameWidth);
  const safeFrameH = Math.max(1, frameHeight);

  const isQuarterTurn = state.rotation === 90 || state.rotation === 270;
  const effectiveWidth = isQuarterTurn ? safeH : safeW;
  const effectiveHeight = isQuarterTurn ? safeW : safeH;

  const zoom = clamp(state.zoom, MIN_CROP_ZOOM, MAX_CROP_ZOOM);
  const coverScale = Math.max(safeFrameW / effectiveWidth, safeFrameH / effectiveHeight);
  const scale = coverScale * zoom;

  const drawnWidth = effectiveWidth * scale;
  const drawnHeight = effectiveHeight * scale;

  const maxPanX = Math.max(0, (drawnWidth - safeFrameW) / 2);
  const maxPanY = Math.max(0, (drawnHeight - safeFrameH) / 2);

  const panX = maxPanX * clamp(state.panNormX, -1, 1);
  const panY = maxPanY * clamp(state.panNormY, -1, 1);

  return {
    scale,
    effectiveWidth,
    effectiveHeight,
    drawnWidth,
    drawnHeight,
    maxPanX,
    maxPanY,
    panX,
    panY,
  };
}

/**
 * Apply a drag delta `(deltaX, deltaY)` in frame pixels and return updated
 * normalized pan coordinates clamped to valid cover bounds.
 */
export function applyPanDelta(params: {
  naturalWidth: number;
  naturalHeight: number;
  frameWidth: number;
  frameHeight: number;
  state: CropState;
  deltaX: number;
  deltaY: number;
}): Pick<CropState, 'panNormX' | 'panNormY'> {
  const metrics = computeCoverCrop(params);
  const nextPanX = clamp(metrics.panX + params.deltaX, -metrics.maxPanX, metrics.maxPanX);
  const nextPanY = clamp(metrics.panY + params.deltaY, -metrics.maxPanY, metrics.maxPanY);

  return {
    panNormX: metrics.maxPanX > 0 ? nextPanX / metrics.maxPanX : 0,
    panNormY: metrics.maxPanY > 0 ? nextPanY / metrics.maxPanY : 0,
  };
}
