'use client';

/**
 * BEMMS AI — Copilot History Rail
 *
 * Shared session list sidebar rendered inline on desktop (`lg+`) and inside
 * a slide-out Sheet on tablet/mobile viewports. Groups conversations by date
 * with instant title search and per-session archive actions.
 */

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Archive, MessageSquare, MessageSquarePlus, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  filterSessionsByQuery,
  groupSessionsByDate,
} from '@/lib/ai/orchestrator/sessions';
import { useCopilot } from './CopilotProvider';

interface CopilotHistoryRailProps {
  /** Called after selecting or starting a chat (used to close the mobile Sheet) */
  onAction?: () => void;
  className?: string;
}

export function CopilotHistoryRail({ onAction, className }: CopilotHistoryRailProps) {
  const {
    sessions,
    sessionId,
    refreshSessions,
    loadSession,
    newSession,
    archiveSessionById,
  } = useCopilot();
  const [query, setQuery] = useState('');
  const t = useTranslations('copilot');

  useEffect(() => {
    refreshSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groups = useMemo(() => {
    const filtered = filterSessionsByQuery(sessions, query);
    return groupSessionsByDate(filtered);
  }, [sessions, query]);

  const handleNewChat = () => {
    newSession();
    onAction?.();
  };

  const handleSelectSession = async (id: string) => {
    await loadSession(id);
    onAction?.();
  };

  return (
    <div className={cn('flex h-full flex-col bg-card/50', className)}>
      {/* Top actions */}
      <div className="shrink-0 space-y-2.5 p-3 border-b border-border/70">
        <Button
          type="button"
          onClick={handleNewChat}
          className="w-full justify-start gap-2 h-10 rounded-xl"
          variant="default"
        >
          <MessageSquarePlus className="h-4 w-4 shrink-0" />
          <span className="truncate text-sm font-medium">{t('history.newChat')}</span>
        </Button>

        <div className="relative">
          <Search className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('history.searchPlaceholder')}
            className="h-9 ps-8 pe-7 text-xs bg-background/70 rounded-lg"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute end-2 top-2 text-muted-foreground hover:text-foreground"
              aria-label={t('history.clearSearch')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Grouped session list */}
      <div className="flex-1 overflow-y-auto overscroll-contain p-2 space-y-4">
        {groups.length === 0 ? (
          <div className="px-3 py-10 text-center">
            <MessageSquare className="mx-auto mb-2 h-6 w-6 text-muted-foreground/50" />
            <p className="text-xs text-muted-foreground">
              {query.trim() ? t('history.noMatches') : t('history.noSavedChats')}
            </p>
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.key} className="space-y-1">
              <div className="px-2.5 pb-0.5 text-[11px] font-medium text-muted-foreground/80">
                {t(`history.groups.${group.key}`)}
              </div>

              {group.items.map((session) => {
                const isActive = session.id === sessionId;
                return (
                  <div
                    key={session.id}
                    className={cn(
                      'group flex items-center gap-1 rounded-lg transition-colors',
                      isActive
                        ? 'bg-muted text-foreground'
                        : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => void handleSelectSession(session.id)}
                      title={session.title || undefined}
                      className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-start text-sm min-h-[40px]"
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-65" />
                      <span dir="auto" className="truncate">
                        {session.title || t('history.chatFallback', { id: session.id.slice(0, 8) })}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void archiveSessionById(session.id);
                      }}
                      className="me-1.5 flex lg:hidden lg:group-hover:flex lg:group-focus-within:flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground transition-colors"
                      title={t('history.archiveChat')}
                      aria-label={t('history.archiveChat')}
                    >
                      <Archive className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
