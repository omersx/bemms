import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({
  db: {},
}));

import {
  isNoiseHistoryMessage,
  selectConversationHistory,
  truncateHistoryContent,
  type RawHistoryMessage,
} from '../orchestrator/history';

describe('conversation history selection', () => {
  it('returns empty array for empty or zero-budget inputs', () => {
    expect(selectConversationHistory([])).toEqual([]);
    expect(selectConversationHistory([{ role: 'user', content: 'hi' }], { maxMessages: 0 })).toEqual([]);
    expect(selectConversationHistory([{ role: 'user', content: 'hi' }], { maxTotalChars: 0 })).toEqual([]);
  });

  it('orders selected turns chronologically even when DB rows arrive newest-first', () => {
    const rows: RawHistoryMessage[] = [
      { role: 'assistant', content: 'HOSP-ICU-002 is waiting for parts.', createdAt: '2026-12-28T00:02:00Z' },
      { role: 'user', content: 'Which device is waiting for parts?', createdAt: '2026-12-28T00:01:00Z' },
      { role: 'assistant', content: 'Hello! How can I help?', createdAt: '2026-12-28T00:00:10Z' },
      { role: 'user', content: 'hi', createdAt: '2026-12-28T00:00:00Z' },
    ];

    expect(selectConversationHistory(rows)).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'Hello! How can I help?' },
      { role: 'user', content: 'Which device is waiting for parts?' },
      { role: 'assistant', content: 'HOSP-ICU-002 is waiting for parts.' },
    ]);
  });

  it('enforces the maxMessages cap keeping the most recent turns', () => {
    const rows: RawHistoryMessage[] = Array.from({ length: 10 }, (_, idx) => ({
      role: idx % 2 === 0 ? 'user' : 'assistant',
      content: `msg-${idx}`,
      createdAt: new Date(1_700_000_000_000 + idx * 1000),
    }));

    const selected = selectConversationHistory(rows, { maxMessages: 4 });
    expect(selected.map((m) => m.content)).toEqual(['msg-6', 'msg-7', 'msg-8', 'msg-9']);
  });

  it('enforces the total character budget while always fitting the latest turn', () => {
    const rows: RawHistoryMessage[] = [
      { role: 'user', content: 'A'.repeat(100), createdAt: '2026-12-28T00:00:00Z' },
      { role: 'assistant', content: 'B'.repeat(100), createdAt: '2026-12-28T00:01:00Z' },
      { role: 'user', content: 'C'.repeat(80), createdAt: '2026-12-28T00:02:00Z' },
    ];

    const selected = selectConversationHistory(rows, { maxTotalChars: 190 });
    expect(selected.map((m) => m.content)).toEqual(['B'.repeat(100), 'C'.repeat(80)]);

    const singleOversized = selectConversationHistory(
      [{ role: 'assistant', content: 'Z'.repeat(500), createdAt: '2026-12-28T00:03:00Z' }],
      { maxTotalChars: 60 },
    );
    expect(singleOversized).toHaveLength(1);
    expect(singleOversized[0].content.length).toBeLessThanOrEqual(60);
    expect(singleOversized[0].content).toContain('[truncated]');
  });

  it('truncates oversized individual messages cleanly', () => {
    const short = 'Short message';
    expect(truncateHistoryContent(short, 100)).toBe(short);

    const long = 'X'.repeat(3000);
    const trimmed = truncateHistoryContent(long, 200);
    expect(trimmed.length).toBeLessThanOrEqual(200);
    expect(trimmed.endsWith('[truncated]')).toBe(true);
  });

  it('filters out non-chat roles, empty content, and fallback noise messages', () => {
    expect(isNoiseHistoryMessage('   ')).toBe(true);
    expect(isNoiseHistoryMessage('No response generated.')).toBe(true);
    expect(isNoiseHistoryMessage('No AI model provider is connected yet...')).toBe(true);
    expect(isNoiseHistoryMessage('The AI model is temporarily unavailable...')).toBe(true);
    expect(isNoiseHistoryMessage('Found 2 tickets in ICU.')).toBe(false);

    const rows: RawHistoryMessage[] = [
      { role: 'system', content: 'internal system prompt', createdAt: '2026-12-28T00:00:00Z' },
      { role: 'tool', content: '{"raw": true}', createdAt: '2026-12-28T00:01:00Z' },
      { role: 'user', content: 'hello', createdAt: '2026-12-28T00:02:00Z' },
      { role: 'assistant', content: 'No response generated.', createdAt: '2026-12-28T00:03:00Z' },
      { role: 'assistant', content: '   ', createdAt: '2026-12-28T00:04:00Z' },
      { role: 'assistant', content: 'No AI model provider is connected — running in record-search mode.', createdAt: '2026-12-28T00:05:00Z' },
      { role: 'user', content: 'Which devices are waiting for parts?', createdAt: '2026-12-28T00:06:00Z' },
    ];

    expect(selectConversationHistory(rows)).toEqual([
      { role: 'user', content: 'hello' },
      { role: 'user', content: 'Which devices are waiting for parts?' },
    ]);
  });

  it('assumes chronological order when createdAt timestamps are absent', () => {
    const rows: RawHistoryMessage[] = [
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'second' },
      { role: 'user', content: 'third' },
    ];

    expect(selectConversationHistory(rows, { maxMessages: 2 })).toEqual([
      { role: 'assistant', content: 'second' },
      { role: 'user', content: 'third' },
    ]);
  });
});
