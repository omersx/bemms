/**
 * Shared Device & Model Photo Storage + Validation + Bulk-Match Helpers
 *
 * Security invariants:
 * - Stores uploaded images OUTSIDE `public/` (`storage/uploads/devices/`) so
 *   Next.js production builds serve them reliably AND every read goes through
 *   an authenticated, scope-enforced route handler.
 * - Validates file size, allowed image MIME/extension, AND binary magic bytes.
 * - Prevents path traversal by only accepting basenames generated server-side.
 */

import path from 'path';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { randomUUID } from 'crypto';

import { MAX_DEVICE_PHOTO_BYTES } from './photo-crop';
export { MAX_DEVICE_PHOTO_BYTES };

export const ALLOWED_PHOTO_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
} as const;

export type AllowedPhotoMime = keyof typeof ALLOWED_PHOTO_EXTENSIONS;

export const DEVICE_PHOTO_STORAGE_DIR = path.join(
  process.cwd(),
  'storage',
  'uploads',
  'devices',
);

const SAFE_KEY_RE = /^(device|model)_[0-9a-f-]{36}\.(jpg|png|webp)$/i;

/**
 * Inspect binary magic bytes to detect real JPEG, PNG, or WebP images.
 * Rejects spoofed extensions (e.g., HTML/SVG renamed to .jpg).
 */
