import { describe, it, expect } from 'vitest';
import { computePmComplianceRate } from '../pm-compliance';

describe('ISS-15: computePmComplianceRate', () => {
  it('returns null when totalScheduled is 0 (displays — instead of misleading 100%)', () => {
    expect(computePmComplianceRate(0, 0)).toBeNull();
  });

  it('computes rounded percentage for partial and complete schedules', () => {
    expect(computePmComplianceRate(4, 3)).toBe(75);
    expect(computePmComplianceRate(3, 2)).toBe(66.7);
    expect(computePmComplianceRate(5, 5)).toBe(100);
    expect(computePmComplianceRate(5, 0)).toBe(0);
  });
});
