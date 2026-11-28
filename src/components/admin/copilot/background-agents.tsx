'use client';

import { useState } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Bot,
  Play,
  Save,
  Loader2,
  Clock,
  Activity,
  RefreshCw,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLocale } from 'next-intl';
import type {
  AgentScheduleRecord,
  BackgroundAgentType,
  ScheduleConfiguration,
} from '@/lib/ai/scheduler/types';
import {
  ensureDefaultSchedulesAction,
  toggleAgentScheduleAction,
  triggerAgentScheduleRunAction,
  upsertAgentScheduleAction,
} from '@/lib/actions/ai-scheduler';
import {
  getCopilotAuditEventsAction,
  type AIAuditEventView,
} from '@/lib/actions/ai-copilot-settings';
import type { AIAuditEventFilter } from '@/lib/validators/ai-copilot';

interface BackgroundAgentsPanelProps {
  copilotEnabled: boolean;
  initialSchedules: AgentScheduleRecord[];
  initialAuditEvents: AIAuditEventView[];
}

const AGENT_META: Record<
  BackgroundAgentType,
  { nameEn: string; nameAr: string; descEn: string; descAr: string }
> = {
  pm_monitor: {
    nameEn: 'Daily PM Monitor',
    nameAr: 'مراقب الصيانة الوقائية اليومي',
    descEn: 'Scans overdue and upcoming PM occurrences and notifies biomedical engineers.',
    descAr: 'يفحص مهام الصيانة الوقائية المتأخرة والقادمة ويرسل تنبيهات لفريق الهندسة الطبية.',
  },
  failure_monitor: {
    nameEn: 'Failure Pattern Monitor',
    nameAr: 'مراقب أنماط الأعطال المتكررة',
    descEn: 'Detects recurring device breakdowns and optionally proposes draft maintenance tasks.',
    descAr: 'يكتشف الأعطال المتكررة لنفس الجهاز ويقترح إنشاء مهام صيانة وقائية.',
  },
  asset_risk: {
    nameEn: 'Asset Risk Evaluator',
    nameAr: 'مقيّم مخاطر الأصول الطبية',
    descEn: 'Computes 0–100 device risk scores using criticality, failures, and repair spend.',
    descAr: 'يحسب مؤشر خطورة الأجهزة بناءً على الحساسية وتكرار الأعطال وتكاليف الإصلاح.',
  },
};

const CRON_PRESETS = [
  { value: '0 6 * * *', labelEn: 'Daily 06:00 UTC', labelAr: 'يومياً 06:00 UTC' },
  { value: '0 7 * * *', labelEn: 'Daily 07:00 UTC', labelAr: 'يومياً 07:00 UTC' },
  { value: '0 */6 * * *', labelEn: 'Every 6 hours', labelAr: 'كل 6 ساعات' },
  { value: '0 6 * * 1', labelEn: 'Weekly (Mon 06:00)', labelAr: 'أسبوعياً (الإثنين 06:00)' },
];

