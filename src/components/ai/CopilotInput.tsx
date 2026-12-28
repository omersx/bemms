'use client';

/**
 * BEMMS AI — Copilot Input
 *
 * Text input component with Enter to send, Shift+Enter for newline,
 * 2000 character limit, Stop button while streaming, and context-aware
 * placeholders. Supports both compact drawer (`panel`) and floating
 * full-page (`workspace`) variants.
 */

import { useState, useRef, useCallback, useEffect, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ArrowUp, SendHorizontal, Square } from 'lucide-react';
import { useCopilot } from './CopilotProvider';

const MAX_LENGTH = 2000;

const CONTEXT_PLACEHOLDERS: Record<string, string> = {
  device: 'Ask about this device...',
  ticket: 'Ask about this ticket...',
  maintenance_task: 'Ask about this task...',
  department: 'Ask about this department...',
  general: 'Ask BEMMS Copilot...',
};

const DESKTOP_CONTEXT_PLACEHOLDERS: Record<string, string> = {
  device: 'Ask about this device maintenance history, common issues...',
  ticket: 'Ask about similar tickets, troubleshooting steps...',
  maintenance_task: 'Ask about this maintenance procedure, parts used...',
  department: 'Ask about department equipment health...',
  general: 'Ask about devices, tickets, engineers, or manuals...',
};

interface CopilotInputProps {
  variant?: 'panel' | 'workspace';
}

export function CopilotInput({ variant = 'panel' }: CopilotInputProps) {
  const { sendMessage, stopStreaming, isLoading, pageContext } = useCopilot();
  const [value, setValue] = useState('');
  const [isWide, setIsWide] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isWorkspace = variant === 'workspace';

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 640px)');
    const sync = () => setIsWide(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const contextKey = pageContext?.type || 'general';
  const placeholder =
    isWide && isWorkspace
      ? DESKTOP_CONTEXT_PLACEHOLDERS[contextKey] || DESKTOP_CONTEXT_PLACEHOLDERS.general
      : CONTEXT_PLACEHOLDERS[contextKey] || CONTEXT_PLACEHOLDERS.general;

  const handleSend = useCallback(() => {
    if (!value.trim() || isLoading) return;
    sendMessage(value);
    setValue('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  }, [value, isLoading, sendMessage]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const newValue = e.target.value;
      if (newValue.length <= MAX_LENGTH) {
        setValue(newValue);
        const textarea = e.target;
        textarea.style.height = 'auto';
        const maxHeight = isWorkspace ? 180 : 120;
        textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
      }
    },
    [isWorkspace],
  );

  const remaining = MAX_LENGTH - value.length;

  if (isWorkspace) {
    return (
      <div className="shrink-0 px-3 sm:px-6 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))] bg-gradient-to-t from-background via-background to-background/80">
        <div className="mx-auto w-full max-w-3xl">
          <div className="flex items-end gap-2 rounded-2xl border border-border bg-card px-3 py-2 shadow-sm focus-within:ring-1 focus-within:ring-ring transition-shadow">
            <textarea
              ref={textareaRef}
              value={value}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              disabled={isLoading}
              rows={1}
              className="flex-1 resize-none bg-transparent px-1.5 py-2 text-sm sm:text-[15px] leading-relaxed placeholder:text-muted-foreground focus:outline-none disabled:opacity-60"
              style={{ minHeight: '40px', maxHeight: '180px' }}
            />

            {isLoading ? (
              <Button
                type="button"
                size="icon"
                variant="secondary"
                onClick={stopStreaming}
                className="h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 rounded-xl"
                title="Stop generating"
                aria-label="Stop generating"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </Button>
            ) : (
              <Button
                type="button"
                size="icon"
                onClick={handleSend}
                disabled={!value.trim()}
                className="h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 rounded-xl"
                title="Send message"
                aria-label="Send message"
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
            )}
          </div>

          <div
            className={cn(
              'mt-1.5 items-center justify-between px-2 text-[11px] text-muted-foreground',
              remaining < 250 ? 'flex' : 'hidden sm:flex',
            )}
          >
            <span className="hidden sm:inline truncate">
              Enter to send · Shift+Enter for new line
            </span>
            {remaining < 250 && (
              <span className={cn('ms-auto shrink-0 font-mono', remaining < 50 && 'text-destructive')}>
                {remaining} left
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="border-t bg-background p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      <div className="flex items-end gap-2">
        <textarea
          ref={textareaRef}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={isLoading}
          rows={1}
          className="flex-1 resize-none rounded-lg border bg-muted/30 px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50"
          style={{ minHeight: '36px', maxHeight: '120px' }}
        />
        {isLoading ? (
          <Button
            type="button"
            size="icon"
            variant="secondary"
            onClick={stopStreaming}
            className="h-9 w-9 shrink-0"
            title="Stop generating"
            aria-label="Stop generating"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </Button>
        ) : (
          <Button
            type="button"
            size="icon"
            onClick={handleSend}
            disabled={!value.trim()}
            className="h-9 w-9 shrink-0"
            title="Send message"
            aria-label="Send message"
          >
            <SendHorizontal className="h-4 w-4" />
          </Button>
        )}
      </div>
      {remaining < 200 && (
        <p className="mt-1 text-end text-[10px] text-muted-foreground">
          {remaining} characters remaining
        </p>
      )}
    </div>
  );
}
