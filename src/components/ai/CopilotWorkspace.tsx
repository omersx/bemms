'use client';

/**
 * BEMMS AI — Full-Page Copilot Workspace
 *
 * Responsive ChatGPT / Coding Agent style interface for `/copilot`:
 * - Desktop (`lg+`): collapsible left history rail + centered `max-w-3xl` thread
 * - Tablet & Mobile (`< lg`): slide-out history Sheet + full-viewport `100dvh`
 *   layout with floating rounded composer sitting cleanly at safe-area bottom.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Home,
  LayoutGrid,
  Menu,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  SquarePen,
  TicketCheck,
  UsersRound,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { COPILOT_STARTER_PROMPTS, type CopilotStarterPrompt } from '@/lib/ai/orchestrator/sessions';

const STARTER_KEY_MAP: Record<
  CopilotStarterPrompt['id'],
  'latestTicket' | 'waitingParts' | 'frequentDevices' | 'engineersDuty'
> = {
  'latest-ticket': 'latestTicket',
  'waiting-parts': 'waitingParts',
  'frequent-devices': 'frequentDevices',
  'engineers-duty': 'engineersDuty',
};
import { useCopilot } from './CopilotProvider';
import { CopilotMessageBubble } from './CopilotMessage';
import { CopilotInput } from './CopilotInput';
import { CopilotHistoryRail } from './CopilotHistoryRail';
import { AgentStepFeed } from './AgentStepFeed';

export function CopilotWorkspace() {
  const {
    messages,
    isLoading,
    activeSteps,
    newSession,
    sendMessage,
    modelConfigured,
    canConfigure,
    pageContext,
  } = useCopilot();

  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('copilot');
  const isRtl = locale === 'ar';

  const handleExit = useCallback(() => {
    if (
      typeof window !== 'undefined' &&
      window.history.length > 1 &&
      document.referrer.startsWith(window.location.origin)
    ) {
      router.back();
    } else {
      router.push('/dashboard');
    }
  }, [router]);

  const [railOpen, setRailOpen] = useState(true);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [showScrollButton, setShowScrollButton] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const isAutoScrolling = useRef(true);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    isAutoScrolling.current = true;
    setShowScrollButton(false);
  }, []);

  useEffect(() => {
    if (isAutoScrolling.current) {
      scrollToBottom('auto');
    }
  }, [messages, activeSteps, isLoading, scrollToBottom]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 100;
    isAutoScrolling.current = nearBottom;
    setShowScrollButton(!nearBottom && messages.length > 0);
  };

  const contextLabel = pageContext?.label || (pageContext?.type && pageContext.type !== 'general' ? pageContext.type : null);

  return (
    <div className="h-full w-full flex overflow-hidden bg-background">
      {/* Desktop collapsible session rail */}
      <aside
        className={cn(
          'hidden lg:flex shrink-0 border-e border-border transition-[width] duration-200 overflow-hidden',
          railOpen ? 'w-64' : 'w-0 border-e-0',
        )}
      >
        <div className="w-64 shrink-0 h-full">
          <CopilotHistoryRail />
        </div>
      </aside>

      {/* Mobile / Tablet slide-out history Sheet */}
      <Sheet open={mobileHistoryOpen} onOpenChange={setMobileHistoryOpen}>
        <SheetContent
          side={isRtl ? 'right' : 'left'}
          className="w-72 max-w-[85vw] p-0 flex flex-col gap-0"
        >
          <SheetHeader className="border-b border-border px-4 py-3 text-start space-y-0">
            <SheetTitle className="flex items-center gap-2 text-sm">
              <Sparkles className="h-4 w-4 text-primary" />
              {t('history.title')}
            </SheetTitle>
            <SheetDescription className="text-[11px]">
              {t('history.subtitle')}
            </SheetDescription>
          </SheetHeader>
          <div className="flex-1 min-h-0">
            <CopilotHistoryRail onAction={() => setMobileHistoryOpen(false)} />
          </div>
          <div className="shrink-0 border-t border-border bg-card/60 p-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] grid grid-cols-2 gap-2">
            <Link
              href="/dashboard"
              onClick={() => setMobileHistoryOpen(false)}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background/80 px-3 py-2 text-xs font-medium text-foreground hover:bg-muted transition-colors min-h-[40px]"
            >
              <Home className="h-3.5 w-3.5 text-muted-foreground" />
              <span>{t('history.dashboard')}</span>
            </Link>
            <Link
              href="/more"
              onClick={() => setMobileHistoryOpen(false)}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background/80 px-3 py-2 text-xs font-medium text-foreground hover:bg-muted transition-colors min-h-[40px]"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-muted-foreground" />
              <span>{t('history.allMenus')}</span>
            </Link>
          </div>
        </SheetContent>
      </Sheet>

      {/* Main conversation column */}
      <div className="flex min-w-0 flex-1 flex-col h-full">
        {/* Compact workspace top bar (sole header on mobile) */}
        <header className="shrink-0 flex min-h-14 md:min-h-12 items-center justify-between gap-1.5 border-b border-border/70 px-2 sm:px-4 pt-[env(safe-area-inset-top)] bg-background/95 backdrop-blur-sm">
          <div className="flex min-w-0 items-center gap-0.5 sm:gap-1.5">
            {/* Mobile back / exit button */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleExit}
              className="md:hidden h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 text-muted-foreground hover:text-foreground"
              aria-label={t('header.backToBemms')}
              title={t('header.backToBemms')}
            >
              <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
            </Button>

            {/* Mobile / Tablet history trigger */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setMobileHistoryOpen(true)}
              className="lg:hidden h-11 w-11 md:h-9 md:w-9 min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 shrink-0 text-muted-foreground hover:text-foreground"
              aria-label={t('header.openHistory')}
            >
              <Menu className="h-4 w-4" />
            </Button>

            {/* Desktop rail toggle */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setRailOpen((prev) => !prev)}
              className="hidden lg:inline-flex h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
              title={railOpen ? t('header.hideSidebar') : t('header.showSidebar')}
              aria-label={railOpen ? t('header.hideSidebar') : t('header.showSidebar')}
            >
              {railOpen ? (
                <PanelLeftClose className="h-4 w-4" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" />
              )}
            </Button>

            <div className="flex min-w-0 items-center gap-2 ps-0.5">
              <Sparkles className="h-4 w-4 shrink-0 text-primary" />
              <h1 className="truncate text-sm font-semibold">{t('title')}</h1>
              {contextLabel && (
                <span className="hidden sm:inline-flex items-center rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground truncate max-w-[180px]">
                  {contextLabel}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={newSession}
              className="h-11 w-11 sm:h-9 sm:w-auto min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 gap-1.5 px-0 sm:px-2.5 text-xs text-muted-foreground hover:text-foreground"
              title={t('header.newChat')}
              aria-label={t('header.newChat')}
            >
              <SquarePen className="h-4 w-4" />
              <span className="hidden sm:inline">{t('header.newChat')}</span>
            </Button>
          </div>
        </header>

        {/* No-provider notice */}
        {!modelConfigured && (
          <div className="shrink-0 border-b border-amber-500/30 bg-amber-500/10 px-3 sm:px-6 py-2">
            <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>
                  {t('noProvider.banner')}
                  {!canConfigure && ` ${t('noProvider.askAdmin')}`}
                </span>
              </div>
              {canConfigure && (
                <Link
                  href="/admin/copilot"
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-500/40 bg-background/80 px-2.5 py-1 font-medium text-amber-800 hover:bg-background dark:text-amber-300 transition-colors"
                >
                  {t('noProvider.cta')}
                  <ArrowRight className="h-3 w-3 rtl:rotate-180" />
                </Link>
              )}
            </div>
          </div>
        )}

        {/* Scrollable thread */}
        <div className="relative flex-1 min-h-0">
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="h-full overflow-y-auto overscroll-contain px-3 sm:px-6"
          >
            <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col py-6">
              {messages.length === 0 && !isLoading ? (
                <WorkspaceEmptyState onSelectPrompt={(prompt) => void sendMessage(prompt)} />
              ) : (
                <div className="space-y-6 pb-4">
                  {messages.map((msg, index) => {
                    const isLastAssistant =
                      msg.role === 'assistant' &&
                      index === messages.length - 1 &&
                      isLoading;

                    return (
                      <CopilotMessageBubble
                        key={msg.id}
                        message={msg}
                        isStreaming={isLastAssistant}
                        variant="workspace"
                      />
                    );
                  })}

                  {/* Instant typing indicator & live steps before first assistant text */}
                  {isLoading && messages[messages.length - 1]?.role === 'user' && (
                    <div className="flex gap-3">
                      <div className="mt-0.5 hidden sm:flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted/60 text-muted-foreground">
                        <Bot className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0 flex-1 flex items-center min-h-7">
                        <AgentStepFeed steps={activeSteps} isStreaming />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Floating jump-to-bottom button */}
          {showScrollButton && (
            <Button
              type="button"
              size="icon"
              variant="secondary"
              onClick={() => scrollToBottom('smooth')}
              className="absolute bottom-3 left-1/2 -translate-x-1/2 h-8 w-8 rounded-full border border-border shadow-md"
              aria-label={t('message.scrollToLatest')}
            >
              <ArrowDown className="h-4 w-4" />
            </Button>
          )}
        </div>

        {/* Anchored rounded composer */}
        <CopilotInput variant="workspace" />
      </div>
    </div>
  );
}

function getStarterIcon(category: CopilotStarterPrompt['category']) {
  switch (category) {
    case 'tickets':
      return <TicketCheck className="h-4 w-4 text-primary shrink-0" />;
    case 'devices':
      return <Monitor className="h-4 w-4 text-primary shrink-0" />;
    case 'engineers':
      return <UsersRound className="h-4 w-4 text-primary shrink-0" />;
    case 'manuals':
      return <BookOpen className="h-4 w-4 text-primary shrink-0" />;
  }
}

function WorkspaceEmptyState({
  onSelectPrompt,
}: {
  onSelectPrompt: (prompt: string) => void;
}) {
  const t = useTranslations('copilot');

  return (
    <div className="my-auto flex flex-col items-center justify-center px-2 py-8 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10">
        <Sparkles className="h-6 w-6 text-primary" />
      </div>

      <h2 className="text-xl sm:text-2xl font-semibold ltr:tracking-tight">
        {t('empty.workspaceTitle')}
      </h2>
      <p className="mt-2 max-w-md text-sm text-muted-foreground leading-relaxed">
        {t('empty.workspaceSubtitle')}
      </p>

      <div className="mt-7 grid w-full max-w-2xl grid-cols-1 sm:grid-cols-2 gap-2.5 text-start">
        {COPILOT_STARTER_PROMPTS.map((item) => {
          const key = STARTER_KEY_MAP[item.id];
          const title = key ? t(`starters.${key}.title`) : item.title;
          const prompt = key ? t(`starters.${key}.prompt`) : item.prompt;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectPrompt(prompt)}
              className="group flex items-start gap-3 rounded-xl border border-border bg-card/60 p-3.5 hover:bg-muted/70 hover:border-primary/30 transition-colors min-h-[68px]"
            >
              <div className="mt-0.5 rounded-lg bg-primary/10 p-1.5">
                {getStarterIcon(item.category)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground truncate">
                  {title}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2 leading-snug">
                  {prompt}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