export function detectImageMimeFromBytes(buffer: Buffer): AllowedPhotoMime | null {
  if (buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF????WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

export function validateDevicePhotoBuffer(
  buffer: Buffer,
  sizeBytes = buffer.length,
): { ok: true; mimeType: AllowedPhotoMime; ext: string } | { ok: false; error: string } {
  if (sizeBytes <= 0 || buffer.length === 0) {
    return { ok: false, error: 'Image file is empty.' };
  }
  if (sizeBytes > MAX_DEVICE_PHOTO_BYTES || buffer.length > MAX_DEVICE_PHOTO_BYTES) {
    return { ok: false, error: 'Image exceeds the 5 MB limit.' };
  }
  const mimeType = detectImageMimeFromBytes(buffer);
  if (!mimeType) {
    return { ok: false, error: 'Unsupported or invalid image. Upload a real JPG, PNG, or WebP file.' };
  }
  return { ok: true, mimeType, ext: ALLOWED_PHOTO_EXTENSIONS[mimeType] };
}

export async function saveDevicePhoto(
  kind: 'device' | 'model',
  buffer: Buffer,
): Promise<{ storageKey: string; mimeType: AllowedPhotoMime; fileSize: number }> {
  const check = validateDevicePhotoBuffer(buffer);
  if (!check.ok) {
    throw new Error(check.error);
  }

  await mkdir(DEVICE_PHOTO_STORAGE_DIR, { recursive: true });
  const storageKey = `${kind}_${randomUUID()}${check.ext}`;
  const targetPath = path.join(DEVICE_PHOTO_STORAGE_DIR, storageKey);
  await writeFile(targetPath, buffer);

  return {
    storageKey,
    mimeType: check.mimeType,
    fileSize: buffer.length,
  };
}

export async function readDevicePhoto(
  storageKey: string,
): Promise<{ buffer: Buffer; mimeType: AllowedPhotoMime } | null> {
  if (!SAFE_KEY_RE.test(storageKey)) {
    return null;
  }

  const targetPath = path.join(DEVICE_PHOTO_STORAGE_DIR, path.basename(storageKey));
  // Belt-and-suspenders containment check
  const resolved = path.resolve(targetPath);
  const resolvedDir = path.resolve(DEVICE_PHOTO_STORAGE_DIR);
  if (!resolved.startsWith(resolvedDir + path.sep)) {
    return null;
  }

  try {
    const buffer = await readFile(resolved);
    const mimeType = detectImageMimeFromBytes(buffer) ?? 'image/jpeg';
    return { buffer, mimeType };
  } catch {
    return null;
  }
}

export function normalizePhotoMatchKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/i, '') // strip extension
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface BulkPhotoDeviceCandidate {
  id: string;
  assetNumber: string;
  name: string;
  deviceModelId?: string | null;
  expectedImageFile?: string | null;
}

export interface BulkPhotoModelCandidate {
  id: string;
  modelName: string;
  modelNumber?: string | null;
  manufacturerName?: string | null;
}

export type BulkPhotoMatchResult =
  | {
      kind: 'device';
      matchedBy: 'expected_file' | 'asset_number';
      targetId: string;
      targetLabel: string;
      secondaryLabel: string;
    }
  | {
      kind: 'model';
      matchedBy: 'model_name' | 'model_number' | 'brand_model';
      targetId: string;
      targetLabel: string;
      secondaryLabel: string;
    }
  | {
      kind: 'unmatched';
      reason: string;
    };

/**
 * Deterministic bulk-photo matching order:
 * 1. Exact `expectedImageFile` (from CSV/Excel `image_file` column) on a device
 * 2. Device `assetNumber` (normalized, e.g. `HOSP-LAB-001.jpg`)
 * 3. Catalog model `modelNumber` (normalized)
 * 4. Catalog model `modelName` (normalized, e.g. `MX750.png`, `Cobas-c-311.jpg`)
 * 5. Combined `manufacturer-model` (normalized, e.g. `philips-mx750.jpg`)
 */
export function matchPhotoFilename(
  fileName: string,
  devices: BulkPhotoDeviceCandidate[],
  models: BulkPhotoModelCandidate[],
): BulkPhotoMatchResult {
  const lowerFile = fileName.trim().toLowerCase();
  const baseName = path.basename(lowerFile);
  const key = normalizePhotoMatchKey(baseName);

  if (!key) {
    return { kind: 'unmatched', reason: 'Empty filename' };
  }

  // 1. Expected image_file from CSV/Excel import
  const byExpected = devices.filter(
    (d) =>
      d.expectedImageFile &&
      (d.expectedImageFile.trim().toLowerCase() === baseName ||
        normalizePhotoMatchKey(d.expectedImageFile) === key),
  );
  if (byExpected.length === 1) {
    return {
      kind: 'device',
      matchedBy: 'expected_file',
      targetId: byExpected[0].id,
      targetLabel: `${byExpected[0].name} (${byExpected[0].assetNumber})`,
      secondaryLabel: 'Matched CSV/Excel image_file column',
    };
  }

  // 2. Asset number match
  const byAsset = devices.filter((d) => normalizePhotoMatchKey(d.assetNumber) === key);
  if (byAsset.length === 1) {
    return {
      kind: 'device',
      matchedBy: 'asset_number',
      targetId: byAsset[0].id,
      targetLabel: `${byAsset[0].name} (${byAsset[0].assetNumber})`,
      secondaryLabel: 'Matched Asset Number',
    };
  }
  if (byAsset.length > 1) {
    return { kind: 'unmatched', reason: `Ambiguous asset number (${byAsset.length} devices)` };
  }

  // 3. Model number match
  const byModelNum = models.filter(
    (m) => m.modelNumber && normalizePhotoMatchKey(m.modelNumber) === key,
  );
  if (byModelNum.length === 1) {
    return {
      kind: 'model',
      matchedBy: 'model_number',
      targetId: byModelNum[0].id,
      targetLabel: byModelNum[0].modelName,
      secondaryLabel: `Shared model photo (${byModelNum[0].manufacturerName || 'Catalog'})`,
    };
  }

  // 4. Model name match
  const byModelName = models.filter((m) => normalizePhotoMatchKey(m.modelName) === key);
  if (byModelName.length === 1) {
    return {
      kind: 'model',
      matchedBy: 'model_name',
      targetId: byModelName[0].id,
      targetLabel: byModelName[0].modelName,
      secondaryLabel: `Shared model photo (${byModelName[0].manufacturerName || 'Catalog'})`,
    };
  }
  if (byModelName.length > 1) {
    return {
      kind: 'unmatched',
      reason: `Ambiguous model name (${byModelName.length} models) — include brand prefix`,
    };
  }

  // 5. Brand + Model match
  const byBrandModel = models.filter((m) => {
    if (!m.manufacturerName) return false;
    return normalizePhotoMatchKey(`${m.manufacturerName} ${m.modelName}`) === key;
  });
  if (byBrandModel.length === 1) {
    return {
      kind: 'model',
      matchedBy: 'brand_model',
      targetId: byBrandModel[0].id,
      targetLabel: byBrandModel[0].modelName,
      secondaryLabel: `Shared model photo (${byBrandModel[0].manufacturerName})`,
    };
  }

  return {
    kind: 'unmatched',
    reason: 'No matching Asset #, CSV image_file, or Model name found',
  };
}
