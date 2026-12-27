import { describe, expect, it } from 'vitest';
import {
  COPILOT_STARTER_PROMPTS,
  filterSessionsByQuery,
  groupSessionsByDate,
  type CopilotSessionLike,
} from '../orchestrator/sessions';

describe('copilot session helpers', () => {
  const now = new Date(2026, 11, 27, 15, 0, 0); // Dec 27, 2026 local 15:00

  const sessions: CopilotSessionLike[] = [
    { id: 'sess-older', title: 'Old ventilator review', createdAt: new Date(2026, 10, 1, 9, 0, 0) },
    { id: 'sess-today-1', title: 'ICU tickets', createdAt: new Date(2026, 11, 27, 8, 0, 0) },
    { id: 'sess-week', title: 'Radiology PM plan', createdAt: new Date(2026, 11, 23, 12, 0, 0) },
    { id: 'sess-yesterday', title: 'HOSP-ICU-002 status', createdAt: new Date(2026, 11, 26, 18, 0, 0) },
    { id: 'sess-today-2', title: 'Eng. Omer Osman activity', createdAt: new Date(2026, 11, 27, 14, 30, 0) },
  ];

  it('groups sessions into Today, Yesterday, Last 7 days, and Older sorted newest-first', () => {
    const groups = groupSessionsByDate(sessions, now);
    expect(groups.map((g) => g.key)).toEqual(['today', 'yesterday', 'last7Days', 'older']);
    expect(groups[0].items.map((s) => s.id)).toEqual(['sess-today-2', 'sess-today-1']);
    expect(groups[1].items.map((s) => s.id)).toEqual(['sess-yesterday']);
    expect(groups[2].items.map((s) => s.id)).toEqual(['sess-week']);
    expect(groups[3].items.map((s) => s.id)).toEqual(['sess-older']);
  });

  it('omits empty buckets when there are no matching sessions', () => {
    expect(groupSessionsByDate([], now)).toEqual([]);
    const onlyToday = groupSessionsByDate([sessions[1]], now);
    expect(onlyToday.map((g) => g.key)).toEqual(['today']);
  });

  it('filters sessions case-insensitively by title or session id', () => {
    expect(filterSessionsByQuery(sessions, '  ').length).toBe(5);
    expect(filterSessionsByQuery(sessions, 'ICU').map((s) => s.id).sort()).toEqual([
      'sess-today-1',
      'sess-yesterday',
    ]);
    expect(filterSessionsByQuery(sessions, 'sess-week').map((s) => s.id)).toEqual(['sess-week']);
    expect(filterSessionsByQuery(sessions, 'nonexistent')).toEqual([]);
  });

  it('provides non-empty starter prompts with unique ids', () => {
    expect(COPILOT_STARTER_PROMPTS.length).toBeGreaterThanOrEqual(4);
    const ids = new Set(COPILOT_STARTER_PROMPTS.map((p) => p.id));
    expect(ids.size).toBe(COPILOT_STARTER_PROMPTS.length);
  });
});
