'use client';

/**
 * BEMMS AI — Copilot Shell
 *
 * Wrapper component combining CopilotProvider + CopilotPanel + CopilotToggle.
 * Added to the dashboard layout to make the copilot available on all pages.
 * Auto-detects page context from the URL pathname.
 */

import { usePathname } from 'next/navigation';
import { useMemo } from 'react';
import { CopilotProvider } from './CopilotProvider';
import { CopilotPanel } from './CopilotPanel';
import { CopilotToggle } from './CopilotToggle';
import type { CopilotPageContext } from '@/lib/ai/orchestrator/types';

interface CopilotShellProps {
  children: React.ReactNode;
  /** Render the interactive Copilot toggle and drawer only when enabled for the user's organization */
  enabled?: boolean;
  /** Whether at least one AI model provider is currently configured */
  modelConfigured?: boolean;
  /** Whether the user has admin permissions to configure Copilot providers */
  canConfigure?: boolean;
}

export function CopilotShell({
  children,
  enabled = false,
  modelConfigured = true,
  canConfigure = false,
}: CopilotShellProps) {
  const pathname = usePathname();
  const context = useMemo(() => resolveContextFromPath(pathname), [pathname]);
  const isFullPageCopilot = pathname === '/copilot' || pathname.startsWith('/copilot/');

  if (!enabled) {
    return <>{children}</>;
  }

  return (
    <CopilotProvider
      initialContext={context}
      initialModelConfigured={modelConfigured}
      canConfigure={canConfigure}
    >
      {children}
      {!isFullPageCopilot && (
        <>
          <CopilotToggle />
          <CopilotPanel />
        </>
      )}
    </CopilotProvider>
  );
}

/**
 * Auto-detect the copilot page context from the current URL.
 *
 * Routes:
 * - /devices/[id]              → { type: 'device', id }
 * - /tickets/[id]              → { type: 'ticket', id }
 * - /maintenance/tasks/[id]    → { type: 'maintenance_task', id }
 * - /departments/[id]          → { type: 'department', id }
 * - anything else              → { type: 'general' }
 */
function resolveContextFromPath(pathname: string): CopilotPageContext {
  // UUID pattern: 8-4-4-4-12 hex chars
  const uuidPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

  const segments = pathname.split('/').filter(Boolean);

  // /devices/[uuid]
  if (segments.includes('devices')) {
    const devIdx = segments.indexOf('devices');
    const idSegment = segments[devIdx + 1];
    if (idSegment && uuidPattern.test(idSegment)) {
      return { type: 'device', id: idSegment };
    }
  }

  // /tickets/[uuid]
  if (segments.includes('tickets')) {
    const tickIdx = segments.indexOf('tickets');
    const idSegment = segments[tickIdx + 1];
    if (idSegment && uuidPattern.test(idSegment)) {
      return { type: 'ticket', id: idSegment };
    }
  }

  // /maintenance/tasks/[uuid]
  if (segments.includes('maintenance') && segments.includes('tasks')) {
    const taskIdx = segments.indexOf('tasks');
    const idSegment = segments[taskIdx + 1];
    if (idSegment && uuidPattern.test(idSegment)) {
      return { type: 'maintenance_task', id: idSegment };
    }
  }

  // /departments/[uuid]
  if (segments.includes('departments')) {
    const deptIdx = segments.indexOf('departments');
    const idSegment = segments[deptIdx + 1];
    if (idSegment && uuidPattern.test(idSegment)) {
      return { type: 'department', id: idSegment };
    }
  }

  return { type: 'general' };
}
