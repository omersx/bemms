/**
 * BEMMS AI — MCP Client Manager
 *
 * Manages the lifecycle of MCP client connections:
 *   - Lazy connection on first use (deduplicated concurrent connects)
 *   - Idle timeout with auto-disconnect
 *   - Error isolation between servers
 *   - Reconnection with cooldown
 *   - Concurrency limiting per server
 *   - Supports stdio, SSE, and Streamable HTTP transports
 *
 * Uses the official @modelcontextprotocol/sdk TypeScript client.
 */

import { existsSync, readdirSync, readFileSync } from 'fs';
import path from 'path';
import type {
  MCPServerConfig,
  MCPConnectionStatus,
  MCPServerState,
  MCPDiscoveredTool,
  MCPToolCallResult,
  MCPContentBlock,
} from './types';
import { MCP_DEFAULTS } from './types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:mcp:client');

// ── Lazy SDK imports ──────────────────────────────────────────────────────────
// Use type-only imports + lazy dynamic imports to avoid loading the MCP SDK
// at module evaluation time (same pattern as LLM provider SDKs).

type MCPClient = import('@modelcontextprotocol/sdk/client/index.js').Client;
type MCPTransportInstance = import('@modelcontextprotocol/sdk/shared/transport.js').Transport;

const MAX_LIST_TOOLS_PAGES = 20;

// ── Connection entry ──────────────────────────────────────────────────────────

interface MCPConnection {
  config: MCPServerConfig;
  client: MCPClient | null;
  transport: MCPTransportInstance | null;
  status: MCPConnectionStatus;
  discoveredTools: MCPDiscoveredTool[];
  lastActivity: number;
  lastError?: string;
  cooldownUntil?: number;
  idleTimer?: ReturnType<typeof setTimeout>;
  reconnectTimer?: ReturnType<typeof setTimeout>;
  connectingPromise?: Promise<MCPDiscoveredTool[]>;
  activeCalls: number;
}

// ── Client Manager ────────────────────────────────────────────────────────────

const connections = new Map<string, MCPConnection>();

/**
 * Register an MCP server configuration (does NOT connect yet).
 */
export function registerMCPServer(config: MCPServerConfig): void {
  if (connections.has(config.id)) {
    log.warn(`MCP server "${config.id}" already registered — overwriting`);
    const existing = connections.get(config.id)!;
    clearTimers(existing);
    if (existing.client || existing.transport) {
      void closeQuietly(existing.client, existing.transport);
    }
  }

  connections.set(config.id, {
    config,
    client: null,
    transport: null,
    status: 'disconnected',
    discoveredTools: [],
    lastActivity: 0,
    activeCalls: 0,
  });

  log.debug('MCP server registered', { serverId: config.id, name: config.name, transport: config.transport });
}

/**
 * Connect to an MCP server and discover its tools.
 * Deduplicates concurrent calls for the same serverId.
 * Returns the list of discovered tools, or empty array on failure.
 */
export async function connectServer(serverId: string): Promise<MCPDiscoveredTool[]> {
  const conn = connections.get(serverId);
  if (!conn) {
    log.error(`MCP server "${serverId}" not registered`);
    return [];
  }

  // Check cooldown
  if (conn.cooldownUntil && Date.now() < conn.cooldownUntil) {
    log.debug('MCP server in cooldown', { serverId, cooldownUntil: new Date(conn.cooldownUntil).toISOString() });
    return [];
  }

  // Already connected
  if (conn.status === 'connected' && conn.client) {
    return conn.discoveredTools;
  }

  // Deduplicate concurrent connection attempts
  if (conn.connectingPromise) {
    return conn.connectingPromise;
  }

  conn.connectingPromise = performConnect(serverId, conn).finally(() => {
    conn.connectingPromise = undefined;
  });

  return conn.connectingPromise;
}

