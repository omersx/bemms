import { describe, expect, it } from 'vitest';
import {
  detectImageMimeFromBytes,
  validateDevicePhotoBuffer,
  normalizePhotoMatchKey,
  matchPhotoFilename,
  MAX_DEVICE_PHOTO_BYTES,
} from '../device-photos';

const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const WEBP_HEADER = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');

describe('device-photos validation', () => {
  it('detects JPEG, PNG, and WebP from binary magic bytes', () => {
    expect(detectImageMimeFromBytes(JPEG_HEADER)).toBe('image/jpeg');
    expect(detectImageMimeFromBytes(PNG_HEADER)).toBe('image/png');
    expect(detectImageMimeFromBytes(WEBP_HEADER)).toBe('image/webp');
  });

  it('rejects spoofed text/SVG/HTML files renamed as .jpg', () => {
    const fake = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(detectImageMimeFromBytes(fake)).toBeNull();
    const res = validateDevicePhotoBuffer(fake);
    expect(res.ok).toBe(false);
  });

  it('rejects empty buffers and files larger than 5 MB', () => {
    expect(validateDevicePhotoBuffer(Buffer.alloc(0)).ok).toBe(false);
    expect(validateDevicePhotoBuffer(JPEG_HEADER, MAX_DEVICE_PHOTO_BYTES + 1).ok).toBe(false);
    expect(validateDevicePhotoBuffer(JPEG_HEADER)).toEqual({
      ok: true,
      mimeType: 'image/jpeg',
      ext: '.jpg',
    });
  });
});

describe('matchPhotoFilename bulk matcher', () => {
  const devices = [
    {
      id: 'dev-1',
      assetNumber: 'HOSP-LAB-001',
      name: 'Chemistry Analyzer',
      deviceModelId: 'mod-1',
      expectedImageFile: 'cobas-front.jpg',
    },
    {
      id: 'dev-2',
      assetNumber: 'HOSP-ICU-002',
      name: 'Patient Monitor IntelliVue',
      deviceModelId: 'mod-2',
      expectedImageFile: null,
    },
  ];

  const models = [
    { id: 'mod-1', modelName: 'Cobas c 311', modelNumber: '04890', manufacturerName: 'Roche Diagnostics' },
    { id: 'mod-2', modelName: 'MX750', modelNumber: '866064', manufacturerName: 'Philips Healthcare' },
    { id: 'mod-3', modelName: 'Series 5', modelNumber: null, manufacturerName: 'Brand A' },
    { id: 'mod-4', modelName: 'Series 5', modelNumber: null, manufacturerName: 'Brand B' },
  ];

  it('normalizes filenames safely', () => {
    expect(normalizePhotoMatchKey('Cobas c 311.PNG')).toBe('cobas-c-311');
    expect(normalizePhotoMatchKey('  HOSP_ICU-002.jpg  ')).toBe('hosp-icu-002');
  });

  it('prefers CSV/Excel image_file column first', () => {
    const m = matchPhotoFilename('cobas-front.jpg', devices, models);
    expect(m).toMatchObject({ kind: 'device', matchedBy: 'expected_file', targetId: 'dev-1' });
  });

  it('matches device asset number cleanly', () => {
    const m = matchPhotoFilename('hosp-icu-002.webp', devices, models);
    expect(m).toMatchObject({ kind: 'device', matchedBy: 'asset_number', targetId: 'dev-2' });
  });

  it('matches shared model by name or model number', () => {
    expect(matchPhotoFilename('mx750.png', devices, models)).toMatchObject({
      kind: 'model',
      matchedBy: 'model_name',
      targetId: 'mod-2',
    });
    expect(matchPhotoFilename('866064.jpg', devices, models)).toMatchObject({
      kind: 'model',
      matchedBy: 'model_number',
      targetId: 'mod-2',
    });
  });

  it('flags ambiguous model names and unmatched files safely', () => {
    const amb = matchPhotoFilename('series-5.jpg', devices, models);
    expect(amb.kind).toBe('unmatched');
    const miss = matchPhotoFilename('random-photo-123.jpg', devices, models);
    expect(miss.kind).toBe('unmatched');
  });
});
