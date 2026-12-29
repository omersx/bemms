import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CROP_STATE,
  CROP_OUTPUT_WIDTH,
  CROP_OUTPUT_HEIGHT,
  computeCoverCrop,
  applyPanDelta,
  rotate90Clockwise,
} from '../photo-crop';

describe('photo-crop geometry helpers', () => {
  it('rotates clockwise through 0 -> 90 -> 180 -> 270 -> 0', () => {
    expect(rotate90Clockwise(0)).toBe(90);
    expect(rotate90Clockwise(90)).toBe(180);
    expect(rotate90Clockwise(180)).toBe(270);
    expect(rotate90Clockwise(270)).toBe(0);
  });

  it('fills exact 4:3 frame with zero overflow when image is 4:3 at zoom 1', () => {
    const m = computeCoverCrop({
      naturalWidth: 1600,
      naturalHeight: 1200,
      frameWidth: CROP_OUTPUT_WIDTH,
      frameHeight: CROP_OUTPUT_HEIGHT,
      state: DEFAULT_CROP_STATE,
    });
    expect(m.drawnWidth).toBeCloseTo(CROP_OUTPUT_WIDTH);
    expect(m.drawnHeight).toBeCloseTo(CROP_OUTPUT_HEIGHT);
    expect(m.maxPanX).toBeCloseTo(0);
    expect(m.maxPanY).toBeCloseTo(0);
  });

  it('allows vertical pan only for portrait photos at zoom 1 and swaps axes after 90° rotation', () => {
    const portrait = computeCoverCrop({
      naturalWidth: 900,
      naturalHeight: 1600,
      frameWidth: 640,
      frameHeight: 480,
      state: DEFAULT_CROP_STATE,
    });
    expect(portrait.maxPanX).toBeCloseTo(0);
    expect(portrait.maxPanY).toBeGreaterThan(0);

    const rotated = computeCoverCrop({
      naturalWidth: 900,
      naturalHeight: 1600,
      frameWidth: 640,
      frameHeight: 480,
      state: { ...DEFAULT_CROP_STATE, rotation: 90 },
    });
    expect(rotated.maxPanX).toBeGreaterThan(0);
    expect(rotated.maxPanY).toBeCloseTo(0);
  });

  it('clamps pan offsets to [-1, 1] so edges never leave blank space', () => {
    const next = applyPanDelta({
      naturalWidth: 1600,
      naturalHeight: 1200,
      frameWidth: 640,
      frameHeight: 480,
      state: { ...DEFAULT_CROP_STATE, zoom: 2 },
      deltaX: 99999,
      deltaY: -99999,
    });
    expect(next.panNormX).toBe(1);
    expect(next.panNormY).toBe(-1);
  });

  it('preserves identical relative framing between preview (640x480) and export (1200x900)', () => {
    const state = { zoom: 1.5, rotation: 0 as const, panNormX: 0.4, panNormY: -0.25 };
    const preview = computeCoverCrop({
      naturalWidth: 3000,
      naturalHeight: 2000,
      frameWidth: 640,
      frameHeight: 480,
      state,
    });
    const exported = computeCoverCrop({
      naturalWidth: 3000,
      naturalHeight: 2000,
      frameWidth: 1200,
      frameHeight: 900,
      state,
    });
    expect(exported.panX / 1200).toBeCloseTo(preview.panX / 640);
    expect(exported.panY / 900).toBeCloseTo(preview.panY / 480);
  });
});