async function performConnect(serverId: string, conn: MCPConnection): Promise<MCPDiscoveredTool[]> {
  conn.status = 'connecting';
  let transport: MCPTransportInstance | null = null;
  let client: MCPClient | null = null;
  let stderrTail = '';

  try {
    const created = await createTransport(conn.config, (chunk) => {
      stderrTail = `${stderrTail}${chunk}`.slice(-600);
    });
    transport = created;
    if (!transport) {
      throw new Error(`Failed to create ${conn.config.transport} transport for "${serverId}"`);
    }

    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    client = new Client(
      { name: 'bemms-copilot', version: '1.0.0' },
      { capabilities: {} },
    );

    const connectTimeout = conn.config.connectTimeoutMs ?? MCP_DEFAULTS.connectTimeoutMs;
    await withTimeout(
      client.connect(transport),
      connectTimeout,
      `Connection timeout (${connectTimeout}ms)`,
    );

    // Discover all tools (supports cursor pagination)
    const tools = await discoverAllTools(client, conn.config);

    // Handle unexpected transport/protocol close cleanly (preserve SDK Protocol handlers)
    const currentClient = client;
    client.onclose = () => {
      if (conn.client === currentClient) {
        log.info('MCP server connection closed', { serverId });
        clearTimers(conn);
        conn.client = null;
        conn.transport = null;
        if (conn.status === 'connected') {
          conn.status = 'disconnected';
        }
      }
    };

    // Update connection state
    conn.client = client;
    conn.transport = transport;
    conn.status = 'connected';
    conn.discoveredTools = tools;
    conn.lastActivity = Date.now();
    conn.lastError = undefined;
    conn.cooldownUntil = undefined;

    resetIdleTimer(conn);

    log.info('MCP server connected', {
      serverId,
      name: conn.config.name,
      toolCount: tools.length,
      toolNames: tools.map((t) => t.name),
    });

    return tools;
  } catch (err: unknown) {
    // Prevent zombie processes or dangling connections on timeout/error
    await closeQuietly(client, transport);

    const baseMessage = err instanceof Error ? err.message : 'Unknown error';
    const cleanedStderr = stderrTail.trim();
    const errorMessage = cleanedStderr
      ? `${baseMessage} — ${cleanedStderr.split(/\r?\n/).slice(-2).join(' ').slice(0, 240)}`
      : baseMessage;
    conn.client = null;
    conn.transport = null;
    conn.status = 'error';
    conn.lastError = errorMessage;
    conn.cooldownUntil = Date.now() + MCP_DEFAULTS.cooldownMs;

    log.error('MCP server connection failed', { serverId, error: errorMessage });

    if (conn.reconnectTimer) {
      clearTimeout(conn.reconnectTimer);
    }
    conn.reconnectTimer = setTimeout(() => {
      conn.reconnectTimer = undefined;
      if (conn.status === 'error') {
        conn.status = 'cooldown';
      }
    }, MCP_DEFAULTS.reconnectDelayMs);
    conn.reconnectTimer.unref?.();

    return [];
  }
}

async function discoverAllTools(client: MCPClient, config: MCPServerConfig): Promise<MCPDiscoveredTool[]> {
  const discovered: MCPDiscoveredTool[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < MAX_LIST_TOOLS_PAGES; page++) {
    const result = await client.listTools(cursor ? { cursor } : undefined);
    const batch = (result.tools || []).map((t): MCPDiscoveredTool => ({
      serverId: config.id,
      serverName: config.name,
      name: t.name,
      description: t.description || `Tool from ${config.name}`,
      inputSchema: (t.inputSchema as Record<string, unknown>) || {},
    }));
    discovered.push(...batch);

    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }

  return discovered;
}

/**
 * Disconnect from an MCP server.
 */
export async function disconnectServer(serverId: string): Promise<void> {
  const conn = connections.get(serverId);
  if (!conn) return;

  clearTimers(conn);

  const client = conn.client;
  const transport = conn.transport;
  conn.client = null;
  conn.transport = null;
  conn.status = 'disconnected';
  conn.discoveredTools = [];

  await closeQuietly(client, transport);

  log.debug('MCP server disconnected', { serverId });
}

/**
 * Disconnect all MCP servers.
 */
export async function disconnectAll(): Promise<void> {
  const promises: Promise<void>[] = [];
  for (const serverId of connections.keys()) {
    promises.push(disconnectServer(serverId));
  }
  await Promise.allSettled(promises);
}

/**
 * Call a tool on an MCP server.
 * Lazily connects if not already connected.
 */
