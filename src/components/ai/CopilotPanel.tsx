'use client';

/**
 * BEMMS AI — Copilot Panel
 *
 * Slide-out panel from the right side containing the copilot chat.
 * Uses shadcn Sheet component with auto-scroll, session management,
 * and streaming message support.
 */

import { useEffect, useRef } from 'react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Sparkles, Archive, MessageSquarePlus } from 'lucide-react';
import { useCopilot } from './CopilotProvider';
import { CopilotMessageBubble } from './CopilotMessage';
import { CopilotInput } from './CopilotInput';
import { CopilotSessionList } from './CopilotSessionList';
import { AgentStepFeed } from './AgentStepFeed';

export function CopilotPanel() {
  const {
    isOpen,
    closePanel,
    messages,
    isLoading,
    activeSteps,
    sessionId,
    newSession,
    archiveSession,
    pageContext,
  } = useCopilot();

  const scrollRef = useRef<HTMLDivElement>(null);
  const isAutoScrolling = useRef(true);

  // Auto-scroll to bottom when new content arrives
  useEffect(() => {
    if (isAutoScrolling.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, activeSteps]);

  // Track if user has scrolled up (disable auto-scroll)
  const handleScroll = () => {
    if (!scrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    isAutoScrolling.current = scrollHeight - scrollTop - clientHeight < 60;
  };

  const contextLabel = pageContext?.label || pageContext?.type || 'General';

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && closePanel()}>
      <SheetContent
        side="right"
        className="flex flex-col w-full sm:max-w-md p-0 gap-0"
      >
        {/* Header */}
        <SheetHeader className="border-b px-4 py-3 space-y-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <SheetTitle className="text-base">Engineering Copilot</SheetTitle>
            </div>
            <div className="flex items-center gap-1">
              <CopilotSessionList />
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={newSession}
                title="New session"
              >
                <MessageSquarePlus className="h-4 w-4" />
              </Button>
              {sessionId && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground"
                  onClick={archiveSession}
                  title="Archive session"
                >
                  <Archive className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
          <SheetDescription className="text-xs text-muted-foreground mt-0.5">
            Context: {contextLabel}
          </SheetDescription>
        </SheetHeader>

        {/* Messages area */}
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto"
        >
          <div className="space-y-4 p-4">
            {messages.length === 0 && !isLoading && (
              <EmptyState />
            )}

            {messages.map((msg, index) => {
              const isLastAssistant =
                msg.role === 'assistant' &&
                index === messages.length - 1 &&
                isLoading;

              return (
                <CopilotMessageBubble
                  key={msg.id}
                  message={msg}
                  isStreaming={isLastAssistant}
                />
              );
            })}

            {/* Active steps for a message that hasn't received text yet */}
            {isLoading && activeSteps.length > 0 && !messages.some((m) => m.role === 'assistant' && m.steps && m.steps.length > 0 && m.id === messages[messages.length - 1]?.id) && (
              <div className="flex gap-2.5 px-1">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground text-xs">
                  <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                </div>
                <div className="max-w-[88%]">
                  <AgentStepFeed steps={activeSteps} isStreaming />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Input */}
        <CopilotInput />
      </SheetContent>
    </Sheet>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <div className="rounded-full bg-primary/10 p-4 mb-4">
        <Sparkles className="h-8 w-8 text-primary" />
      </div>
      <h3 className="text-sm font-semibold mb-1">Engineering Copilot</h3>
      <p className="text-xs text-muted-foreground max-w-[260px] leading-relaxed">
        Ask about equipment maintenance history, failure patterns,
        troubleshooting steps, or past repair procedures.
      </p>
      <div className="mt-4 grid gap-1.5 w-full max-w-[280px]">
        {[
          'What issues has this device had?',
          'Show maintenance history',
          'Common failure patterns',
        ].map((suggestion) => (
          <button
            key={suggestion}
            className="rounded-md border px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors text-left"
          >
            {suggestion}
          </button>
        ))}
      </div>
    </div>
  );
}
