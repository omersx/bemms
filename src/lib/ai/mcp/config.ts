/**
 * BEMMS AI — MCP Configuration Loader
 *
 * Loads MCP server configuration from two sources:
 *   1. Environment variables (COPILOT_MCP_*)
 *   2. Optional JSON config file (mcp-servers.json)
 *
 * Environment variables take priority over JSON config.
 *
 * Environment variable pattern:
 *   COPILOT_MCP_ENABLED=true
 *   COPILOT_MCP_{SERVER_ID}_COMMAND=npx
 *   COPILOT_MCP_{SERVER_ID}_ARGS=-y @modelcontextprotocol/server-brave-search
 *   COPILOT_MCP_{SERVER_ID}_CWD=/optional/workdir
 *   COPILOT_MCP_{SERVER_ID}_URL=https://...            (for sse / streamable-http)
 *   COPILOT_MCP_{SERVER_ID}_TRANSPORT=streamable-http  (optional: stdio | sse | streamable-http)
 *   COPILOT_MCP_{SERVER_ID}_HEADER_AUTHORIZATION=Bearer ...
 *   COPILOT_MCP_{SERVER_ID}_NAME=My Server
 *   COPILOT_MCP_{SERVER_ID}_ENABLED=true|false
 *   COPILOT_MCP_{SERVER_ID}_ENV_{VAR}=value
 *   COPILOT_MCP_{SERVER_ID}_APPROVAL=tool1,tool2
 *   COPILOT_MCP_{SERVER_ID}_BLOCKED=dangerous_tool
 *   COPILOT_MCP_{SERVER_ID}_MAX_CONCURRENCY=3
 *   COPILOT_MCP_{SERVER_ID}_CALL_TIMEOUT_MS=30000
 */

import { z } from 'zod';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import type { MCPConfig, MCPServerConfig, MCPTransport } from './types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:mcp:config');

// ── Zod schemas for validation ────────────────────────────────────────────────

const mcpServerConfigSchema = z.object({
  id: z.string().min(1).regex(/^[a-z0-9][a-z0-9_-]*$/, 'Server ID must be lowercase alphanumeric with hyphens/underscores'),
  name: z.string().min(1),
  transport: z.enum(['stdio', 'sse', 'streamable-http']),
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  cwd: z.string().optional(),
  url: z.string().url().optional(),
  headers: z.record(z.string()).optional(),
  env: z.record(z.string()).optional(),
  enabled: z.boolean().optional().default(true),
  approvalRequired: z.array(z.string()).optional(),
  blockedTools: z.array(z.string()).optional(),
  maxConcurrency: z.number().int().min(1).max(20).optional(),
  connectTimeoutMs: z.number().int().min(1000).max(120000).optional(),
  idleTimeoutMs: z.number().int().min(10000).max(3600000).optional(),
  callTimeoutMs: z.number().int().min(5000).max(120000).optional(),
}).refine(
  (data) => {
    if (data.transport === 'stdio') return Boolean(data.command);
    if (data.transport === 'sse' || data.transport === 'streamable-http') return Boolean(data.url);
    return false;
  },
  { message: 'stdio transport requires "command"; sse and streamable-http transports require "url"' },
);

const mcpConfigSchema = z.object({
  enabled: z.boolean().default(true),
  servers: z.array(mcpServerConfigSchema),
});

export { mcpServerConfigSchema, mcpConfigSchema };

// ── Env parsing helpers ───────────────────────────────────────────────────────

const SIMPLE_ENV_SUFFIXES = [
  '_CONNECT_TIMEOUT_MS',
  '_MAX_CONCURRENCY',
  '_CALL_TIMEOUT_MS',
  '_IDLE_TIMEOUT_MS',
  '_TRANSPORT',
  '_APPROVAL',
  '_BLOCKED',
  '_COMMAND',
  '_ENABLED',
  '_ARGS',
  '_NAME',
  '_URL',
  '_CWD',
] as const;

type PartialEnvServer = {
  id: string;
  envPrefix: string;
  fields: Partial<MCPServerConfig>;
};

/**
 * Parse a command-line arguments string while preserving single- and double-quoted tokens.
 * Handles Windows/POSIX paths with spaces cleanly, e.g.:
 *   `-y @modelcontextprotocol/server-filesystem "C:\Program Files\docs"`
 */
export function parseArgsString(argsStr: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let tokenStarted = false;

  for (let i = 0; i < argsStr.length; i++) {
    const ch = argsStr[i];

    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      tokenStarted = true;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      tokenStarted = true;
      continue;
    }

    if (/\s/.test(ch)) {
      if (tokenStarted) {
        args.push(current);
        current = '';
        tokenStarted = false;
      }
      continue;
    }

    current += ch;
    tokenStarted = true;
  }

  if (tokenStarted) {
    args.push(current);
  }

  return args;
}

function parseCommaList(value: string | undefined): string[] | undefined {
  if (!value) return undefined;
  const items = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
}