export async function callMCPTool(
  serverId: string,
  toolName: string,
  args: Record<string, unknown>,
): Promise<MCPToolCallResult> {
  const conn = connections.get(serverId);
  if (!conn) {
    return { content: [{ type: 'text', text: `MCP server "${serverId}" not registered` }], isError: true };
  }

  // Check concurrency limit
  const maxConcurrency = conn.config.maxConcurrency ?? MCP_DEFAULTS.maxConcurrency;
  if (conn.activeCalls >= maxConcurrency) {
    return {
      content: [{ type: 'text', text: `MCP server "${serverId}" at max concurrency (${maxConcurrency})` }],
      isError: true,
    };
  }

  // Lazy connect
  if (conn.status !== 'connected' || !conn.client) {
    await connectServer(serverId);
    if (conn.status !== 'connected' || !conn.client) {
      return {
        content: [{ type: 'text', text: `Failed to connect to MCP server "${serverId}": ${conn.lastError || 'unknown error'}` }],
        isError: true,
      };
    }
  }

  conn.activeCalls++;
  conn.lastActivity = Date.now();
  resetIdleTimer(conn);

  try {
    const callTimeout = conn.config.callTimeoutMs ?? MCP_DEFAULTS.callTimeoutMs;

    const result = await withTimeout(
      conn.client.callTool({ name: toolName, arguments: args }),
      callTimeout,
      `Tool call timeout (${callTimeout}ms)`,
    );

    const content: MCPContentBlock[] = Array.isArray(result.content)
      ? result.content.map((block: any): MCPContentBlock => ({
          type: block.type || 'text',
          text: block.text,
          data: block.data,
          mimeType: block.mimeType,
        }))
      : [{ type: 'text', text: String(result.content ?? '') }];

    return {
      content,
      isError: Boolean(result.isError),
    };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    log.error('MCP tool call failed', { serverId, toolName, error: errorMessage });

    // If the error suggests a broken connection, close and mark for cooldown/reconnect
    if (
      errorMessage.includes('closed') ||
      errorMessage.includes('disconnect') ||
      errorMessage.includes('Not connected') ||
      errorMessage.includes('EPIPE') ||
      errorMessage.includes('ECONNRESET') ||
      errorMessage.includes('EOF')
    ) {
      const brokenClient = conn.client;
      const brokenTransport = conn.transport;
      conn.status = 'error';
      conn.client = null;
      conn.transport = null;
      conn.lastError = errorMessage;
      conn.cooldownUntil = Date.now() + MCP_DEFAULTS.cooldownMs;
      void closeQuietly(brokenClient, brokenTransport);
    }

    return {
      content: [{ type: 'text', text: `MCP tool error: ${errorMessage}` }],
      isError: true,
    };
  } finally {
    conn.activeCalls--;
  }
}

/**
 * Get the state of all registered MCP servers.
 */
export function getMCPStatus(): MCPServerState[] {
  return Array.from(connections.values()).map((conn): MCPServerState => ({
    serverId: conn.config.id,
    serverName: conn.config.name,
    status: conn.status,
    discoveredTools: conn.discoveredTools.map((t) => t.name),
    lastConnectedAt: conn.lastActivity ? new Date(conn.lastActivity) : undefined,
    lastError: conn.lastError,
    cooldownUntil: conn.cooldownUntil ? new Date(conn.cooldownUntil) : undefined,
  }));
}

/**
 * Check if a server is connected and healthy.
 */
export function isServerConnected(serverId: string): boolean {
  const conn = connections.get(serverId);
  return conn?.status === 'connected' && conn.client !== null;
}

/**
 * Get discovered tools for a server.
 */
export function getServerTools(serverId: string): MCPDiscoveredTool[] {
  return connections.get(serverId)?.discoveredTools || [];
}

/**
 * Probe an MCP server config in an isolated one-shot connection to test connectivity
 * and discover available tools without mutating active connection registry entries.
 */
