'use client';

/**
 * BEMMS AI — Agent Step Card
 *
 * Renders a single orchestrator step as a compact, collapsible card.
 * Each step type has its own visual treatment (icon, color, detail view).
 */

import { useState } from 'react';
import { cn } from '@/lib/utils';
import {
  Brain,
  Search,
  BarChart3,
  Shield,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ChevronDown,
  ChevronRight,
  Loader2,
  Users,
  UserCheck,
} from 'lucide-react';
import type { AgentStep } from '@/lib/ai/orchestrator/types';

interface AgentStepCardProps {
  step: AgentStep;
  /** Whether this is the most recent step (shows spinner for in-progress steps) */
  isActive?: boolean;
}

export function AgentStepCard({ step, isActive }: AgentStepCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const config = getStepConfig(step, isActive);

  if (!config) return null; // Some steps are hidden (text_delta, done)

  const hasDetails = config.details != null;

  return (
    <div
      className={cn(
        'group flex items-start gap-2 rounded-md px-2.5 py-1.5 text-xs transition-all',
        config.bgClass,
        hasDetails && 'cursor-pointer hover:bg-muted/80',
      )}
      onClick={() => hasDetails && setIsExpanded(!isExpanded)}
    >
      {/* Icon */}
      <div className={cn('mt-0.5 shrink-0', config.iconClass)}>
        {config.icon}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className={cn('font-medium', config.labelClass)}>
            {config.label}
          </span>
          {config.badge && (
            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
              {config.badge}
            </span>
          )}
          {hasDetails && (
            <span className="text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity">
              {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            </span>
          )}
        </div>
        <p className="text-muted-foreground leading-snug mt-0.5">
          {config.summary}
        </p>

        {/* Expandable details */}
        {isExpanded && config.details && (
          <div className="mt-2 rounded border bg-background/50 p-2 text-[11px] font-mono text-muted-foreground overflow-x-auto max-h-40 overflow-y-auto">
            <pre className="whitespace-pre-wrap break-all">{config.details}</pre>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Step visual configuration ─────────────────────────────────────────────────

interface StepConfig {
  icon: React.ReactNode;
  iconClass: string;
  label: string;
  labelClass: string;
  summary: string;
  bgClass: string;
  badge?: string;
  details?: string;
}

function getStepConfig(step: AgentStep, isActive?: boolean): StepConfig | null {
  switch (step.type) {
    case 'thinking':
      return {
        icon: isActive ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Brain className="h-3.5 w-3.5" />,
        iconClass: 'text-violet-500',
        label: 'Thinking',
        labelClass: 'text-violet-700 dark:text-violet-400',
        summary: step.message,
        bgClass: 'bg-violet-50/50 dark:bg-violet-950/20',
      };

    case 'scope_resolved':
      return {
        icon: <Shield className="h-3.5 w-3.5" />,
        iconClass: 'text-blue-500',
        label: 'Access Scope',
        labelClass: 'text-blue-700 dark:text-blue-400',
        summary: step.scope,
        bgClass: 'bg-blue-50/50 dark:bg-blue-950/20',
      };

    case 'tool_start': {
      const isMCP = step.tool.startsWith('mcp.');
      return {
        icon: isActive ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />,
        iconClass: 'text-amber-500',
        label: step.description || step.tool,
        labelClass: 'text-amber-700 dark:text-amber-400',
        summary: 'Running...',
        bgClass: 'bg-amber-50/50 dark:bg-amber-950/20',
        badge: isMCP ? 'External · MCP' : undefined,
        details: JSON.stringify(step.input, null, 2),
      };
    }

    case 'tool_end': {
      const isMCP = step.tool.startsWith('mcp.');
      return {
        icon: <CheckCircle2 className="h-3.5 w-3.5" />,
        iconClass: 'text-green-500',
        label: isMCP ? step.tool : step.tool.replace(/_/g, ' '),
        labelClass: 'text-green-700 dark:text-green-400',
        summary: step.summary,
        bgClass: 'bg-green-50/50 dark:bg-green-950/20',
        badge: isMCP ? `External · ${step.durationMs}ms` : `${step.durationMs}ms`,
        details: step.output ? JSON.stringify(step.output, null, 2) : undefined,
      };
    }

    case 'analyzing':
      return {
        icon: isActive ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BarChart3 className="h-3.5 w-3.5" />,
        iconClass: 'text-indigo-500',
        label: 'Analyzing',
        labelClass: 'text-indigo-700 dark:text-indigo-400',
        summary: step.message,
        bgClass: 'bg-indigo-50/50 dark:bg-indigo-950/20',
        details: step.details ? JSON.stringify(step.details, null, 2) : undefined,
      };

    case 'error':
      return {
        icon: <XCircle className="h-3.5 w-3.5" />,
        iconClass: 'text-red-500',
        label: 'Error',
        labelClass: 'text-red-700 dark:text-red-400',
        summary: step.message,
        bgClass: 'bg-red-50/50 dark:bg-red-950/20',
      };

    case 'agent_delegation':
      return {
        icon: isActive ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Users className="h-3.5 w-3.5" />,
        iconClass: 'text-cyan-500',
        label: `Delegating → ${step.agentName}`,
        labelClass: 'text-cyan-700 dark:text-cyan-400',
        summary: step.reason,
        bgClass: 'bg-cyan-50/50 dark:bg-cyan-950/20',
      };

    case 'agent_result':
      return {
        icon: <UserCheck className="h-3.5 w-3.5" />,
        iconClass: 'text-teal-500',
        label: step.agentName,
        labelClass: 'text-teal-700 dark:text-teal-400',
        summary: step.summary,
        bgClass: 'bg-teal-50/50 dark:bg-teal-950/20',
        badge: `${step.durationMs}ms`,
        details: step.toolsUsed.length > 0 ? `Tools used: ${step.toolsUsed.join(', ')}` : undefined,
      };

    // These step types are rendered differently (not as step cards)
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
