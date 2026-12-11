'use client';

import { Clock, UserCheck, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLocale, useTranslations } from 'next-intl';

interface WaitingForEngineerBannerProps {
  /** When the ticket was reported */
  reportedAt: Date | string;
  /** The ticket's reported impact level */
  reportedImpact?: string;
  /** Whether to show in compact mode (for card lists) */
  compact?: boolean;
  className?: string;
  children?: React.ReactNode;
}

/**
 * Visual indicator that a ticket is waiting for an engineer to accept it.
 * Used on ticket cards and ticket detail pages.
 */
export function WaitingForEngineerBanner({
  reportedAt,
  reportedImpact,
  compact = false,
  className,
  children,
}: WaitingForEngineerBannerProps) {
  const t = useTranslations('tickets.dispatch');
  const now = Date.now();
  const reported = new Date(reportedAt).getTime();
  const diffMs = Math.max(0, now - reported);
  const minutes = Math.floor(diffMs / (1000 * 60));
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  const waitDuration =
    days > 0
      ? t('daysShort', { d: days, h: hours % 24 })
      : hours > 0
      ? t('hoursShort', { h: hours, m: minutes % 60 })
      : minutes > 0
      ? t('minutesShort', { m: minutes })
      : t('lessThanMin');

  const isCritical = reportedImpact === 'patient_care_affected';
  const isUrgent = reportedImpact === 'device_not_usable' || isCritical;

  if (compact) {
    return (
      <div
        className={cn(
          'flex items-center gap-1.5 text-xs font-medium',
          isCritical
            ? 'text-red-600 dark:text-red-400'
            : isUrgent
            ? 'text-amber-600 dark:text-amber-400'
            : 'text-blue-600 dark:text-blue-400',
          className,
        )}
      >
        <Clock className="w-3 h-3 animate-pulse shrink-0" />
        <span>{t('waitingCompact', { duration: waitDuration })}</span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'rounded-lg border p-4',
        isCritical
          ? 'bg-red-50 border-red-300 dark:bg-red-950/30 dark:border-red-800'
          : isUrgent
          ? 'bg-amber-50 border-amber-300 dark:bg-amber-950/30 dark:border-amber-800'
          : 'bg-blue-50 border-blue-200 dark:bg-blue-950/30 dark:border-blue-800',
        className,
      )}
    >
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <div
            className={cn(
              'p-2 rounded-lg shrink-0 mt-0.5 sm:mt-0',
              isCritical
                ? 'bg-red-100 dark:bg-red-900/50'
                : isUrgent
                ? 'bg-amber-100 dark:bg-amber-900/50'
                : 'bg-blue-100 dark:bg-blue-900/50',
            )}
          >
            {isCritical ? (
              <Zap className="w-5 h-5 text-red-600 dark:text-red-400" />
            ) : (
              <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 animate-pulse" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <h4
              className={cn(
                'font-semibold text-sm',
                isCritical
                  ? 'text-red-800 dark:text-red-200'
                  : isUrgent
                  ? 'text-amber-800 dark:text-amber-200'
                  : 'text-blue-800 dark:text-blue-200',
              )}
            >
              {isCritical ? t('waitingUrgentTitle') : t('waitingTitle')}
            </h4>
            <p
              className={cn(
                'text-xs mt-1 leading-relaxed',
                isCritical
                  ? 'text-red-700 dark:text-red-300'
                  : isUrgent
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-blue-700 dark:text-blue-300',
              )}
            >
              {t('waitingDesc', { duration: waitDuration })}
              {isCritical && ` ${t('waitingCriticalExtra')}`}
            </p>
          </div>
        </div>
        {children && (
          <div className="shrink-0 self-end sm:self-center ps-10 sm:ps-0">
            {children}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Accepted by Engineer Banner ──────────────────────────────────────────────────

interface AcceptedByEngineerBannerProps {
  engineerName: string;
  acceptedAt: Date | string;
  compact?: boolean;
  className?: string;
}

/**
 * Shows that a ticket has been accepted by an engineer.
 * Used on the staff ticket view to reassure the reporter.
 */
export function AcceptedByEngineerBanner({
  engineerName,
  acceptedAt,
  compact = false,
  className,
}: AcceptedByEngineerBannerProps) {
  const t = useTranslations('tickets.dispatch');
  const locale = useLocale();
  const dateLocaleStr = locale === 'ar' ? 'ar-EG' : undefined;
  const acceptedDate = new Date(acceptedAt);
  const timeStr = acceptedDate.toLocaleTimeString(dateLocaleStr, { hour: '2-digit', minute: '2-digit' });
  const dateStr = acceptedDate.toLocaleDateString(dateLocaleStr, { month: 'short', day: 'numeric' });

  if (compact) {
    return (
      <div className={cn('flex items-center gap-1.5 text-xs font-medium text-green-600 dark:text-green-400', className)}>
        <UserCheck className="w-3 h-3 shrink-0" />
        <span>{t('acceptedCompact', { name: engineerName })}</span>
      </div>
    );
  }

  return (
    <div className={cn('rounded-lg border bg-green-50 border-green-200 dark:bg-green-950/30 dark:border-green-800 p-4', className)}>
      <div className="flex items-start gap-3">
        <div className="p-2 rounded-lg bg-green-100 dark:bg-green-900/50 shrink-0">
          <UserCheck className="w-5 h-5 text-green-600 dark:text-green-400" />
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="font-semibold text-sm text-green-800 dark:text-green-200">
            {t('acceptedTitle', { name: engineerName })}
          </h4>
          <p className="text-xs text-green-700 dark:text-green-300 mt-1 leading-relaxed">
            {t('acceptedDesc', { date: dateStr, time: timeStr })}
          </p>
        </div>
      </div>
    </div>
  );
}
