'use server';

/**
 * BEMMS AI — Copilot Admin Settings & Operations Server Actions
 *
 * Manages:
 *   1. Default AI Model Provider & Model Routing Slots (SYS_ADMIN write)
 *   2. External MCP Tool Servers, Secrets, & Tool Permission Matrix (SYS_ADMIN write)
 *   3. Local Markdown Knowledge Base documents & indexing (SYS_ADMIN write / ORG_ADMIN view+reindex)
 *   4. AI Audit Events feed (SYS_ADMIN / ORG_ADMIN read)
 *
 * Security (BEMMS Spec §14.2 & §14.3):
 *   - All mutations validate with Zod and record immutable audit logs without plaintext secrets.
 *   - API keys, MCP env vars, and HTTP auth headers are AES-256-GCM encrypted in PostgreSQL
 *     and write-only (only configured status + masked `••••last4` hints leave the server).
 *   - UI server creation is restricted to curated stdio presets or validated HTTP/SSE endpoints.
 */

import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'fs';
import { basename, join, resolve, sep } from 'path';
import { db } from '@/lib/db';
import {
  agentAuditEvents,
  aiMcpServers,
  aiSystemConfig,
  organizations,
  users,
  type DiscoveredToolCacheEntry,
  type StoredKnowledgeBaseConfig,
  type StoredRoutingSlotConfig,
  type StoredRoutingSlotsMap,
} from '@/lib/db/schema';
import { requireAuth, requireRole, hasRole } from '@/lib/auth/rbac';
import { createAuditLog } from '@/lib/audit';
import { systemSettingsSchema } from '@/lib/validators/system-settings';
import {
  aiAuditQuerySchema,
  kbDocumentIdSchema,
  kbDocumentUpsertSchema,
  mcpGlobalToggleSchema,
  mcpServerActionSchema,
  mcpServerToggleSchema,
  mcpServerUpsertSchema,
  mcpToolPermissionsSchema,
  providerConfigUpdateSchema,
  providerTestSchema,
  routingConfigUpdateSchema,
  skillAiDraftSchema,
  skillIdSchema,
  skillToggleSchema,
  skillUpsertSchema,
  type kbCategorySchema,
} from '@/lib/validators/ai-copilot';
import {
  decryptSecret,
  decryptSecretRecord,
  encryptSecret,
  encryptSecretRecord,
  hasEncryptionKeyConfigured,
  maskSecret,
} from '@/lib/ai/crypto';
import {
  ALLOWED_STDIO_PRESETS,
  getMCPPreset,
  type MCPServerPresetId,
} from '@/lib/ai/settings/presets';
import {
  dbMcpRowToConfig,
  ensureAiSettingsTables,
  getEffectiveMCPConfig,
  hydrateRuntimeAIConfig,
  invalidateRuntimeAIConfig,
  reloadMCPServersFromDB,
} from '@/lib/ai/settings/runtime-config';
import { instantiateProviderForTest } from '@/lib/ai/providers/registry';
import { resolveProviderForMessage } from '@/lib/ai/routing/resolve';
import { loadSlotConfigFromEnv } from '@/lib/ai/routing/router';
import { MODEL_SLOTS, type ModelSlot } from '@/lib/ai/routing/types';
import '@/lib/ai';
import { getAllSkills, isBuiltinSkill } from '@/lib/ai/skills/registry';
import {
  deleteSkillFromDb,
  hydrateRuntimeSkills,
  toggleSkillInDb,
  upsertSkillInDb,
} from '@/lib/ai/skills/db-store';
import { slugifySkillId } from '@/lib/ai/skills/markdown';
import type { SkillContextType, SkillDefinition } from '@/lib/ai/skills/types';
import { getReadTools } from '@/lib/ai/tools/registry';
import { filterSafeSkillTools } from '@/lib/ai/tools/skill/propose-create';
import {
  getMCPServerRegistry,
  isMCPInitialized,
  loadMCPServerSources,
  normalizeMCPServerId,
  probeMCPServerConnection,
  type MCPConnectionStatus,
  type MCPServerConfig,
  type MCPTransport,
} from '@/lib/ai/mcp';
import {
  ensureUnifiedIndex,
  getDocument,
  invalidateIndex,
  listDocuments,
  removeCachedDocument,
} from '@/lib/ai/knowledge/documents/service';
import { deleteKnowledgeDocumentFromDb } from '@/lib/ai/knowledge/documents/db-store';
import type {
  DocumentCategory,
  DocumentIndexMode,
  DocumentIngestionStatus,
  DocumentListItem,
  DocumentMetadata,
  DocumentSection,
  DocumentSourceType,
} from '@/lib/ai/knowledge/documents/types';
import { and, asc, desc, eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

const CONFIG_KEY = 'default';

// ── Public Safe View Models (NO PLAINTEXT SECRETS) ────────────────────────────

export interface SafeProviderView {
  source: 'database' | 'env' | 'none';
  providerId: string;
  model: string;
  baseUrl: string;
  apiKeyConfigured: boolean;
  apiKeyHint?: string;
  envFallback: {
    providerId?: string;
    model?: string;
    baseUrl?: string;
    apiKeyConfigured: boolean;
  };
}

export interface SafeRoutingSlotView {
  slot: ModelSlot;
  enabled: boolean;
  providerId: string;
  modelId: string;
  baseUrl: string;
  apiKeyConfigured: boolean;
  apiKeyHint?: string;
  source: 'database' | 'env' | 'none';
}

export interface SafeSecretKeyMeta {
  key: string;
  masked: string;
  configured: boolean;
}

export interface SafeMCPServerView {
  serverId: string;
  name: string;
  presetId: string;
  transport: MCPTransport;
  enabled: boolean;
  source: 'database' | 'env' | 'json' | 'database+env';
  readOnly: boolean;
  url?: string;
  command?: string;
  args?: string[];
  allowedDirectories?: string[];
  envKeys: SafeSecretKeyMeta[];
  headerKeys: SafeSecretKeyMeta[];
  approvalRequired: string[];
  blockedTools: string[];
  maxConcurrency: number;
  connectTimeoutMs: number;
  idleTimeoutMs: number;
  callTimeoutMs: number;
  runtimeStatus: MCPConnectionStatus | 'not-initialized';
  runtimeError?: string | null;
  discoveredTools: DiscoveredToolCacheEntry[];
  lastTestedAt?: string | null;
  lastTestStatus?: 'success' | 'error' | null;
  lastTestError?: string | null;
}

export interface SafeSkillView {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  source: 'builtin' | 'custom';
  triggerKeywords: string[];
  relevantContextTypes: SkillContextType[];
  requiredTools: string[];
  systemPromptAddition: string;
  workflowCount: number;
}

export interface SafeReadToolOption {
  name: string;
  description: string;
}

export interface CopilotSettingsView {
  isSysAdmin: boolean;
  copilotEnabled: boolean;
  organizationId: string | null;
  organizationName: string | null;
  encryptionReady: boolean;
  provider: SafeProviderView;
  routing: Record<ModelSlot, SafeRoutingSlotView>;
  mcp: {
    enabled: boolean;
    envOverrideWarning: boolean;
    initialized: boolean;
    servers: SafeMCPServerView[];
  };
  knowledgeBase: {
    rootPath: string;
    totalDocuments: number;
    totalSections: number;
    totalWords: number;
    documents: DocumentListItem[];
    autoIndexOnStartup: boolean;
  };
  skills: SafeSkillView[];
  availableReadTools: SafeReadToolOption[];
}

export interface KBDocumentDetailView {
  id: string;
  metadata: DocumentMetadata;
  sections: DocumentSection[];
  rawContent: string;
  sourceType?: DocumentSourceType;
  storageBackend?: 'filesystem' | 'database';
  manufacturer?: string | null;
  modelNumber?: string | null;
  pageCount?: number | null;
  indexMode?: DocumentIndexMode;
  ingestionStatus?: DocumentIngestionStatus;
  ingestionWarning?: string | null;
  hasDownloadableFile?: boolean;
  fileName?: string | null;
  fileSizeBytes?: number | null;
}

export interface AIAuditEventView {
  id: string;
  eventType: string;
  toolName: string | null;
  modelId: string | null;
  latencyMs: number | null;
  errorCategory: string | null;
  sourceCount: number;
  actorName: string;
  actorEmail: string;
  contextType: string | null;
  contextId: string | null;
  createdAt: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

async function resolveAdminOrg(sessionOrgId: string | null) {
  let org = sessionOrgId
    ? await db.query.organizations.findFirst({ where: eq(organizations.id, sessionOrgId) })
    : undefined;
  if (!org) {
    org = await db.query.organizations.findFirst();
  }
  return org ?? null;
}

function getKnowledgeBaseRoot(): string {
  return join(process.cwd(), 'knowledge-base');
}

const CATEGORY_DIR_MAP: Record<DocumentCategory, string> = {
  'manufacturer-manual': 'manufacturer-manuals',
  sop: 'sops',
  troubleshooting: 'troubleshooting',
  training: 'training',
  regulatory: 'regulatory',
  reference: 'reference',
};

function sanitizeFrontmatterText(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim();
}

function formatFrontmatterDocument(input: {
  title: string;
  category: DocumentCategory;
  equipmentTypes: string[];
  keywords: string[];
  author: string;
  body: string;
}): string {
  const today = new Date().toISOString().slice(0, 10);
  const eqList = input.equipmentTypes.map((e) => `"${sanitizeFrontmatterText(e)}"`).join(', ');
  const kwList = input.keywords.map((k) => `"${sanitizeFrontmatterText(k)}"`).join(', ');

  return [
    '---',
    `title: "${sanitizeFrontmatterText(input.title)}"`,
    `category: "${input.category}"`,
    `equipment_types: [${eqList}]`,
    `keywords: [${kwList}]`,
    `author: "${sanitizeFrontmatterText(input.author)}"`,
    `last_updated: "${today}"`,
    '---',
    '',
    input.body.trim(),
    '',
  ].join('\n');
}

function extractFilesystemDirectories(args?: string[]): string[] {
  if (!args || args.length === 0) return [];
  if (args.length >= 2 && args[0] === '-y' && args[1]?.includes('server-filesystem')) {
    return args.slice(2);
  }
  return args.filter((a) => !a.startsWith('-') && !a.startsWith('@'));
}

function inferPresetId(serverId: string, cfg: Partial<MCPServerConfig>): string {
  const norm = serverId.toLowerCase();
  if (norm.includes('brave')) return 'brave-search';
  if (norm.includes('firecrawl')) return 'firecrawl';
  if (norm.includes('filesystem') || cfg.args?.some((a) => a.includes('server-filesystem'))) {
    return 'filesystem';
  }
  if (norm.includes('brightdata') || cfg.url?.includes('brightdata')) return 'brightdata';
  return 'custom-remote';
}

// ── 1. Load Complete Copilot Settings ─────────────────────────────────────────

export async function getCopilotSettings(): Promise<
  { success: true; data: CopilotSettingsView } | { success: false; error: string }
> {
  const actor = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN');

  try {
    await ensureAiSettingsTables();

    const isSysAdmin = hasRole(actor.roles, 'SYS_ADMIN');

    const [org, configRow, dbMcpRows] = await Promise.all([
      resolveAdminOrg(actor.organizationId),
      db.query.aiSystemConfig.findFirst({ where: eq(aiSystemConfig.configKey, CONFIG_KEY) }),
      db.select().from(aiMcpServers).orderBy(asc(aiMcpServers.name)),
    ]);

    const orgSettingsParsed = systemSettingsSchema.safeParse(org?.settings || {});
    const copilotEnabled = orgSettingsParsed.success
      ? orgSettingsParsed.data.features.copilotEnabled
      : false;

    // Provider summary (strictly masked)
    const envProvider = process.env.COPILOT_PROVIDER || '';
    const envModel = process.env.COPILOT_MODEL || '';
    const envBaseUrl = process.env.COPILOT_BASE_URL || '';
    const envKeySet = Boolean(process.env.COPILOT_API_KEY?.trim());

    const dbProvider = configRow?.defaultProvider || '';
    const providerView: SafeProviderView = {
      source: dbProvider ? 'database' : envProvider ? 'env' : 'none',
      providerId: dbProvider || envProvider || 'openai',
      model: configRow?.defaultModel || envModel || '',
      baseUrl: configRow?.defaultBaseUrl || envBaseUrl || '',
      apiKeyConfigured: Boolean(configRow?.defaultApiKeyEncrypted) || (!dbProvider && envKeySet),
      apiKeyHint: configRow?.defaultApiKeyHint || (!dbProvider && envKeySet ? 'Configured via .env' : undefined),
      envFallback: {
        providerId: envProvider || undefined,
        model: envModel || undefined,
        baseUrl: envBaseUrl || undefined,
        apiKeyConfigured: envKeySet,
      },
    };

    // Routing summary
    const dbSlots = (configRow?.routingSlots || {}) as StoredRoutingSlotsMap;
    const routing = {} as Record<ModelSlot, SafeRoutingSlotView>;
    for (const slot of MODEL_SLOTS) {
      const dbSlot = dbSlots[slot];
      const envSlot = loadSlotConfigFromEnv(slot);
      if (dbSlot) {
        routing[slot] = {
          slot,
          enabled: dbSlot.enabled,
          providerId: dbSlot.providerId,
          modelId: dbSlot.modelId,
          baseUrl: dbSlot.baseUrl || '',
          apiKeyConfigured: Boolean(dbSlot.apiKeyEncrypted),
          apiKeyHint: dbSlot.apiKeyHint || undefined,
          source: 'database',
        };
      } else if (envSlot) {
        routing[slot] = {
          slot,
          enabled: envSlot.enabled ?? true,
          providerId: envSlot.providerId,
          modelId: envSlot.modelId,
          baseUrl: envSlot.baseUrl || '',
          apiKeyConfigured: Boolean(envSlot.apiKey),
          apiKeyHint: envSlot.apiKey ? 'Configured via .env' : undefined,
          source: 'env',
        };
      } else {
        routing[slot] = {
          slot,
          enabled: false,
          providerId: slot === 'local' ? 'ollama' : providerView.providerId || 'openai',
          modelId: '',
          baseUrl: slot === 'local' ? 'http://localhost:11434/v1' : '',
          apiKeyConfigured: false,
          source: 'none',
        };
      }
    }

    // MCP summary (merge DB + env + JSON safely for view)
    const { envEnabled, jsonServers, envServers } = loadMCPServerSources();
    const effectiveMcpEnabled = configRow ? configRow.mcpEnabled : envEnabled === true;
    const envOverrideWarning =
      envEnabled !== undefined && Boolean(configRow) && envEnabled !== configRow?.mcpEnabled;

    const runtimeMap = new Map(getMCPServerRegistry().map((s) => [s.serverId, s]));
    const dbRowMap = new Map(dbMcpRows.map((r) => [normalizeMCPServerId(r.serverId), r]));
    const jsonMap = new Map(jsonServers.map((s) => [normalizeMCPServerId(s.id), s]));
    const envMap = new Map(envServers.map((e) => [e.id, e.fields]));

    const allServerIds = new Set<string>([
      ...jsonMap.keys(),
      ...dbRowMap.keys(),
      ...envMap.keys(),
    ]);

    const servers: SafeMCPServerView[] = [];
    for (const serverId of Array.from(allServerIds).sort()) {
      const dbRow = dbRowMap.get(serverId);
      const jsonCfg = jsonMap.get(serverId);
      const envCfg = envMap.get(serverId);
      const runtime = runtimeMap.get(serverId);

      const hasDb = Boolean(dbRow);
      const hasEnv = Boolean(envCfg);
      const hasJson = Boolean(jsonCfg);

      const source: SafeMCPServerView['source'] = hasDb && hasEnv
        ? 'database+env'
        : hasDb
          ? 'database'
          : hasEnv
            ? 'env'
            : 'json';

      const transport: MCPTransport =
        (envCfg?.transport || dbRow?.transport || jsonCfg?.transport || 'stdio') as MCPTransport;
      const args = envCfg?.args || dbRow?.args || jsonCfg?.args || undefined;
      const command = envCfg?.command || dbRow?.command || jsonCfg?.command || undefined;
      const url = envCfg?.url || dbRow?.url || jsonCfg?.url || undefined;
      const presetId = dbRow?.presetId || inferPresetId(serverId, { args, url });

      // Never expose raw env/header values — build metadata from DB hints & env keys only
      const envHints = dbRow?.envHints || {};
      const envKeySet = new Set([
        ...Object.keys(envHints),
        ...Object.keys(envCfg?.env || {}),
        ...Object.keys(jsonCfg?.env || {}),
      ]);
      const envKeys: SafeSecretKeyMeta[] = Array.from(envKeySet).map((key) => {
        const envVal = envCfg?.env?.[key] || jsonCfg?.env?.[key];
        const masked = envHints[key] || (envVal ? maskSecret(envVal) : '••••');
        return { key, masked, configured: true };
      });

      const headerHints = dbRow?.headerHints || {};
      const headerKeySet = new Set([
        ...Object.keys(headerHints),
        ...Object.keys(envCfg?.headers || {}),
        ...Object.keys(jsonCfg?.headers || {}),
      ]);
      const headerKeys: SafeSecretKeyMeta[] = Array.from(headerKeySet).map((key) => {
        const envVal = envCfg?.headers?.[key] || jsonCfg?.headers?.[key];
        const masked = headerHints[key] || (envVal ? maskSecret(envVal) : '••••');
        return { key, masked, configured: true };
      });

      const cachedTools = dbRow?.discoveredToolsCache || [];
      const liveToolNames = runtime?.discoveredTools || [];
      const discoveredTools: DiscoveredToolCacheEntry[] =
        liveToolNames.length > 0
          ? liveToolNames.map((name) => {
              const cached = cachedTools.find((c) => c.name === name);
              return {
                name,
                description: cached?.description || '',
              };
            })
          : cachedTools;

      servers.push({
        serverId,
        name: envCfg?.name || dbRow?.name || jsonCfg?.name || serverId,
        presetId,
        transport,
        enabled: envCfg?.enabled ?? dbRow?.enabled ?? jsonCfg?.enabled ?? true,
        source,
        readOnly: !isSysAdmin || hasEnv || (!hasDb && hasJson),
        url,
        command,
        args,
        allowedDirectories:
          presetId === 'filesystem' ? extractFilesystemDirectories(args) : undefined,
        envKeys,
        headerKeys,
        approvalRequired:
          envCfg?.approvalRequired || dbRow?.approvalRequired || jsonCfg?.approvalRequired || [],
        blockedTools:
          envCfg?.blockedTools || dbRow?.blockedTools || jsonCfg?.blockedTools || [],
        maxConcurrency:
          envCfg?.maxConcurrency ?? dbRow?.maxConcurrency ?? jsonCfg?.maxConcurrency ?? 3,
        connectTimeoutMs:
          envCfg?.connectTimeoutMs ?? dbRow?.connectTimeoutMs ?? jsonCfg?.connectTimeoutMs ?? 45000,
        idleTimeoutMs:
          envCfg?.idleTimeoutMs ?? dbRow?.idleTimeoutMs ?? jsonCfg?.idleTimeoutMs ?? 300000,
        callTimeoutMs:
          envCfg?.callTimeoutMs ?? dbRow?.callTimeoutMs ?? jsonCfg?.callTimeoutMs ?? 30000,
        runtimeStatus: runtime?.status ?? 'not-initialized',
        runtimeError: runtime?.lastError ?? null,
        discoveredTools,
        lastTestedAt: dbRow?.lastTestedAt ? dbRow.lastTestedAt.toISOString() : null,
        lastTestStatus: (dbRow?.lastTestStatus as 'success' | 'error' | null) ?? null,
        lastTestError: dbRow?.lastTestError ?? null,
      });
    }

    // Knowledge base summary (unified disk markdown + PostgreSQL PDF manuals)
    await ensureUnifiedIndex();
    const docs = listDocuments();
    const totalSections = docs.reduce((sum, d) => sum + d.sectionCount, 0);
    const totalWords = docs.reduce((sum, d) => sum + d.totalWords, 0);
    const kbConfig = (configRow?.knowledgeBaseConfig || {
      autoIndexOnStartup: true,
    }) as StoredKnowledgeBaseConfig;

    // Agent skills summary (built-in workflows + DB-persisted custom skills & overrides)
    await hydrateRuntimeSkills();
    const skills: SafeSkillView[] = getAllSkills()
      .map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        enabled: s.enabled !== false,
        source: (s.source ?? (isBuiltinSkill(s.id) ? 'builtin' : 'custom')) as 'builtin' | 'custom',
        triggerKeywords: s.triggerKeywords,
        relevantContextTypes: s.relevantContextTypes,
        requiredTools: s.requiredTools,
        systemPromptAddition: s.systemPromptAddition,
        workflowCount: s.workflow?.length ?? 0,
      }))
      .sort((a, b) => {
        if (a.source !== b.source) return a.source === 'builtin' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

    const availableReadTools: SafeReadToolOption[] = getReadTools()
      .filter((t) => !t.name.startsWith('mcp.'))
      .map((t) => ({ name: t.name, description: t.description }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      success: true,
      data: {
        isSysAdmin,
        copilotEnabled,
        organizationId: org?.id ?? null,
        organizationName: org?.name ?? null,
        encryptionReady: hasEncryptionKeyConfigured(),
        provider: providerView,
        routing,
        mcp: {
          enabled: effectiveMcpEnabled,
          envOverrideWarning,
          initialized: isMCPInitialized(),
          servers,
        },
        knowledgeBase: {
          rootPath: getKnowledgeBaseRoot(),
          totalDocuments: docs.length,
          totalSections,
          totalWords,
          documents: docs,
          autoIndexOnStartup: kbConfig.autoIndexOnStartup ?? true,
        },
        skills,
        availableReadTools,
      },
    };
  } catch (error: unknown) {
    return { success: false, error: (error instanceof Error ? error.message : '') || 'Failed to load AI Copilot settings' };
  }
}

// ── 2. Default Provider Actions (SYS_ADMIN Only) ──────────────────────────────

export async function updateCopilotProvider(
  input: z.input<typeof providerConfigUpdateSchema>,
) {
  const actor = await requireRole('SYS_ADMIN');
  await ensureAiSettingsTables();

  const parsed = providerConfigUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0]?.message || 'Invalid provider configuration' };
  }

  const data = parsed.data;

  try {
    const existing = await db.query.aiSystemConfig.findFirst({
      where: eq(aiSystemConfig.configKey, CONFIG_KEY),
    });

    let nextEncryptedKey = existing?.defaultApiKeyEncrypted ?? null;
    let nextKeyHint = existing?.defaultApiKeyHint ?? null;
    let apiKeyUpdated = false;

    if (data.clearApiKey) {
      nextEncryptedKey = null;
      nextKeyHint = null;
    } else if (data.apiKey && data.apiKey.length > 0) {
      nextEncryptedKey = encryptSecret(data.apiKey);
      nextKeyHint = maskSecret(data.apiKey);
      apiKeyUpdated = true;
    }

    const now = new Date();
    if (existing) {
      await db
        .update(aiSystemConfig)
        .set({
          defaultProvider: data.providerId,
          defaultModel: data.model,
          defaultBaseUrl: data.baseUrl || null,
          defaultApiKeyEncrypted: nextEncryptedKey,
          defaultApiKeyHint: nextKeyHint,
          updatedByUserId: actor.id,
          updatedAt: now,
        })
        .where(eq(aiSystemConfig.configKey, CONFIG_KEY));
    } else {
      await db.insert(aiSystemConfig).values({
        configKey: CONFIG_KEY,
        defaultProvider: data.providerId,
        defaultModel: data.model,
        defaultBaseUrl: data.baseUrl || null,
        defaultApiKeyEncrypted: nextEncryptedKey,
        defaultApiKeyHint: nextKeyHint,
        updatedByUserId: actor.id,
        createdAt: now,
        updatedAt: now,
      });
    }

    invalidateRuntimeAIConfig();
    await hydrateRuntimeAIConfig(true);

    await createAuditLog({
      actionType: 'POLICY_CHANGE',
      entityType: 'ai_system_config',
      entityId: CONFIG_KEY,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      previousState: existing
        ? {
            defaultProvider: existing.defaultProvider,
            defaultModel: existing.defaultModel,
            defaultBaseUrl: existing.defaultBaseUrl,
            apiKeyConfigured: Boolean(existing.defaultApiKeyEncrypted),
          }
        : null,
      newState: {
        defaultProvider: data.providerId,
        defaultModel: data.model,
        defaultBaseUrl: data.baseUrl || null,
        apiKeyConfigured: Boolean(nextEncryptedKey),
        apiKeyUpdated,
        apiKeyCleared: Boolean(data.clearApiKey),
      },
      changeReason: data.changeReason || 'Updated default AI Copilot model provider',
    });

    return {
      success: true as const,
      apiKeyHint: nextKeyHint,
      apiKeyConfigured: Boolean(nextEncryptedKey),
    };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to save provider settings' };
  }
}

