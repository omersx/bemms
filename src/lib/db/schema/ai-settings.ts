import { pgTable, uuid, text, boolean, integer, jsonb, timestamp } from 'drizzle-orm/pg-core';
import { users } from './users';

export interface StoredRoutingSlotConfig {
  enabled: boolean;
  providerId: string;
  modelId: string;
  baseUrl?: string | null;
  apiKeyEncrypted?: string | null;
  apiKeyHint?: string | null;
}

export type StoredRoutingSlotsMap = Partial<Record<'fast' | 'reasoning' | 'vision' | 'local', StoredRoutingSlotConfig>>;

export interface StoredKnowledgeBaseConfig {
  autoIndexOnStartup: boolean;
  allowedUploadCategories?: string[];
}

export interface DiscoveredToolCacheEntry {
  name: string;
  description: string;
}

/**
 * System-wide AI Copilot provider, routing, and KB settings.
 * Keyed by `config_key = 'default'` (singleton configuration owned by SYS_ADMIN).
 * Encrypted secret columns are stripped before leaving server boundaries.
 */
export const aiSystemConfig = pgTable('ai_system_config', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  configKey: text('config_key').notNull().unique().default('default'),
  defaultProvider: text('default_provider'),
  defaultModel: text('default_model'),
  defaultBaseUrl: text('default_base_url'),
  defaultApiKeyEncrypted: text('default_api_key_encrypted'),
  defaultApiKeyHint: text('default_api_key_hint'),
  routingSlots: jsonb('routing_slots').$type<StoredRoutingSlotsMap>(),
  mcpEnabled: boolean('mcp_enabled').default(false).notNull(),
  knowledgeBaseConfig: jsonb('knowledge_base_config').$type<StoredKnowledgeBaseConfig>(),
  updatedByUserId: uuid('updated_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Database-managed MCP tool server definitions.
 * Merged at runtime with mcp-servers.json and .env COPILOT_MCP_* overrides.
 * Environment variables and HTTP headers are encrypted at rest via AES-256-GCM.
 */
export const aiMcpServers = pgTable('ai_mcp_servers', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  serverId: text('server_id').notNull().unique(),
  name: text('name').notNull(),
  presetId: text('preset_id'),
  transport: text('transport').notNull(),
  command: text('command'),
  args: jsonb('args').$type<string[]>(),
  cwd: text('cwd'),
  url: text('url'),
  encryptedHeaders: text('encrypted_headers'),
  headerHints: jsonb('header_hints').$type<Record<string, string>>(),
  encryptedEnv: text('encrypted_env'),
  envHints: jsonb('env_hints').$type<Record<string, string>>(),
  enabled: boolean('enabled').default(true).notNull(),
  approvalRequired: jsonb('approval_required').$type<string[]>(),
  blockedTools: jsonb('blocked_tools').$type<string[]>(),
  maxConcurrency: integer('max_concurrency').default(3).notNull(),
  connectTimeoutMs: integer('connect_timeout_ms').default(10000).notNull(),
  idleTimeoutMs: integer('idle_timeout_ms').default(300000).notNull(),
  callTimeoutMs: integer('call_timeout_ms').default(30000).notNull(),
  discoveredToolsCache: jsonb('discovered_tools_cache').$type<DiscoveredToolCacheEntry[]>(),
  lastTestedAt: timestamp('last_tested_at', { withTimezone: true }),
  lastTestStatus: text('last_test_status'),
  lastTestError: text('last_test_error'),
  createdByUserId: uuid('created_by_user_id').references(() => users.id),
  updatedByUserId: uuid('updated_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
