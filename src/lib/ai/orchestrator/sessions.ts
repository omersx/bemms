/**
 * BEMMS AI — Copilot Session Grouping & Starter Prompt Helpers
 *
 * Pure, framework-free helpers shared by the slide-over Copilot drawer and
 * the full-page `/copilot` workspace.
 */

export interface CopilotSessionLike {
  id: string;
  title: string | null;
  createdAt: Date | string;
  updatedAt?: Date | string;
}

export type SessionGroupKey = 'today' | 'yesterday' | 'last7Days' | 'older';

export interface SessionGroup<T extends CopilotSessionLike> {
  key: SessionGroupKey;
  label: string;
  items: T[];
}

export interface CopilotStarterPrompt {
  id: string;
  title: string;
  prompt: string;
  category: 'tickets' | 'devices' | 'engineers' | 'manuals';
}

export const COPILOT_STARTER_PROMPTS: CopilotStarterPrompt[] = [
  {
    id: 'latest-ticket',
    title: 'Latest issue report',
    prompt: 'What is the latest device issue report and who resolved or is assigned to it?',
    category: 'tickets',
  },
  {
    id: 'waiting-parts',
    title: 'Devices waiting for parts',
    prompt: 'Which devices are waiting for parts right now?',
    category: 'devices',
  },
  {
    id: 'frequent-devices',
    title: 'Most frequent ticket devices',
    prompt: 'Which device has the most frequent report tickets?',
    category: 'tickets',
  },
  {
    id: 'engineers-duty',
    title: 'Engineers on duty & on call',
    prompt: 'List all engineers on duty or on call right now',
    category: 'engineers',
  },
];

const GROUP_LABELS: Record<SessionGroupKey, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  last7Days: 'Last 7 days',
  older: 'Older',
};

const GROUP_ORDER: SessionGroupKey[] = ['today', 'yesterday', 'last7Days', 'older'];

function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function getSessionTimestamp(session: CopilotSessionLike): Date {
  const raw = session.updatedAt ?? session.createdAt;
  const parsed = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(parsed.getTime()) ? new Date(0) : parsed;
}

/**
 * Filter sessions by a case-insensitive title or short-ID query.
 */
export function filterSessionsByQuery<T extends CopilotSessionLike>(
  sessions: T[],
  query: string,
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return sessions;

  return sessions.filter((s) => {
    const title = (s.title ?? '').toLowerCase();
    return title.includes(needle) || s.id.toLowerCase().includes(needle);
  });
}

/**
 * Group sessions into Today / Yesterday / Last 7 days / Older buckets,
 * sorted newest-first within each group.
 */
export function groupSessionsByDate<T extends CopilotSessionLike>(
  sessions: T[],
  now: Date = new Date(),
): SessionGroup<T>[] {
  const todayStart = startOfLocalDay(now);
  const dayMs = 86_400_000;
  const yesterdayStart = todayStart - dayMs;
  const weekStart = todayStart - 6 * dayMs;

  const buckets: Record<SessionGroupKey, T[]> = {
    today: [],
    yesterday: [],
    last7Days: [],
    older: [],
  };

  const sorted = [...sessions].sort(
    (a, b) => getSessionTimestamp(b).getTime() - getSessionTimestamp(a).getTime(),
  );

  for (const session of sorted) {
    const ts = getSessionTimestamp(session).getTime();
    if (ts >= todayStart) {
      buckets.today.push(session);
    } else if (ts >= yesterdayStart) {
      buckets.yesterday.push(session);
    } else if (ts >= weekStart) {
      buckets.last7Days.push(session);
    } else {
      buckets.older.push(session);
    }
  }

  return GROUP_ORDER.filter((key) => buckets[key].length > 0).map((key) => ({
    key,
    label: GROUP_LABELS[key],
    items: buckets[key],
  }));
}
