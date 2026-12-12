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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Phone,
  Mail,
  PhoneCall,
  Clock,
  Calendar,
  Building2,
  Wrench,
  CheckCircle2,
  Moon,
  ChevronDown,
  Edit,
  ExternalLink,
  Shield,
  Radio,
  FileText,
} from 'lucide-react';
import { EngineerTeamMember, updateEngineerDutyStatus } from '@/lib/actions/engineers';
import { EngineerDutyStatus } from '@/lib/db/schema/engineer-profiles';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

interface EngineerDetailsDialogProps {
  engineer: EngineerTeamMember | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit?: (engineer: EngineerTeamMember) => void;
  onStatusUpdated?: () => void;
}

export function EngineerDetailsDialog({
  engineer,
  open,
  onOpenChange,
  onEdit,
  onStatusUpdated,
}: EngineerDetailsDialogProps) {
  const t = useTranslations('team.detailsModal');
  const tDays = useTranslations('team.staffTeamView.days');
  const [currentStatus, setCurrentStatus] = useState<EngineerDutyStatus>(engineer?.dutyStatus || 'off_duty');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  useEffect(() => {
    if (engineer?.dutyStatus) {
      setCurrentStatus(engineer.dutyStatus);
    }
  }, [engineer?.dutyStatus]);

  if (!engineer) return null;

  const formatStatus = (status: EngineerDutyStatus) => t(`statuses.${status}`);

  const handleStatusChange = async (newStatus: EngineerDutyStatus) => {
    if (!engineer) return;
    setIsUpdatingStatus(true);
    try {
      const res = await updateEngineerDutyStatus(engineer.id, newStatus);
      if (res.success) {
        setCurrentStatus(newStatus);
        toast.success(t('statusUpdated', { status: formatStatus(newStatus) }));
        onStatusUpdated?.();
      } else {
        toast.error(res.error || t('statusUpdateFailed'));
      }
    } catch {
      toast.error(t('unexpectedError'));
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const getStatusBadge = (status: EngineerDutyStatus) => {
    switch (status) {
      case 'on_duty':
        return (
          <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 gap-1.5 font-medium whitespace-nowrap text-xs h-6 px-2.5">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            {t('badges.on_duty')}
          </Badge>
        );
      case 'on_call':
        return (
          <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30 gap-1.5 font-medium whitespace-nowrap text-xs h-6 px-2.5">
            <PhoneCall className="w-3.5 h-3.5 text-amber-500 animate-pulse" />
            {t('badges.on_call')}
          </Badge>
        );
      case 'in_maintenance':
        return (
          <Badge className="bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30 gap-1.5 font-medium whitespace-nowrap text-xs h-6 px-2.5">
            <Wrench className="w-3.5 h-3.5 text-blue-500" />
            {t('badges.in_maintenance')}
          </Badge>
        );
      case 'off_duty':
        return (
          <Badge variant="outline" className="text-muted-foreground gap-1.5 font-medium whitespace-nowrap text-xs h-6 px-2.5">
            <Moon className="w-3.5 h-3.5" />
            {t('badges.off_duty')}
          </Badge>
        );
    }
  };

  const cleanName = (engineer.fullName || '').replace(/^Eng\.\s*/i, '');
  const initials =
    cleanName
      .split(/\s+/)
      .filter(Boolean)
      .map((n) => n[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'BE';

  const ALL_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 gap-0 overflow-x-hidden">
        {/* Top Status Accent Bar */}
        <div
          className={`h-2 w-full ${
            currentStatus === 'on_duty'
              ? 'bg-emerald-500'
              : currentStatus === 'on_call'
              ? 'bg-amber-500'
              : currentStatus === 'in_maintenance'
              ? 'bg-blue-500'
              : 'bg-muted-foreground/30'
          }`}
        />

        {/* Dialog Header */}
        <div className="p-4 sm:p-6 pb-4 pe-10 sm:pe-12 border-b bg-card">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
            <div className="flex items-start gap-3 sm:gap-3.5 min-w-0">
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-primary/10 text-primary font-bold text-base sm:text-lg flex items-center justify-center border-2 border-primary/20 shrink-0 shadow-sm">
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-base sm:text-lg font-bold text-foreground leading-tight break-words">
                  {engineer.fullName}
                </DialogTitle>
                <p className="text-xs font-medium text-primary mt-0.5">{engineer.jobTitle}</p>
                {engineer.specialization && (
                  <Badge variant="secondary" className="text-[11px] font-normal mt-1.5 px-2 py-0.5">
                    {engineer.specialization}
                  </Badge>
                )}
              </div>
            </div>

            {/* Duty Status Selector & Edit */}
            <div className="flex flex-wrap items-center sm:flex-col sm:items-end gap-2 shrink-0">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="h-7 px-2 text-xs gap-1 hover:bg-muted/80 cursor-pointer border" disabled={isUpdatingStatus}>
                    {getStatusBadge(currentStatus)}
                    <ChevronDown className="h-3 w-3 text-muted-foreground ms-1" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56 text-xs">
                  <DropdownMenuItem onClick={() => handleStatusChange('on_duty')} className="gap-2 cursor-pointer">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    {t('badges.on_duty')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleStatusChange('on_call')} className="gap-2 cursor-pointer">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    {t('badges.on_call')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleStatusChange('in_maintenance')} className="gap-2 cursor-pointer">
                    <span className="w-2 h-2 rounded-full bg-blue-500" />
                    {t('badges.in_maintenance')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleStatusChange('off_duty')} className="gap-2 cursor-pointer">
                    <span className="w-2 h-2 rounded-full bg-slate-400" />
                    {t('statuses.off_duty')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {onEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs gap-1.5 text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    onOpenChange(false);
                    onEdit(engineer);
                  }}
                >
                  <Edit className="h-3.5 w-3.5" />
                  {t('editSchedule')}
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 space-y-5 text-xs">
          {/* 1. Contact Information Row */}
          <div>
            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2.5">
              {t('contactTitle')}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Mobile */}
              <div className="p-3 rounded-lg bg-muted/30 border border-border/50 flex flex-col justify-between min-w-0">
                <span className="text-[11px] text-muted-foreground flex items-center gap-1.5 mb-1">
                  <Phone className="w-3.5 h-3.5 text-primary shrink-0" />
                  {t('directMobile')}
                </span>
                {engineer.mobileNumber ? (
                  <div className="flex items-center justify-between gap-2 mt-1 min-w-0">
                    <span dir="ltr" className="font-semibold text-foreground text-xs truncate">
                      {engineer.mobileNumber}
                    </span>
                    <Button asChild size="sm" variant="ghost" className="h-6 px-2 text-xs text-primary shrink-0">
                      <a href={`tel:${engineer.mobileNumber}`}>{t('call')}</a>
                    </Button>
                  </div>
                ) : (
                  <span className="text-muted-foreground italic text-xs">{t('notProvided')}</span>
                )}
              </div>

              {/* Extension */}
              <div className="p-3 rounded-lg bg-muted/30 border border-border/50 flex flex-col justify-between min-w-0">
                <span className="text-[11px] text-muted-foreground flex items-center gap-1.5 mb-1">
                  <PhoneCall className="w-3.5 h-3.5 text-primary shrink-0" />
                  {t('hospitalExtension')}
                </span>
                <div className="mt-1">
                  {engineer.extension ? (
                    <span dir="ltr" className="font-bold text-foreground text-sm font-mono inline-block">
                      {engineer.extension}
                    </span>
                  ) : (
                    <span className="text-muted-foreground italic text-xs">{t('noExtension')}</span>
                  )}
                </div>
              </div>

              {/* Email */}
              <div className="p-3 rounded-lg bg-muted/30 border border-border/50 flex flex-col justify-between min-w-0">
                <span className="text-[11px] text-muted-foreground flex items-center gap-1.5 mb-1">
                  <Mail className="w-3.5 h-3.5 text-primary shrink-0" />
                  {t('emailAddress')}
                </span>
                <div className="flex items-center justify-between gap-2 mt-1 min-w-0">
                  <span dir="ltr" className="font-medium text-foreground text-xs truncate" title={engineer.email}>
                    {engineer.email}
                  </span>
                  <Button asChild size="sm" variant="ghost" className="h-6 px-2 text-xs text-primary shrink-0">
                    <a href={`mailto:${engineer.email}`}>{t('emailAction')}</a>
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* 2. Workload & Responsibilities Stats */}
          <div>
            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2.5">
              {t('workloadTitle')}
            </h4>
            <div className="grid grid-cols-3 gap-2 sm:gap-2.5 text-center">
              <div className="p-2.5 sm:p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex flex-col items-center justify-center">
                <p className="text-lg sm:text-xl font-bold text-emerald-700 dark:text-emerald-400">
                  {engineer.assignedDevicesCount}
                </p>
                <p className="text-[11px] text-muted-foreground mt-1 flex items-center justify-center gap-1 flex-wrap leading-tight">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                  <span>{t('assignedDevices')}</span>
                </p>
              </div>

              <div className="p-2.5 sm:p-3 rounded-lg bg-blue-500/10 border border-blue-500/20 flex flex-col items-center justify-center">
                <p className="text-lg sm:text-xl font-bold text-blue-700 dark:text-blue-400">
                  {engineer.activeTicketsCount}
                </p>
                <p className="text-[11px] text-muted-foreground mt-1 flex items-center justify-center gap-1 flex-wrap leading-tight">
                  <Wrench className="w-3 h-3 text-blue-600 shrink-0" />
                  <span>{t('activeTickets')}</span>
                </p>
              </div>

              <div className="p-2.5 sm:p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 flex flex-col items-center justify-center">
                <p className="text-lg sm:text-xl font-bold text-amber-700 dark:text-amber-400">
                  {engineer.activeMaintenanceCount}
                </p>
                <p className="text-[11px] text-muted-foreground mt-1 flex items-center justify-center gap-1 flex-wrap leading-tight">
                  <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                  <span>{t('pmTasks')}</span>
                </p>
              </div>
            </div>
          </div>

          {/* 3. Shift Schedule & Working Days */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                {t('scheduleTitle')}
              </h4>
              <Badge variant="outline" className="text-[11px] gap-1.5 font-mono shrink-0">
                <Clock className="w-3 h-3 text-primary shrink-0" />
                <span dir="ltr">{engineer.shiftHours || '08:00 AM - 04:00 PM'}</span>
              </Badge>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 p-2.5 sm:p-3 rounded-lg bg-muted/30 border border-border/50">
              {ALL_DAYS.map((day) => {
                const isWorking = engineer.workingDays.includes(day);
                const isOnCall = engineer.onCallDays.includes(day);
                return (
                  <div
                    key={day}
                    className={`py-2 px-1 text-center rounded-md border text-xs flex flex-col items-center justify-between min-h-[52px] ${
                      isWorking
                        ? 'bg-primary/10 border-primary/30 text-primary font-bold shadow-xs'
                        : isOnCall
                        ? 'bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-400 font-bold'
                        : 'bg-background/60 border-border/40 text-muted-foreground/50'
                    }`}
                  >
                    <span className="text-[11px] truncate max-w-full">{tDays(day)}</span>
                    <span className="text-[10px] mt-0.5 font-normal whitespace-nowrap">
                      {isWorking ? t('dayShift') : isOnCall ? t('dayCall') : t('dayOff')}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. Department Coverage */}
          <div>
            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex flex-wrap items-center justify-between gap-1.5">
              <span>
                {t('coverageTitle')}{' '}
                {engineer.coveredDepartments.length > 0
                  ? `(${engineer.coveredDepartments.length})`
                  : t('facilityWideTag')}
              </span>
              {engineer.hospitalName && (
                <span className="text-muted-foreground font-normal normal-case">{engineer.hospitalName}</span>
              )}
            </h4>
            <div className="flex flex-wrap gap-1.5 p-3 rounded-lg bg-muted/30 border border-border/50">
              {engineer.coveredDepartments.length > 0 ? (
                engineer.coveredDepartments.map((dept) => {
                  const label = dept.name.includes(dept.code) ? dept.name : `${dept.name} (${dept.code})`;
                  return (
                    <Badge
                      key={dept.id}
                      variant="secondary"
                      className="text-xs px-2.5 py-1 font-normal flex items-center gap-1.5"
                    >
                      <Building2 className="w-3 h-3 text-primary shrink-0" />
                      {label}
                    </Badge>
                  );
                })
              ) : (
                <span className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium leading-relaxed">
                  <Building2 className="w-3.5 h-3.5 text-primary shrink-0" />
                  {t('facilityWideDesc', {
                    hospital: engineer.hospitalName
                      ? t('inHospitalSuffix', { hospital: engineer.hospitalName })
                      : '',
                  })}
                </span>
              )}
            </div>
          </div>

          {/* 5. Notes & Qualifications */}
          {engineer.notes && (
            <div>
              <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-primary shrink-0" />
                {t('notesTitle')}
              </h4>
              <p className="text-xs text-foreground bg-muted/30 p-3 rounded-lg border border-border/50 leading-relaxed whitespace-pre-wrap">
                {engineer.notes}
              </p>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <DialogFooter className="p-4 border-t bg-muted/20 flex-row justify-between items-center sm:justify-between">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            {t('close')}
          </Button>

          <div className="flex items-center gap-2">
            {engineer.mobileNumber && (
              <Button asChild size="sm" className="gap-1.5">
                <a href={`tel:${engineer.mobileNumber}`}>
                  <Phone className="w-3.5 h-3.5" />
                  {t('callEngineer')}
                </a>
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
