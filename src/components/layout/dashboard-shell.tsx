'use client';

/**
 * Dashboard Shell — Client layout wrapper synchronizing:
 * 1. Main sidebar collapse state (`w-64` ↔ `w-16`) with the content column
 *    margin (`md:ms-64` ↔ `md:ms-16`) so collapsing never leaves a dead gap.
 * 2. Full-bleed viewport mode on `/copilot` (`h-dvh overflow-hidden`, zero
 *    `<main>` padding) so there is no double scrollbar on desktop or mobile.
 */

import { useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Sidebar, type SidebarProps } from './sidebar';

interface DashboardShellProps {
  user: SidebarProps['user'];
  header: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

export function DashboardShell({ user, header, footer, children }: DashboardShellProps) {
  const pathname = usePathname();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const isFullBleed = pathname === '/copilot' || pathname.startsWith('/copilot/');

  return (
    <div
      className={cn(
        'flex bg-slate-50/50 dark:bg-slate-950/50',
        isFullBleed ? 'h-dvh overflow-hidden' : 'min-h-screen',
      )}
    >
      <Sidebar
        user={user}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
      />

      <div
        className={cn(
          'flex-1 flex flex-col min-w-0 transition-[margin] duration-300',
          sidebarCollapsed ? 'md:ms-16' : 'md:ms-64',
          isFullBleed && 'h-dvh overflow-hidden',
        )}
      >
        {isFullBleed ? (
          <div className="hidden md:block shrink-0">{header}</div>
        ) : (
          header
        )}
        <main
          className={cn(
            'flex-1 w-full max-w-full',
            isFullBleed
              ? 'min-h-0 overflow-hidden p-0'
              : 'overflow-x-hidden p-3 sm:p-4 md:p-6 pb-24 md:pb-6',
          )}
        >
          {children}
        </main>
      </div>

      {footer}
    </div>
  );
}
