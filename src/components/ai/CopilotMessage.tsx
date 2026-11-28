'use client';

/**
 * BEMMS AI — Copilot Message
 *
 * Message bubble component with agent-style step feed.
 * For assistant messages, shows the step feed (thinking, tools, search)
 * above the response text. Renders sources and limitations inline.
 */

import { cn } from '@/lib/utils';
import { CopilotSources } from './CopilotSources';
import { AgentStepFeed } from './AgentStepFeed';
import { AlertTriangle, Bot, User } from 'lucide-react';
import type { CopilotChatMessage } from './CopilotProvider';

interface CopilotMessageProps {
  message: CopilotChatMessage;
  /** Whether this message is currently being streamed */
  isStreaming?: boolean;
}

export function CopilotMessageBubble({ message, isStreaming }: CopilotMessageProps) {
  const isUser = message.role === 'user';

  return (
    <div
      className={cn(
        'flex gap-2.5 px-1',
        isUser ? 'flex-row-reverse' : 'flex-row'
      )}
    >
      {/* Avatar */}
      <div
        className={cn(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs',
          isUser
            ? 'bg-primary text-primary-foreground'
            : 'bg-muted text-muted-foreground'
        )}
      >
        {isUser ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
      </div>

      {/* Content */}
      <div className={cn('max-w-[88%] space-y-1', isUser ? 'items-end' : 'items-start')}>
        {/* User message bubble */}
        {isUser && (
          <div className="rounded-xl rounded-br-sm bg-primary px-3.5 py-2.5 text-sm leading-relaxed text-primary-foreground">
            <div className="whitespace-pre-wrap break-words">{message.content}</div>
          </div>
        )}

        {/* Assistant message with step feed */}
        {!isUser && (
          <>
            {/* Agent step feed — shows thinking, tool calls, search results */}
            {message.steps && message.steps.length > 0 && (
              <AgentStepFeed steps={message.steps} isStreaming={isStreaming} />
            )}

            {/* Response text */}
            {message.content && (
              <div className="rounded-xl rounded-bl-sm bg-muted px-3.5 py-2.5 text-sm leading-relaxed">
                <div className="whitespace-pre-wrap break-words">{message.content}</div>

                {/* Sources */}
                {message.sources && message.sources.length > 0 && (
                  <CopilotSources sources={message.sources} />
                )}

                {/* Limitations */}
                {message.limitations && message.limitations.length > 0 && (
                  <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30 p-2">
                    <div className="flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="h-3 w-3" />
                      Data Limitations
                    </div>
                    <ul className="mt-1 space-y-0.5 text-xs text-amber-600 dark:text-amber-500">
                      {message.limitations.map((limit, i) => (
                        <li key={i} className="leading-snug">• {limit}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Metadata (latency, model) */}
                {message.latencyMs != null && (
                  <div className="mt-1.5 flex items-center gap-2 text-[10px] text-muted-foreground">
                    {message.modelId && <span>{message.modelId}</span>}
                    <span>{message.latencyMs}ms</span>
                  </div>
                )}
              </div>
            )}

            {/* Streaming cursor when text hasn't started yet */}
            {isStreaming && !message.content && (
              <div className="rounded-xl rounded-bl-sm bg-muted px-3.5 py-2.5 text-sm">
                <span className="inline-block w-1.5 h-4 bg-foreground/60 animate-pulse" />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
