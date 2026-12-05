/**
 * BEMMS AI — Runtime Configuration Hydrator
 *
 * Bridges PostgreSQL-stored AI settings (`ai_system_config`, `ai_mcp_servers`)
 * with `.env` / JSON fallback configuration so updates made in `/admin/copilot`
 * take effect immediately without restarting the Next.js server.
 */

import { db } from '@/lib/db';
import {
  aiSystemConfig,
  aiMcpServers,
  type StoredRoutingSlotsMap,
} from '@/lib/db/schema';
import { eq, asc, sql } from 'drizzle-orm';
import { decryptSecret, decryptSecretRecord } from '../crypto';
import { getDefaultProvider, setRuntimeDefaultProviderConfig } from '../providers/registry';
import { getModelRouter, setRuntimeRouterConfig } from '../routing/router';
import type { ModelSlot, ModelSlotConfig } from '../routing/types';
import { MODEL_SLOTS } from '../routing/types';
import type { MCPConfig, MCPServerConfig, MCPTransport } from '../mcp/types';
import {
  loadMCPConfig,
  loadMCPServerSources,
  mcpServerConfigSchema,
  mergeServerConfigs,
  normalizeMCPServerId,
} from '../mcp/config';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:settings:runtime');

const CONFIG_KEY = 'default';
const HYDRATION_TTL_MS = 15_000;

let tablesEnsured = false;
let lastHydratedAt = 0;

/**
 * Safely ensure `ai_system_config` and `ai_mcp_servers` tables exist even before
 * manual `drizzle-kit migrate` runs (mirrors `ensureSettingsColumn()` pattern).
 */
export async function ensureAiSettingsTables(): Promise<void> {
  if (tablesEnsured) return;

  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS "ai_system_config" (
        "id" uuid PRIMARY KEY NOT NULL,
        "config_key" text DEFAULT 'default' NOT NULL UNIQUE,
        "default_provider" text,
        "default_model" text,
        "default_base_url" text,
        "default_api_key_encrypted" text,
        "default_api_key_hint" text,
        "routing_slots" jsonb,
        "mcp_enabled" boolean DEFAULT false NOT NULL,
        "knowledge_base_config" jsonb,
        "updated_by_user_id" uuid REFERENCES "users"("id"),
        "created_at" timestamp with time zone DEFAULT now() NOT NULL,
        "updated_at" timestamp with time zone DEFAULT now() NOT NULL
      );
    `);

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS "ai_mcp_servers" (
        "id" uuid PRIMARY KEY NOT NULL,
        "server_id" text NOT NULL UNIQUE,
        "name" text NOT NULL,
        "preset_id" text,
        "transport" text NOT NULL,
        "command" text,
        "args" jsonb,
        "cwd" text,
        "url" text,
        "encrypted_headers" text,
        "header_hints" jsonb,
        "encrypted_env" text,
        "env_hints" jsonb,
        "enabled" boolean DEFAULT true NOT NULL,
        "approval_required" jsonb,
        "blocked_tools" jsonb,
        "max_concurrency" integer DEFAULT 3 NOT NULL,
        "connect_timeout_ms" integer DEFAULT 10000 NOT NULL,
        "idle_timeout_ms" integer DEFAULT 300000 NOT NULL,
        "call_timeout_ms" integer DEFAULT 30000 NOT NULL,
        "discovered_tools_cache" jsonb,
        "last_tested_at" timestamp with time zone,
        "last_test_status" text,
        "last_test_error" text,
        "created_by_user_id" uuid REFERENCES "users"("id"),
        "updated_by_user_id" uuid REFERENCES "users"("id"),
        "created_at" timestamp with time zone DEFAULT now() NOT NULL,
        "updated_at" timestamp with time zone DEFAULT now() NOT NULL
      );
    `);

    tablesEnsured = true;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    log.debug('Could not auto-ensure AI settings tables (may be mocked/test env)', { error: msg });
  }
}

