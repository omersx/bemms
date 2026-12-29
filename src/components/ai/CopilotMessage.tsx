'use client';

/**
 * BEMMS AI — Copilot Message
 *
 * Message component shared between the narrow slide-over drawer (`panel`)
 * and the full-page ChatGPT / Coding Agent workspace (`workspace`).
 * In `workspace` mode, assistant responses render cleanly without a cramped
 * card bubble so Markdown tables, citations, and tool timelines breathe.
 */

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { CopilotSources } from './CopilotSources';
import { AgentStepFeed, TypingDots } from './AgentStepFeed';
import { formatStepDuration } from './AgentStepCard';
import { CopilotMarkdown } from './CopilotMarkdown';
import { AlertTriangle, Bot, Check, Copy, User } from 'lucide-react';
import type { CopilotChatMessage } from './CopilotProvider';

interface CopilotMessageProps {
  message: CopilotChatMessage;
  /** Whether this message is currently being streamed */
  isStreaming?: boolean;
  /** Visual density: compact drawer bubble vs open full-page workspace */
  variant?: 'panel' | 'workspace';
}

export function CopilotMessageBubble({
  message,
  isStreaming,
  variant = 'panel',
}: CopilotMessageProps) {
  const isUser = message.role === 'user';
  const isWorkspace = variant === 'workspace';
  const [copied, setCopied] = useState(false);
  const t = useTranslations('copilot');

  const handleCopy = async () => {
    if (!message.content) return;
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable (non-HTTPS or permission denied)
    }
  };

  return (
    <div
      className={cn(
        'group flex gap-3',
        isUser ? 'flex-row-reverse' : 'flex-row',
        isWorkspace ? 'px-0' : 'gap-2.5 px-1',
      )}
    >
      {/* Avatar — hidden for workspace assistant replies for cleaner editorial look */}
      {(isUser || !isWorkspace) && (
        <div
          className={cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs',
            isUser
              ? 'bg-primary text-primary-foreground'
              : 'bg-muted text-muted-foreground',
          )}
        >
          {isUser ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
        </div>
      )}

      {/* Workspace assistant avatar (subtle icon aligned at top-start) */}
      {!isUser && isWorkspace && (
        <div className="mt-0.5 hidden sm:flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted/60 text-muted-foreground">
          <Bot className="h-3.5 w-3.5" />
        </div>
      )}

      {/* Content */}
      <div
        className={cn(
          'min-w-0 space-y-1',
          isUser
            ? isWorkspace
              ? 'max-w-[85%] sm:max-w-[75%] items-end'
              : 'max-w-[88%] items-end'
            : 'flex-1 items-start',
        )}
      >
        {/* User message bubble */}
        {isUser && (
          <div
            className={cn(
              'bg-primary text-primary-foreground leading-relaxed',
              isWorkspace
                ? 'rounded-2xl rounded-ee-sm px-4 py-2.5 text-[15px] shadow-xs'
                : 'rounded-xl rounded-ee-sm px-3.5 py-2.5 text-sm',
            )}
          >
            <div dir="auto" className="whitespace-pre-wrap break-words">{message.content}</div>
          </div>
        )}

        {/* Assistant message with step feed */}
        {!isUser && (
          <>
            {/* Agent activity trace — auto-collapses once answer arrives */}
            {message.steps && message.steps.length > 0 && (
              <AgentStepFeed
                steps={message.steps}
                isStreaming={isStreaming}
                hasText={Boolean(message.content)}
                latencyMs={message.latencyMs}
              />
            )}

            {/* Response text */}
            {message.content && (
              <div
                dir="auto"
                className={cn(
                  'leading-relaxed overflow-hidden py-0.5 text-foreground',
                  isWorkspace ? 'text-[15px]' : 'text-sm',
                )}
              >
                <CopilotMarkdown content={message.content} />

                {/* Sources */}
                {message.sources && message.sources.length > 0 && (
                  <CopilotSources sources={message.sources} />
                )}

                {/* Limitations */}
                {message.limitations && message.limitations.length > 0 && (
                  <div className="mt-2.5 rounded-md border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30 p-2.5">
                    <div className="flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="h-3 w-3" />
                      {t('message.dataLimitations')}
                    </div>
                    <ul className="mt-1 space-y-0.5 text-xs text-amber-600 dark:text-amber-500">
                      {message.limitations.map((limit, i) => (
                        <li key={i} className="leading-snug">• {limit}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Footer actions & metadata */}
                {!isStreaming && (
                  <div
                    className={cn(
                      'mt-2 flex items-center gap-2 text-[11px] text-muted-foreground',
                      isWorkspace && 'opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity',
                    )}
                  >
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-muted hover:text-foreground transition-colors"
                      title={t('message.copyResponse')}
                    >
                      {copied ? (
                        <>
                          <Check className="h-3 w-3" />
                          <span>{t('message.copied')}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          {isWorkspace && <span>{t('message.copy')}</span>}
                        </>
                      )}
                    </button>

                    {message.modelId && (
                      <span dir="ltr" className="truncate max-w-[200px]">{message.modelId}</span>
                    )}
                    {message.latencyMs != null && (
                      <span dir="ltr" className="shrink-0 font-mono">
                        {formatStepDuration(message.latencyMs)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Typing indicator when assistant message exists before text starts */}
            {isStreaming && !message.content && (
              <div
                className={cn(
                  'inline-flex items-center text-sm',
                  isWorkspace
                    ? 'py-1.5'
                    : 'rounded-xl rounded-es-sm bg-muted px-3.5 py-2.5',
                )}
              >
                <TypingDots />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
