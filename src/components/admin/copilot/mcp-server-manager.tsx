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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Plug,
  Plus,
  FlaskConical,
  Settings2,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  Ban,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Save,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLocale } from 'next-intl';
import {
  MCP_SERVER_PRESETS,
  getMCPPreset,
  type MCPServerPresetId,
} from '@/lib/ai/settings/presets';
import type { MCPTransport } from '@/lib/ai/mcp/types';
import {
  deleteMCPServer,
  testMCPServer,
  toggleMCPIntegration,
  toggleMCPServer,
  updateMCPToolPermissions,
  upsertMCPServer,
  type CopilotSettingsView,
  type SafeMCPServerView,
} from '@/lib/actions/ai-copilot-settings';

interface MCPServerManagerProps {
  mcp: CopilotSettingsView['mcp'];
  kbRootPath: string;
  isSysAdmin: boolean;
  onUpdated: () => Promise<void>;
}

type ToolPolicyMode = 'auto' | 'approval' | 'blocked';

export function MCPServerManager({
  mcp,
  kbRootPath,
  isSysAdmin,
  onUpdated,
}: MCPServerManagerProps) {
  const locale = useLocale();
  const isArabic = locale === 'ar';

  const [togglingGlobal, setTogglingGlobal] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [togglingServerId, setTogglingServerId] = useState<string | null>(null);

  // Add Server Dialog state
  const [addOpen, setAddOpen] = useState(false);
  const [addPresetId, setAddPresetId] = useState<MCPServerPresetId>('brave-search');
  const [addServerId, setAddServerId] = useState('brave-search');
  const [addName, setAddName] = useState('Brave Search');
  const [addTransport, setAddTransport] = useState<MCPTransport>('stdio');
  const [addUrl, setAddUrl] = useState('');
  const [addDirs, setAddDirs] = useState<string[]>([kbRootPath || './knowledge-base']);
  const [addEnvInputs, setAddEnvInputs] = useState<Record<string, string>>({});
  const [addHeaderInputs, setAddHeaderInputs] = useState<Record<string, string>>({});
  const [savingAdd, setSavingAdd] = useState(false);

  // Configure & Permissions Sheet state
  const [activeServer, setActiveServer] = useState<SafeMCPServerView | null>(null);
  const [editName, setEditName] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editTransport, setEditTransport] = useState<MCPTransport>('stdio');
  const [editDirs, setEditDirs] = useState<string[]>([]);
  const [editEnvValues, setEditEnvValues] = useState<Record<string, string>>({});
  const [editRemovedEnvKeys, setEditRemovedEnvKeys] = useState<Set<string>>(new Set());
  const [editHeaderValues, setEditHeaderValues] = useState<Record<string, string>>({});
  const [editRemovedHeaderKeys, setEditRemovedHeaderKeys] = useState<Set<string>>(new Set());
  const [newCustomEnvKey, setNewCustomEnvKey] = useState('');
  const [newCustomEnvVal, setNewCustomEnvVal] = useState('');
  const [editMaxConc, setEditMaxConc] = useState(3);
  const [editConnectTimeout, setEditConnectTimeout] = useState(45000);
  const [editCallTimeout, setEditCallTimeout] = useState(30000);
  const [savingEdit, setSavingEdit] = useState(false);

  // Tool permission matrix inside drawer
  const [approvalSet, setApprovalSet] = useState<Set<string>>(new Set());
  const [blockedSet, setBlockedSet] = useState<Set<string>>(new Set());
  const [savingPerms, setSavingPerms] = useState(false);

  // Delete dialog
  const [deleteTarget, setDeleteTarget] = useState<SafeMCPServerView | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleGlobalToggle = async (checked: boolean) => {
    if (!isSysAdmin) return;
    setTogglingGlobal(true);
    try {
      const res = await toggleMCPIntegration({ enabled: checked });
      if (res.success) {
        toast.success(
          checked
            ? (isArabic ? 'تم تفعيل خوادم MCP الخارجية' : 'External MCP integration enabled')
            : (isArabic ? 'تم تعطيل خوادم MCP الخارجية' : 'External MCP integration disabled'),
        );
        await onUpdated();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل تحديث حالة MCP' : 'Failed to toggle MCP integration');
    } finally {
      setTogglingGlobal(false);
    }
  };

  const handleSelectPreset = (presetId: MCPServerPresetId) => {
    setAddPresetId(presetId);
    const preset = getMCPPreset(presetId);
    if (!preset) return;
    setAddServerId(preset.defaultServerId);
    setAddName(preset.name);
    setAddTransport(preset.transport);
    setAddUrl(preset.defaultUrl || '');
    setAddDirs(
      preset.supportsDirectoryScope
        ? [kbRootPath || './knowledge-base']
        : [],
    );
    setAddEnvInputs({});
    setAddHeaderInputs({});
  };

  const handleCreateServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSysAdmin) return;
    const preset = getMCPPreset(addPresetId);
    if (!preset) return;

    setSavingAdd(true);
    try {
      const envUpdates = Object.entries(addEnvInputs)
        .filter(([, val]) => val.trim().length > 0)
        .map(([key, value]) => ({ key, value: value.trim() }));

      const headerUpdates = Object.entries(addHeaderInputs)
        .filter(([, val]) => val.trim().length > 0)
        .map(([key, value]) => ({ key, value: value.trim() }));

      const res = await upsertMCPServer({
        serverId: addServerId.trim(),
        name: addName.trim(),
        presetId: addPresetId,
        transport: addTransport,
        enabled: true,
        url: addTransport !== 'stdio' ? addUrl.trim() : undefined,
        allowedDirectories:
          addPresetId === 'filesystem'
            ? addDirs.map((d) => d.trim()).filter(Boolean)
            : undefined,
        envUpdates,
        headerUpdates,
        approvalRequired: preset.defaultApprovalRequired,
        blockedTools: [],
        maxConcurrency: 3,
        connectTimeoutMs: addTransport === 'stdio' ? 45000 : 20000,
        callTimeoutMs: 30000,
        idleTimeoutMs: 300000,
      });

      if (res.success) {
        toast.success(
          isArabic
            ? `تمت إضافة الخادم "${addName}"`
            : `MCP server "${addName}" saved`,
        );
        setAddOpen(false);
        await onUpdated();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل حفظ الخادم' : 'Failed to save MCP server');
    } finally {
      setSavingAdd(false);
    }
  };

  const handleTestServer = async (serverId: string) => {
    if (!isSysAdmin) return;
    setTestingId(serverId);
    try {
      const res = await testMCPServer({ serverId });
      if (res.success) {
        toast.success(
          isArabic
            ? `تم الاتصال واكتشاف ${res.toolCount} أداة (${res.latencyMs}ms)`
            : `Connected & discovered ${res.toolCount} tools (${res.latencyMs}ms)`,
        );
        await onUpdated();
        // If drawer currently open for this server, refresh discovered tools list cleanly
        if (activeServer?.serverId === serverId) {
          setActiveServer((prev) =>
            prev
              ? {
                  ...prev,
                  discoveredTools: res.tools,
                  lastTestStatus: 'success',
                  lastTestError: null,
                }
              : null,
          );
        }
      } else {
        toast.error(res.error);
        await onUpdated();
      }
    } catch {
      toast.error(isArabic ? 'فشل اختبار خادم MCP' : 'Failed to test MCP server');
    } finally {
      setTestingId(null);
    }
  };

  const handleToggleServer = async (srv: SafeMCPServerView, checked: boolean) => {
    if (!isSysAdmin || srv.readOnly) return;
    setTogglingServerId(srv.serverId);
    try {
      const res = await toggleMCPServer({ serverId: srv.serverId, enabled: checked });
      if (res.success) {
        toast.success(
          checked
            ? (isArabic ? `تم تفعيل "${srv.name}"` : `Enabled "${srv.name}"`)
            : (isArabic ? `تم تعطيل "${srv.name}"` : `Disabled "${srv.name}"`),
        );
        await onUpdated();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل تغيير حالة الخادم' : 'Failed to toggle server');
    } finally {
      setTogglingServerId(null);
    }
  };

  const openConfigureDrawer = (srv: SafeMCPServerView) => {
    setActiveServer(srv);
    setEditName(srv.name);
    setEditUrl(srv.url || '');
    setEditTransport(srv.transport);
    setEditDirs(
      srv.allowedDirectories && srv.allowedDirectories.length > 0
        ? srv.allowedDirectories
        : [kbRootPath || './knowledge-base'],
    );
    setEditEnvValues({});
    setEditRemovedEnvKeys(new Set());
    setEditHeaderValues({});
    setEditRemovedHeaderKeys(new Set());
    setNewCustomEnvKey('');
    setNewCustomEnvVal('');
    setEditMaxConc(srv.maxConcurrency);
    setEditConnectTimeout(srv.connectTimeoutMs || 45000);
    setEditCallTimeout(srv.callTimeoutMs);
    setApprovalSet(new Set(srv.approvalRequired));
    setBlockedSet(new Set(srv.blockedTools));
  };

  const handleSaveDrawerSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeServer || !isSysAdmin || activeServer.readOnly) return;

    setSavingEdit(true);
    try {
      const envUpdates: Array<{ key: string; value?: string; remove?: boolean }> = [];
      for (const removed of editRemovedEnvKeys) {
        envUpdates.push({ key: removed, remove: true });
      }
      for (const [key, val] of Object.entries(editEnvValues)) {
        if (!editRemovedEnvKeys.has(key) && val.trim().length > 0) {
          envUpdates.push({ key, value: val.trim() });
        }
      }
      if (newCustomEnvKey.trim() && newCustomEnvVal.trim()) {
        envUpdates.push({ key: newCustomEnvKey.trim(), value: newCustomEnvVal.trim() });
      }

      const headerUpdates: Array<{ key: string; value?: string; remove?: boolean }> = [];
      for (const removed of editRemovedHeaderKeys) {
        headerUpdates.push({ key: removed, remove: true });
      }
      for (const [key, val] of Object.entries(editHeaderValues)) {
        if (!editRemovedHeaderKeys.has(key) && val.trim().length > 0) {
          headerUpdates.push({ key, value: val.trim() });
        }
      }

      const res = await upsertMCPServer({
        serverId: activeServer.serverId,
        name: editName.trim(),
        presetId: (activeServer.presetId as MCPServerPresetId) || 'custom-remote',
        transport: editTransport,
        enabled: activeServer.enabled,
        url: editTransport !== 'stdio' ? editUrl.trim() : undefined,
        allowedDirectories:
          activeServer.presetId === 'filesystem'
            ? editDirs.map((d) => d.trim()).filter(Boolean)
            : undefined,
        envUpdates,
        headerUpdates,
        approvalRequired: Array.from(approvalSet),
        blockedTools: Array.from(blockedSet),
        maxConcurrency: editMaxConc,
        connectTimeoutMs: editConnectTimeout,
        callTimeoutMs: editCallTimeout,
        idleTimeoutMs: activeServer.idleTimeoutMs,
      });

      if (res.success) {
        toast.success(
          isArabic ? 'تم تحديث إعدادات الخادم وتطبيقها فوراً' : 'MCP server updated & synced',
        );
        await onUpdated();
        setActiveServer(null);
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل تحديث إعدادات الخادم' : 'Failed to update MCP server');
    } finally {
      setSavingEdit(false);
    }
  };

  const getToolMode = (toolName: string): ToolPolicyMode => {
    if (blockedSet.has(toolName)) return 'blocked';
    if (approvalSet.has(toolName)) return 'approval';
    return 'auto';
  };

  const setToolMode = (toolName: string, mode: ToolPolicyMode) => {
    setApprovalSet((prev) => {
      const next = new Set(prev);
      if (mode === 'approval') next.add(toolName);
      else next.delete(toolName);
      return next;
    });
    setBlockedSet((prev) => {
      const next = new Set(prev);
      if (mode === 'blocked') next.add(toolName);
      else next.delete(toolName);
      return next;
    });
  };

  const handleSaveToolPermissions = async () => {
    if (!activeServer || !isSysAdmin || activeServer.readOnly) return;
    setSavingPerms(true);
    try {
      const res = await updateMCPToolPermissions({
        serverId: activeServer.serverId,
        approvalRequired: Array.from(approvalSet),
        blockedTools: Array.from(blockedSet),
      });
      if (res.success) {
        toast.success(
          isArabic ? 'تم حفظ مصفوفة صلاحيات الأدوات وتطبيقها' : 'Tool permissions updated immediately',
        );
        await onUpdated();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل حفظ الصلاحيات' : 'Failed to update permissions');
    } finally {
      setSavingPerms(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !isSysAdmin) return;
    setDeleting(true);
    try {
      const res = await deleteMCPServer({ serverId: deleteTarget.serverId });
      if (res.success) {
        toast.success(isArabic ? 'تمت إزالة الخادم' : 'MCP server removed');
        setDeleteTarget(null);
        await onUpdated();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(isArabic ? 'فشل حذف الخادم' : 'Failed to delete server');
    } finally {
      setDeleting(false);
    }
  };

  const selectedAddPreset = getMCPPreset(addPresetId);

  return (
    <div className="space-y-6">
      {/* ── Master Switch Card ── */}
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Plug className="h-5 w-5 text-primary" />
                {isArabic ? 'إدارة خوادم MCP الخارجية' : 'External MCP Tool Servers'}
              </CardTitle>
              <CardDescription>
                {isArabic
                  ? 'اربط المساعد بمصادر خارجية (Brave Search، Firecrawl، Filesystem، Bright Data) مع التحكم الدقيق في صلاحيات كل أداة.'
                  : 'Connect Copilot to external MCP servers with AES-encrypted credentials and per-tool execution/approval policies.'}
              </CardDescription>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 rounded-lg border px-3 py-1.5 bg-muted/20">
                <span className="text-xs font-medium">
                  {mcp.enabled
                    ? (isArabic ? 'MCP مُفعّل' : 'MCP Enabled')
                    : (isArabic ? 'MCP معطّل' : 'MCP Disabled')}
                </span>
                <Switch
                  checked={mcp.enabled}
                  disabled={!isSysAdmin || togglingGlobal}
                  onCheckedChange={handleGlobalToggle}
                />
              </div>

              {isSysAdmin && (
                <Button size="sm" onClick={() => setAddOpen(true)} className="gap-1.5">
                  <Plus className="h-4 w-4" />
                  {isArabic ? 'إضافة خادم MCP' : 'Add MCP Server'}
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        {mcp.envOverrideWarning && (
          <CardContent className="pt-0">
            <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-xs flex items-center gap-2 text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                {isArabic
                  ? 'يوجد متغير COPILOT_MCP_ENABLED في ملف .env يختلف عن حالة قاعدة البيانات الحالية. يتم تطبيق إعداد قاعدة البيانات هنا.'
                  : 'COPILOT_MCP_ENABLED in .env differs from the database setting. Database setting takes precedence.'}
              </span>
            </div>
          </CardContent>
        )}
      </Card>

      {/* ── Server Cards Grid ── */}
      {mcp.servers.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <Plug className="h-10 w-10 mx-auto text-muted-foreground/40" />
            <div className="space-y-1">
              <h3 className="font-semibold text-sm">
                {isArabic ? 'لا توجد خوادم MCP مهيأة بعد' : 'No MCP Servers Configured'}
              </h3>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                {isArabic
                  ? 'أضف خادماً جاهزاً مثل Brave Search أو Firecrawl أو Filesystem لتمكين المساعد من البحث الخارجي وقراءة الكتيبات.'
                  : 'Add a curated server preset (Brave Search, Firecrawl, Filesystem, Bright Data) or any remote HTTP/SSE MCP endpoint.'}
              </p>
            </div>
            {isSysAdmin && (
              <Button size="sm" variant="outline" onClick={() => setAddOpen(true)} className="gap-1.5">
                <Plus className="h-4 w-4" />
                {isArabic ? 'إضافة أول خادم' : 'Add Your First Server'}
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {mcp.servers.map((srv) => {
            const totalTools = srv.discoveredTools.length;
            const blockedCount = srv.blockedTools.length;
            const approvalCount = srv.approvalRequired.filter(
              (t) => !srv.blockedTools.includes(t),
            ).length;
            const autoCount = Math.max(0, totalTools - blockedCount - approvalCount);

            return (
              <Card
                key={srv.serverId}
                className={!srv.enabled ? 'opacity-75 bg-muted/20' : undefined}
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <CardTitle className="text-base truncate">{srv.name}</CardTitle>
                        <Badge variant="outline" className="text-[10px] font-mono">
                          {srv.transport}
                        </Badge>
                        <Badge variant="secondary" className="text-[10px]">
                          {srv.source}
                        </Badge>
                      </div>
                      <p className="text-xs font-mono text-muted-foreground truncate">
                        {srv.serverId}
                        {srv.url
                          ? ` · ${srv.url}`
                          : srv.allowedDirectories?.length
                            ? ` · ${srv.allowedDirectories.join(', ')}`
                            : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Badge
                        variant={
                          srv.runtimeStatus === 'connected'
                            ? 'default'
                            : srv.runtimeStatus === 'error' || srv.runtimeStatus === 'cooldown'
                              ? 'destructive'
                              : 'outline'
                        }
                        className="text-[10px]"
                      >
                        {srv.runtimeStatus}
                      </Badge>
                      <Switch
                        checked={srv.enabled}
                        disabled={
                          !isSysAdmin ||
                          srv.readOnly ||
                          togglingServerId === srv.serverId
                        }
                        onCheckedChange={(checked) => handleToggleServer(srv, checked)}
                      />
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-3 text-xs">
                  {/* Discovery & Policy Summary */}
                  <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2 flex-wrap">
                    {totalTools > 0 ? (
                      <div className="flex items-center gap-3 flex-wrap">
                        <span className="font-medium text-foreground">
                          {totalTools} {isArabic ? 'أداة' : 'tools'}
                        </span>
                        <span className="text-emerald-600 dark:text-emerald-400">
                          {autoCount} {isArabic ? 'تلقائي' : 'auto'}
                        </span>
                        <span className="text-amber-600 dark:text-amber-400">
                          {approvalCount} {isArabic ? 'بموافقة' : 'approval'}
                        </span>
                        {blockedCount > 0 && (
                          <span className="text-destructive">
                            {blockedCount} {isArabic ? 'محظور' : 'blocked'}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-muted-foreground">
                        {isArabic
                          ? 'اضغط "اختبار" لاكتشاف الأدوات وتكوين صلاحياتها.'
                          : 'Click Test to discover tools and configure permissions.'}
                      </span>
                    )}

                    {srv.envKeys.length > 0 || srv.headerKeys.length > 0 ? (
                      <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Lock className="h-3 w-3" />
                        {srv.envKeys.length + srv.headerKeys.length}{' '}
                        {isArabic ? 'سر مشفر' : 'secrets'}
                      </span>
                    ) : null}
                  </div>

                  {(srv.lastTestError || srv.runtimeError) &&
                    (srv.lastTestStatus === 'error' ||
                      srv.runtimeStatus === 'error' ||
                      srv.runtimeStatus === 'cooldown') && (
                    <p
                      className="text-destructive text-[11px] line-clamp-2"
                      title={srv.lastTestError || srv.runtimeError || undefined}
                    >
                      {srv.lastTestError || srv.runtimeError}
                    </p>
                  )}

                  {/* Card Actions */}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!isSysAdmin || testingId === srv.serverId}
                        onClick={() => handleTestServer(srv.serverId)}
                        className="h-8 gap-1.5 text-xs"
                      >
                        {testingId === srv.serverId ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <FlaskConical className="h-3.5 w-3.5" />
                        )}
                        {isArabic ? 'اختبار واكتشاف' : 'Test & Discover'}
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => openConfigureDrawer(srv)}
                        className="h-8 gap-1.5 text-xs"
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                        {isArabic ? 'الإعدادات والصلاحيات' : 'Configure & Permissions'}
                      </Button>
                    </div>

                    {isSysAdmin && !srv.readOnly && srv.source === 'database' && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        onClick={() => setDeleteTarget(srv)}
                        title={isArabic ? 'حذف الخادم' : 'Delete server'}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* ── Add MCP Server Preset Dialog ── */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5 text-primary" />
              {isArabic ? 'إضافة خادم MCP خارجي' : 'Add External MCP Server'}
            </DialogTitle>
            <DialogDescription>
              {isArabic
                ? 'اختر قالباً معتمداً أو أضف نقطة نهاية HTTP/SSE بعيدة. تقتصر أوامر stdio على القوالب المعتمدة لحماية الخادم.'
                : 'Select a curated preset or connect any remote HTTP/SSE MCP server. Custom stdio commands are restricted to .env / mcp-servers.json.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateServer} className="space-y-4">
            {/* Preset Selector Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {MCP_SERVER_PRESETS.map((preset) => {
                const selected = addPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`text-start rounded-lg border p-3 transition-all ${
                      selected
                        ? 'border-primary bg-primary/5 ring-1 ring-primary'
                        : 'border-border hover:border-primary/40 hover:bg-muted/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="font-semibold text-xs">
                        {isArabic ? preset.nameAr : preset.name}
                      </span>
                      <Badge variant="outline" className="text-[9px]">
                        {preset.transport}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground line-clamp-2">
                      {isArabic ? preset.descriptionAr : preset.description}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Common Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t">
              <div className="space-y-1.5">
                <Label htmlFor="mcp-add-id">{isArabic ? 'المعرف (Server ID)' : 'Server ID Slug'}</Label>
                <Input
                  id="mcp-add-id"
                  required
                  value={addServerId}
                  onChange={(e) => setAddServerId(e.target.value.toLowerCase())}
                  placeholder="brave-search"
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mcp-add-name">{isArabic ? 'اسم العرض' : 'Display Name'}</Label>
                <Input
                  id="mcp-add-name"
                  required
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  placeholder="Brave Search"
                />
              </div>
            </div>

            {/* Remote URL & Transport */}
            {selectedAddPreset && selectedAddPreset.transport !== 'stdio' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label>{isArabic ? 'البروتوكول' : 'Transport'}</Label>
                  <Select
                    value={addTransport}
                    onValueChange={(v) => setAddTransport(v as MCPTransport)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {selectedAddPreset.allowedTransports.map((tr) => (
                        <SelectItem key={tr} value={tr}>
                          {tr}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="mcp-add-url">{isArabic ? 'رابط الخادم (URL)' : 'Endpoint URL'}</Label>
                  <Input
                    id="mcp-add-url"
                    type="url"
                    required
                    value={addUrl}
                    onChange={(e) => setAddUrl(e.target.value)}
                    placeholder="https://mcp.example.com/sse"
                  />
                </div>
              </div>
            )}

            {/* Filesystem Allowed Directories */}
            {selectedAddPreset?.supportsDirectoryScope && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>{isArabic ? 'المجلدات المسموح بقراءتها' : 'Allowed Directory Paths'}</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => setAddDirs((prev) => [...prev, ''])}
                  >
                    <Plus className="h-3 w-3 me-1" />
                    {isArabic ? 'مسار إضافي' : 'Add Path'}
                  </Button>
                </div>
                <div className="space-y-2">
                  {addDirs.map((dir, idx) => (
                    <div key={idx} className="flex gap-2">
                      <Input
                        value={dir}
                        required
                        onChange={(e) =>
                          setAddDirs((prev) => prev.map((d, i) => (i === idx ? e.target.value : d)))
                        }
                        placeholder="./knowledge-base"
                        className="font-mono text-xs"
                      />
                      {addDirs.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => setAddDirs((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Preset Secret Env Inputs */}
            {selectedAddPreset && selectedAddPreset.envFields.length > 0 && (
              <div className="space-y-2">
                {selectedAddPreset.envFields.map((field) => (
                  <div key={field.key} className="space-y-1.5">
                    <Label>{isArabic ? field.labelAr : field.label}</Label>
                    <Input
                      type="password"
                      autoComplete="off"
                      required={field.required}
                      value={addEnvInputs[field.key] || ''}
                      onChange={(e) =>
                        setAddEnvInputs((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      placeholder={field.placeholder}
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Preset Secret Header Inputs */}
            {selectedAddPreset && selectedAddPreset.headerFields.length > 0 && (
              <div className="space-y-2">
                {selectedAddPreset.headerFields.map((field) => (
                  <div key={field.key} className="space-y-1.5">
                    <Label>{isArabic ? field.labelAr : field.label}</Label>
                    <Input
                      type="password"
                      autoComplete="off"
                      required={field.required}
                      value={addHeaderInputs[field.key] || ''}
                      onChange={(e) =>
                        setAddHeaderInputs((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      placeholder={field.placeholder}
                    />
                  </div>
                ))}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                {isArabic ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button type="submit" disabled={savingAdd} className="gap-1.5">
                {savingAdd && <Loader2 className="h-4 w-4 animate-spin" />}
                {isArabic ? 'حفظ الخادم' : 'Save Server'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Configure & Tool Permissions Drawer (Sheet) ── */}
      <Sheet open={Boolean(activeServer)} onOpenChange={(open) => !open && setActiveServer(null)}>
        <SheetContent className="w-full sm:max-w-2xl flex flex-col overflow-hidden">
          <SheetHeader className="pb-2 border-b">
            <SheetTitle className="flex items-center gap-2 pe-6">
              <Settings2 className="h-5 w-5 text-primary" />
              <span>{activeServer?.name}</span>
              {activeServer?.readOnly && (
                <Badge variant="outline" className="text-[10px]">
                  {isArabic ? 'للقراءة فقط' : 'Read-Only'}
                </Badge>
              )}
            </SheetTitle>
            <SheetDescription className="font-mono text-xs">
              {activeServer?.serverId} · {activeServer?.transport} · {activeServer?.source}
            </SheetDescription>
          </SheetHeader>

          {activeServer && (
            <Tabs defaultValue="permissions" className="flex-1 flex flex-col min-h-0 mt-3">
              <TabsList className="grid grid-cols-2 w-full">
                <TabsTrigger value="permissions">
                  {isArabic ? 'صلاحيات الأدوات' : 'Tool Permissions'} (
                  {activeServer.discoveredTools.length})
                </TabsTrigger>
                <TabsTrigger value="connection">
                  {isArabic ? 'الاتصال والمفاتيح السرية' : 'Connection & Secrets'}
                </TabsTrigger>
              </TabsList>

              {/* ── Sub-Tab 1: Per-Tool Permission Matrix ── */}
              <TabsContent value="permissions" className="flex-1 flex flex-col min-h-0 mt-3 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!isSysAdmin || testingId === activeServer.serverId}
                      onClick={() => handleTestServer(activeServer.serverId)}
                      className="h-7 text-xs gap-1"
                    >
                      {testingId === activeServer.serverId ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <FlaskConical className="h-3 w-3" />
                      )}
                      {isArabic ? 'اكتشاف الأدوات' : 'Refresh Tools'}
                    </Button>

                    {!activeServer.readOnly && activeServer.discoveredTools.length > 0 && (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => {
                            setApprovalSet(new Set());
                            setBlockedSet(new Set());
                          }}
                        >
                          {isArabic ? 'تلقائي للجميع' : 'Allow All'}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => {
                            setApprovalSet(
                              new Set(activeServer.discoveredTools.map((t) => t.name)),
                            );
                            setBlockedSet(new Set());
                          }}
                        >
                          {isArabic ? 'موافقة للجميع' : 'Approval All'}
                        </Button>
                      </>
                    )}
                  </div>

                  {!activeServer.readOnly && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingPerms || activeServer.discoveredTools.length === 0}
                      onClick={handleSaveToolPermissions}
                      className="h-7 text-xs gap-1"
                    >
                      {savingPerms ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Save className="h-3 w-3" />
                      )}
                      {isArabic ? 'حفظ الصلاحيات' : 'Save Permissions'}
                    </Button>
                  )}
                </div>

                <ScrollArea className="flex-1 pe-2">
                  {activeServer.discoveredTools.length === 0 ? (
                    <div className="py-12 text-center border rounded-lg bg-muted/20 text-xs text-muted-foreground space-y-2">
                      <p>
                        {isArabic
                          ? 'لم يتم اكتشاف أي أدوات بعد. اضغط "اكتشاف الأدوات" للاتصال وجلب القائمة.'
                          : 'No tools discovered yet. Click "Refresh Tools" to probe this MCP server.'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2 pb-4">
                      {activeServer.discoveredTools.map((tool) => {
                        const mode = getToolMode(tool.name);
                        return (
                          <div
                            key={tool.name}
                            className="rounded-lg border p-3 space-y-2 bg-card"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <span className="font-mono text-xs font-semibold">
                                {tool.name}
                              </span>

                              <div className="inline-flex rounded-md border p-0.5 bg-muted/30 shrink-0">
                                <button
                                  type="button"
                                  disabled={activeServer.readOnly}
                                  onClick={() => setToolMode(tool.name, 'auto')}
                                  className={`px-2 py-1 text-[11px] rounded flex items-center gap-1 transition-colors ${
                                    mode === 'auto'
                                      ? 'bg-emerald-600 text-white font-medium'
                                      : 'text-muted-foreground hover:text-foreground'
                                  }`}
                                >
                                  <ShieldCheck className="h-3 w-3" />
                                  {isArabic ? 'تلقائي' : 'Auto'}
                                </button>

                                <button
                                  type="button"
                                  disabled={activeServer.readOnly}
                                  onClick={() => setToolMode(tool.name, 'approval')}
                                  className={`px-2 py-1 text-[11px] rounded flex items-center gap-1 transition-colors ${
                                    mode === 'approval'
                                      ? 'bg-amber-600 text-white font-medium'
                                      : 'text-muted-foreground hover:text-foreground'
                                  }`}
                                >
                                  <ShieldAlert className="h-3 w-3" />
                                  {isArabic ? 'موافقة' : 'Approval'}
                                </button>

                                <button
                                  type="button"
                                  disabled={activeServer.readOnly}
                                  onClick={() => setToolMode(tool.name, 'blocked')}
                                  className={`px-2 py-1 text-[11px] rounded flex items-center gap-1 transition-colors ${
                                    mode === 'blocked'
                                      ? 'bg-destructive text-destructive-foreground font-medium'
                                      : 'text-muted-foreground hover:text-foreground'
                                  }`}
                                >
                                  <Ban className="h-3 w-3" />
                                  {isArabic ? 'محظور' : 'Blocked'}
                                </button>
                              </div>
                            </div>
                            {tool.description && (
                              <p className="text-[11px] text-muted-foreground leading-relaxed">
                                {tool.description}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </ScrollArea>
              </TabsContent>

              {/* ── Sub-Tab 2: Connection & Encrypted Secrets ── */}
              <TabsContent value="connection" className="flex-1 min-h-0 mt-3">
                <ScrollArea className="h-full pe-2">
                  <form onSubmit={handleSaveDrawerSettings} className="space-y-4 pb-6">
                    <div className="space-y-1.5">
                      <Label>{isArabic ? 'اسم العرض' : 'Display Name'}</Label>
                      <Input
                        value={editName}
                        disabled={activeServer.readOnly}
                        onChange={(e) => setEditName(e.target.value)}
                        required
                      />
                    </div>

                    {activeServer.transport !== 'stdio' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1.5">
                          <Label>{isArabic ? 'البروتوكول' : 'Transport'}</Label>
                          <Select
                            disabled={activeServer.readOnly}
                            value={editTransport}
                            onValueChange={(v) => setEditTransport(v as MCPTransport)}
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="sse">sse</SelectItem>
                              <SelectItem value="streamable-http">streamable-http</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5 sm:col-span-2">
                          <Label>{isArabic ? 'رابط الخادم (URL)' : 'Endpoint URL'}</Label>
                          <Input
                            type="url"
                            disabled={activeServer.readOnly}
                            value={editUrl}
                            onChange={(e) => setEditUrl(e.target.value)}
                            required
                          />
                        </div>
                      </div>
                    )}

                    {activeServer.presetId === 'filesystem' && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <Label>{isArabic ? 'المجلدات المسموحة' : 'Allowed Directories'}</Label>
                          {!activeServer.readOnly && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => setEditDirs((prev) => [...prev, ''])}
                            >
                              <Plus className="h-3 w-3 me-1" />
                              {isArabic ? 'إضافة مسار' : 'Add Path'}
                            </Button>
                          )}
                        </div>
                        {editDirs.map((dir, idx) => (
                          <div key={idx} className="flex gap-2">
                            <Input
                              value={dir}
                              disabled={activeServer.readOnly}
                              onChange={(e) =>
                                setEditDirs((prev) =>
                                  prev.map((d, i) => (i === idx ? e.target.value : d)),
                                )
                              }
                              className="font-mono text-xs"
                            />
                            {!activeServer.readOnly && editDirs.length > 1 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() =>
                                  setEditDirs((prev) => prev.filter((_, i) => i !== idx))
                                }
                              >
                                <X className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Stored Encrypted Env Vars */}
                    <div className="space-y-2 pt-2 border-t">
                      <Label className="flex items-center gap-1.5">
                        <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                        {isArabic ? 'متغيرات البيئة المشفرة' : 'Encrypted Environment Variables'}
                      </Label>
                      {activeServer.envKeys.map((meta) => {
                        const markedRemoved = editRemovedEnvKeys.has(meta.key);
                        return (
                          <div key={meta.key} className="flex items-center gap-2">
                            <code className="text-xs font-mono w-36 truncate">{meta.key}</code>
                            <Input
                              type="password"
                              autoComplete="off"
                              disabled={activeServer.readOnly || markedRemoved}
                              value={editEnvValues[meta.key] || ''}
                              onChange={(e) =>
                                setEditEnvValues((prev) => ({
                                  ...prev,
                                  [meta.key]: e.target.value,
                                }))
                              }
                              placeholder={
                                markedRemoved
                                  ? (isArabic ? 'سيتم الحذف' : 'Will remove on save')
                                  : `${isArabic ? 'محفوظ' : 'Saved'} (${meta.masked})`
                              }
                              className="h-8 text-xs"
                            />
                            {!activeServer.readOnly && (
                              <Button
                                type="button"
                                size="icon"
                                variant={markedRemoved ? 'destructive' : 'ghost'}
                                className="h-8 w-8"
                                onClick={() =>
                                  setEditRemovedEnvKeys((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(meta.key)) next.delete(meta.key);
                                    else next.add(meta.key);
                                    return next;
                                  })
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        );
                      })}

                      {!activeServer.readOnly && (
                        <div className="grid grid-cols-5 gap-2 pt-1">
                          <Input
                            placeholder="NEW_VAR_NAME"
                            value={newCustomEnvKey}
                            onChange={(e) => setNewCustomEnvKey(e.target.value)}
                            className="col-span-2 h-8 text-xs font-mono"
                          />
                          <Input
                            type="password"
                            autoComplete="off"
                            placeholder={isArabic ? 'القيمة السرية الجديدة' : 'New secret value'}
                            value={newCustomEnvVal}
                            onChange={(e) => setNewCustomEnvVal(e.target.value)}
                            className="col-span-3 h-8 text-xs"
                          />
                        </div>
                      )}
                    </div>

                    {/* Stored HTTP Headers for Remote Servers */}
                    {(activeServer.transport !== 'stdio' || activeServer.headerKeys.length > 0) && (
                      <div className="space-y-2 pt-2 border-t">
                        <Label className="flex items-center gap-1.5">
                          <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                          {isArabic ? 'ترويسات HTTP المشفرة' : 'Encrypted HTTP Headers'}
                        </Label>
                        {activeServer.headerKeys.map((meta) => {
                          const markedRemoved = editRemovedHeaderKeys.has(meta.key);
                          return (
                            <div key={meta.key} className="flex items-center gap-2">
                              <code className="text-xs font-mono w-36 truncate">{meta.key}</code>
                              <Input
                                type="password"
                                autoComplete="off"
                                disabled={activeServer.readOnly || markedRemoved}
                                value={editHeaderValues[meta.key] || ''}
                                onChange={(e) =>
                                  setEditHeaderValues((prev) => ({
                                    ...prev,
                                    [meta.key]: e.target.value,
                                  }))
                                }
                                placeholder={
                                  markedRemoved
                                    ? (isArabic ? 'سيتم الحذف' : 'Will remove')
                                    : `${isArabic ? 'محفوظ' : 'Saved'} (${meta.masked})`
                                }
                                className="h-8 text-xs"
                              />
                              {!activeServer.readOnly && (
                                <Button
                                  type="button"
                                  size="icon"
                                  variant={markedRemoved ? 'destructive' : 'ghost'}
                                  className="h-8 w-8"
                                  onClick={() =>
                                    setEditRemovedHeaderKeys((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(meta.key)) next.delete(meta.key);
                                      else next.add(meta.key);
                                      return next;
                                    })
                                  }
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </div>
                          );
                        })}

                        {!activeServer.readOnly && activeServer.headerKeys.length === 0 && (
                          <div className="flex items-center gap-2">
                            <code className="text-xs font-mono w-36">authorization</code>
                            <Input
                              type="password"
                              autoComplete="off"
                              value={editHeaderValues['authorization'] || ''}
                              onChange={(e) =>
                                setEditHeaderValues((prev) => ({
                                  ...prev,
                                  authorization: e.target.value,
                                }))
                              }
                              placeholder="Bearer ..."
                              className="h-8 text-xs"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Limits */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t">
                      <div className="space-y-1.5">
                        <Label className="text-xs">
                          {isArabic ? 'الحد الأقصى للتزامن' : 'Max Concurrency'}
                        </Label>
                        <Input
                          type="number"
                          min={1}
                          max={20}
                          disabled={activeServer.readOnly}
                          value={editMaxConc}
                          onChange={(e) => setEditMaxConc(parseInt(e.target.value, 10) || 3)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">
                          {isArabic ? 'مهلة الاتصال (ms)' : 'Connect Timeout (ms)'}
                        </Label>
                        <Input
                          type="number"
                          min={1000}
                          max={120000}
                          disabled={activeServer.readOnly}
                          value={editConnectTimeout}
                          onChange={(e) =>
                            setEditConnectTimeout(parseInt(e.target.value, 10) || 45000)
                          }
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">
                          {isArabic ? 'مهلة التنفيذ (ms)' : 'Call Timeout (ms)'}
                        </Label>
                        <Input
                          type="number"
                          min={5000}
                          max={120000}
                          disabled={activeServer.readOnly}
                          value={editCallTimeout}
                          onChange={(e) =>
                            setEditCallTimeout(parseInt(e.target.value, 10) || 30000)
                          }
                          className="h-8 text-xs"
                        />
                      </div>
                    </div>

                    {!activeServer.readOnly && (
                      <div className="flex justify-end pt-3 border-t">
                        <Button type="submit" disabled={savingEdit} size="sm" className="gap-1.5">
                          {savingEdit ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          {isArabic ? 'حفظ التغييرات' : 'Save Configuration'}
                        </Button>
                      </div>
                    )}
                  </form>
                </ScrollArea>
              </TabsContent>
            </Tabs>
          )}
        </SheetContent>
      </Sheet>

      {/* ── Delete Confirmation Dialog ── */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">
              {isArabic ? 'حذف خادم MCP' : 'Remove MCP Server'}
            </DialogTitle>
            <DialogDescription>
              {isArabic
                ? `هل أنت متأكد من حذف خادم "${deleteTarget?.name}" ومفاتيحه المشفرة؟ سيتم فصل الاتصال فوراً.`
                : `Are you sure you want to delete "${deleteTarget?.name}" and its encrypted secrets? Tools from this server will be unregistered immediately.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              {isArabic ? 'إلغاء' : 'Cancel'}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="gap-1.5"
            >
              {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isArabic ? 'حذف' : 'Delete Server'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