/**
 * Mark runtime AI config cache dirty so next copilot request re-reads DB.
 */
export function invalidateRuntimeAIConfig(): void {
  lastHydratedAt = 0;
}

function tryDecryptSafe(encrypted: string | null | undefined, label: string): string | undefined {
  if (!encrypted) return undefined;
  try {
    return decryptSecret(encrypted);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Decryption failed';
    log.warn(`Failed to decrypt ${label} — ignoring stored secret`, { error: msg });
    return undefined;
  }
}

function tryDecryptRecordSafe(encrypted: string | null | undefined, label: string): Record<string, string> {
  if (!encrypted) return {};
  try {
    return decryptSecretRecord(encrypted);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Decryption failed';
    log.warn(`Failed to decrypt secret record for ${label}`, { error: msg });
    return {};
  }
}

/**
 * Hydrate model provider registry and router overrides from DB (`ai_system_config`).
 * Safe to call repeatedly; memoized for HYDRATION_TTL_MS unless `force = true`.
 */
export async function hydrateRuntimeAIConfig(force = false): Promise<void> {
  if (!force && lastHydratedAt > 0 && Date.now() - lastHydratedAt < HYDRATION_TTL_MS) {
    return;
  }

  try {
    await ensureAiSettingsTables();

    const row = await db.query.aiSystemConfig.findFirst({
      where: eq(aiSystemConfig.configKey, CONFIG_KEY),
    });

    if (!row) {
      setRuntimeDefaultProviderConfig(null);
      setRuntimeRouterConfig(null);
      lastHydratedAt = Date.now();
      return;
    }

    const decryptedDefaultKey = tryDecryptSafe(row.defaultApiKeyEncrypted, 'default provider API key');

    if (row.defaultProvider) {
      setRuntimeDefaultProviderConfig({
        providerId: row.defaultProvider,
        model: row.defaultModel || undefined,
        baseUrl: row.defaultBaseUrl || undefined,
        apiKey: decryptedDefaultKey,
      });
    } else {
      setRuntimeDefaultProviderConfig(null);
    }

    const dbSlots = (row.routingSlots || {}) as StoredRoutingSlotsMap;
    const routerSlots: Partial<Record<ModelSlot, ModelSlotConfig>> = {};
    let hasSlotOverrides = false;

    for (const slot of MODEL_SLOTS) {
      const slotRow = dbSlots[slot];
      if (!slotRow) continue;

      hasSlotOverrides = true;
      routerSlots[slot] = {
        providerId: slotRow.providerId,
        modelId: slotRow.modelId,
        enabled: slotRow.enabled,
        baseUrl: slotRow.baseUrl || undefined,
        apiKey: tryDecryptSafe(slotRow.apiKeyEncrypted, `routing slot "${slot}" API key`),
      };
    }

    if (hasSlotOverrides || row.defaultProvider || row.defaultModel) {
      setRuntimeRouterConfig({
        slots: routerSlots,
        defaultProviderId: row.defaultProvider || undefined,
        defaultModelId: row.defaultModel || undefined,
      });
    } else {
      setRuntimeRouterConfig(null);
    }

    lastHydratedAt = Date.now();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    log.debug('Skipping DB AI config hydration (falling back to env)', { error: msg });
  }
}

/**
 * Convert a DB row from `ai_mcp_servers` into a runtime `MCPServerConfig` (with decrypted env/headers).
 */
