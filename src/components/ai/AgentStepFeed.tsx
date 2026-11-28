'use client';

/**
 * BEMMS AI — Agent Step Feed
 *
 * Renders a vertical list of agent step cards for a copilot message.
 * Steps animate in as they arrive during streaming.
 */

import { AgentStepCard } from './AgentStepCard';
import { ToolApproval } from './ToolApproval';
import type { AgentStep } from '@/lib/ai/orchestrator/types';

interface AgentStepFeedProps {
  steps: AgentStep[];
  /** Whether the agent is still processing (shows active state on last step) */
  isStreaming?: boolean;
}

/** Step types that get rendered as visible cards */
const VISIBLE_STEP_TYPES = new Set([
  'thinking',
  'scope_resolved',
  'tool_start',
  'tool_end',
  'analyzing',
  'error',
]);

export function AgentStepFeed({ steps, isStreaming }: AgentStepFeedProps) {
  // Filter to steps that render as cards or approval proposals
  const visibleSteps = steps.filter(
    (s) => VISIBLE_STEP_TYPES.has(s.type) || s.type === 'approval_proposed',
  );

  if (visibleSteps.length === 0) return null;

  // Collapse consecutive thinking steps and tool_start followed by tool_end for same tool
  const collapsedSteps = collapseSteps(visibleSteps);

  return (
    <div className="space-y-1 mb-2">
      {collapsedSteps.map((step, index) => {
        const isLast = index === collapsedSteps.length - 1;

        // Render approval proposals as ToolApproval cards
        if (step.type === 'approval_proposed') {
          return (
            <div
              key={`step-${index}-${step.type}-${step.approvalId}`}
              className="animate-in fade-in slide-in-from-bottom-1 duration-200"
              style={{ animationDelay: `${index * 50}ms` }}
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
          );
        }

        return (
          <div
            key={`step-${index}-${step.type}`}
            className="animate-in fade-in slide-in-from-bottom-1 duration-200"
            style={{ animationDelay: `${index * 50}ms` }}
          >
            <AgentStepCard
              step={step}
              isActive={isStreaming && isLast}
            />
          </div>
        );
      })}
    </div>
  );
}

/**
 * Collapse redundant steps for a cleaner display:
 * - When a tool_end follows a tool_start for the same tool, remove the tool_start
 * - Keep only the last consecutive "thinking" step
 */
function collapseSteps(steps: AgentStep[]): AgentStep[] {
  const result: AgentStep[] = [];

  for (let i = 0; i < steps.length; i++) {
    const current = steps[i];
    const next = steps[i + 1];

    // Skip tool_start if the next step is tool_end for the same tool
    if (
      current.type === 'tool_start' &&
      next?.type === 'tool_end' &&
      current.tool === next.tool
    ) {
      continue;
    }

    // Skip thinking if the next step is also thinking
    if (current.type === 'thinking' && next?.type === 'thinking') {
      continue;
    }

    result.push(current);
  }

  return result;
}
