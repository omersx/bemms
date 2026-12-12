'use client';

import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { EngineerTeamMember, updateEngineerProfile } from '@/lib/actions/engineers';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

interface EditEngineerDialogProps {
  engineer: EngineerTeamMember | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

const ALL_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function EditEngineerDialog({
  engineer,
  open,
  onOpenChange,
  onSuccess,
}: EditEngineerDialogProps) {
  const t = useTranslations('team.editModal');
  const tDays = useTranslations('team.staffTeamView.days');
  const [jobTitle, setJobTitle] = useState(engineer?.jobTitle || '');
  const [specialization, setSpecialization] = useState(engineer?.specialization || '');
  const [extension, setExtension] = useState(engineer?.extension || '');
  const [mobileNumber, setMobileNumber] = useState(engineer?.mobileNumber || '');
  const [shiftHours, setShiftHours] = useState(engineer?.shiftHours || '08:00 AM - 04:00 PM');
  const [workingDays, setWorkingDays] = useState<string[]>(engineer?.workingDays || []);
  const [onCallDays, setOnCallDays] = useState<string[]>(engineer?.onCallDays || []);
  const [notes, setNotes] = useState(engineer?.notes || '');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (engineer) {
      setJobTitle(engineer.jobTitle || '');
      setSpecialization(engineer.specialization || '');
      setExtension(engineer.extension || '');
      setMobileNumber(engineer.mobileNumber || '');
      setShiftHours(engineer.shiftHours || '08:00 AM - 04:00 PM');
      setWorkingDays(engineer.workingDays || []);
      setOnCallDays(engineer.onCallDays || []);
      setNotes(engineer.notes || '');
    }
  }, [engineer]);

  if (!engineer) return null;

  const toggleWorkingDay = (day: string) => {
    setWorkingDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const toggleOnCallDay = (day: string) => {
    setOnCallDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!engineer) return;
    setIsSubmitting(true);

    try {
      const res = await updateEngineerProfile(engineer.id, {
        jobTitle,
        specialization,
        extension,
        mobileNumber,
        shiftHours,
        workingDays,
        onCallDays,
        notes,
      });

      if (res.success) {
        toast.success(t('updatedSuccess', { name: engineer.fullName }));
        onOpenChange(false);
        onSuccess();
      } else {
        toast.error(res.error || t('updateFailed'));
      }
    } catch {
      toast.error(t('unexpectedError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {t('description', { name: engineer.fullName })}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t('jobTitle')}</Label>
              <Input
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder={t('jobTitlePlaceholder')}
                required
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t('specialization')}</Label>
              <Input
                value={specialization}
                onChange={(e) => setSpecialization(e.target.value)}
                placeholder={t('specializationPlaceholder')}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t('extension')}</Label>
              <Input
                dir="ltr"
                value={extension}
                onChange={(e) => setExtension(e.target.value)}
                placeholder={t('extensionPlaceholder')}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t('mobileNumber')}</Label>
              <Input
                dir="ltr"
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value)}
                placeholder={t('mobilePlaceholder')}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t('shiftHours')}</Label>
            <Input
              dir="ltr"
              value={shiftHours}
              onChange={(e) => setShiftHours(e.target.value)}
              placeholder={t('shiftHoursPlaceholder')}
              className="h-8 text-xs font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">{t('workingDays')}</Label>
            <div className="flex flex-wrap gap-1.5">
              {ALL_DAYS.map((day) => {
                const checked = workingDays.includes(day);
                return (
                  <button
                    type="button"
                    key={day}
                    onClick={() => toggleWorkingDay(day)}
                    className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                      checked
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-muted/40 text-muted-foreground border-border/70 hover:bg-muted'
                    }`}
                  >
                    {tDays(day)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">{t('onCallDays')}</Label>
            <div className="flex flex-wrap gap-1.5">
              {ALL_DAYS.map((day) => {
                const checked = onCallDays.includes(day);
                return (
                  <button
                    type="button"
                    key={day}
                    onClick={() => toggleOnCallDay(day)}
                    className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                      checked
                        ? 'bg-amber-500 text-white border-amber-600'
                        : 'bg-muted/40 text-muted-foreground border-border/70 hover:bg-muted'
                    }`}
                  >
                    {tDays(day)} 📞
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t('notes')}</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('notesPlaceholder')}
              rows={2}
              className="text-xs resize-none"
            />
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              {t('cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting}>
              {isSubmitting ? t('saving') : t('saveChanges')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