export async function clearCopilotProviderOverride() {
  const actor = await requireRole('SYS_ADMIN');
  await ensureAiSettingsTables();

  try {
    const existing = await db.query.aiSystemConfig.findFirst({
      where: eq(aiSystemConfig.configKey, CONFIG_KEY),
    });

    if (existing) {
      await db
        .update(aiSystemConfig)
        .set({
          defaultProvider: null,
          defaultModel: null,
          defaultBaseUrl: null,
          defaultApiKeyEncrypted: null,
          defaultApiKeyHint: null,
          updatedByUserId: actor.id,
          updatedAt: new Date(),
        })
        .where(eq(aiSystemConfig.configKey, CONFIG_KEY));
    }

    invalidateRuntimeAIConfig();
    await hydrateRuntimeAIConfig(true);

    await createAuditLog({
      actionType: 'POLICY_CHANGE',
      entityType: 'ai_system_config',
      entityId: CONFIG_KEY,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      previousState: existing
        ? {
            defaultProvider: existing.defaultProvider,
            defaultModel: existing.defaultModel,
          }
        : null,
      newState: { resetToEnvFallback: true },
      changeReason: 'Cleared database AI provider override to use .env fallback',
    });

    return { success: true as const };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to reset provider override' };
  }
}

export async function testCopilotProvider(
  input: z.input<typeof providerTestSchema>,
) {
  await requireRole('SYS_ADMIN');
  await ensureAiSettingsTables();

  const parsed = providerTestSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0]?.message || 'Invalid test configuration' };
  }

  const data = parsed.data;
  const start = Date.now();

  try {
    let resolvedKey = data.apiKey?.trim() || undefined;
    let resolvedBaseUrl = data.baseUrl || undefined;

    const existing = await db.query.aiSystemConfig.findFirst({
      where: eq(aiSystemConfig.configKey, CONFIG_KEY),
    });

    if (!resolvedKey && existing) {
      if (data.slot === 'default' && existing.defaultApiKeyEncrypted) {
        resolvedKey = decryptSecret(existing.defaultApiKeyEncrypted);
      } else if (data.slot !== 'default') {
        const slotCfg = (existing.routingSlots as StoredRoutingSlotsMap | null)?.[data.slot];
        if (slotCfg?.apiKeyEncrypted) {
          resolvedKey = decryptSecret(slotCfg.apiKeyEncrypted);
        } else if (existing.defaultProvider === data.providerId && existing.defaultApiKeyEncrypted) {
          resolvedKey = decryptSecret(existing.defaultApiKeyEncrypted);
        }
      }
    }

    if (!resolvedKey && process.env.COPILOT_API_KEY) {
      resolvedKey = process.env.COPILOT_API_KEY;
    }

    if (!resolvedBaseUrl && existing && data.slot === 'default' && existing.defaultBaseUrl) {
      resolvedBaseUrl = existing.defaultBaseUrl;
    }

    const provider = instantiateProviderForTest(data.providerId, {
      apiKey: resolvedKey,
      baseURL: resolvedBaseUrl,
      defaultModel: data.model || undefined,
    });

    if (!provider) {
      return { success: false as const, error: `Could not initialize provider "${data.providerId}"` };
    }

    const timeoutMs = 15_000;
    const response = await Promise.race([
      provider.generate({
        messages: [{ role: 'user', content: 'Respond with OK.' }],
        maxTokens: 16,
        temperature: 0,
        model: data.model || undefined,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Connection timed out after ${timeoutMs / 1000}s`)), timeoutMs),
      ),
    ]);

    return {
      success: true as const,
      latencyMs: Date.now() - start,
      resolvedModelId: response.modelId,
      messagePreview: response.content.slice(0, 80),
    };
  } catch (error: unknown) {
    return {
      success: false as const,
      latencyMs: Date.now() - start,
      error: (error instanceof Error ? error.message : '') || 'Connection test failed',
    };
  }
}

// ── 3. Model Routing Configuration (SYS_ADMIN Only) ───────────────────────────

export async function updateCopilotRouting(
  input: z.input<typeof routingConfigUpdateSchema>,
) {
  const actor = await requireRole('SYS_ADMIN');
  await ensureAiSettingsTables();

  const parsed = routingConfigUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0]?.message || 'Invalid routing configuration' };
  }

  try {
    const existing = await db.query.aiSystemConfig.findFirst({
      where: eq(aiSystemConfig.configKey, CONFIG_KEY),
    });

    const prevSlots = (existing?.routingSlots || {}) as StoredRoutingSlotsMap;
    const nextSlots: StoredRoutingSlotsMap = {};

    for (const slot of MODEL_SLOTS) {
      const incoming = parsed.data.slots[slot];
      const prev = prevSlots[slot];

      let encrypted = prev?.apiKeyEncrypted ?? null;
      let hint = prev?.apiKeyHint ?? null;

      if (incoming.clearApiKey) {
        encrypted = null;
        hint = null;
      } else if (incoming.apiKey && incoming.apiKey.length > 0) {
        encrypted = encryptSecret(incoming.apiKey);
        hint = maskSecret(incoming.apiKey);
      }

      const slotEntry: StoredRoutingSlotConfig = {
        enabled: incoming.enabled,
        providerId: incoming.providerId,
        modelId: incoming.modelId,
        baseUrl: incoming.baseUrl || null,
        apiKeyEncrypted: encrypted,
        apiKeyHint: hint,
      };
      nextSlots[slot] = slotEntry;
    }

    const now = new Date();
    if (existing) {
      await db
        .update(aiSystemConfig)
        .set({
          routingSlots: nextSlots,
          updatedByUserId: actor.id,
          updatedAt: now,
        })
        .where(eq(aiSystemConfig.configKey, CONFIG_KEY));
    } else {
      await db.insert(aiSystemConfig).values({
        configKey: CONFIG_KEY,
        routingSlots: nextSlots,
        updatedByUserId: actor.id,
        createdAt: now,
        updatedAt: now,
      });
    }

    invalidateRuntimeAIConfig();
    await hydrateRuntimeAIConfig(true);

    const summarizeSlots = (map: StoredRoutingSlotsMap) =>
      Object.fromEntries(
        MODEL_SLOTS.map((s) => [
          s,
          map[s]
            ? {
                enabled: map[s]!.enabled,
                providerId: map[s]!.providerId,
                modelId: map[s]!.modelId,
                apiKeyConfigured: Boolean(map[s]!.apiKeyEncrypted),
              }
            : null,
        ]),
      );

    await createAuditLog({
      actionType: 'POLICY_CHANGE',
      entityType: 'ai_system_config',
      entityId: `${CONFIG_KEY}:routing`,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      previousState: summarizeSlots(prevSlots),
      newState: summarizeSlots(nextSlots),
      changeReason: parsed.data.changeReason || 'Updated AI Copilot model routing slots',
    });

    return { success: true as const };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to save routing configuration' };
  }
}

// ── 4. MCP Server Management (SYS_ADMIN Only) ─────────────────────────────────

export async function toggleMCPIntegration(
  input: z.input<typeof mcpGlobalToggleSchema>,
) {
  const actor = await requireRole('SYS_ADMIN');
  await ensureAiSettingsTables();

  const parsed = mcpGlobalToggleSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: 'Invalid MCP toggle input' };
  }

  try {
    const existing = await db.query.aiSystemConfig.findFirst({
      where: eq(aiSystemConfig.configKey, CONFIG_KEY),
    });

    const now = new Date();
    if (existing) {
      await db
        .update(aiSystemConfig)
        .set({
          mcpEnabled: parsed.data.enabled,
          updatedByUserId: actor.id,
          updatedAt: now,
        })
        .where(eq(aiSystemConfig.configKey, CONFIG_KEY));
    } else {
      await db.insert(aiSystemConfig).values({
        configKey: CONFIG_KEY,
        mcpEnabled: parsed.data.enabled,
        updatedByUserId: actor.id,
        createdAt: now,
        updatedAt: now,
      });
    }

    await reloadMCPServersFromDB();

    await createAuditLog({
      actionType: 'POLICY_CHANGE',
      entityType: 'ai_mcp_config',
      entityId: CONFIG_KEY,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      previousState: { mcpEnabled: existing?.mcpEnabled ?? false },
      newState: { mcpEnabled: parsed.data.enabled },
      changeReason: parsed.data.changeReason || `${parsed.data.enabled ? 'Enabled' : 'Disabled'} external MCP integration`,
    });

    return { success: true as const };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to toggle MCP integration' };
  }
}

export async function upsertMCPServer(
  input: z.input<typeof mcpServerUpsertSchema>,
) {
  const actor = await requireRole('SYS_ADMIN');
  await ensureAiSettingsTables();

  const parsed = mcpServerUpsertSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0]?.message || 'Invalid MCP server configuration' };
  }

  const data = parsed.data;
  const serverId = normalizeMCPServerId(data.serverId);
  const preset = getMCPPreset(data.presetId);
  if (!preset) {
    return { success: false as const, error: 'Unknown MCP preset' };
  }

  // Enforce curated stdio boundary server-side
  let command: string | null = null;
  let args: string[] | null = null;
  let url: string | null = null;

  if (data.transport === 'stdio') {
    if (!ALLOWED_STDIO_PRESETS.has(data.presetId as MCPServerPresetId) || !preset.stdioCommand) {
      return {
        success: false as const,
        error: 'Custom CLI stdio commands cannot be configured via the UI. Use curated presets or server .env.',
      };
    }
    command = preset.stdioCommand;
    if (data.presetId === 'filesystem') {
      const cleanDirs = (data.allowedDirectories || [])
        .map((d) => d.trim())
        .filter((d) => d.length > 0 && !d.includes('\0') && !d.includes('\n'));
      if (cleanDirs.length === 0) {
        return { success: false as const, error: 'At least one allowed directory is required' };
      }
      args = [...(preset.stdioBaseArgs || []), ...cleanDirs];
    } else {
      args = [...(preset.stdioBaseArgs || [])];
    }
  } else {
    url = data.url || null;
  }

  try {
    const existing = await db.query.aiMcpServers.findFirst({
      where: eq(aiMcpServers.serverId, serverId),
    });

    // Merge secret env vars without overwriting untouched saved secrets
    const existingEnv = existing?.encryptedEnv
      ? decryptSecretRecord(existing.encryptedEnv)
      : {};
    for (const upd of data.envUpdates || []) {
      if (upd.remove) {
        delete existingEnv[upd.key];
      } else if (upd.value && upd.value.trim().length > 0) {
        existingEnv[upd.key] = upd.value.trim();
      }
    }
    const { encrypted: encryptedEnv, hints: envHints } = encryptSecretRecord(existingEnv);

    // Merge secret HTTP headers
    const existingHeaders = existing?.encryptedHeaders
      ? decryptSecretRecord(existing.encryptedHeaders)
      : {};
    for (const upd of data.headerUpdates || []) {
      const normKey = upd.key.toLowerCase();
      if (upd.remove) {
        delete existingHeaders[normKey];
      } else if (upd.value && upd.value.trim().length > 0) {
        existingHeaders[normKey] = upd.value.trim();
      }
    }
    const { encrypted: encryptedHeaders, hints: headerHints } = encryptSecretRecord(existingHeaders);

    // Ensure mutual exclusion between blockedTools and approvalRequired
    const blockedSet = new Set(data.blockedTools ?? existing?.blockedTools ?? []);
    const approvalList = (data.approvalRequired ?? existing?.approvalRequired ?? preset.defaultApprovalRequired)
      .filter((t) => !blockedSet.has(t));

    const now = new Date();
    if (existing) {
      await db
        .update(aiMcpServers)
        .set({
          name: data.name,
          presetId: data.presetId,
          transport: data.transport,
          command,
          args,
          url,
          encryptedEnv,
          envHints,
          encryptedHeaders,
          headerHints,
          enabled: data.enabled,
          approvalRequired: approvalList,
          blockedTools: Array.from(blockedSet),
          maxConcurrency: data.maxConcurrency,
          connectTimeoutMs: data.connectTimeoutMs,
          idleTimeoutMs: data.idleTimeoutMs,
          callTimeoutMs: data.callTimeoutMs,
          updatedByUserId: actor.id,
          updatedAt: now,
        })
        .where(eq(aiMcpServers.serverId, serverId));
    } else {
      await db.insert(aiMcpServers).values({
        serverId,
        name: data.name,
        presetId: data.presetId,
        transport: data.transport,
        command,
        args,
        url,
        encryptedEnv,
        envHints,
        encryptedHeaders,
        headerHints,
        enabled: data.enabled,
        approvalRequired: approvalList,
        blockedTools: Array.from(blockedSet),
        maxConcurrency: data.maxConcurrency,
        connectTimeoutMs: data.connectTimeoutMs,
        idleTimeoutMs: data.idleTimeoutMs,
        callTimeoutMs: data.callTimeoutMs,
        createdByUserId: actor.id,
        updatedByUserId: actor.id,
        createdAt: now,
        updatedAt: now,
      });
    }

    await reloadMCPServersFromDB();

    await createAuditLog({
      actionType: existing ? 'UPDATE' : 'CREATE',
      entityType: 'ai_mcp_server',
      entityId: serverId,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      previousState: existing
        ? {
            name: existing.name,
            transport: existing.transport,
            enabled: existing.enabled,
            envKeys: Object.keys(existing.envHints || {}),
            headerKeys: Object.keys(existing.headerHints || {}),
          }
        : null,
      newState: {
        name: data.name,
        presetId: data.presetId,
        transport: data.transport,
        enabled: data.enabled,
        envKeys: Object.keys(envHints),
        headerKeys: Object.keys(headerHints),
        approvalRequiredCount: approvalList.length,
        blockedToolsCount: blockedSet.size,
      },
      changeReason: data.changeReason || `${existing ? 'Updated' : 'Added'} MCP server "${data.name}"`,
    });

    return { success: true as const, serverId };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to save MCP server' };
  }
}

export async function toggleMCPServer(
  input: z.input<typeof mcpServerToggleSchema>,
) {
  const actor = await requireRole('SYS_ADMIN');
  await ensureAiSettingsTables();

  const parsed = mcpServerToggleSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: 'Invalid toggle request' };
  }

  const serverId = normalizeMCPServerId(parsed.data.serverId);

  try {
    const existing = await db.query.aiMcpServers.findFirst({
      where: eq(aiMcpServers.serverId, serverId),
    });

    if (!existing) {
      return { success: false as const, error: 'Database MCP server record not found' };
    }

    await db
      .update(aiMcpServers)
      .set({
        enabled: parsed.data.enabled,
        updatedByUserId: actor.id,
        updatedAt: new Date(),
      })
      .where(eq(aiMcpServers.serverId, serverId));

    await reloadMCPServersFromDB();

    await createAuditLog({
      actionType: 'UPDATE',
      entityType: 'ai_mcp_server',
      entityId: serverId,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      previousState: { enabled: existing.enabled },
      newState: { enabled: parsed.data.enabled },
      changeReason: `${parsed.data.enabled ? 'Enabled' : 'Disabled'} MCP server "${existing.name}"`,
    });

    return { success: true as const };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to toggle MCP server' };
  }
}

export async function deleteMCPServer(
  input: z.input<typeof mcpServerActionSchema>,
) {
  const actor = await requireRole('SYS_ADMIN');
  await ensureAiSettingsTables();

  const parsed = mcpServerActionSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: 'Invalid server ID' };
  }

  const serverId = normalizeMCPServerId(parsed.data.serverId);

  try {
    const existing = await db.query.aiMcpServers.findFirst({
      where: eq(aiMcpServers.serverId, serverId),
    });

    if (!existing) {
      return { success: false as const, error: 'Database MCP server not found' };
    }

    await db.delete(aiMcpServers).where(eq(aiMcpServers.serverId, serverId));

    await reloadMCPServersFromDB();

    await createAuditLog({
      actionType: 'DEACTIVATE',
      entityType: 'ai_mcp_server',
      entityId: serverId,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      previousState: { name: existing.name, transport: existing.transport },
      newState: null,
      changeReason: `Deleted MCP server "${existing.name}"`,
    });

    return { success: true as const };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to delete MCP server' };
  }
}

export async function testMCPServer(
  input: z.input<typeof mcpServerActionSchema>,
) {
  await requireRole('SYS_ADMIN');
  await ensureAiSettingsTables();

  const parsed = mcpServerActionSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: 'Invalid server ID' };
  }

  const serverId = normalizeMCPServerId(parsed.data.serverId);

  try {
    const dbRow = await db.query.aiMcpServers.findFirst({
      where: eq(aiMcpServers.serverId, serverId),
    });

    let targetConfig: MCPServerConfig | undefined;
    if (dbRow) {
      targetConfig = dbMcpRowToConfig(dbRow);
    } else {
      const effective = await getEffectiveMCPConfig();
      targetConfig = effective.servers.find((s) => s.id === serverId);
    }

    if (!targetConfig) {
      return { success: false as const, error: `MCP server "${serverId}" configuration not found` };
    }

    const result = await probeMCPServerConnection(targetConfig);
    const toolsSummary: DiscoveredToolCacheEntry[] = result.tools.map((t) => ({
      name: t.name,
      description: t.description,
    }));

    if (dbRow) {
      await db
        .update(aiMcpServers)
        .set({
          ...(result.success ? { discoveredToolsCache: toolsSummary } : {}),
          lastTestedAt: new Date(),
          lastTestStatus: result.success ? 'success' : 'error',
          lastTestError: result.success ? null : (result.error || 'Connection failed'),
          updatedAt: new Date(),
        })
        .where(eq(aiMcpServers.serverId, serverId));
    }

    if (result.success) {
      await reloadMCPServersFromDB();
      return {
        success: true as const,
        latencyMs: result.latencyMs,
        toolCount: toolsSummary.length,
        tools: toolsSummary,
      };
    }

    return {
      success: false as const,
      latencyMs: result.latencyMs,
      error: result.error || 'MCP server connection test failed',
    };
  } catch (error: unknown) {
    return {
      success: false as const,
      error: (error instanceof Error ? error.message : '') || 'MCP server probe failed',
    };
  }
}

export async function updateMCPToolPermissions(
  input: z.input<typeof mcpToolPermissionsSchema>,
) {
  const actor = await requireRole('SYS_ADMIN');
  await ensureAiSettingsTables();

  const parsed = mcpToolPermissionsSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: 'Invalid tool permissions payload' };
  }

  const serverId = normalizeMCPServerId(parsed.data.serverId);
  const blockedSet = new Set(parsed.data.blockedTools);
  const approvalList = parsed.data.approvalRequired.filter((t) => !blockedSet.has(t));

  try {
    const existing = await db.query.aiMcpServers.findFirst({
      where: eq(aiMcpServers.serverId, serverId),
    });

    if (!existing) {
      return { success: false as const, error: 'Only database-managed MCP servers support UI permission updates' };
    }

    await db
      .update(aiMcpServers)
      .set({
        approvalRequired: approvalList,
        blockedTools: Array.from(blockedSet),
        updatedByUserId: actor.id,
        updatedAt: new Date(),
      })
      .where(eq(aiMcpServers.serverId, serverId));

    await reloadMCPServersFromDB();

    await createAuditLog({
      actionType: 'POLICY_CHANGE',
      entityType: 'ai_mcp_server_permissions',
      entityId: serverId,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      previousState: {
        approvalRequired: existing.approvalRequired || [],
        blockedTools: existing.blockedTools || [],
      },
      newState: {
        approvalRequired: approvalList,
        blockedTools: Array.from(blockedSet),
      },
      changeReason: parsed.data.changeReason || `Updated MCP tool permissions for "${existing.name}"`,
    });

    return { success: true as const };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to update tool permissions' };
  }
}

// ── 5. Knowledge Base Browser & Document Management ───────────────────────────

export async function getKnowledgeBaseDocumentDetail(
  documentId: string,
): Promise<{ success: true; data: KBDocumentDetailView } | { success: false; error: string }> {
  await requireRole('SYS_ADMIN', 'ORG_ADMIN');

  const parsed = kbDocumentIdSchema.safeParse(documentId);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Invalid document ID' };
  }

  await ensureUnifiedIndex();
  const doc = getDocument(parsed.data);
  if (!doc) {
    return { success: false, error: 'Document not found in knowledge base index' };
  }

  return {
    success: true,
    data: {
      id: doc.id,
      metadata: doc.metadata,
      sections: doc.sections,
      rawContent: doc.rawContent,
      sourceType: doc.sourceType ?? 'markdown',
      storageBackend: doc.storageBackend ?? 'filesystem',
      manufacturer: doc.manufacturer ?? null,
      modelNumber: doc.modelNumber ?? null,
      pageCount: doc.pageCount ?? null,
      indexMode: doc.indexMode ?? 'markdown_headings',
      ingestionStatus: doc.ingestionStatus ?? 'ready',
      ingestionWarning: doc.ingestionWarning ?? null,
      hasDownloadableFile: doc.hasDownloadableFile ?? false,
      fileName: doc.fileName ?? null,
      fileSizeBytes: doc.fileSizeBytes ?? null,
    },
  };
}

export async function saveKnowledgeBaseDocument(
  input: z.input<typeof kbDocumentUpsertSchema>,
) {
  const actor = await requireRole('SYS_ADMIN');

  const parsed = kbDocumentUpsertSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0]?.message || 'Invalid document fields' };
  }

  const data = parsed.data;
  const kbRoot = resolve(getKnowledgeBaseRoot());
  const subdir = CATEGORY_DIR_MAP[data.category as z.infer<typeof kbCategorySchema>];
  const fileName = data.filename.endsWith('.md') ? data.filename : `${data.filename}.md`;

  if (fileName.toLowerCase() === 'readme.md') {
    return { success: false as const, error: 'Cannot overwrite README.md' };
  }

  const targetDir = resolve(kbRoot, subdir);
  const targetFile = resolve(targetDir, fileName);

  // Strict directory confinement verification
  if (!targetFile.startsWith(kbRoot + sep)) {
    return { success: false as const, error: 'Invalid file destination' };
  }

  if (existsSync(targetFile) && !data.overwrite) {
    return {
      success: false as const,
      error: `Document "${subdir}/${fileName}" already exists. Choose a different filename or enable overwrite.`,
    };
  }

  try {
    mkdirSync(targetDir, { recursive: true });
    const markdown = formatFrontmatterDocument({
      title: data.title,
      category: data.category,
      equipmentTypes: data.equipmentTypes,
      keywords: data.keywords,
      author: data.author?.trim() || actor.fullName,
      body: data.body,
    });

    const isOverwrite = existsSync(targetFile);
    writeFileSync(targetFile, markdown, 'utf8');

    invalidateIndex();
    await ensureUnifiedIndex(true);
    const docs = listDocuments();
    const docId = `${subdir}/${fileName}`;

    await createAuditLog({
      actionType: isOverwrite ? 'UPDATE' : 'CREATE',
      entityType: 'ai_knowledge_document',
      entityId: docId,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      newState: {
        title: data.title,
        category: data.category,
        equipmentTypes: data.equipmentTypes,
      },
      changeReason: `${isOverwrite ? 'Updated' : 'Created'} knowledge base document "${data.title}"`,
    });

    return {
      success: true as const,
      documentId: docId,
      documents: docs,
    };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to save knowledge base document' };
  }
}

export async function deleteKnowledgeBaseDocument(documentId: string) {
  const actor = await requireRole('SYS_ADMIN');

  const parsed = kbDocumentIdSchema.safeParse(documentId);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0]?.message || 'Invalid document ID' };
  }

  const docId = parsed.data;
  if (docId.startsWith('db:')) {
    try {
      const deleted = await deleteKnowledgeDocumentFromDb(docId);
      if (!deleted.deleted) {
        return { success: false as const, error: 'Document not found in database' };
      }
      removeCachedDocument(docId);
      const docs = listDocuments();

      await createAuditLog({
        actionType: 'DEACTIVATE',
        entityType: 'ai_knowledge_document',
        entityId: docId,
        actorUserId: actor.id,
        organizationId: actor.organizationId,
        previousState: { documentId: docId, title: deleted.title },
        newState: null,
        changeReason: `Deleted knowledge base document "${deleted.title || docId}"`,
      });

      return { success: true as const, documents: docs };
    } catch (error: unknown) {
      return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to delete database knowledge document' };
    }
  }

  if (basename(docId).toLowerCase() === 'readme.md') {
    return { success: false as const, error: 'README.md is protected and cannot be deleted' };
  }

  const kbRoot = resolve(getKnowledgeBaseRoot());
  const targetFile = resolve(kbRoot, docId);

  if (!targetFile.startsWith(kbRoot + sep)) {
    return { success: false as const, error: 'Invalid document path' };
  }

  if (!existsSync(targetFile)) {
    return { success: false as const, error: 'Document file not found on disk' };
  }

  try {
    unlinkSync(targetFile);
    invalidateIndex();
    await ensureUnifiedIndex(true);
    const docs = listDocuments();

    await createAuditLog({
      actionType: 'DEACTIVATE',
      entityType: 'ai_knowledge_document',
      entityId: docId,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      previousState: { documentId: docId },
      newState: null,
      changeReason: `Deleted knowledge base document "${docId}"`,
    });

    return { success: true as const, documents: docs };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to delete knowledge base document' };
  }
}

export async function reindexKnowledgeBase() {
  const actor = await requireRole('SYS_ADMIN', 'ORG_ADMIN');

  try {
    invalidateIndex();
    await ensureUnifiedIndex(true);
    const docs = listDocuments();
    const totalSections = docs.reduce((sum, d) => sum + d.sectionCount, 0);
    const totalWords = docs.reduce((sum, d) => sum + d.totalWords, 0);

    await createAuditLog({
      actionType: 'UPDATE',
      entityType: 'ai_knowledge_index',
      entityId: 'knowledge-base',
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      newState: { totalDocuments: docs.length, totalSections, totalWords },
      changeReason: 'Re-indexed Copilot markdown knowledge base',
    });

    return {
      success: true as const,
      totalDocuments: docs.length,
      totalSections,
      totalWords,
      documents: docs,
    };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to re-index knowledge base' };
  }
}

// ── 6. AI Audit Events Feed ───────────────────────────────────────────────────

export async function getCopilotAuditEventsAction(
  input?: z.input<typeof aiAuditQuerySchema>,
): Promise<{ success: true; data: AIAuditEventView[] } | { success: false; error: string }> {
  const actor = await requireRole('SYS_ADMIN', 'ORG_ADMIN');

  const parsed = aiAuditQuerySchema.safeParse(input || {});
  if (!parsed.success) {
    return { success: false, error: 'Invalid audit filter' };
  }

  const isSysAdmin = hasRole(actor.roles, 'SYS_ADMIN');
  const { eventType, limit } = parsed.data;

  const conditions = [];
  if (!isSysAdmin && actor.organizationId) {
    conditions.push(eq(agentAuditEvents.organizationId, actor.organizationId));
  }
  if (eventType && eventType !== 'all') {
    conditions.push(eq(agentAuditEvents.eventType, eventType));
  }

  try {
    const rows = await db
      .select({
        id: agentAuditEvents.id,
        eventType: agentAuditEvents.eventType,
        toolName: agentAuditEvents.toolName,
        modelId: agentAuditEvents.modelId,
        latencyMs: agentAuditEvents.latencyMs,
        errorCategory: agentAuditEvents.errorCategory,
        sourceRecordIds: agentAuditEvents.sourceRecordIds,
        contextType: agentAuditEvents.contextType,
        contextId: agentAuditEvents.contextId,
        createdAt: agentAuditEvents.createdAt,
        actorName: users.fullName,
        actorEmail: users.email,
      })
      .from(agentAuditEvents)
      .leftJoin(users, eq(agentAuditEvents.userId, users.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(agentAuditEvents.createdAt))
      .limit(limit);

    return {
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        eventType: r.eventType,
        toolName: r.toolName,
        modelId: r.modelId,
        latencyMs: r.latencyMs,
        errorCategory: r.errorCategory,
        sourceCount: Array.isArray(r.sourceRecordIds) ? r.sourceRecordIds.length : 0,
        actorName: r.actorName || 'System',
        actorEmail: r.actorEmail || '',
        contextType: r.contextType,
        contextId: r.contextId,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  } catch (error: unknown) {
    return { success: false, error: (error instanceof Error ? error.message : '') || 'Failed to load AI audit events' };
  }
}

export async function toggleCopilotFeatureFlag(enabled: boolean) {
  const actor = await requireRole('SYS_ADMIN', 'ORG_ADMIN');

  try {
    const org = await resolveAdminOrg(actor.organizationId);
    if (!org) {
      return { success: false as const, error: 'Organization not found' };
    }

    const currentParsed = systemSettingsSchema.safeParse(org.settings || {});
    const currentSettings = currentParsed.success
      ? currentParsed.data
      : systemSettingsSchema.parse({});

    const previousEnabled = currentSettings.features.copilotEnabled;
    const nextSettings = {
      ...currentSettings,
      features: {
        ...currentSettings.features,
        copilotEnabled: enabled,
      },
    };

    await db.transaction(async (tx) => {
      await tx
        .update(organizations)
        .set({
          settings: nextSettings,
          updatedAt: new Date(),
          updatedByUserId: actor.id,
        })
        .where(eq(organizations.id, org.id));

      await createAuditLog(tx, {
        actionType: 'UPDATE',
        entityType: 'organization',
        entityId: org.id,
        actorUserId: actor.id,
        organizationId: org.id,
        previousState: { features: { ...currentSettings.features, copilotEnabled: previousEnabled } },
        newState: { features: nextSettings.features },
        changeReason: `${enabled ? 'Enabled' : 'Disabled'} AI Engineering Copilot from Copilot Settings`,
      });
    });

    try {
      revalidatePath('/', 'layout');
    } catch {
      // Ignore outside Next.js request context
    }

    return { success: true as const, copilotEnabled: enabled };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to toggle Copilot feature' };
  }
}

// ── 7. Agent Skills Manager & AI Skill Creator (SYS_ADMIN Write) ──────────────

function mapSkillToSafeView(s: SkillDefinition): SafeSkillView {
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    enabled: s.enabled !== false,
    source: (s.source ?? (isBuiltinSkill(s.id) ? 'builtin' : 'custom')) as 'builtin' | 'custom',
    triggerKeywords: s.triggerKeywords,
    relevantContextTypes: s.relevantContextTypes,
    requiredTools: s.requiredTools,
    systemPromptAddition: s.systemPromptAddition,
    workflowCount: s.workflow?.length ?? 0,
  };
}

export async function saveCopilotSkill(input: z.input<typeof skillUpsertSchema>) {
  const actor = await requireRole('SYS_ADMIN');

  const parsed = skillUpsertSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0]?.message || 'Invalid skill fields' };
  }

  try {
    await hydrateRuntimeSkills();
    const d = parsed.data;
    const saved = await upsertSkillInDb({
      skillId: d.skillId,
      name: d.name,
      description: d.description,
      enabled: d.enabled,
      triggerKeywords: d.triggerKeywords,
      relevantContextTypes: d.relevantContextTypes,
      requiredTools: filterSafeSkillTools(d.requiredTools),
      systemPromptAddition: d.systemPromptAddition,
      actorUserId: actor.id,
    });

    await createAuditLog({
      actionType: 'UPDATE',
      entityType: 'ai_copilot_skill',
      entityId: saved.id,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      newState: {
        name: saved.name,
        enabled: saved.enabled,
        triggerKeywords: saved.triggerKeywords,
        requiredTools: saved.requiredTools,
      },
      changeReason: `Saved Copilot skill "${saved.name}" (${saved.id})`,
    });

    return {
      success: true as const,
      skill: mapSkillToSafeView(saved),
    };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to save skill' };
  }
}

export async function toggleCopilotSkill(input: z.input<typeof skillToggleSchema>) {
  const actor = await requireRole('SYS_ADMIN');

  const parsed = skillToggleSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: 'Invalid skill toggle request' };
  }

  try {
    await hydrateRuntimeSkills();
    const updated = await toggleSkillInDb(parsed.data.skillId, parsed.data.enabled, actor.id);

    await createAuditLog({
      actionType: 'POLICY_CHANGE',
      entityType: 'ai_copilot_skill',
      entityId: updated.id,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      newState: { enabled: updated.enabled },
      changeReason: `${updated.enabled ? 'Enabled' : 'Disabled'} Copilot skill "${updated.name}"`,
    });

    return {
      success: true as const,
      skill: mapSkillToSafeView(updated),
    };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to update skill status' };
  }
}

export async function deleteCopilotSkill(skillId: string) {
  const actor = await requireRole('SYS_ADMIN');

  const parsed = skillIdSchema.safeParse(skillId);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0]?.message || 'Invalid skill ID' };
  }

  try {
    await hydrateRuntimeSkills();
    const res = await deleteSkillFromDb(parsed.data);
    if (!res.deleted) {
      return { success: false as const, error: 'Built-in skills cannot be deleted permanently — disable them instead.' };
    }

    await createAuditLog({
      actionType: 'DEACTIVATE',
      entityType: 'ai_copilot_skill',
      entityId: parsed.data,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      changeReason: res.resetToDefault
        ? `Reset built-in skill "${parsed.data}" back to code default`
        : `Deleted custom Copilot skill "${parsed.data}"`,
    });

    return { success: true as const, resetToDefault: Boolean(res.resetToDefault) };
  } catch (error: unknown) {
    return { success: false as const, error: (error instanceof Error ? error.message : '') || 'Failed to delete skill' };
  }
}

export async function generateSkillDraftAction(input: z.input<typeof skillAiDraftSchema>) {
  await requireRole('SYS_ADMIN');

  const parsed = skillAiDraftSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0]?.message || 'Please describe the skill goal' };
  }

  const { goal, targetContext } = parsed.data;
  const readTools = getReadTools()
    .filter((t) => !t.name.startsWith('mcp.'))
    .map((t) => `- ${t.name}: ${t.description}`)
    .join('\n');

  const fallbackDraft = (): z.infer<typeof skillUpsertSchema> => {
    const cleanTitle = goal.replace(/^(create|make|add|build)\s+(a\s+)?(skill\s+(for|about)\s+)?/i, '').trim();
    const name = cleanTitle.slice(0, 60).replace(/^[a-z]/, (c) => c.toUpperCase()) || 'Custom Biomedical Skill';
    const skillId = slugifySkillId(name);
    const words = cleanTitle
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length >= 4)
      .slice(0, 6);
    const triggerKeywords = words.length > 0 ? words : [skillId];
    return {
      skillId,
      name,
      description: `Guided biomedical engineering workflow for: ${goal.slice(0, 180)}`,
      enabled: true,
      triggerKeywords,
      relevantContextTypes: targetContext ? [targetContext] : ['device', 'maintenance_task'],
      requiredTools: ['device.search', 'maintenance.search', 'document.search'],
      systemPromptAddition: [
        `## ${name} Skill`,
        '',
        `You are assisting a biomedical engineer with: ${goal}.`,
        '',
        '### Workflow Steps:',
        '1. Identify the target equipment, context, and department scope.',
        '2. Check device records (`device.search` / `device.history`) and maintenance history (`maintenance.search`).',
        '3. Search uploaded manuals and SOPs (`document.search` / `document.get`) for exact tolerances, limits, and safety warnings.',
        '4. Present clear, evidence-backed steps citing BEMMS records and manual page numbers.',
        '',
        '### Safety Guardrails:',
        '- Distinguish clearly between verified BEMMS/manual facts and recommendations.',
        '- Never fabricate calibration tolerances, compliance limits, or test measurements.',
      ].join('\n'),
    };
  };

  try {
    await hydrateRuntimeAIConfig();
    const routed = resolveProviderForMessage({
      message: `Design a biomedical skill: ${goal}`,
    });

    if (!routed?.provider) {
      return {
        success: true as const,
        draft: fallbackDraft(),
        generatedWithAI: false,
      };
    }

    const res = await routed.provider.generate({
      model: routed.modelId,
      temperature: 0.2,
      maxTokens: 1200,
      systemPrompt:
        'You are the BEMMS AI Skill Creator. Design a safe, declarative biomedical engineering skill.\n' +
        `Available read-only BEMMS tools:\n${readTools}\n\n` +
        'Return ONLY valid JSON matching:\n' +
        '{"skillId":"lowercase-slug","name":"Title","description":"1 sentence","triggerKeywords":["kw1","kw2"],"relevantContextTypes":["device","maintenance_task"],"requiredTools":["device.search","document.search"],"systemPromptAddition":"## Title\\n..."}',
      messages: [
        {
          role: 'user',
          content: `Create a BEMMS Agent Skill for: ${goal}${targetContext ? `\nPrimary page context: ${targetContext}` : ''}`,
        },
      ],
    });

    const cleaned = res.content.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const candidate = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
      const validated = skillUpsertSchema.safeParse({
        skillId: slugifySkillId(String(candidate.skillId || candidate.name || 'custom-skill')),
        name: candidate.name,
        description: candidate.description,
        enabled: true,
        triggerKeywords: Array.isArray(candidate.triggerKeywords) ? candidate.triggerKeywords : [],
        relevantContextTypes: Array.isArray(candidate.relevantContextTypes)
          ? candidate.relevantContextTypes
          : targetContext
            ? [targetContext]
            : ['device', 'general'],
        requiredTools: filterSafeSkillTools(
          Array.isArray(candidate.requiredTools) ? candidate.requiredTools.map(String) : [],
        ),
        systemPromptAddition: candidate.systemPromptAddition,
      });

      if (validated.success) {
        return {
          success: true as const,
          draft: validated.data,
          generatedWithAI: true,
        };
      }
    }

    return {
      success: true as const,
      draft: fallbackDraft(),
      generatedWithAI: false,
    };
  } catch {
    return {
      success: true as const,
      draft: fallbackDraft(),
      generatedWithAI: false,
    };
  }
}
