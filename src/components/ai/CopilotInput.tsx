'use client';

/**
 * BEMMS AI — Copilot Input
 *
 * Text input component with Enter to send, Shift+Enter for newline,
 * 2000 character limit, disabled while loading, and context-aware placeholders.
 */

import { useState, useRef, useCallback, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { SendHorizontal, Loader2 } from 'lucide-react';
import { useCopilot } from './CopilotProvider';

const MAX_LENGTH = 2000;

const CONTEXT_PLACEHOLDERS: Record<string, string> = {
  device: 'Ask about this device maintenance history, common issues...',
  ticket: 'Ask about similar tickets, troubleshooting steps...',
  maintenance_task: 'Ask about this maintenance procedure, parts used...',
  department: 'Ask about department equipment health...',
  general: 'Ask about equipment maintenance, procedures...',
};

export function CopilotInput() {
  const { sendMessage, isLoading, pageContext } = useCopilot();
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const placeholder =
    CONTEXT_PLACEHOLDERS[pageContext?.type || 'general'] ||
    CONTEXT_PLACEHOLDERS.general;

  const handleSend = useCallback(() => {
    if (!value.trim() || isLoading) return;
    sendMessage(value);
    setValue('');
    // Reset textarea height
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
    [handleSend]
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const newValue = e.target.value;
      if (newValue.length <= MAX_LENGTH) {
        setValue(newValue);
        // Auto-resize textarea
        const textarea = e.target;
        textarea.style.height = 'auto';
        textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
      }
    },
    []
  );

  const remaining = MAX_LENGTH - value.length;

  return (
    <div className="border-t bg-background p-3">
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
        <Button
          size="icon"
          onClick={handleSend}
          disabled={!value.trim() || isLoading}
          className="h-9 w-9 shrink-0"
        >
          {isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <SendHorizontal className="h-4 w-4" />
          )}
        </Button>
      </div>
      {remaining < 200 && (
        <p className="mt-1 text-right text-[10px] text-muted-foreground">
          {remaining} characters remaining
        </p>
      )}
    </div>
  );
}
