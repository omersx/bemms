'use client';

/**
 * BEMMS AI — Copilot Panel
 *
 * Slide-out panel from the right side containing the copilot chat.
 * Uses shadcn Sheet component with auto-scroll, session management,
 * and streaming message support.
 */

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Sparkles, Archive, MessageSquarePlus, AlertTriangle, ArrowRight, Bot, Maximize2 } from 'lucide-react';
import { COPILOT_STARTER_PROMPTS } from '@/lib/ai/orchestrator/sessions';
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
    modelConfigured,
    canConfigure,
    sendMessage,
  } = useCopilot();

  const scrollRef = useRef<HTMLDivElement>(null);
  const isAutoScrolling = useRef(true);

  // Auto-scroll to bottom when new content or loading indicator appears
  useEffect(() => {
    if (isAutoScrolling.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, activeSteps, isLoading]);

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
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                asChild
                title="Open full page"
              >
                <Link href="/copilot" onClick={closePanel}>
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span className="sr-only">Open full page</span>
                </Link>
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

        {!modelConfigured && (
          <div className="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs">
            <div className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>
                No AI model provider connected — running in record-search mode.
                {!canConfigure && ' Ask a system administrator to connect one.'}
              </span>
            </div>
            {canConfigure && (
              <Link
                href="/admin/copilot"
                onClick={closePanel}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-500/40 bg-background/80 px-2 py-1 font-medium text-amber-800 hover:bg-background dark:text-amber-300 transition-colors"
              >
                Connect model
                <ArrowRight className="h-3 w-3" />
              </Link>
            )}
          </div>
        )}

        {/* Messages area */}
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto"
        >
          <div className="space-y-4 p-4">
            {messages.length === 0 && !isLoading && (
              <EmptyState onSelectPrompt={(prompt) => void sendMessage(prompt)} />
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

            {/* Instant typing indicator & live steps before assistant text starts */}
            {isLoading && messages[messages.length - 1]?.role === 'user' && (
              <div className="flex gap-2.5 px-1">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground text-xs">
                  <Bot className="h-3.5 w-3.5" />
                </div>
                <div className="min-w-0 max-w-[88%] flex items-center min-h-7">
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

function EmptyState({ onSelectPrompt }: { onSelectPrompt: (prompt: string) => void }) {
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
        {COPILOT_STARTER_PROMPTS.slice(0, 3).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectPrompt(item.prompt)}
            className="rounded-md border px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors text-start"
          >
            {item.title}
          </button>
        ))}
      </div>
    </div>
  );
}
