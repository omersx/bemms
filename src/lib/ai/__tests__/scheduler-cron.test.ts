/**
 * BEMMS AI — Scheduler Cron Utility Tests
 */

import { describe, it, expect } from 'vitest';
import {
  parseCronExpression,
  isValidCronExpression,
  computeNextRunAt,
  isScheduleDue,
} from '../scheduler/cron';

describe('Cron Parser & Validator', () => {
  it('validates standard cron expressions used by BEMMS agents', () => {
    expect(isValidCronExpression('0 7 * * *')).toBe(true); // Daily 7am
    expect(isValidCronExpression('*/30 * * * *')).toBe(true); // Every 30 min
    expect(isValidCronExpression('0 8 * * 1')).toBe(true); // Weekly Monday 8am
    expect(isValidCronExpression('0 9-17/2 * * 1-5')).toBe(true); // Range + step
    expect(isValidCronExpression('0,30 8,12 * * *')).toBe(true); // Lists
    expect(isValidCronExpression('@daily')).toBe(true);
    expect(isValidCronExpression('@weekly')).toBe(true);
  });

  it('rejects malformed or out-of-range cron expressions', () => {
    expect(isValidCronExpression('')).toBe(false);
    expect(isValidCronExpression('* * *')).toBe(false); // Too few fields
    expect(isValidCronExpression('60 * * * *')).toBe(false); // Minute > 59
    expect(isValidCronExpression('0 24 * * *')).toBe(false); // Hour > 23
    expect(isValidCronExpression('0 0 32 * *')).toBe(false); // Day > 31
    expect(isValidCronExpression('0 0 * 13 *')).toBe(false); // Month > 12
    expect(isValidCronExpression('0 0 * * 8')).toBe(false); // DOW > 7
    expect(isValidCronExpression('*/0 * * * *')).toBe(false); // Zero step
    expect(isValidCronExpression('5-2 * * * *')).toBe(false); // Inverted range
  });

  it('normalizes Sunday = 7 to 0 in dayOfWeek set', () => {
    const parsed = parseCronExpression('0 8 * * 7');
    expect(parsed.daysOfWeek.has(0)).toBe(true);
    expect(parsed.daysOfWeek.has(7)).toBe(false);
  });
});

describe('computeNextRunAt', () => {
  it('computes next daily run at 07:00 UTC', () => {
    const fromBefore = new Date('2026-11-28T06:30:00Z');
    const next = computeNextRunAt('0 7 * * *', fromBefore);
    expect(next.toISOString()).toBe('2026-11-28T07:00:00.000Z');

    const fromExact = new Date('2026-11-28T07:00:00Z');
    const nextDay = computeNextRunAt('0 7 * * *', fromExact);
    expect(nextDay.toISOString()).toBe('2026-11-29T07:00:00.000Z');
  });

  it('computes next 30-minute interval run', () => {
    const from = new Date('2026-11-28T10:12:45Z');
    const next = computeNextRunAt('*/30 * * * *', from);
    expect(next.toISOString()).toBe('2026-11-28T10:30:00.000Z');
  });

  it('computes next Monday 08:00 UTC run (2026-11-28 is Saturday)', () => {
    const saturday = new Date('2026-11-28T09:00:00Z');
    const nextMonday = computeNextRunAt('0 8 * * 1', saturday);
    expect(nextMonday.toISOString()).toBe('2026-11-30T08:00:00.000Z');
    expect(nextMonday.getUTCDay()).toBe(1);
  });

  it('throws cleanly for impossible calendar dates like Feb 31', () => {
    expect(() => computeNextRunAt('0 0 31 2 *', new Date('2026-01-01T00:00:00Z'))).toThrow();
  });
});

describe('isScheduleDue', () => {
  it('returns false when schedule is disabled even if nextRunAt is in the past', () => {
    expect(
      isScheduleDue({ enabled: false, nextRunAt: new Date('2020-01-01T00:00:00Z') }),
    ).toBe(false);
  });

  it('returns true when enabled and nextRunAt is null or <= now', () => {
    const now = new Date('2026-11-28T12:00:00Z');
    expect(isScheduleDue({ enabled: true, nextRunAt: null }, now)).toBe(true);
    expect(isScheduleDue({ enabled: true, nextRunAt: now }, now)).toBe(true);
    expect(isScheduleDue({ enabled: true, nextRunAt: new Date('2026-11-28T11:59:00Z') }, now)).toBe(true);
  });

  it('returns false when enabled but nextRunAt is in the future', () => {
    const now = new Date('2026-11-28T12:00:00Z');
    expect(isScheduleDue({ enabled: true, nextRunAt: new Date('2026-11-28T12:01:00Z') }, now)).toBe(false);
  });
});
