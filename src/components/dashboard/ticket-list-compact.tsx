'use client';

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TicketPriorityBadge, TicketStatusBadge } from "@/components/tickets/ticket-badges";
import { StaffStatusLabel } from "@/components/tickets/staff-status-label";
import { Ticket, CheckCheck, RotateCcw, ArrowRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { getDateLocale } from "@/lib/utils/date-locale";
import { cn } from "@/lib/utils";

const CLOSED_STATUSES = new Set(["resolved", "closed", "cancelled"]);

function getStorageKey(userId: string) {
  return `bemms_dismissed_closed_tickets_${userId}`;
}

interface TicketItem {
  id: string;
  ticketNumber: string;
  title: string;
  statusCode: string;
  priorityCode: string;
  reportedAt: Date;
  deviceName?: string | null;
}

interface TicketListCompactProps {
  tickets: TicketItem[];
  title: string;
  emptyMessage: string;
  variant?: "staff" | "technical";
  allowClearClosed?: boolean;
  userId?: string;
  viewAllHref?: string;
}

export function TicketListCompact({
  tickets,
  title,
  emptyMessage,
  variant = "technical",
  allowClearClosed = false,
  userId,
  viewAllHref,
}: TicketListCompactProps) {
  const locale = useLocale();
  const dateLocale = getDateLocale(locale);
  const t = useTranslations("dashboard.recentTickets");

  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  useEffect(() => {
    if (!allowClearClosed || !userId) return;
    try {
      const raw = window.localStorage.getItem(getStorageKey(userId));
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setDismissedIds(parsed.filter((item): item is string => typeof item === "string"));
      }
    } catch {
      // Ignore malformed localStorage entries
    }
  }, [allowClearClosed, userId]);

  const dismissedSet = useMemo(() => new Set(dismissedIds), [dismissedIds]);

  const closedTickets = useMemo(
    () => (allowClearClosed ? tickets.filter((item) => CLOSED_STATUSES.has(item.statusCode)) : []),
    [allowClearClosed, tickets]
  );

  const hiddenClosedCount = useMemo(
    () => closedTickets.filter((item) => dismissedSet.has(item.id)).length,
    [closedTickets, dismissedSet]
  );

  const visibleClosedCount = closedTickets.length - hiddenClosedCount;

  const visibleTickets = useMemo(() => {
    if (!allowClearClosed || dismissedIds.length === 0) return tickets;
    return tickets.filter(
      (item) => !(CLOSED_STATUSES.has(item.statusCode) && dismissedSet.has(item.id))
    );
  }, [allowClearClosed, dismissedIds.length, dismissedSet, tickets]);

  const saveDismissed = (nextIds: string[]) => {
    setDismissedIds(nextIds);
    if (!userId) return;
    try {
      if (nextIds.length === 0) {
        window.localStorage.removeItem(getStorageKey(userId));
      } else {
        window.localStorage.setItem(getStorageKey(userId), JSON.stringify(nextIds));
      }
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleClearClosed = () => {
    const nextSet = new Set(dismissedIds);
    for (const item of closedTickets) {
      nextSet.add(item.id);
    }
    saveDismissed(Array.from(nextSet));
  };

  const handleRestoreClosed = () => {
    const visibleClosedIds = new Set(closedTickets.map((item) => item.id));
    const nextIds = dismissedIds.filter((id) => !visibleClosedIds.has(id));
    saveDismissed(nextIds);
  };

  const hasActions = allowClearClosed || Boolean(viewAllHref);

  return (
    <Card>
      <CardHeader className="pb-3 space-y-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base sm:text-lg flex items-center min-w-0">
            <Ticket className="w-5 h-5 me-2 shrink-0" />
            <span className="truncate">{title}</span>
          </CardTitle>

          {hasActions && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {allowClearClosed && visibleClosedCount > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearClosed}
                  className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5"
                >
                  <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{t("clearClosed")}</span>
                </Button>
              )}

              {allowClearClosed && hiddenClosedCount > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleRestoreClosed}
                  className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>{t("showClosed", { count: hiddenClosedCount })}</span>
                </Button>
              )}

              {viewAllHref && (
                <Button
                  asChild
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-xs text-primary hover:text-primary gap-1"
                >
                  <Link href={viewAllHref}>
                    <span>{t("viewAllShort")}</span>
                    <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180 shrink-0" />
                  </Link>
                </Button>
              )}
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {visibleTickets.length === 0 ? (
          <div className="text-muted-foreground text-sm py-4 px-3 text-center border rounded-md bg-muted/20 space-y-2">
            <p>{hiddenClosedCount > 0 ? t("allClosedCleared") : emptyMessage}</p>
            {allowClearClosed && hiddenClosedCount > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleRestoreClosed}
                className="h-8 text-xs gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t("showClosed", { count: hiddenClosedCount })}
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleTickets.map((ticket) => {
              const isResolvedOrClosed =
                ticket.statusCode === "resolved" || ticket.statusCode === "closed";

              return (
                <Link key={ticket.id} href={`/tickets/${ticket.id}`} className="block">
                  <div
                    className={cn(
                      "flex flex-col sm:flex-row sm:items-center justify-between p-3 border rounded-lg hover:bg-muted/50 transition-colors gap-2 min-h-[44px]",
                      isResolvedOrClosed &&
                        "border-emerald-500/35 bg-emerald-500/5 hover:bg-emerald-500/10"
                    )}
                  >
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span dir="ltr" className="text-sm font-semibold text-primary font-mono inline-block">
                          {ticket.ticketNumber}
                        </span>
                        {variant === "staff" ? (
                          <StaffStatusLabel statusCode={ticket.statusCode} size="sm" />
                        ) : (
                          <TicketStatusBadge status={ticket.statusCode} />
                        )}
                        <TicketPriorityBadge priority={ticket.priorityCode} />
                      </div>
                      <span className="text-sm font-medium line-clamp-1">{ticket.title}</span>
                      {ticket.deviceName && (
                        <span className="text-xs text-muted-foreground line-clamp-1">{ticket.deviceName}</span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground whitespace-nowrap self-start sm:self-auto shrink-0">
                      {formatDistanceToNow(new Date(ticket.reportedAt), { addSuffix: true, locale: dateLocale })}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
