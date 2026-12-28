/**
 * BEMMS AI — Same-Chat Conversation History Window
 *
 * Loads and budgets recent `user` / `assistant` turns from `agent_messages`
 * for the active `sessionId` so Copilot supports natural multi-turn follow-ups
 * ("who reported that?", "what about its maintenance?") while staying isolated
 * per chat session and keeping token usage bounded.
 *
 * Uses the existing `idx_agent_messages_session` index on `(session_id, created_at)`.
 */

import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { agentMessages } from '@/lib/db/schema';
import type { ModelMessage } from '../providers/types';

export const HISTORY_DEFAULTS = {
  maxMessages: 12,
  maxTotalChars: 12_000,
  maxMessageChars: 2_500,
  dbFetchLimit: 24,
} as const;

export interface RawHistoryMessage {
  role: string;
  content: string;
  createdAt?: Date | string;
}

export interface HistoryBudgetOptions {
  maxMessages?: number;
  maxTotalChars?: number;
  maxMessageChars?: number;
}

const TRUNCATION_SUFFIX = '\n... [truncated]';

const NOISE_PREFIXES = [
  'no response generated.',
  'no ai model provider is connected',
  'the ai model is temporarily unavailable',
] as const;

/**
 * Exclude empty turns and synthetic fallback boilerplate so old errors do not
 * pollute future model reasoning.
 */
export function isNoiseHistoryMessage(content: string): boolean {
  const normalized = content.trim().toLowerCase();
  if (!normalized) return true;
  return NOISE_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

/**
 * Cap an oversized single message while keeping its opening context intact.
 */
export function truncateHistoryContent(content: string, maxChars: number): string {
  const trimmed = content.trim();
  if (maxChars <= 0 || trimmed.length <= maxChars) return trimmed;
  if (maxChars <= TRUNCATION_SUFFIX.length) return trimmed.slice(0, maxChars);
  return `${trimmed.slice(0, maxChars - TRUNCATION_SUFFIX.length).trimEnd()}${TRUNCATION_SUFFIX}`;
}

function getTimestamp(msg: RawHistoryMessage): number | null {
  if (!msg.createdAt) return null;
  const date = msg.createdAt instanceof Date ? msg.createdAt : new Date(msg.createdAt);
  const ts = date.getTime();
  return Number.isNaN(ts) ? null : ts;
}

/**
 * Pure selector that picks the most recent clean `user` / `assistant` turns
 * within both message-count and character budgets, returning them in
 * chronological order (oldest → newest) for the LLM.
 *
 * When `createdAt` is omitted, `rows` is assumed to be ordered oldest → newest.
 */
export function selectConversationHistory(
  rows: RawHistoryMessage[],
  options: HistoryBudgetOptions = {},
): ModelMessage[] {
  const maxMessages = options.maxMessages ?? HISTORY_DEFAULTS.maxMessages;
  const maxTotalChars = options.maxTotalChars ?? HISTORY_DEFAULTS.maxTotalChars;
  const maxMessageChars = options.maxMessageChars ?? HISTORY_DEFAULTS.maxMessageChars;

  if (rows.length === 0 || maxMessages <= 0 || maxTotalChars <= 0) {
    return [];
  }

  // Sort newest-first when timestamps are present; otherwise reverse assumed chronological input
  const hasTimestamps = rows.some((r) => getTimestamp(r) !== null);
  const newestFirst = hasTimestamps
    ? [...rows].sort((a, b) => (getTimestamp(b) ?? 0) - (getTimestamp(a) ?? 0))
    : [...rows].reverse();

  const selectedNewestFirst: ModelMessage[] = [];
  let usedChars = 0;

  for (const row of newestFirst) {
    if (selectedNewestFirst.length >= maxMessages) break;
    if (row.role !== 'user' && row.role !== 'assistant') continue;
    if (isNoiseHistoryMessage(row.content)) continue;

    const content = truncateHistoryContent(row.content, maxMessageChars);
    if (!content) continue;

    if (usedChars + content.length > maxTotalChars) {
      // Always keep at least the single most recent turn if possible (trimmed to remaining budget)
      if (selectedNewestFirst.length === 0) {
        const fitted = truncateHistoryContent(content, maxTotalChars);
        if (fitted) {
          selectedNewestFirst.push({ role: row.role, content: fitted });
        }
      }
      break;
    }

    selectedNewestFirst.push({ role: row.role, content });
    usedChars += content.length;
  }

  return selectedNewestFirst.reverse();
}

/**
 * Load recent prior `user` / `assistant` turns for an authorized session.
 * Call BEFORE inserting the current user message so it is never duplicated.
 */
export async function loadConversationHistory(
  sessionId: string,
  options: HistoryBudgetOptions = {},
): Promise<ModelMessage[]> {
  const fetchLimit = Math.max(
    options.maxMessages ?? HISTORY_DEFAULTS.maxMessages,
    HISTORY_DEFAULTS.dbFetchLimit,
  );

  const rows = await db
    .select({
      role: agentMessages.role,
      content: agentMessages.content,
      createdAt: agentMessages.createdAt,
    })
    .from(agentMessages)
    .where(
      and(
        eq(agentMessages.sessionId, sessionId),
        inArray(agentMessages.role, ['user', 'assistant']),
      ),
    )
    .orderBy(desc(agentMessages.createdAt))
    .limit(fetchLimit);

  return selectConversationHistory(rows, options);
}