function parsePositiveInt(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function normalizeMCPServerId(rawId: string): string {
  return rawId.toLowerCase().replace(/_/g, '-');
}

export interface RawMCPSources {
  /** Explicit COPILOT_MCP_ENABLED value if set in process.env, else undefined */
  envEnabled: boolean | undefined;
  jsonServers: MCPServerConfig[];
  envServers: Array<{ id: string; fields: Partial<MCPServerConfig> }>;
}

/**
 * Load raw MCP server sources (JSON file and env vars) without requiring COPILOT_MCP_ENABLED=true.
 * Used when merging DB-managed server configurations with env/JSON sources.
 */
export function loadMCPServerSources(): RawMCPSources {
  const rawEnabled = process.env.COPILOT_MCP_ENABLED;
  const envEnabled =
    rawEnabled === undefined || rawEnabled === '' ? undefined : rawEnabled === 'true';

  const jsonServers = loadFromJsonFile().map((s) => ({
    ...s,
    id: normalizeMCPServerId(s.id),
  }));

  const envServers = loadFromEnvVars().map((e) => ({
    id: e.id,
    fields: e.fields,
  }));

  return { envEnabled, jsonServers, envServers };
}

export function mergeServerConfigs(
  existing: Partial<MCPServerConfig> | undefined,
  envFields: Partial<MCPServerConfig>,
): Partial<MCPServerConfig> | null {
  if (!existing) {
    // Env-only server must define transport parameters (command or url)
    if (!envFields.command && !envFields.url) {
      log.warn(`MCP server "${envFields.id}" has no COMMAND or URL — skipping`);
      return null;
    }
    return {
      ...envFields,
      name: envFields.name || envFields.id,
      transport: envFields.transport || (envFields.url ? 'sse' : 'stdio'),
      enabled: envFields.enabled ?? true,
    };
  }

  const mergedTransport = envFields.transport || existing.transport || (envFields.url || existing.url ? 'sse' : 'stdio');

  return {
    ...existing,
    ...envFields,
    name: envFields.name || existing.name || envFields.id,
    transport: mergedTransport,
    ...(existing.env || envFields.env ? { env: { ...(existing.env || {}), ...(envFields.env || {}) } } : {}),
    ...(existing.headers || envFields.headers
      ? { headers: { ...(existing.headers || {}), ...(envFields.headers || {}) } }
      : {}),
  };
}

// ── Config loading ────────────────────────────────────────────────────────────

/**
 * Load the full MCP configuration from env vars and optional JSON file.
 */
export function loadMCPConfig(): MCPConfig {
  const globalEnabled = process.env.COPILOT_MCP_ENABLED === 'true';

  if (!globalEnabled) {
    return { enabled: false, servers: [] };
  }

  // 1. Load from JSON file (optional)
  const jsonServers = loadFromJsonFile();

  // 2. Load partial/full overrides from environment variables
  const envPartials = loadFromEnvVars();

  // 3. Merge (env overrides JSON by normalized server ID)
  const serverMap = new Map<string, Partial<MCPServerConfig>>();
  for (const server of jsonServers) {
    const normalizedId = normalizeMCPServerId(server.id);
    serverMap.set(normalizedId, { ...server, id: normalizedId });
  }

  for (const envEntry of envPartials) {
    const existing = serverMap.get(envEntry.id);
    const merged = mergeServerConfigs(existing, envEntry.fields);
    if (merged) {
      serverMap.set(envEntry.id, merged);
    }
  }

  const candidateServers = Array.from(serverMap.values());

  if (candidateServers.length === 0) {
    log.info('MCP enabled but no servers configured');
    return { enabled: true, servers: [] };
  }

  // 4. Validate each server independently for error isolation
  const validServers: MCPServerConfig[] = [];
  for (const candidate of candidateServers) {
    const parsed = mcpServerConfigSchema.safeParse(candidate);
    if (!parsed.success) {
      log.error('MCP server configuration validation failed — skipping server', {
        serverId: candidate.id || 'unknown',
        errors: parsed.error.flatten(),
      });
      continue;
    }
    validServers.push(parsed.data);
  }

  log.info('MCP configuration loaded', {
    serverCount: validServers.length,
    serverIds: validServers.map((s) => s.id),
  });

  return { enabled: true, servers: validServers };
}

// ── JSON file loading ─────────────────────────────────────────────────────────

function loadFromJsonFile(): MCPServerConfig[] {
  const configuredPath = process.env.COPILOT_MCP_CONFIG_PATH?.trim();
  const configPath = configuredPath || join(process.cwd(), 'mcp-servers.json');

  if (!existsSync(configPath)) return [];

  try {
    const raw = readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw);
    const servers: MCPServerConfig[] = Array.isArray(parsed?.servers) ? parsed.servers : [];

    log.debug('Loaded MCP config from JSON file', {
      configPath,
      serverCount: servers.length,
    });

    return servers;
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    log.error('Failed to parse MCP JSON config', { configPath, error: errorMessage });
    return [];
  }
}

// ── Environment variable loading ──────────────────────────────────────────────

/**
 * Extract the raw server ID prefix from the remainder of a COPILOT_MCP_* key.
 * Handles multi-word IDs containing underscores (e.g., BRAVE_SEARCH -> brave-search).
 */
