/**
 * BEMMS AI — Cron Expression Utilities
 *
 * Lightweight, zero-dependency 5-field cron parser and next-run calculator.
 * Format: "minute hour dayOfMonth month dayOfWeek" (UTC evaluation).
 *
 * Supports:
 * - Wildcards: `*`
 * - Single values: `7`
 * - Ranges: `1-5`
 * - Steps: `*\/15`, `0-30/10`
 * - Lists: `1,15,30`
 * - Macros: `@hourly`, `@daily`, `@weekly`, `@monthly`
 */

const CRON_MACROS: Record<string, string> = {
  '@hourly': '0 * * * *',
  '@daily': '0 0 * * *',
  '@weekly': '0 0 * * 0',
  '@monthly': '0 0 1 * *',
};

export interface ParsedCron {
  expression: string;
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
  domWildcard: boolean;
  dowWildcard: boolean;
}

/**
 * Expand a single cron field into allowed integer values.
 */
function parseCronField(field: string, min: number, max: number, normalizeSevenToZero = false): Set<number> {
  const result = new Set<number>();
  const parts = field.split(',');

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) {
      throw new Error(`Empty cron segment in "${field}"`);
    }

    const slashSegments = trimmed.split('/');
    if (slashSegments.length > 2) {
      throw new Error(`Invalid step syntax "${trimmed}"`);
    }

    const [rangePart, stepPart] = slashSegments;
    const step = stepPart !== undefined ? Number(stepPart) : 1;
    if (!Number.isInteger(step) || step <= 0) {
      throw new Error(`Invalid cron step "${stepPart}"`);
    }

    let start: number;
    let end: number;

    if (rangePart === '*') {
      start = min;
      end = max;
    } else if (rangePart.includes('-')) {
      const dashSegments = rangePart.split('-');
      if (dashSegments.length !== 2) {
        throw new Error(`Invalid range "${rangePart}"`);
      }
      start = Number(dashSegments[0]);
      end = Number(dashSegments[1]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) {
        throw new Error(`Invalid range bounds "${rangePart}"`);
      }
    } else {
      const single = Number(rangePart);
      if (!Number.isInteger(single)) {
        throw new Error(`Invalid cron value "${rangePart}"`);
      }
      start = single;
      // Support "N/step" just like "N-max/step" when a step is provided
      end = stepPart !== undefined ? max : single;
    }

    if (start < min || end > max) {
      throw new Error(`Cron value "${rangePart}" out of range [${min}-${max}]`);
    }

    for (let v = start; v <= end; v += step) {
      result.add(normalizeSevenToZero && v === 7 ? 0 : v);
    }
  }

  return result;
}

/**
 * Parse and validate a 5-field cron expression.
 * Throws if invalid.
 */
export function parseCronExpression(expression: string): ParsedCron {
  const raw = expression.trim();
  const normalized = CRON_MACROS[raw.toLowerCase()] || raw;
  const fields = normalized.split(/\s+/);

  if (fields.length !== 5) {
    throw new Error(`Cron expression must have 5 fields (got ${fields.length}): "${expression}"`);
  }

  const [minField, hourField, domField, monthField, dowField] = fields;

  return {
    expression: normalized,
    minutes: parseCronField(minField, 0, 59),
    hours: parseCronField(hourField, 0, 23),
    daysOfMonth: parseCronField(domField, 1, 31),
    months: parseCronField(monthField, 1, 12),
    daysOfWeek: parseCronField(dowField, 0, 7, true),
    domWildcard: domField === '*',
    dowWildcard: dowField === '*',
  };
}

/**
 * Return true if the string is a valid 5-field cron expression (or supported macro).
 */
export function isValidCronExpression(expression: string): boolean {
  try {
    parseCronExpression(expression);
    return true;
  } catch {
    return false;
  }
}

/**
 * Standard cron day matching: if both DOM and DOW are restricted, either matches (OR);
 * if one is wildcard `*`, the other determines the match.
 */
function matchesDateUtc(parsed: ParsedCron, date: Date): boolean {
  const minute = date.getUTCMinutes();
  const hour = date.getUTCHours();
  const dom = date.getUTCDate();
  const month = date.getUTCMonth() + 1;
  const dow = date.getUTCDay();

  if (!parsed.minutes.has(minute)) return false;
  if (!parsed.hours.has(hour)) return false;
  if (!parsed.months.has(month)) return false;

  const domMatch = parsed.daysOfMonth.has(dom);
  const dowMatch = parsed.daysOfWeek.has(dow);

  if (parsed.domWildcard && parsed.dowWildcard) return true;
  if (parsed.domWildcard) return dowMatch;
  if (parsed.dowWildcard) return domMatch;
  return domMatch || dowMatch;
}

/**
 * Compute the next UTC run time strictly after `fromDate`.
 */
export function computeNextRunAt(expression: string, fromDate: Date = new Date()): Date {
  const parsed = parseCronExpression(expression);

  // Advance to the next full minute
  const cursor = new Date(fromDate.getTime());
  cursor.setUTCSeconds(0, 0);
  cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);

  // Scan up to 366 days (+1440 min leap buffer)
  const maxMinutes = 366 * 24 * 60;
  for (let i = 0; i < maxMinutes; i++) {
    if (matchesDateUtc(parsed, cursor)) {
      return cursor;
    }
    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
  }

  throw new Error(`No next run found within 366 days for cron expression "${expression}"`);
}

/**
 * Check whether an enabled schedule is due to execute at `now`.
 */
export function isScheduleDue(
  schedule: { enabled: boolean; nextRunAt: Date | null },
  now: Date = new Date(),
): boolean {
  if (!schedule.enabled) return false;
  if (!schedule.nextRunAt) return true;
  return schedule.nextRunAt.getTime() <= now.getTime();
}
