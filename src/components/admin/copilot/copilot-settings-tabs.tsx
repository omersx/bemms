'use client';

import { useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sparkles,
  Cpu,
  BookOpen,
  Plug,
  Bot,
  Wand2,
  ShieldAlert,
  CheckCircle2,
  Power,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLocale, useTranslations } from 'next-intl';
import {
  getCopilotSettings,
  toggleCopilotFeatureFlag,
  type AIAuditEventView,
  type CopilotSettingsView,
} from '@/lib/actions/ai-copilot-settings';
import type { AgentScheduleRecord } from '@/lib/ai/scheduler/types';
import { ProviderSetup } from './provider-setup';
import { KnowledgeBaseBrowser } from './knowledge-base-browser';
import { MCPServerManager } from './mcp-server-manager';
import { BackgroundAgentsPanel } from './background-agents';
import { SkillsManager } from './skills-manager';

interface CopilotSettingsTabsProps {
  initialSettings: CopilotSettingsView;
  initialSchedules: AgentScheduleRecord[];
  initialAuditEvents: AIAuditEventView[];
}

export function CopilotSettingsTabs({
  initialSettings,
  initialSchedules,
  initialAuditEvents,
}: CopilotSettingsTabsProps) {
  const t = useTranslations('admin');
  const locale = useLocale();
  const isArabic = locale === 'ar';
  const router = useRouter();

  const [settings, setSettings] = useState<CopilotSettingsView>(initialSettings);
  const [activeTab, setActiveTab] = useState<string>('providers');
  const [togglingFeature, setTogglingFeature] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const refreshSettings = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await getCopilotSettings();
      if (res.success) {
        setSettings(res.data);
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(t('unexpectedError'));
    } finally {
      setRefreshing(false);
    }
  }, [t]);

  const handleToggleCopilot = async () => {
    setTogglingFeature(true);
    try {
      const nextState = !settings.copilotEnabled;
      const res = await toggleCopilotFeatureFlag(nextState);
      if (res.success) {
        toast.success(
          nextState
            ? (isArabic ? 'تم تفعيل مساعد الذكاء الاصطناعي' : 'AI Engineering Copilot enabled')
            : (isArabic ? 'تم تعطيل مساعد الذكاء الاصطناعي' : 'AI Engineering Copilot disabled'),
        );
        await refreshSettings();
        router.refresh();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(t('unexpectedError'));
    } finally {
      setTogglingFeature(false);
    }
  };

  const activeMcpCount = settings.mcp.servers.filter((s) => s.enabled).length;
  const connectedMcpCount = settings.mcp.servers.filter((s) => s.runtimeStatus === 'connected').length;

  return (
    <div className="space-y-6">
      {/* ── Page Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-primary shrink-0" />
            {t('copilot.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {t('copilot.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Badge
            variant={settings.copilotEnabled ? 'default' : 'secondary'}
            className="gap-1.5 px-3 py-1 text-xs"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                settings.copilotEnabled ? 'bg-emerald-400' : 'bg-muted-foreground/50'
              }`}
            />
            {settings.copilotEnabled ? t('copilot.status.enabled') : t('copilot.status.disabled')}
          </Badge>

          <Button
            variant={settings.copilotEnabled ? 'outline' : 'default'}
            size="sm"
            onClick={handleToggleCopilot}
            disabled={togglingFeature}
            className="gap-1.5"
          >
            {togglingFeature ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Power className="h-3.5 w-3.5" />
            )}
            {settings.copilotEnabled
              ? (isArabic ? 'تعطيل المساعد' : 'Disable Copilot')
              : t('copilot.status.enableNow')}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={refreshSettings}
            disabled={refreshing}
            title={isArabic ? 'تحديث الحالة' : 'Refresh status'}
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* ── Role & Encryption Status Notices ── */}
      {!settings.isSysAdmin && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardContent className="p-3.5 flex items-center gap-3 text-xs text-amber-800 dark:text-amber-300">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{t('copilot.status.sysAdminOnly')}</span>
          </CardContent>
        </Card>
      )}

      {settings.isSysAdmin && !settings.encryptionReady && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="p-3.5 flex items-center gap-3 text-xs text-destructive">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>
              {isArabic
                ? 'لم يتم العثور على AI_ENCRYPTION_KEY أو NEXTAUTH_SECRET في الخادم — أضفه في ملف .env.local لحفظ مفاتيح API المشفرة.'
                : 'Neither AI_ENCRYPTION_KEY nor NEXTAUTH_SECRET is configured — add one in .env.local to encrypt and store API keys.'}
            </span>
          </CardContent>
        </Card>
      )}

      {/* ── Quick Status Overview Strip ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="bg-card/60">
          <CardContent className="p-3.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground font-medium">
                {isArabic ? 'المزود الافتراضي' : 'Active Provider'}
              </p>
              <p className="text-sm font-semibold truncate">
                {settings.provider.source === 'none'
                  ? (isArabic ? 'وضع الأدلة المنظمة' : 'Evidence Mode')
                  : `${settings.provider.providerId} · ${settings.provider.model || 'default'}`}
              </p>
            </div>
            <Cpu className="h-4 w-4 text-primary shrink-0" />
          </CardContent>
        </Card>

        <Card className="bg-card/60">
          <CardContent className="p-3.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground font-medium">
                {isArabic ? 'مستندات المعرفة' : 'Knowledge Docs'}
              </p>
              <p className="text-sm font-semibold truncate">
                {settings.knowledgeBase.totalDocuments}{' '}
                {isArabic ? 'مستند' : 'docs'} · {settings.knowledgeBase.totalSections}{' '}
                {isArabic ? 'قسم' : 'sections'}
              </p>
            </div>
            <BookOpen className="h-4 w-4 text-primary shrink-0" />
          </CardContent>
        </Card>

        <Card className="bg-card/60">
          <CardContent className="p-3.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground font-medium">
                {isArabic ? 'خوادم MCP' : 'MCP Servers'}
              </p>
              <p className="text-sm font-semibold truncate">
                {settings.mcp.enabled
                  ? `${activeMcpCount} ${isArabic ? 'مُفعّل' : 'enabled'} (${connectedMcpCount} ${isArabic ? 'متصل' : 'connected'})`
                  : (isArabic ? 'معطّل عالمياً' : 'Disabled')}
              </p>
            </div>
            <Plug className="h-4 w-4 text-primary shrink-0" />
          </CardContent>
        </Card>

        <Card className="bg-card/60">
          <CardContent className="p-3.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground font-medium">
                {isArabic ? 'المزامنة الفورية' : 'Runtime State'}
              </p>
              <p className="text-sm font-semibold truncate flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                {isArabic ? 'تطبيق فوري للتغييرات' : 'Live Sync Active'}
              </p>
            </div>
            <Bot className="h-4 w-4 text-primary shrink-0" />
          </CardContent>
        </Card>
      </div>

      {/* ── Main 5 Tabs ── */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="grid grid-cols-2 md:grid-cols-5 w-full h-auto p-1 gap-1">
          <TabsTrigger value="providers" className="flex items-center gap-2 py-2.5">
            <Cpu className="h-4 w-4" />
            <span>{t('copilot.tabs.providers')}</span>
          </TabsTrigger>
          <TabsTrigger value="knowledge-base" className="flex items-center gap-2 py-2.5">
            <BookOpen className="h-4 w-4" />
            <span>{t('copilot.tabs.knowledgeBase')}</span>
          </TabsTrigger>
          <TabsTrigger value="skills" className="flex items-center gap-2 py-2.5">
            <Wand2 className="h-4 w-4" />
            <span>{t('copilot.tabs.skills')}</span>
          </TabsTrigger>
          <TabsTrigger value="mcp" className="flex items-center gap-2 py-2.5">
            <Plug className="h-4 w-4" />
            <span>{t('copilot.tabs.mcp')}</span>
          </TabsTrigger>
          <TabsTrigger value="agents" className="flex items-center gap-2 py-2.5">
            <Bot className="h-4 w-4" />
            <span>{t('copilot.tabs.agents')}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="providers" className="space-y-6">
          <ProviderSetup
            provider={settings.provider}
            routing={settings.routing}
            isSysAdmin={settings.isSysAdmin}
            onSaved={refreshSettings}
          />
        </TabsContent>

        <TabsContent value="knowledge-base" className="space-y-6">
          <KnowledgeBaseBrowser
            knowledgeBase={settings.knowledgeBase}
            mcpServers={settings.mcp.servers}
            isSysAdmin={settings.isSysAdmin}
            onUpdated={refreshSettings}
            onJumpToMCP={() => setActiveTab('mcp')}
          />
        </TabsContent>

        <TabsContent value="skills" className="space-y-6">
          <SkillsManager
            skills={settings.skills}
            availableReadTools={settings.availableReadTools}
            isSysAdmin={settings.isSysAdmin}
            onUpdated={refreshSettings}
          />
        </TabsContent>

        <TabsContent value="mcp" className="space-y-6">
          <MCPServerManager
            mcp={settings.mcp}
            kbRootPath={settings.knowledgeBase.rootPath}
            isSysAdmin={settings.isSysAdmin}
            onUpdated={refreshSettings}
          />
        </TabsContent>

        <TabsContent value="agents" className="space-y-6">
          <BackgroundAgentsPanel
            copilotEnabled={settings.copilotEnabled}
            initialSchedules={initialSchedules}
            initialAuditEvents={initialAuditEvents}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
