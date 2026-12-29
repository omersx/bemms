'use client';

/**
 * BEMMS AI — Agent Step Feed (Collapsible Activity Trace)
 *
 * ChatGPT / Claude / Coding Agent style activity disclosure:
 * - While running: shows one live status line with a subtle spinner and elapsed timer.
 * - Once complete (or once answer text begins streaming): auto-collapses into a
 *   quiet single-line summary (`Thought for 2.4s · 2 tools`) that expands into a
 *   thin vertical timeline on click.
 * - `approval_proposed` cards and `error` notices always render OUTSIDE the
 *   collapsed trace so actionable items are never hidden.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, ChevronRight, Loader2, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AgentStepCard, formatStepDuration, formatToolLabel } from './AgentStepCard';
import { ToolApproval } from './ToolApproval';
import {
  cleanRunningLabel,
  collapseActivitySteps,
} from '@/lib/ai/orchestrator/activity';
import type { AgentStep } from '@/lib/ai/orchestrator/types';

export { collapseActivitySteps };

interface AgentStepFeedProps {
  steps: AgentStep[];
  /** Whether the agent is still processing */
  isStreaming?: boolean;
  /** Whether assistant response text has already started rendering */
  hasText?: boolean;
  /** Final server-reported latency in ms */
  latencyMs?: number;
}

const TRACE_STEP_TYPES = new Set([
  'thinking',
  'scope_resolved',
  'tool_start',
  'tool_end',
  'analyzing',
  'agent_delegation',
  'agent_result',
]);

/**
 * Three-dot animated typing indicator (ChatGPT / Coding Agent style).
 */
export function TypingDots({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex items-center gap-0.5 align-middle', className)}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/75 animate-bounce [animation-delay:0ms] [animation-duration:1s] motion-reduce:animate-pulse" />
      <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/75 animate-bounce [animation-delay:150ms] [animation-duration:1s] motion-reduce:animate-pulse" />
      <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/75 animate-bounce [animation-delay:300ms] [animation-duration:1s] motion-reduce:animate-pulse" />
    </span>
  );
}