export function dbMcpRowToConfig(row: typeof aiMcpServers.$inferSelect): MCPServerConfig {
  const env = tryDecryptRecordSafe(row.encryptedEnv, `MCP server ${row.serverId} env`);
  const headers = tryDecryptRecordSafe(row.encryptedHeaders, `MCP server ${row.serverId} headers`);

  return {
    id: normalizeMCPServerId(row.serverId),
    name: row.name,
    transport: row.transport as MCPTransport,
    ...(row.command ? { command: row.command } : {}),
    ...(row.args && row.args.length > 0 ? { args: row.args } : {}),
    ...(row.cwd ? { cwd: row.cwd } : {}),
    ...(row.url ? { url: row.url } : {}),
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
    ...(Object.keys(env).length > 0 ? { env } : {}),
    enabled: row.enabled,
    ...(row.approvalRequired ? { approvalRequired: row.approvalRequired } : {}),
    ...(row.blockedTools ? { blockedTools: row.blockedTools } : {}),
    maxConcurrency: row.maxConcurrency,
    connectTimeoutMs: row.connectTimeoutMs,
    idleTimeoutMs: row.idleTimeoutMs,
    callTimeoutMs: row.callTimeoutMs,
  };
}

/**
 * Load effective MCP configuration by merging:
 *   json (`mcp-servers.json`) < DB (`ai_mcp_servers`) < env (`COPILOT_MCP_*`)
 *
 * Global enabled state resolves from DB row when present, falling back to `COPILOT_MCP_ENABLED`.
 */
export async function getEffectiveMCPConfig(): Promise<MCPConfig> {
  try {
    await ensureAiSettingsTables();

    const [configRow, dbServers] = await Promise.all([
      db.query.aiSystemConfig.findFirst({
        where: eq(aiSystemConfig.configKey, CONFIG_KEY),
      }),
      db.select().from(aiMcpServers).orderBy(asc(aiMcpServers.name)),
    ]);

    const { envEnabled, jsonServers, envServers } = loadMCPServerSources();

    const effectiveEnabled = configRow
      ? configRow.mcpEnabled
      : envEnabled === true;

    if (!effectiveEnabled) {
      return { enabled: false, servers: [] };
    }

    const serverMap = new Map<string, Partial<MCPServerConfig>>();

    // 1. JSON file baseline
    for (const srv of jsonServers) {
      const id = normalizeMCPServerId(srv.id);
      serverMap.set(id, { ...srv, id });
    }

    // 2. DB servers override JSON
    for (const row of dbServers) {
      const cfg = dbMcpRowToConfig(row);
      serverMap.set(cfg.id, cfg);
    }

    // 3. Env vars override DB & JSON
    for (const envEntry of envServers) {
      const existing = serverMap.get(envEntry.id);
      const merged = mergeServerConfigs(existing, envEntry.fields);
      if (merged) {
        serverMap.set(envEntry.id, merged);
      }
    }

    const validServers: MCPServerConfig[] = [];
    for (const candidate of serverMap.values()) {
      const parsed = mcpServerConfigSchema.safeParse(candidate);
      if (!parsed.success) {
        log.error('Effective MCP server config validation failed — skipping', {
          serverId: candidate.id || 'unknown',
          errors: parsed.error.flatten(),
        });
        continue;
      }
      validServers.push(parsed.data);
    }

    return {
      enabled: true,
      servers: validServers,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    log.debug('Falling back to sync loadMCPConfig()', { error: msg });
    return loadMCPConfig();
  }
}

/**
 * Shut down existing MCP connections and re-initialize from the effective DB+Env configuration.
 * Called immediately after admin updates MCP settings in `/admin/copilot`.
 */
export async function reloadMCPServersFromDB(): Promise<MCPConfig> {
  invalidateRuntimeAIConfig();
  const { initializeMCPServers, shutdownMCPServers } = await import('../mcp/server-registry');
  await shutdownMCPServers();

  const effective = await getEffectiveMCPConfig();
  if (effective.enabled && effective.servers.some((s) => s.enabled !== false)) {
    await initializeMCPServers(effective);
  }
  return effective;
}

/**
 * Return true if at least one AI model provider is currently configured
 * (via DB settings, runtime default, routing slots, or COPILOT_* env vars).
 */
export async function isCopilotModelConfigured(forceRefresh = false): Promise<boolean> {
  await hydrateRuntimeAIConfig(forceRefresh);
  return Boolean(getDefaultProvider()) || getModelRouter().getAvailableSlots().length > 0;
}