function extractRawServerId(rest: string): string | null {
  for (const suffix of SIMPLE_ENV_SUFFIXES) {
    if (rest.endsWith(suffix) && rest.length > suffix.length) {
      return rest.slice(0, -suffix.length);
    }
  }

  const envMarkerIdx = rest.indexOf('_ENV_');
  if (envMarkerIdx > 0) {
    return rest.slice(0, envMarkerIdx);
  }

  const headerMarkerIdx = rest.indexOf('_HEADER_');
  if (headerMarkerIdx > 0) {
    return rest.slice(0, headerMarkerIdx);
  }

  return null;
}

/**
 * Scan environment variables with the COPILOT_MCP_{ID}_ prefix pattern
 * and build server configs from them.
 */
function loadFromEnvVars(): PartialEnvServer[] {
  const prefix = 'COPILOT_MCP_';
  const globalKeys = new Set(['COPILOT_MCP_ENABLED']);

  // Map normalized ID -> uppercase env prefix (collect all matching raw prefixes)
  const rawIdMap = new Map<string, string>();

  for (const key of Object.keys(process.env)) {
    if (!key.startsWith(prefix) || globalKeys.has(key)) continue;

    const rest = key.substring(prefix.length);
    const rawId = extractRawServerId(rest);
    if (!rawId) continue;

    const id = normalizeMCPServerId(rawId);
    if (!rawIdMap.has(id)) {
      rawIdMap.set(id, rawId);
    }
  }

  const results: PartialEnvServer[] = [];

  for (const [id, rawId] of rawIdMap.entries()) {
    const envPrefix = `${prefix}${rawId}_`;

    const command = process.env[`${envPrefix}COMMAND`];
    const argsStr = process.env[`${envPrefix}ARGS`];
    const cwd = process.env[`${envPrefix}CWD`];
    const url = process.env[`${envPrefix}URL`];
    const transportEnv = process.env[`${envPrefix}TRANSPORT`] as MCPTransport | undefined;
    const name = process.env[`${envPrefix}NAME`];
    const approvalStr = process.env[`${envPrefix}APPROVAL`];
    const blockedStr = process.env[`${envPrefix}BLOCKED`];
    const enabledStr = process.env[`${envPrefix}ENABLED`];
    const maxConcurrency = parsePositiveInt(process.env[`${envPrefix}MAX_CONCURRENCY`]);
    const callTimeoutMs = parsePositiveInt(process.env[`${envPrefix}CALL_TIMEOUT_MS`]);
    const connectTimeoutMs = parsePositiveInt(process.env[`${envPrefix}CONNECT_TIMEOUT_MS`]);
    const idleTimeoutMs = parsePositiveInt(process.env[`${envPrefix}IDLE_TIMEOUT_MS`]);

    const transport: MCPTransport | undefined = transportEnv || (url ? 'sse' : command ? 'stdio' : undefined);
    const args = argsStr ? parseArgsString(argsStr) : undefined;
    const approvalRequired = parseCommaList(approvalStr);
    const blockedTools = parseCommaList(blockedStr);
    const enabled = enabledStr === undefined ? undefined : enabledStr !== 'false';

    // Collect env vars for the server process (COPILOT_MCP_{ID}_ENV_{VAR}=value)
    const envVarPrefix = `${envPrefix}ENV_`;
    const serverEnv: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (key.startsWith(envVarPrefix) && value !== undefined) {
        const varName = key.substring(envVarPrefix.length);
        if (varName) serverEnv[varName] = value;
      }
    }

    // Collect HTTP headers for SSE / Streamable HTTP (COPILOT_MCP_{ID}_HEADER_{NAME}=value)
    const headerVarPrefix = `${envPrefix}HEADER_`;
    const serverHeaders: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (key.startsWith(headerVarPrefix) && value !== undefined) {
        const headerName = key.substring(headerVarPrefix.length).toLowerCase().replace(/_/g, '-');
        if (headerName) serverHeaders[headerName] = value;
      }
    }

    const fields: Partial<MCPServerConfig> = {
      id,
      ...(name ? { name } : {}),
      ...(transport ? { transport } : {}),
      ...(command ? { command } : {}),
      ...(args ? { args } : {}),
      ...(cwd ? { cwd } : {}),
      ...(url ? { url } : {}),
      ...(Object.keys(serverHeaders).length > 0 ? { headers: serverHeaders } : {}),
      ...(Object.keys(serverEnv).length > 0 ? { env: serverEnv } : {}),
      ...(enabled !== undefined ? { enabled } : {}),
      ...(approvalRequired ? { approvalRequired } : {}),
      ...(blockedTools ? { blockedTools } : {}),
      ...(maxConcurrency !== undefined ? { maxConcurrency } : {}),
      ...(callTimeoutMs !== undefined ? { callTimeoutMs } : {}),
      ...(connectTimeoutMs !== undefined ? { connectTimeoutMs } : {}),
      ...(idleTimeoutMs !== undefined ? { idleTimeoutMs } : {}),
    };

    results.push({ id, envPrefix, fields });
  }

  if (results.length > 0) {
    log.debug('Scanned MCP servers from environment', {
      serverIds: results.map((s) => s.id),
    });
  }

  return results;
}