export function AgentStepFeed({
  steps,
  isStreaming = false,
  hasText = false,
  latencyMs,
}: AgentStepFeedProps) {
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const startRef = useRef<number>(Date.now());
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const t = useTranslations('copilot');

  const isRunningTrace = isStreaming && !hasText;

  // Tick elapsed timer gently while running before answer text appears
  useEffect(() => {
    if (!isRunningTrace) return;
    startRef.current = Date.now();
    const timer = setInterval(() => {
      setElapsedMs(Date.now() - startRef.current);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRunningTrace]);

  const { traceSteps, approvalSteps, errorSteps, toolCount, activeLabel } = useMemo(() => {
    const rawTrace = steps.filter((s) => TRACE_STEP_TYPES.has(s.type));
    const approvals = steps.filter((s) => s.type === 'approval_proposed');
    const errors = steps.filter((s) => s.type === 'error');
    const collapsed = collapseSteps(rawTrace);

    const tools = collapsed.filter((s) => s.type === 'tool_end' || s.type === 'tool_start').length;
    const last = collapsed[collapsed.length - 1];

    let label = t('activity.thinking');
    if (last) {
      switch (last.type) {
        case 'tool_start':
          label = last.description || formatToolLabel(last.tool);
          break;
        case 'tool_end':
          label = t('activity.reviewed', { tool: formatToolLabel(last.tool) });
          break;
        case 'analyzing':
          label = last.message;
          break;
        case 'thinking':
          label = last.message;
          break;
        case 'agent_delegation':
          label = t('activity.delegatingTo', { agentName: last.agentName });
          break;
        case 'agent_result':
          label = t('activity.agentFinished', { agentName: last.agentName });
          break;
        case 'scope_resolved':
          label = t('activity.thinking');
          break;
      }
    }

    return {
      traceSteps: collapsed,
      approvalSteps: approvals,
      errorSteps: errors,
      toolCount: tools,
      activeLabel: label,
    };
  }, [steps, t]);

  const isExpanded = userExpanded ?? false;

  // Build concise summary label once finished (or while response text streams)
  const durationMs = latencyMs ?? (elapsedMs > 0 ? elapsedMs : 0);
  const doneParts: string[] = [];
  if (durationMs >= 1000) {
    doneParts.push(t('activity.thoughtFor', { duration: formatStepDuration(durationMs) }));
  } else {
    doneParts.push(t('activity.thought'));
  }
  if (toolCount > 0) {
    doneParts.push(t('activity.toolsCount', { count: toolCount }));
  }
  const doneSummary = doneParts.join(' · ');

  if (
    !isRunningTrace &&
    traceSteps.length === 0 &&
    approvalSteps.length === 0 &&
    errorSteps.length === 0
  ) {
    return null;
  }

  const runningLabelText = cleanRunningLabel(activeLabel);

  return (
    <div className="space-y-1.5 mb-1.5 min-w-0">
      {/* Instant typing indicator before the first visible step arrives */}
      {isRunningTrace && traceSteps.length === 0 && (
        <div
          role="status"
          aria-live="polite"
          className="inline-flex max-w-full items-center gap-2 py-1 pe-2 text-xs text-muted-foreground"
        >
          <TypingDots />
          <span className="truncate font-medium text-foreground/80">{t('activity.thinking')}</span>
          {elapsedMs >= 1000 && (
            <span dir="ltr" className="shrink-0 font-mono text-[10px] text-muted-foreground/70">
              {formatStepDuration(elapsedMs)}
            </span>
          )}
        </div>
      )}

      {/* Compact collapsible activity disclosure */}
      {traceSteps.length > 0 && (
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => setUserExpanded(!isExpanded)}
            aria-expanded={isExpanded}
            className={cn(
              'group inline-flex max-w-full items-center gap-1.5 rounded-md py-1 pe-2 text-xs text-muted-foreground hover:text-foreground transition-colors',
            )}
          >
            {isRunningTrace ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
            ) : (
              <Sparkles className="h-3 w-3 shrink-0 text-muted-foreground/80" />
            )}

            <span
              className={cn(
                'truncate font-medium',
                isRunningTrace && 'text-foreground/80',
              )}
            >
              {isRunningTrace ? runningLabelText : doneSummary}
            </span>

            {isRunningTrace && (
              <TypingDots className="ms-0.5 shrink-0" />
            )}

            {isRunningTrace && elapsedMs >= 1000 && (
              <span dir="ltr" className="shrink-0 font-mono text-[10px] text-muted-foreground/70">
                {formatStepDuration(elapsedMs)}
              </span>
            )}

            <span className="shrink-0 text-muted-foreground/60 group-hover:text-foreground transition-colors">
              {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3 rtl:rotate-180" />}
            </span>
          </button>

          {isExpanded && (
            <div className="mt-1 ms-1.5 border-s border-border/70 ps-3 space-y-1 py-0.5 animate-in fade-in duration-150">
              {traceSteps.map((step, index) => (
                <AgentStepCard
                  key={`trace-${index}-${step.type}`}
                  step={step}
                  isActive={isRunningTrace && index === traceSteps.length - 1}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Always keep errors visible outside the collapsed activity trace */}
      {errorSteps.length > 0 && (
        <div className="space-y-1">
          {errorSteps.map((step, index) => (
            <AgentStepCard key={`err-${index}`} step={step} />
          ))}
        </div>
      )}

      {/* Always keep human-in-the-loop approval cards visible outside the trace */}
      {approvalSteps.length > 0 && (
        <div className="space-y-1.5 pt-0.5">
          {approvalSteps.map((step, index) => (
            <div
              key={`approval-${index}-${step.approvalId}`}
              className="animate-in fade-in slide-in-from-bottom-1 duration-200"
            >
              <ToolApproval
                approvalId={step.approvalId}
                toolName={step.toolName}
                actionLabel={step.actionLabel}
                summary={step.summary}
                payload={step.payload}
                expiresAt={step.expiresAt}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const collapseSteps = collapseActivitySteps;
