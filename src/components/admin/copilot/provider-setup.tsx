'use client';

import { useState, useEffect } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Cpu,
  KeyRound,
  Link2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Save,
  RotateCcw,
  Zap,
  Brain,
  Eye,
  Server,
  FlaskConical,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLocale } from 'next-intl';
import {
  AI_PROVIDER_PRESETS,
  getProviderPreset,
  type CopilotProviderId,
} from '@/lib/ai/settings/presets';
import {
  clearCopilotProviderOverride,
  testCopilotProvider,
  updateCopilotProvider,
  updateCopilotRouting,
  type SafeProviderView,
  type SafeRoutingSlotView,
} from '@/lib/actions/ai-copilot-settings';
import type { ModelSlot } from '@/lib/ai/routing/types';

interface ProviderSetupProps {
  provider: SafeProviderView;
  routing: Record<ModelSlot, SafeRoutingSlotView>;
  isSysAdmin: boolean;
  onSaved: () => Promise<void>;
}

const SLOT_META: Record<
  ModelSlot,
  { labelEn: string; labelAr: string; descEn: string; descAr: string; icon: typeof Zap }
> = {
  fast: {
    labelEn: 'Fast Slot',
    labelAr: 'المسار السريع (Fast)',
    descEn: 'Simple lookups, helpdesk questions, and app guidance.',
    descAr: 'الاستفسارات السريعة ومساعدة النظام بتكلفة منخفضة.',
    icon: Zap,
  },
  reasoning: {
    labelEn: 'Reasoning Slot',
    labelAr: 'المسار التحليلي (Reasoning)',
    descEn: 'Root cause investigation, risk analysis, and agent synthesis.',
    descAr: 'تحليل الأعطال المتكررة وتقييم المخاطر وتلخيص الوكلاء.',
    icon: Brain,
  },
  vision: {
    labelEn: 'Vision Slot',
    labelAr: 'المسار البصري (Vision)',
    descEn: 'Equipment photos, serial plate reading, and visual damage checks.',
    descAr: 'قراءة صور الأجهزة وملصقات الأصول وفحص الأعطال المرئية.',
    icon: Eye,
  },
  local: {
    labelEn: 'Local / Private Slot',
    labelAr: 'المسار المحلي الخاص (Local)',
    descEn: 'Sensitive queries kept strictly inside hospital Ollama network.',
    descAr: 'البيانات الحساسة التي تُعالج محلياً داخل شبكة المستشفى فقط.',
    icon: Server,
  },
};