export function BackgroundAgentsPanel({
  copilotEnabled,
  initialSchedules,
  initialAuditEvents,
}: BackgroundAgentsPanelProps) {
  const locale = useLocale();
  const isArabic = locale === 'ar';

  const [schedules, setSchedules] = useState<AgentScheduleRecord[]>(initialSchedules);
  const [initializing, setInitializing] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  // Per-schedule local draft edits (schedule cron + config)
  const [drafts, setDrafts] = useState<
    Record<string, { schedule: string; config: ScheduleConfiguration }>
  >(() =>
    Object.fromEntries(
      initialSchedules.map((s) => [
        s.id,
        { schedule: s.schedule, config: s.configuration || {} },
      ]),
    ),
  );

  // Audit feed state
  const [auditEvents, setAuditEvents] = useState<AIAuditEventView[]>(initialAuditEvents);
  const [eventFilter, setEventFilter] = useState<AIAuditEventFilter>('all');
  const [loadingAudit, setLoadingAudit] = useState(false);

  const syncSchedulesState = (nextList: AgentScheduleRecord[]) => {
    setSchedules(nextList);
    setDrafts((prev) => {
      const nextDrafts: Record<string, { schedule: string; config: ScheduleConfiguration }> = {};
      for (const s of nextList) {
        nextDrafts[s.id] = prev[s.id] || {
          schedule: s.schedule,
          config: s.configuration || {},
        };
      }
      return nextDrafts;
    });
  };

  const handleInitializeDefaults = async () => {
    setInitializing(true);
    try {
      const res = await ensureDefaultSchedulesAction();
      if (res.success) {
        syncSchedulesState(res.data);
        toast.success(
          isArabic ? 'تمت تهيئة الوكلاء الافتراضيين بنجاح' : 'Default background agents initialized',
        );
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشلت تهيئة الوكلاء' : 'Failed to initialize default schedules');
    } finally {
      setInitializing(false);
    }
  };

  const handleToggle = async (schedule: AgentScheduleRecord, enabled: boolean) => {
    try {
      const res = await toggleAgentScheduleAction({
        scheduleId: schedule.id,
        enabled,
      });
      if (res.success) {
        setSchedules((prev) => prev.map((s) => (s.id === schedule.id ? res.data : s)));
        toast.success(
          enabled
            ? (isArabic ? 'تم تفعيل الجدولة' : 'Agent schedule enabled')
            : (isArabic ? 'تم إيقاف الجدولة' : 'Agent schedule paused'),
        );
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل تحديث الحالة' : 'Failed to toggle schedule');
    }
  };

  const handleSaveSchedule = async (schedule: AgentScheduleRecord) => {
    const draft = drafts[schedule.id];
    if (!draft) return;
    setSavingId(schedule.id);
    try {
      const res = await upsertAgentScheduleAction({
        agentType: schedule.agentType,
        schedule: draft.schedule.trim(),
        configuration: draft.config,
      });
      if (res.success) {
        setSchedules((prev) => prev.map((s) => (s.id === schedule.id ? res.data : s)));
        toast.success(isArabic ? 'تم حفظ إعدادات الوكيل' : 'Agent schedule saved');
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل حفظ الجدولة' : 'Failed to save schedule');
    } finally {
      setSavingId(null);
    }
  };

  const handleRunNow = async (schedule: AgentScheduleRecord) => {
    setRunningId(schedule.id);
    try {
      const res = await triggerAgentScheduleRunAction({ scheduleId: schedule.id });
      if (res.success) {
        toast.success(
          isArabic
            ? `اكتمل التشغيل: ${res.data.findings.length} نتائج · ${res.data.notificationsSent} إشعارات`
            : `Run complete: ${res.data.findings.length} findings · ${res.data.notificationsSent} alerts`,
        );
        await handleRefreshAudit(eventFilter);
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل تشغيل الوكيل' : 'Failed to run agent');
    } finally {
      setRunningId(null);
    }
  };

  const handleRefreshAudit = async (filterType: AIAuditEventFilter) => {
    setLoadingAudit(true);
    try {
      const res = await getCopilotAuditEventsAction({
        eventType: filterType,
        limit: 40,
      });
      if (res.success) {
        setAuditEvents(res.data);
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'تعذر تحديث سجل التدقيق' : 'Failed to load AI audit events');
    } finally {
      setLoadingAudit(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ── Background Scheduler Section ── */}
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Bot className="h-5 w-5 text-primary" />
                {isArabic ? 'الوكلاء الخلفيون المجدولون' : 'Scheduled Background Agents'}
              </CardTitle>
              <CardDescription>
                {isArabic
                  ? 'يعمل الوكلاء الخلفيون ضمن نطاق المؤسسة وبصلاحيات مقيدة لإنشاء التنبيهات والمقترحات فقط.'
                  : 'Background monitors run strictly within organization service-account scope and never auto-execute destructive writes.'}
              </CardDescription>
            </div>

            {copilotEnabled && schedules.length === 0 && (
              <Button
                size="sm"
                onClick={handleInitializeDefaults}
                disabled={initializing}
                className="gap-1.5"
              >
                {initializing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {isArabic ? 'تهيئة الوكلاء الافتراضيين' : 'Initialize Default Agents'}
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {!copilotEnabled ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 flex items-center gap-3 text-xs text-amber-800 dark:text-amber-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                {isArabic
                  ? 'قم بتفعيل مساعد الذكاء الاصطناعي من الأعلى لإدارة وتشغيل الوكلاء الخلفيين للمؤسسة.'
                  : 'Enable the AI Engineering Copilot feature flag above to configure and run organization background agents.'}
              </span>
            </div>
          ) : schedules.length === 0 ? (
            <div className="py-10 text-center border rounded-lg bg-muted/20 text-xs text-muted-foreground">
              {isArabic
                ? 'لم يتم إنشاء جداول الوكلاء الخلفيين لهذه المؤسسة بعد.'
                : 'No background agent schedules initialized for this organization yet.'}
            </div>
          ) : (
            <div className="space-y-4">
              {schedules.map((sch) => {
                const meta = AGENT_META[sch.agentType];
                const draft = drafts[sch.id] || {
                  schedule: sch.schedule,
                  config: sch.configuration || {},
                };

                return (
                  <div key={sch.id} className="rounded-lg border p-4 space-y-4 bg-card">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm">
                            {isArabic ? meta.nameAr : meta.nameEn}
                          </span>
                          {sch.lastRunStatus && (
                            <Badge
                              variant={
                                sch.lastRunStatus === 'success'
                                  ? 'default'
                                  : sch.lastRunStatus === 'failed'
                                    ? 'destructive'
                                    : 'secondary'
                              }
                              className="text-[10px]"
                            >
                              {sch.lastRunStatus}
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {isArabic ? meta.descAr : meta.descEn}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Switch
                          checked={sch.enabled}
                          onCheckedChange={(val) => handleToggle(sch, val)}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={runningId === sch.id}
                          onClick={() => handleRunNow(sch)}
                          className="h-8 gap-1.5 text-xs"
                        >
                          {runningId === sch.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                          {isArabic ? 'تشغيل الآن' : 'Run Now'}
                        </Button>
                      </div>
                    </div>

                    {/* Schedule & Threshold Controls */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t">
                      <div className="space-y-1.5">
                        <Label className="text-xs flex items-center gap-1">
                          <Clock className="h-3 w-3 text-muted-foreground" />
                          {isArabic ? 'تعبير Cron (UTC)' : 'Cron Schedule (UTC)'}
                        </Label>
                        <div className="flex gap-1.5">
                          <Input
                            value={draft.schedule}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [sch.id]: { ...draft, schedule: e.target.value },
                              }))
                            }
                            className="h-8 text-xs font-mono"
                          />
                          <Select
                            value=""
                            onValueChange={(val) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [sch.id]: { ...draft, schedule: val },
                              }))
                            }
                          >
                            <SelectTrigger className="h-8 w-28 text-xs">
                              <SelectValue placeholder={isArabic ? 'قالب' : 'Preset'} />
                            </SelectTrigger>
                            <SelectContent>
                              {CRON_PRESETS.map((p) => (
                                <SelectItem key={p.value} value={p.value} className="text-xs">
                                  {isArabic ? p.labelAr : p.labelEn}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {sch.agentType === 'pm_monitor' && (
                        <>
                          <div className="space-y-1.5">
                            <Label className="text-xs">
                              {isArabic ? 'أيام التنبيه المسبق (Lead Days)' : 'PM Lead Window (Days)'}
                            </Label>
                            <Input
                              type="number"
                              min={1}
                              max={90}
                              value={draft.config.pmLeadDays ?? 7}
                              onChange={(e) =>
                                setDrafts((prev) => ({
                                  ...prev,
                                  [sch.id]: {
                                    ...draft,
                                    config: {
                                      ...draft.config,
                                      pmLeadDays: parseInt(e.target.value, 10) || 7,
                                    },
                                  },
                                }))
                              }
                              className="h-8 text-xs"
                            />
                          </div>
                          <div className="flex items-end pb-1">
                            <div className="flex items-center space-x-2 rtl:space-x-reverse">
                              <Checkbox
                                id={`pm-empty-${sch.id}`}
                                checked={Boolean(draft.config.notifyWhenEmpty)}
                                onCheckedChange={(val) =>
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [sch.id]: {
                                      ...draft,
                                      config: {
                                        ...draft.config,
                                        notifyWhenEmpty: Boolean(val),
                                      },
                                    },
                                  }))
                                }
                              />
                              <Label htmlFor={`pm-empty-${sch.id}`} className="text-xs cursor-pointer">
                                {isArabic ? 'إشعار حتى بدون مهام مستحقة' : 'Notify even when 0 due'}
                              </Label>
                            </div>
                          </div>
                        </>
                      )}

                      {sch.agentType === 'failure_monitor' && (
                        <>
                          <div className="space-y-1.5">
                            <Label className="text-xs">
                              {isArabic ? 'عتبة تكرار العطل' : 'Repeat Failure Threshold'}
                            </Label>
                            <Input
                              type="number"
                              min={2}
                              max={20}
                              value={draft.config.repeatFailureThreshold ?? 3}
                              onChange={(e) =>
                                setDrafts((prev) => ({
                                  ...prev,
                                  [sch.id]: {
                                    ...draft,
                                    config: {
                                      ...draft.config,
                                      repeatFailureThreshold: parseInt(e.target.value, 10) || 3,
                                    },
                                  },
                                }))
                              }
                              className="h-8 text-xs"
                            />
                          </div>
                          <div className="flex items-end pb-1">
                            <div className="flex items-center space-x-2 rtl:space-x-reverse">
                              <Checkbox
                                id={`fail-prop-${sch.id}`}
                                checked={Boolean(draft.config.autoProposeTask)}
                                onCheckedChange={(val) =>
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [sch.id]: {
                                      ...draft,
                                      config: {
                                        ...draft.config,
                                        autoProposeTask: Boolean(val),
                                      },
                                    },
                                  }))
                                }
                              />
                              <Label htmlFor={`fail-prop-${sch.id}`} className="text-xs cursor-pointer">
                                {isArabic ? 'اقتراح مهمة صيانة تلقائياً' : 'Auto-propose draft task'}
                              </Label>
                            </div>
                          </div>
                        </>
                      )}

                      {sch.agentType === 'asset_risk' && (
                        <>
                          <div className="space-y-1.5">
                            <Label className="text-xs">
                              {isArabic ? 'نطاق المسح (أيام)' : 'Lookback Window (Days)'}
                            </Label>
                            <Input
                              type="number"
                              min={30}
                              max={1825}
                              value={draft.config.riskLookbackDays ?? 365}
                              onChange={(e) =>
                                setDrafts((prev) => ({
                                  ...prev,
                                  [sch.id]: {
                                    ...draft,
                                    config: {
                                      ...draft.config,
                                      riskLookbackDays: parseInt(e.target.value, 10) || 365,
                                    },
                                  },
                                }))
                              }
                              className="h-8 text-xs"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-xs">
                              {isArabic ? 'حد الخطورة العالية (0-100)' : 'High-Risk Threshold (0-100)'}
                            </Label>
                            <Input
                              type="number"
                              min={20}
                              max={95}
                              value={draft.config.highRiskScoreThreshold ?? 60}
                              onChange={(e) =>
                                setDrafts((prev) => ({
                                  ...prev,
                                  [sch.id]: {
                                    ...draft,
                                    config: {
                                      ...draft.config,
                                      highRiskScoreThreshold: parseInt(e.target.value, 10) || 60,
                                    },
                                  },
                                }))
                              }
                              className="h-8 text-xs"
                            />
                          </div>
                        </>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground pt-1">
                      <div className="flex items-center gap-3 flex-wrap">
                        <span>
                          {isArabic ? 'آخر تشغيل:' : 'Last run:'}{' '}
                          {sch.lastRunAt ? new Date(sch.lastRunAt).toLocaleString() : '—'}
                        </span>
                        {sch.nextRunAt && (
                          <span>
                            · {isArabic ? 'التشغيل القادم:' : 'Next:'}{' '}
                            {new Date(sch.nextRunAt).toLocaleString()}
                          </span>
                        )}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={savingId === sch.id}
                        onClick={() => handleSaveSchedule(sch)}
                        className="h-7 text-xs gap-1"
                      >
                        {savingId === sch.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Save className="h-3 w-3" />
                        )}
                        {isArabic ? 'حفظ' : 'Save'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── AI Audit Events Trail ── */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Activity className="h-5 w-5 text-primary" />
                {isArabic ? 'سجل تدقيق عمليات الذكاء الاصطناعي' : 'AI Operations Audit Feed'}
              </CardTitle>
              <CardDescription>
                {isArabic
                  ? 'تتبع استدعاءات النماذج، أدوات MCP، ومهام الوكلاء الخلفيين دون تخزين النصوص الحساسة.'
                  : 'Metadata audit trail for model invocations, MCP tool executions, and background agent runs.'}
              </CardDescription>
            </div>

            <div className="flex items-center gap-2">
              <Select
                value={eventFilter}
                onValueChange={(val) => {
                  const typed = val as AIAuditEventFilter;
                  setEventFilter(typed);
                  void handleRefreshAudit(typed);
                }}
              >
                <SelectTrigger className="w-44 h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{isArabic ? 'جميع الأحداث' : 'All Events'}</SelectItem>
                  <SelectItem value="model_call">model_call</SelectItem>
                  <SelectItem value="mcp_tool_call">mcp_tool_call</SelectItem>
                  <SelectItem value="knowledge_search">knowledge_search</SelectItem>
                  <SelectItem value="tool_call">tool_call</SelectItem>
                  <SelectItem value="background_agent_run">background_agent_run</SelectItem>
                  <SelectItem value="error">error</SelectItem>
                </SelectContent>
              </Select>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loadingAudit}
                onClick={() => handleRefreshAudit(eventFilter)}
                className="h-8 gap-1.5 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
                {isArabic ? 'تحديث' : 'Refresh'}
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {auditEvents.length === 0 ? (
            <div className="py-8 text-center border rounded-lg bg-muted/20 text-xs text-muted-foreground">
              {isArabic
                ? 'لا توجد أحداث ذكاء اصطناعي مسجلة حتى الآن.'
                : 'No AI audit events recorded yet.'}
            </div>
          ) : (
            <div className="rounded-lg border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">{isArabic ? 'الوقت' : 'Time'}</TableHead>
                    <TableHead className="text-xs">{isArabic ? 'الحدث' : 'Event'}</TableHead>
                    <TableHead className="text-xs">{isArabic ? 'المستخدم' : 'User'}</TableHead>
                    <TableHead className="text-xs">{isArabic ? 'الأداة / النموذج' : 'Tool / Model'}</TableHead>
                    <TableHead className="text-xs">{isArabic ? 'الزمن' : 'Latency'}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {auditEvents.map((ev) => (
                    <TableRow key={ev.id}>
                      <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
                        {new Date(ev.createdAt).toLocaleString()}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={ev.eventType === 'error' || ev.errorCategory ? 'destructive' : 'outline'}
                          className="font-mono text-[10px]"
                        >
                          {ev.eventType}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">{ev.actorName}</TableCell>
                      <TableCell className="text-xs font-mono max-w-[240px] truncate">
                        {ev.toolName || ev.modelId || '—'}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        {ev.latencyMs !== null ? `${ev.latencyMs}ms` : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
