'use client';

import { useState, useEffect, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { MentionTextarea } from './mention-textarea';
import { completeDepartmentVisit, getDepartmentDevices } from '@/lib/actions/engineer-rounds';
import { toast } from 'sonner';
import { CheckCircle2, AlertTriangle, Loader2, Users, Clock, Flag } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

const QUICK_NOTE_PRESETS = [
  { key: 'allOk', icon: CheckCircle2 },
  { key: 'checkedWithStaff', icon: Users },
  { key: 'noAccess', icon: Clock },
  { key: 'followUp', icon: Flag },
] as const;

interface DepartmentVisitSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  visit: {
    id: string;
    departmentId: string;
    departmentName: string;
    status: string;
    notes?: { id: string; noteText: string; deviceMentions: any[]; author?: { fullName: string } }[];
    ticketCount?: number;
  } | null;
  roundId: string;
  hospitalId: string;
  onCompleted: () => void;
}

export function DepartmentVisitSheet({
  open,
  onOpenChange,
  visit,
  roundId,
  hospitalId,
  onCompleted,
}: DepartmentVisitSheetProps) {
  const router = useRouter();
  const t = useTranslations('rounds');
  const [noteText, setNoteText] = useState('');
  const [deviceMentions, setDeviceMentions] = useState<any[]>([]);
  const [devices, setDevices] = useState<any[]>([]);
  const [isPending, startTransition] = useTransition();
  const [loadingDevices, setLoadingDevices] = useState(false);

  // Load devices for this department
  useEffect(() => {
    if (visit && open) {
      setLoadingDevices(true);
      getDepartmentDevices(visit.departmentId).then(result => {
        if (result.success) {
          setDevices(result.data || []);
        }
        setLoadingDevices(false);
      });
    }
  }, [visit?.departmentId, open]);

  // Reset form when visit changes or dialog reopens
  useEffect(() => {
    if (open) {
      setNoteText('');
      setDeviceMentions([]);
    }
  }, [visit?.id, open]);

  if (!visit) return null;

  const isCompleted = visit.status === 'completed';

  const handleComplete = () => {
    startTransition(async () => {
      const result = await completeDepartmentVisit({
        visitId: visit.id,
        noteText: noteText.trim() || undefined,
        deviceMentions,
      });

      if (result.success) {
        toast.success(`${visit.departmentName} completed`);
        onCompleted();
        onOpenChange(false);
      } else {
        toast.error(result.error || 'Failed to complete visit');
      }
    });
  };

  const handleReportIssue = () => {
    // Navigate to ticket creation with round context pre-filled
    const params = new URLSearchParams({
      departmentId: visit.departmentId,
      hospitalId,
      roundVisitId: visit.id,
      source: 'department_device_selection',
    });
    router.push(`/tickets/create?${params.toString()}`);
    onOpenChange(false);
  };

  const handleTogglePreset = (label: string) => {
    const trimmed = noteText.trim();
    if (!trimmed) {
      setNoteText(label);
      return;
    }
    if (trimmed === label) {
      setNoteText('');
      return;
    }
    if (trimmed.includes(label)) {
      const cleaned = trimmed
        .split(' · ')
        .filter((part) => part.trim() !== label)
        .join(' · ')
        .trim();
      setNoteText(cleaned);
      return;
    }
    setNoteText(`${trimmed} · ${label}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg w-[calc(100%-1.5rem)] max-h-[calc(100dvh-2rem)] sm:max-h-[85vh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base sm:text-lg leading-snug">
            {isCompleted ? (
              <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0" />
            ) : (
              <div className="h-5 w-5 rounded-full border-2 border-muted-foreground/40 shrink-0" />
            )}
            <span className="truncate">{visit.departmentName}</span>
          </DialogTitle>
          <DialogDescription>
            {loadingDevices
              ? 'Loading devices...'
              : `${devices.length} device${devices.length !== 1 ? 's' : ''} in department`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Existing notes */}
          {visit.notes && visit.notes.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Previous Notes
              </h4>
              <div className="space-y-2 max-h-40 overflow-y-auto pe-1">
                {visit.notes.map(note => (
                  <div key={note.id} className="rounded-md bg-muted/50 border border-border/60 p-3 text-sm break-words">
                    <p>{note.noteText}</p>
                    {note.deviceMentions?.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {note.deviceMentions.map((m: any, i: number) => (
                          <span
                            key={`${m.deviceId}-${i}`}
                            className="inline-flex items-center text-xs bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 px-1.5 py-0.5 rounded"
                          >
                            @{m.deviceName}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Ticket count */}
          {(visit.ticketCount ?? 0) > 0 && (
            <div className="flex items-center gap-2 text-sm text-yellow-600 dark:text-yellow-400 bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200 dark:border-yellow-900/50 rounded-md px-3 py-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{visit.ticketCount} issue{visit.ticketCount !== 1 ? 's' : ''} reported</span>
            </div>
          )}

          {/* Note input (only if not completed) */}
          {!isCompleted && (
            <div className="space-y-2.5">
              {/* Quick-tap preset chips */}
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground block">
                  {t('departmentList.quickNotesLabel')}
                </span>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('departmentList.quickNotesLabel')}>
                  {QUICK_NOTE_PRESETS.map(({ key, icon: Icon }) => {
                    const label = t(`departmentList.presets.${key}`);
                    const isSelected = noteText.includes(label);
                    return (
                      <button
                        key={key}
                        type="button"
                        disabled={isPending}
                        aria-pressed={isSelected}
                        onClick={() => handleTogglePreset(label)}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 sm:py-1 text-xs font-medium transition-colors min-h-[34px] sm:min-h-[30px] disabled:opacity-50',
                          isSelected
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground'
                        )}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium block">
                  {t('departmentList.notes')}{' '}
                  <span className="text-muted-foreground font-normal">{t('departmentList.optional')}</span>
                </label>
                <MentionTextarea
                  key={`${visit.id}-${open ? 'open' : 'closed'}`}
                  value={noteText}
                  onChange={(val, mentions) => {
                    setNoteText(val);
                    setDeviceMentions(mentions);
                  }}
                  devices={devices}
                  placeholder='e.g. "All devices working well" or "Issue with @device..."'
                  disabled={isPending}
                  inlineDropdown
                />
              </div>
            </div>
          )}
        </div>

        {/* Action Buttons */}
        {!isCompleted && (
          <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-between gap-2 pt-2 border-t">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto justify-center gap-2 h-11 sm:h-10 text-yellow-600 border-yellow-300 hover:bg-yellow-50 dark:text-yellow-400 dark:border-yellow-800 dark:hover:bg-yellow-950/30"
              onClick={handleReportIssue}
              disabled={isPending}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Report Issue
            </Button>

            <Button
              type="button"
              className="w-full sm:w-auto h-11 sm:h-10 gap-2 text-sm sm:px-5"
              onClick={handleComplete}
              disabled={isPending}
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              )}
              Complete Department
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
