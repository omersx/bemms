'use client';

/**
 * BEMMS AI — Tool Approval Component
 *
 * Renders an AI-proposed write action with a structured payload preview
 * and Confirm/Reject buttons. Used when the copilot proposes creating
 * a maintenance task, ticket, or other write operation.
 *
 * The component shows:
 * - What action is being proposed (action label + summary)
 * - The exact payload that will be executed (expandable JSON view)
 * - Expiration countdown
 * - Confirm and Reject buttons
 */

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import {
  ClipboardCheck,
  Clock,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronRight,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { reviewCopilotProposal } from '@/lib/actions/ai-knowledge';

interface ToolApprovalProps {
  approvalId: string;
  toolName: string;
  actionLabel: string;
  summary: string;
  payload: Record<string, unknown>;
  expiresAt: string;
  /** Called after approval/rejection is processed */
  onResolved?: (result: { decision: 'approved' | 'rejected'; error?: string }) => void;
}

export function ToolApproval({
  approvalId,
  toolName,
  actionLabel,
  summary,
  payload,
  expiresAt,
  onResolved,
}: ToolApprovalProps) {
  const [status, setStatus] = useState<'pending' | 'approving' | 'rejecting' | 'approved' | 'rejected' | 'error'>('pending');
  const [showPayload, setShowPayload] = useState(false);
  const [executionOutputText, setExecutionOutputText] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectInput, setShowRejectInput] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const t = useTranslations('copilot');
  const locale = useLocale();

  const isExpired = new Date(expiresAt) < new Date();
  const isResolved = ['approved', 'rejected', 'error'].includes(status);
  const isProcessing = ['approving', 'rejecting'].includes(status);

  async function handleApprove() {
    setStatus('approving');
    setErrorMessage('');
    setExecutionOutputText(null);

    try {
      const result = await reviewCopilotProposal({
        approvalId,
        decision: 'approved',
      });

      if (result.success) {
        const approvalResult = result.data as
          | { status?: string; error?: string; executionResult?: { data?: unknown } }
          | undefined;

        if (approvalResult?.status === 'failed') {
          const errMsg = approvalResult.error || t('approval.failedExecution');
          setStatus('error');
          setErrorMessage(errMsg);
          onResolved?.({ decision: 'approved', error: errMsg });
          return;
        }

        const execData = approvalResult?.executionResult?.data as { text?: unknown } | undefined;
        if (execData && typeof execData.text === 'string' && execData.text.trim()) {
          setExecutionOutputText(execData.text);
        }

        setStatus('approved');
        onResolved?.({ decision: 'approved' });
      } else {
        setStatus('error');
        setErrorMessage(result.error || t('approval.failedApprove'));
        onResolved?.({ decision: 'approved', error: result.error });
      }
    } catch (err: unknown) {
      setStatus('error');
      const msg = err instanceof Error ? err.message : t('approval.unknownError');
      setErrorMessage(msg);
    }
  }

  async function handleReject() {
    if (!showRejectInput) {
      setShowRejectInput(true);
      return;
    }

    if (!rejectReason.trim()) return;

    setStatus('rejecting');
    setErrorMessage('');

    try {
      const result = await reviewCopilotProposal({
        approvalId,
        decision: 'rejected',
        rejectionReason: rejectReason.trim(),
      });

      if (result.success) {
        setStatus('rejected');
        onResolved?.({ decision: 'rejected' });
      } else {
        setStatus('error');
        setErrorMessage(result.error || t('approval.failedReject'));
      }
    } catch (err: unknown) {
      setStatus('error');
      const msg = err instanceof Error ? err.message : t('approval.unknownError');
      setErrorMessage(msg);
    }
  }

  // Render clean payload for display (remove internal IDs, format nicely)
  const displayPayload = formatPayloadForDisplay(payload, t);

  return (
    <div
      className={cn(
        'rounded-lg border-2 p-4 my-2 transition-colors',
        isExpired && !isResolved && 'border-muted bg-muted/30 opacity-60',
        status === 'approved' && 'border-green-300 bg-green-50/50 dark:border-green-700 dark:bg-green-950/20',
        status === 'rejected' && 'border-red-300 bg-red-50/50 dark:border-red-700 dark:bg-red-950/20',
        status === 'error' && 'border-orange-300 bg-orange-50/50 dark:border-orange-700 dark:bg-orange-950/20',
        status === 'pending' && !isExpired && 'border-blue-300 bg-blue-50/50 dark:border-blue-700 dark:bg-blue-950/20',
      )}
    >
      {/* Header */}
      <div className="flex items-center gap-2 mb-2">
        <ClipboardCheck className="h-5 w-5 text-blue-500 flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <span className="text-sm font-semibold text-foreground">{actionLabel}</span>
          <span className="text-xs text-muted-foreground ms-2">{t('approval.proposedBy')}</span>
        </div>
        {status === 'approved' && <CheckCircle2 className="h-5 w-5 text-green-500 flex-shrink-0" />}
        {status === 'rejected' && <XCircle className="h-5 w-5 text-red-500 flex-shrink-0" />}
        {isExpired && !isResolved && <AlertTriangle className="h-4 w-4 text-muted-foreground flex-shrink-0" />}
      </div>

      {/* Summary */}
      <p dir="auto" className="text-sm text-foreground/80 mb-3">{summary}</p>

      {/* Payload preview */}
      <div className="mb-3">
        <button
          type="button"
          onClick={() => setShowPayload(!showPayload)}
          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          {showPayload ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3 rtl:rotate-180" />}
          {t('approval.viewDetails')}
        </button>
        {showPayload && (
          <div className="mt-2 rounded border bg-background/50 p-3 text-xs font-mono text-muted-foreground overflow-x-auto max-h-48 overflow-y-auto">
            {displayPayload.map(([key, value]) => (
              <div key={key} className="flex gap-2 py-0.5">
                <span className="text-foreground/60 font-medium min-w-[120px] shrink-0">{key}:</span>
                <span dir="auto" className="text-foreground/80 break-words min-w-0">{String(value)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Expiration notice */}
      {!isResolved && !isExpired && (
        <div className="flex items-center gap-1 text-xs text-muted-foreground mb-3">
          <Clock className="h-3 w-3" />
          <span>{t('approval.expires', { time: new Date(expiresAt).toLocaleTimeString(locale) })}</span>
        </div>
      )}
      {isExpired && !isResolved && (
        <p className="text-xs text-muted-foreground mb-3">{t('approval.expired')}</p>
      )}

      {/* Error message */}
      {errorMessage && (
        <p dir="auto" className="text-xs text-red-600 dark:text-red-400 mb-3">{errorMessage}</p>
      )}

      {/* Status messages */}
      {status === 'approved' && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-green-600 dark:text-green-400">✓ {t('approval.approved')}</p>
          {executionOutputText && (
            <div dir="auto" className="rounded border bg-background/70 p-2.5 text-xs text-foreground/90 whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
              {executionOutputText}
            </div>
          )}
        </div>
      )}
      {status === 'rejected' && (
        <p className="text-xs font-medium text-red-600 dark:text-red-400">✗ {t('approval.rejected')}</p>
      )}

      {/* Reject reason input */}
      {showRejectInput && !isResolved && !isProcessing && (
        <div className="mb-3">
          <input
            type="text"
            dir="auto"
            placeholder={t('approval.rejectPlaceholder')}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            className="w-full text-sm border rounded px-2 py-1.5 bg-background"
            maxLength={500}
          />
        </div>
      )}

      {/* Action buttons */}
      {!isResolved && !isExpired && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleApprove}
            disabled={isProcessing}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-md transition-colors',
              'bg-green-600 text-white hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed',
            )}
          >
            {isProcessing && status === 'approving' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            {t('approval.confirm')}
          </button>
          <button
            type="button"
            onClick={handleReject}
            disabled={isProcessing || (showRejectInput && !rejectReason.trim())}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-md transition-colors',
              'bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-400 dark:hover:bg-red-900/50',
              'disabled:opacity-50 disabled:cursor-not-allowed',
            )}
          >
            {isProcessing && status === 'rejecting' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <XCircle className="h-3.5 w-3.5" />
            )}
            {t('approval.reject')}
          </button>
        </div>
      )}
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const APPROVAL_FIELD_KEYS = new Set([
  'deviceId',
  'organizationId',
  'hospitalId',
  'departmentId',
  'locationId',
  'serviceTicketId',
  'maintenanceType',
  'technicalProblemCategory',
  'title',
  'description',
  'assignedEngineerUserId',
  'priorityCode',
  'dueDate',
  'taskId',
  'handoffNote',
  'source',
  'ticketType',
  'reportedImpact',
  'reportedProblemCategory',
  'requesterContactName',
  'requesterContactPhone',
]);

function formatPayloadForDisplay(
  payload: Record<string, unknown>,
  t: ReturnType<typeof useTranslations<'copilot'>>,
): [string, unknown][] {
  return Object.entries(payload)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => {
      const label = APPROVAL_FIELD_KEYS.has(key)
        ? t(`approval.fields.${key}` as Parameters<typeof t>[0])
        : key.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase());
      const isPathOrUrl = typeof value === 'string' && (value.includes('://') || value.includes('/') || value.includes('\\'));
      const displayValue = typeof value === 'string' && !isPathOrUrl ? value.replace(/_/g, ' ') : value;
      return [label, displayValue] as [string, unknown];
    });
}