export async function probeMCPServerConnection(config: MCPServerConfig): Promise<{
  success: boolean;
  tools: MCPDiscoveredTool[];
  latencyMs: number;
  error?: string;
}> {
  const start = Date.now();
  let transport: MCPTransportInstance | null = null;
  let client: MCPClient | null = null;
  let stderrTail = '';

  try {
    transport = await createTransport(config, (chunk) => {
      stderrTail = `${stderrTail}${chunk}`.slice(-600);
    });
    if (!transport) {
      return {
        success: false,
        tools: [],
        latencyMs: Date.now() - start,
        error: `Invalid ${config.transport} transport configuration for "${config.id}"`,
      };
    }

    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    client = new Client(
      { name: 'bemms-copilot-probe', version: '1.0.0' },
      { capabilities: {} },
    );

    const connectTimeout = config.connectTimeoutMs ?? MCP_DEFAULTS.connectTimeoutMs;
    await withTimeout(
      client.connect(transport),
      connectTimeout,
      `Connection timeout (${connectTimeout}ms)`,
    );

    const tools = await withTimeout(
      discoverAllTools(client, config),
      connectTimeout,
      `Tool discovery timeout (${connectTimeout}ms)`,
    );

    return {
      success: true,
      tools,
      latencyMs: Date.now() - start,
    };
  } catch (err: unknown) {
    const baseMessage = err instanceof Error ? err.message : 'Unknown connection error';
    const cleanedStderr = stderrTail.trim();
    const errorMessage = cleanedStderr
      ? `${baseMessage} — ${cleanedStderr.split(/\r?\n/).slice(-2).join(' ').slice(0, 240)}`
      : baseMessage;
    log.warn('MCP probe failed', { serverId: config.id, error: errorMessage });
    return {
      success: false,
      tools: [],
      latencyMs: Date.now() - start,
      error: errorMessage,
    };
  } finally {
    await closeQuietly(client, transport);
  }
}

/**
 * Reset all MCP state (for testing).
 * @internal
 */
export function resetMCPClientManager(): void {
  for (const conn of connections.values()) {
    clearTimers(conn);
    if (conn.client || conn.transport) {
      void closeQuietly(conn.client, conn.transport);
    }
  }
  connections.clear();
}

// ── Internal helpers ──────────────────────────────────────────────────────────

/**
 * Resolve `npx -y <package>` directly to `node <cached-bin.js>` when already installed
 * in local `node_modules` or the npm `_npx` cache. Eliminates Windows `npx.cmd` / npm
 * registry stalls (reducing Firecrawl startup from >45s timeout to ~2s).
 */
export function resolveFastStdioCommand(
  command: string,
  args: string[] = [],
): { command: string; args: string[]; resolvedFromCache: boolean } {
  const baseCmd = path.basename(command).toLowerCase();
  if (baseCmd !== 'npx' && baseCmd !== 'npx.cmd') {
    return { command, args, resolvedFromCache: false };
  }

  let pkgIdx = 0;
  while (pkgIdx < args.length && (args[pkgIdx] === '-y' || args[pkgIdx] === '--yes' || args[pkgIdx] === '--prefer-offline')) {
    pkgIdx++;
  }

  const rawPkg = args[pkgIdx];
  if (!rawPkg || rawPkg.startsWith('-')) {
    return { command, args, resolvedFromCache: false };
  }

  const restArgs = args.slice(pkgIdx + 1);
  // Strip optional @version suffix while preserving scoped names (@scope/pkg)
  const pkgName = rawPkg.startsWith('@')
    ? rawPkg.replace(/^(@[^/]+\/[^@]+)@.*$/, '$1')
    : rawPkg.replace(/^([^@]+)@.*$/, '$1');

  const shortName = pkgName.includes('/') ? pkgName.split('/').pop()! : pkgName;

  const candidateRoots: string[] = [path.join(process.cwd(), 'node_modules')];
  const npxCacheDirs = new Set<string>();
  if (process.env.npm_config_cache) npxCacheDirs.add(path.join(process.env.npm_config_cache, '_npx'));
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    npxCacheDirs.add(path.join(process.env.LOCALAPPDATA, 'npm-cache', '_npx'));
  }
  if (process.env.USERPROFILE) {
    npxCacheDirs.add(path.join(process.env.USERPROFILE, 'AppData', 'Local', 'npm-cache', '_npx'));
  }
  if (process.env.HOME) {
    npxCacheDirs.add(path.join(process.env.HOME, '.npm', '_npx'));
  }

  for (const cacheDir of npxCacheDirs) {
    if (!existsSync(cacheDir)) continue;
    try {
      for (const entry of readdirSync(cacheDir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          candidateRoots.push(path.join(cacheDir, entry.name, 'node_modules'));
        }
      }
    } catch {
      // Ignore unreadable cache dirs
    }
  }

  for (const root of candidateRoots) {
    const pkgDir = path.resolve(root, ...pkgName.split('/'));
    const pkgJsonPath = path.join(pkgDir, 'package.json');
    if (!existsSync(pkgJsonPath)) continue;

    try {
      const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as {
        bin?: string | Record<string, string>;
      };
      const binRel =
        typeof pkg.bin === 'string'
          ? pkg.bin
          : pkg.bin && typeof pkg.bin === 'object'
            ? pkg.bin[shortName] || Object.values(pkg.bin)[0]
            : undefined;

      if (!binRel || typeof binRel !== 'string') continue;

      const resolvedBin = path.resolve(pkgDir, binRel);
      if (resolvedBin.startsWith(pkgDir + path.sep) && existsSync(resolvedBin)) {
        return {
          command: process.execPath,
          args: [resolvedBin, ...restArgs],
          resolvedFromCache: true,
        };
      }
    } catch {
      // Ignore malformed package.json and continue searching
    }
  }

  return {
    command,
    args: args.includes('--prefer-offline') ? args : ['--prefer-offline', ...args],
    resolvedFromCache: false,
  };
}

