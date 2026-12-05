import { describe, it, expect } from 'vitest';
import { getSafeCallbackUrl } from '../safe-redirect';

describe('ISS-09: getSafeCallbackUrl', () => {
  it('preserves valid internal QR scan callback paths', () => {
    expect(getSafeCallbackUrl('/scan/dv_pY8LPFPFZk')).toBe('/scan/dv_pY8LPFPFZk');
    expect(getSafeCallbackUrl('/devices/123?tab=tickets')).toBe('/devices/123?tab=tickets');
  });

  it('rejects external, protocol-relative, or login-loop URLs', () => {
    expect(getSafeCallbackUrl('https://evil.example/phish')).toBe('/dashboard');
    expect(getSafeCallbackUrl('//evil.example')).toBe('/dashboard');
    expect(getSafeCallbackUrl('/\\evil.example')).toBe('/dashboard');
    expect(getSafeCallbackUrl('/login')).toBe('/dashboard');
    expect(getSafeCallbackUrl(null)).toBe('/dashboard');
  });
});
