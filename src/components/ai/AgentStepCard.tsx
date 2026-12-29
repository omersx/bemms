'use client';

/**
 * BEMMS AI — Agent Step Card (Minimal Timeline Row)
 *
 * Renders a single orchestrator/tool step as a quiet, ChatGPT / coding-agent
 * style timeline row without heavy tinted card boxes.
 */

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import {
  Brain,
  Search,
  BarChart3,
  Shield,
  Check,
  XCircle,
  ChevronDown,
  ChevronRight,
  Loader2,
  Users,
  UserCheck,
  Globe,
} from 'lucide-react';
import type { AgentStep } from '@/lib/ai/orchestrator/types';
import { formatStepDuration, formatToolLabel } from '@/lib/ai/orchestrator/activity';

export { formatStepDuration, formatToolLabel };

interface AgentStepCardProps {
  step: AgentStep;
  /** Whether this step is actively running right now */
  isActive?: boolean;
}

export function AgentStepCard({ step, isActive }: AgentStepCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const t = useTranslations('copilot');
  const config = getStepConfig(step, t, isActive);

  if (!config) return null;

  const hasDetails = Boolean(config.details);
  const isError = step.type === 'error';

  return (
    <div
      className={cn(
        'group rounded-md transition-colors',
        isError
          ? 'border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs'
          : 'px-1 py-0.5 text-xs',
      )}
    >
      <div
        className={cn(
          'flex items-start gap-2',
          hasDetails && 'cursor-pointer select-none hover:text-foreground',
        )}
        onClick={() => hasDetails && setIsExpanded((prev) => !prev)}
      >
        <div className={cn('mt-0.5 shrink-0', config.iconClass)}>
          {config.icon}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap leading-snug">
            <span
              className={cn(
                'font-medium',
                isError ? 'text-destructive' : 'text-foreground/85',
              )}
            >
              {config.label}
            </span>

            {config.summary && (
              <span
                className={cn(
                  'truncate',
                  isError ? 'text-destructive/90' : 'text-muted-foreground',
                )}
              >
                {config.summary}
              </span>
            )}

            {config.badge && (
              <span dir="ltr" className="rounded bg-muted px-1 py-0 text-[10px] font-mono text-muted-foreground shrink-0">
                {config.badge}
              </span>
            )}

            {config.duration && (
              <span dir="ltr" className="text-[10px] font-mono text-muted-foreground/80 ms-auto shrink-0">
                {config.duration}
              </span>
            )}

            {hasDetails && (
              <span className="text-muted-foreground/70 group-hover:text-foreground transition-colors shrink-0">
                {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3 rtl:rotate-180" />}
              </span>
            )}
          </div>
        </div>
      </div>

      {isExpanded && config.details && (
        <div dir="ltr" className="mt-1.5 ms-5 rounded-md border border-border/60 bg-background/60 p-2 text-[11px] font-mono text-muted-foreground overflow-x-auto max-h-40 overflow-y-auto text-left">
          <pre className="whitespace-pre-wrap break-all">{config.details}</pre>
        </div>
      )}
    </div>
  );
}

// ── Step visual configuration ─────────────────────────────────────────────────

interface StepConfig {
  icon: React.ReactNode;
  iconClass: string;
  label: string;
  summary?: string;
  badge?: string;
  duration?: string;
  details?: string;
}

function getStepConfig(
  step: AgentStep,
  t: ReturnType<typeof useTranslations<'copilot'>>,
  isActive?: boolean,
): StepConfig | null {
  switch (step.type) {
    case 'thinking':
      return {
        icon: isActive ? <Loader2 className="h-3 w-3 animate-spin" /> : <Brain className="h-3 w-3" />,
        iconClass: 'text-muted-foreground',
        label: step.message,
      };

    case 'scope_resolved':
      return {
        icon: <Shield className="h-3 w-3" />,
        iconClass: 'text-muted-foreground',
        label: t('activity.scope'),
        summary: step.scope,
      };

    case 'tool_start': {
      const isMCP = step.tool.startsWith('mcp.');
      return {
        icon: isActive ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : isMCP ? (
          <Globe className="h-3 w-3" />
        ) : (
          <Search className="h-3 w-3" />
        ),
        iconClass: 'text-muted-foreground',
        label: step.description || formatToolLabel(step.tool),
        badge: isMCP ? 'MCP' : undefined,
        details: step.input && Object.keys(step.input).length > 0 ? JSON.stringify(step.input, null, 2) : undefined,
      };
    }

    case 'tool_end': {
      const isMCP = step.tool.startsWith('mcp.');
      return {
        icon: isMCP ? <Globe className="h-3 w-3" /> : <Check className="h-3 w-3" />,
        iconClass: 'text-muted-foreground',
        label: formatToolLabel(step.tool),
        summary: step.summary,
        badge: isMCP ? 'MCP' : undefined,
        duration: step.durationMs > 0 ? formatStepDuration(step.durationMs) : undefined,
        details: step.output ? JSON.stringify(step.output, null, 2) : undefined,
      };
    }

    case 'analyzing':
      return {
        icon: isActive ? <Loader2 className="h-3 w-3 animate-spin" /> : <BarChart3 className="h-3 w-3" />,
        iconClass: 'text-muted-foreground',
        label: step.message,
        details: step.details ? JSON.stringify(step.details, null, 2) : undefined,
      };

    case 'error':
      return {
        icon: <XCircle className="h-3.5 w-3.5" />,
        iconClass: 'text-destructive',
        label: t('activity.error'),
        summary: step.message,
      };

    case 'agent_delegation':
      return {
        icon: isActive ? <Loader2 className="h-3 w-3 animate-spin" /> : <Users className="h-3 w-3" />,
        iconClass: 'text-muted-foreground',
        label: t('activity.delegatingTo', { agentName: step.agentName }),
        summary: step.reason,
      };

    case 'agent_result':
      return {
        icon: <UserCheck className="h-3 w-3" />,
        iconClass: 'text-muted-foreground',
        label: step.agentName,
        summary: step.summary,
        duration: step.durationMs > 0 ? formatStepDuration(step.durationMs) : undefined,
        details: step.toolsUsed.length > 0 ? t('activity.toolsUsed', { tools: step.toolsUsed.join(', ') }) : undefined,
      };

    case 'session_resolved':
    case 'text_delta':
    case 'sources':
    case 'limitations':
    case 'approval_proposed':
    case 'done':
      return null;

    default:
      return null;
  }
}