/**
 * Create the appropriate transport for the server configuration.
 */
async function createTransport(
  config: MCPServerConfig,
  onStderr?: (chunk: string) => void,
): Promise<MCPTransportInstance | null> {
  if (config.transport === 'stdio' && config.command) {
    const { StdioClientTransport, getDefaultEnvironment } = await import('@modelcontextprotocol/sdk/client/stdio.js');
    const resolved = resolveFastStdioCommand(config.command, config.args || []);
    if (resolved.resolvedFromCache) {
      log.debug('Resolved npx MCP server directly from cache', {
        serverId: config.id,
        bin: resolved.args[0],
      });
    }

    const transport = new StdioClientTransport({
      command: resolved.command,
      args: resolved.args,
      cwd: config.cwd,
      stderr: 'pipe',
      env: {
        // Inherit only safe OS baseline variables (no BEMMS secrets)
        ...getDefaultEnvironment(),
        // Add explicitly declared server env vars
        ...(config.env || {}),
      },
    });

    if (onStderr && transport.stderr) {
      transport.stderr.on('data', (chunk: Buffer | string) => {
        onStderr(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      });
    }

    return transport;
  }

  if (config.transport === 'sse' && config.url) {
    const { SSEClientTransport } = await import('@modelcontextprotocol/sdk/client/sse.js');
    return new SSEClientTransport(
      new URL(config.url),
      config.headers ? { requestInit: { headers: config.headers } } : undefined,
    );
  }

  if (config.transport === 'streamable-http' && config.url) {
    const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
    return new StreamableHTTPClientTransport(
      new URL(config.url),
      config.headers ? { requestInit: { headers: config.headers } } : undefined,
    );
  }

  return null;
}

async function closeQuietly(client: MCPClient | null, transport: MCPTransportInstance | null): Promise<void> {
  if (client) {
    try {
      await withTimeout(client.close(), 3000, 'MCP close timeout');
      return;
    } catch {
      // Fall through to transport close
    }
  }
  if (transport) {
    try {
      await withTimeout(transport.close(), 3000, 'MCP transport close timeout');
    } catch {
      // Ignore close errors
    }
  }
}

function clearTimers(conn: MCPConnection): void {
  if (conn.idleTimer) {
    clearTimeout(conn.idleTimer);
    conn.idleTimer = undefined;
  }
  if (conn.reconnectTimer) {
    clearTimeout(conn.reconnectTimer);
    conn.reconnectTimer = undefined;
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Reset the idle timer for a connection. After idleTimeoutMs of inactivity,
 * the connection is automatically closed to free resources.
 */
function resetIdleTimer(conn: MCPConnection): void {
  if (conn.idleTimer) {
    clearTimeout(conn.idleTimer);
  }

  const timeout = conn.config.idleTimeoutMs ?? MCP_DEFAULTS.idleTimeoutMs;

  conn.idleTimer = setTimeout(() => {
    conn.idleTimer = undefined;
    if (conn.status === 'connected' && conn.activeCalls === 0) {
      log.debug('MCP server idle timeout — disconnecting', { serverId: conn.config.id });
      void disconnectServer(conn.config.id);
    }
  }, timeout);
  conn.idleTimer.unref?.();
}