export function ProviderSetup({
  provider,
  routing,
  isSysAdmin,
  onSaved,
}: ProviderSetupProps) {
  const locale = useLocale();
  const isArabic = locale === 'ar';

  // Default provider state
  const [providerId, setProviderId] = useState<CopilotProviderId>(
    (provider.providerId as CopilotProviderId) || 'openai',
  );
  const [model, setModel] = useState(provider.model || 'gpt-4o');
  const [baseUrl, setBaseUrl] = useState(provider.baseUrl || '');
  const [apiKey, setApiKey] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);
  const [changeReason, setChangeReason] = useState('');

  const [savingDefault, setSavingDefault] = useState(false);
  const [resettingDefault, setResettingDefault] = useState(false);
  const [testingDefault, setTestingDefault] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  // Routing state
  const [slotsState, setSlotsState] = useState<
    Record<
      ModelSlot,
      {
        enabled: boolean;
        providerId: CopilotProviderId;
        modelId: string;
        baseUrl: string;
        apiKey: string;
        clearApiKey: boolean;
      }
    >
  >(() => ({
    fast: {
      enabled: routing.fast.enabled,
      providerId: (routing.fast.providerId as CopilotProviderId) || 'openai',
      modelId: routing.fast.modelId,
      baseUrl: routing.fast.baseUrl,
      apiKey: '',
      clearApiKey: false,
    },
    reasoning: {
      enabled: routing.reasoning.enabled,
      providerId: (routing.reasoning.providerId as CopilotProviderId) || 'anthropic',
      modelId: routing.reasoning.modelId,
      baseUrl: routing.reasoning.baseUrl,
      apiKey: '',
      clearApiKey: false,
    },
    vision: {
      enabled: routing.vision.enabled,
      providerId: (routing.vision.providerId as CopilotProviderId) || 'google',
      modelId: routing.vision.modelId,
      baseUrl: routing.vision.baseUrl,
      apiKey: '',
      clearApiKey: false,
    },
    local: {
      enabled: routing.local.enabled,
      providerId: (routing.local.providerId as CopilotProviderId) || 'ollama',
      modelId: routing.local.modelId,
      baseUrl: routing.local.baseUrl || 'http://localhost:11434/v1',
      apiKey: '',
      clearApiKey: false,
    },
  }));
  const [savingRouting, setSavingRouting] = useState(false);

  // Synchronize after external refresh
  useEffect(() => {
    setProviderId((provider.providerId as CopilotProviderId) || 'openai');
    setModel(provider.model || '');
    setBaseUrl(provider.baseUrl || '');
    setApiKey('');
    setClearApiKey(false);
  }, [provider]);

  const activePreset = getProviderPreset(providerId);

  const handleSelectProviderCard = (nextId: CopilotProviderId) => {
    if (!isSysAdmin) return;
    setProviderId(nextId);
    const preset = getProviderPreset(nextId);
    if (preset) {
      if (preset.defaultModel) {
        setModel(preset.defaultModel);
      }
      if (nextId === 'ollama' || nextId === 'openrouter' || nextId === 'openai') {
        setBaseUrl(preset.defaultBaseUrl || '');
      } else if (nextId !== 'custom') {
        setBaseUrl('');
      }
    }
    setTestResult(null);
  };

  const handleSaveDefault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSysAdmin) return;
    setSavingDefault(true);
    setTestResult(null);

    try {
      const res = await updateCopilotProvider({
        providerId,
        model: model.trim(),
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
        clearApiKey,
        changeReason: changeReason.trim() || undefined,
      });

      if (res.success) {
        toast.success(
          isArabic
            ? 'تم حفظ مزود الذكاء الاصطناعي وتفعيله فوراً'
            : 'Model provider saved and activated immediately',
        );
        setApiKey('');
        setClearApiKey(false);
        setChangeReason('');
        await onSaved();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل حفظ إعدادات المزود' : 'Failed to save provider configuration');
    } finally {
      setSavingDefault(false);
    }
  };

  const handleResetToEnv = async () => {
    if (!isSysAdmin) return;
    setResettingDefault(true);
    try {
      const res = await clearCopilotProviderOverride();
      if (res.success) {
        toast.success(
          isArabic ? 'تمت استعادة الإعداد من متغيرات البيئة (.env)' : 'Reset to .env fallback configuration',
        );
        await onSaved();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل إعادة التعيين' : 'Failed to reset provider override');
    } finally {
      setResettingDefault(false);
    }
  };

  const handleTestConnection = async () => {
    if (!isSysAdmin) return;
    setTestingDefault(true);
    setTestResult(null);

    try {
      const res = await testCopilotProvider({
        providerId,
        model: model.trim() || undefined,
        baseUrl: baseUrl.trim() || undefined,
        apiKey: apiKey.trim() || undefined,
        slot: 'default',
      });

      if (res.success) {
        const msg = isArabic
          ? `تم الاتصال بنجاح (${res.latencyMs}ms · النموذج: ${res.resolvedModelId})`
          : `Connected successfully in ${res.latencyMs}ms (${res.resolvedModelId})`;
        setTestResult({ success: true, message: msg });
        toast.success(msg);
      } else {
        setTestResult({ success: false, message: res.error });
        toast.error(res.error);
      }
    } catch {
      const errMsg = isArabic ? 'فشل اختبار الاتصال' : 'Connection test failed unexpectedly';
      setTestResult({ success: false, message: errMsg });
      toast.error(errMsg);
    } finally {
      setTestingDefault(false);
    }
  };

  const handleSaveRouting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSysAdmin) return;
    setSavingRouting(true);

    try {
      const res = await updateCopilotRouting({
        slots: {
          fast: {
            enabled: slotsState.fast.enabled,
            providerId: slotsState.fast.providerId,
            modelId: slotsState.fast.modelId.trim(),
            baseUrl: slotsState.fast.baseUrl.trim(),
            apiKey: slotsState.fast.apiKey.trim() || undefined,
            clearApiKey: slotsState.fast.clearApiKey,
          },
          reasoning: {
            enabled: slotsState.reasoning.enabled,
            providerId: slotsState.reasoning.providerId,
            modelId: slotsState.reasoning.modelId.trim(),
            baseUrl: slotsState.reasoning.baseUrl.trim(),
            apiKey: slotsState.reasoning.apiKey.trim() || undefined,
            clearApiKey: slotsState.reasoning.clearApiKey,
          },
          vision: {
            enabled: slotsState.vision.enabled,
            providerId: slotsState.vision.providerId,
            modelId: slotsState.vision.modelId.trim(),
            baseUrl: slotsState.vision.baseUrl.trim(),
            apiKey: slotsState.vision.apiKey.trim() || undefined,
            clearApiKey: slotsState.vision.clearApiKey,
          },
          local: {
            enabled: slotsState.local.enabled,
            providerId: slotsState.local.providerId,
            modelId: slotsState.local.modelId.trim(),
            baseUrl: slotsState.local.baseUrl.trim(),
            apiKey: slotsState.local.apiKey.trim() || undefined,
            clearApiKey: slotsState.local.clearApiKey,
          },
        },
      });

      if (res.success) {
        toast.success(
          isArabic ? 'تم حفظ قواعد التوجيه الذكي للنماذج' : 'Model routing configuration saved',
        );
        await onSaved();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل حفظ إعدادات التوجيه' : 'Failed to save routing configuration');
    } finally {
      setSavingRouting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ── Default Provider Card ── */}
      <form onSubmit={handleSaveDefault}>
        <Card>
          <CardHeader>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Cpu className="h-5 w-5 text-primary" />
                  {isArabic ? 'مزود الذكاء الاصطناعي الافتراضي' : 'Default AI Model Provider'}
                </CardTitle>
                <CardDescription>
                  {isArabic
                    ? 'اختر المزود الرئيسي للردود الهندسية وتوليد التوصيات. يتم تشفير مفاتيح API بتقنية AES-256-GCM.'
                    : 'Choose the primary LLM provider for Copilot reasoning. API keys are encrypted at rest with AES-256-GCM.'}
                </CardDescription>
              </div>
              <Badge
                variant={provider.source === 'database' ? 'default' : 'outline'}
                className="whitespace-nowrap shrink-0 self-start sm:self-center"
              >
                {provider.source === 'database'
                  ? (isArabic ? 'مصدر: قاعدة البيانات' : 'Source: Database')
                  : provider.source === 'env'
                    ? (isArabic ? 'مصدر: ملف .env' : 'Source: .env')
                    : (isArabic ? 'غير مهيأ' : 'Not Configured')}
              </Badge>
            </div>
          </CardHeader>

          <CardContent className="space-y-5">
            {/* Provider Dropdown Selector */}
            <div className="space-y-2 max-w-md">
              <Label htmlFor="default-provider-select">
                {isArabic ? 'نوع المزود (Provider)' : 'AI Provider'}
              </Label>
              <Select
                disabled={!isSysAdmin}
                value={providerId}
                onValueChange={(val) => handleSelectProviderCard(val as CopilotProviderId)}
              >
                <SelectTrigger id="default-provider-select" className="w-full">
                  <SelectValue placeholder={isArabic ? 'اختر مزود الذكاء الاصطناعي' : 'Select a provider'}>
                    {activePreset ? (isArabic ? activePreset.nameAr : activePreset.name) : providerId}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {AI_PROVIDER_PRESETS.map((preset) => (
                    <SelectItem key={preset.id} value={preset.id} className="py-2">
                      <div className="flex flex-col text-start">
                        <span className="font-medium text-sm">
                          {isArabic ? preset.nameAr : preset.name}
                        </span>
                        <span className="text-[11px] text-muted-foreground leading-snug">
                          {isArabic ? preset.descriptionAr : preset.description}
                        </span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {activePreset && (
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {isArabic ? activePreset.descriptionAr : activePreset.description}
                </p>
              )}
            </div>

            {/* Configuration Fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t">
              {/* Model ID */}
              <div className="space-y-2">
                <Label htmlFor="default-model">{isArabic ? 'معرف النموذج (Model ID)' : 'Model ID'}</Label>
                <Input
                  id="default-model"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  disabled={!isSysAdmin}
                  placeholder={activePreset?.defaultModel || 'gpt-4o'}
                />
                {activePreset && activePreset.suggestedModels.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {activePreset.suggestedModels.map((suggested) => (
                      <button
                        key={suggested}
                        type="button"
                        disabled={!isSysAdmin}
                        onClick={() => setModel(suggested)}
                        className={`text-[11px] px-2 py-0.5 rounded border transition-colors ${
                          model === suggested
                            ? 'bg-primary/10 border-primary/40 text-primary font-medium'
                            : 'bg-muted/40 border-border text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {suggested}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* API Key (Write-only) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="default-apikey" className="flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
                    {isArabic ? 'مفتاح API (للكتابة فقط)' : 'API Key (Write-Only)'}
                  </Label>
                  {provider.apiKeyConfigured && !clearApiKey && (
                    <Badge variant="secondary" className="text-[10px] font-mono">
                      {provider.apiKeyHint || '••••'}
                    </Badge>
                  )}
                </div>
                <div className="flex gap-2">
                  <Input
                    id="default-apikey"
                    type="password"
                    autoComplete="off"
                    value={apiKey}
                    disabled={!isSysAdmin}
                    onChange={(e) => {
                      setApiKey(e.target.value);
                      if (e.target.value) setClearApiKey(false);
                    }}
                    placeholder={
                      !activePreset?.requiresApiKey
                        ? (isArabic ? 'اختياري لهذا المزود' : 'Optional for this provider')
                        : provider.apiKeyConfigured && !clearApiKey
                          ? (isArabic ? 'اتركه فارغاً للإبقاء على المفتاح المحفوظ' : 'Leave blank to keep saved key')
                          : 'sk-...'
                    }
                  />
                  {provider.source === 'database' && provider.apiKeyConfigured && isSysAdmin && (
                    <Button
                      type="button"
                      variant={clearApiKey ? 'destructive' : 'outline'}
                      size="icon"
                      title={isArabic ? 'مسح المفتاح المحفوظ' : 'Clear stored API key'}
                      onClick={() => {
                        setClearApiKey(!clearApiKey);
                        setApiKey('');
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
                {clearApiKey && (
                  <p className="text-xs text-destructive">
                    {isArabic
                      ? 'سيتم حذف المفتاح المحفوظ عند الحفظ.'
                      : 'Stored API key will be cleared on save.'}
                  </p>
                )}
              </div>

              {/* Base URL */}
              {activePreset?.supportsCustomBaseUrl && (
                <div className="space-y-2">
                  <Label htmlFor="default-baseurl" className="flex items-center gap-1.5">
                    <Link2 className="h-3.5 w-3.5 text-muted-foreground" />
                    {isArabic ? 'عنوان الواجهة (Base URL)' : 'Custom Base URL'}
                    {providerId !== 'custom' && (
                      <span className="text-xs text-muted-foreground font-normal">
                        ({isArabic ? 'اختياري' : 'optional'})
                      </span>
                    )}
                  </Label>
                  <Input
                    id="default-baseurl"
                    type="url"
                    value={baseUrl}
                    disabled={!isSysAdmin}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={activePreset.defaultBaseUrl || 'https://api.example.com/v1'}
                  />
                </div>
              )}

              {/* Audit reason */}
              <div className="space-y-2">
                <Label htmlFor="provider-reason">
                  {isArabic ? 'سبب التغيير (سجل التدقيق)' : 'Change Reason (Audit Trail)'}
                </Label>
                <Input
                  id="provider-reason"
                  value={changeReason}
                  disabled={!isSysAdmin}
                  onChange={(e) => setChangeReason(e.target.value)}
                  placeholder={isArabic ? 'مثال: الترقية إلى GPT-4o' : 'e.g., Switched production Copilot to Claude Sonnet'}
                />
              </div>
            </div>

            {/* Connection Test Banner */}
            {testResult && (
              <div
                className={`p-3 rounded-md border text-xs flex items-center gap-2 ${
                  testResult.success
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                    : 'bg-destructive/10 border-destructive/30 text-destructive'
                }`}
              >
                {testResult.success ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{testResult.message}</span>
              </div>
            )}
          </CardContent>

          <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!isSysAdmin || testingDefault}
                onClick={handleTestConnection}
                className="gap-1.5"
              >
                {testingDefault ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FlaskConical className="h-4 w-4" />
                )}
                {isArabic ? 'اختبار الاتصال' : 'Test Connection'}
              </Button>

              {provider.source === 'database' && isSysAdmin && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={resettingDefault}
                  onClick={handleResetToEnv}
                  className="gap-1.5 text-muted-foreground"
                >
                  {resettingDefault ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  {isArabic ? 'استعادة .env' : 'Reset to .env'}
                </Button>
              )}
            </div>

            <Button type="submit" disabled={!isSysAdmin || savingDefault} className="gap-2">
              {savingDefault ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {isArabic ? 'حفظ المزود الافتراضي' : 'Save Default Provider'}
            </Button>
          </CardFooter>
        </Card>
      </form>

      {/* ── Per-Slot Model Routing ── */}
      <form onSubmit={handleSaveRouting}>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              {isArabic ? 'توجيه النماذج المتعدد (Model Routing)' : 'Intelligent Model Routing Slots'}
            </CardTitle>
            <CardDescription>
              {isArabic
                ? 'تخصيص نماذج محددة حسب طبيعة المهمة (سريع، استدلال، رؤية، محلي). المسارات المعطلة تعود للمزود الافتراضي.'
                : 'Assign specialized models per task complexity or privacy sensitivity. Disabled slots fall back to the default provider above.'}
            </CardDescription>
          </CardHeader>

          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(['fast', 'reasoning', 'vision', 'local'] as ModelSlot[]).map((slotKey) => {
              const meta = SLOT_META[slotKey];
              const SlotIcon = meta.icon;
              const slotVal = slotsState[slotKey];
              const savedMeta = routing[slotKey];

              return (
                <div
                  key={slotKey}
                  className={`rounded-lg border p-4 space-y-3 transition-colors ${
                    slotVal.enabled ? 'bg-card border-primary/30' : 'bg-muted/20 border-border'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <div className="rounded-md bg-primary/10 p-1.5 text-primary mt-0.5">
                        <SlotIcon className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm">
                            {isArabic ? meta.labelAr : meta.labelEn}
                          </span>
                          {savedMeta.source !== 'none' && (
                            <Badge variant="outline" className="text-[10px]">
                              {savedMeta.source === 'database' ? 'DB' : '.env'}
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {isArabic ? meta.descAr : meta.descEn}
                        </p>
                      </div>
                    </div>

                    <Switch
                      checked={slotVal.enabled}
                      disabled={!isSysAdmin}
                      onCheckedChange={(checked) =>
                        setSlotsState((prev) => ({
                          ...prev,
                          [slotKey]: { ...prev[slotKey], enabled: checked },
                        }))
                      }
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t">
                    <div className="space-y-1">
                      <Label className="text-xs">{isArabic ? 'المزود' : 'Provider'}</Label>
                      <Select
                        disabled={!isSysAdmin || !slotVal.enabled}
                        value={slotVal.providerId}
                        onValueChange={(val) =>
                          setSlotsState((prev) => ({
                            ...prev,
                            [slotKey]: { ...prev[slotKey], providerId: val as CopilotProviderId },
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {AI_PROVIDER_PRESETS.map((p) => (
                            <SelectItem key={p.id} value={p.id} className="text-xs">
                              {isArabic ? p.nameAr : p.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs">{isArabic ? 'النموذج' : 'Model ID'}</Label>
                      <Input
                        className="h-8 text-xs"
                        disabled={!isSysAdmin || !slotVal.enabled}
                        value={slotVal.modelId}
                        onChange={(e) =>
                          setSlotsState((prev) => ({
                            ...prev,
                            [slotKey]: { ...prev[slotKey], modelId: e.target.value },
                          }))
                        }
                        placeholder={
                          getProviderPreset(slotVal.providerId)?.defaultModel || 'model-id'
                        }
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs">{isArabic ? 'Base URL (اختياري)' : 'Base URL (opt.)'}</Label>
                      <Input
                        className="h-8 text-xs"
                        disabled={!isSysAdmin || !slotVal.enabled}
                        value={slotVal.baseUrl}
                        onChange={(e) =>
                          setSlotsState((prev) => ({
                            ...prev,
                            [slotKey]: { ...prev[slotKey], baseUrl: e.target.value },
                          }))
                        }
                        placeholder="https://..."
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs">{isArabic ? 'مفتاح مخصص' : 'Override Key'}</Label>
                        {savedMeta.apiKeyConfigured && (
                          <span className="text-[10px] font-mono text-muted-foreground">
                            {savedMeta.apiKeyHint || '••••'}
                          </span>
                        )}
                      </div>
                      <Input
                        type="password"
                        autoComplete="off"
                        className="h-8 text-xs"
                        disabled={!isSysAdmin || !slotVal.enabled}
                        value={slotVal.apiKey}
                        onChange={(e) =>
                          setSlotsState((prev) => ({
                            ...prev,
                            [slotKey]: { ...prev[slotKey], apiKey: e.target.value },
                          }))
                        }
                        placeholder={
                          savedMeta.apiKeyConfigured
                            ? (isArabic ? 'محفوظ' : 'Saved')
                            : (isArabic ? 'اختياري' : 'Inherits default')
                        }
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>

          <CardFooter className="flex justify-end border-t pt-4">
            <Button type="submit" disabled={!isSysAdmin || savingRouting} className="gap-2">
              {savingRouting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {isArabic ? 'حفظ توجيه النماذج' : 'Save Model Routing'}
            </Button>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
}
