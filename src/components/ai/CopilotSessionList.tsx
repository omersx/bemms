'use client';

/**
 * BEMMS AI — Copilot Session List
 *
 * Dropdown showing previous copilot sessions for quick navigation.
 */

import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { History, MessageSquarePlus } from 'lucide-react';
import { useCopilot } from './CopilotProvider';

export function CopilotSessionList() {
  const { sessions, refreshSessions, loadSession, newSession, sessionId } = useCopilot();

  useEffect(() => {
    refreshSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-7 w-7">
          <History className="h-4 w-4" />
          <span className="sr-only">Session history</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-xs">Sessions</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={newSession}
          className="gap-2 cursor-pointer"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
          <span className="text-sm">New Session</span>
        </DropdownMenuItem>
        {sessions.length > 0 && <DropdownMenuSeparator />}
        {sessions.map((s) => (
          <DropdownMenuItem
            key={s.id}
            onClick={() => loadSession(s.id)}
            className={`gap-2 cursor-pointer ${s.id === sessionId ? 'bg-muted' : ''}`}
          >
            <div className="flex-1 min-w-0">
              <p className="text-sm truncate">
                {s.title || `Session ${s.id.slice(0, 8)}`}
              </p>
              <p className="text-[10px] text-muted-foreground">
                {new Date(s.createdAt).toLocaleDateString()}
              </p>
            </div>
          </DropdownMenuItem>
        ))}
        {sessions.length === 0 && (
          <div className="px-2 py-3 text-center text-xs text-muted-foreground">
            No previous sessions
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
