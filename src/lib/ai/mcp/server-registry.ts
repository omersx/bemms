/**
 * BEMMS AI — MCP Server Registry
 *
 * Top-level orchestrator for MCP integration. Coordinates:
 *   1. Loading config (env vars + JSON)
 *   2. Registering MCP servers in the client manager
 *   3. Connecting and discovering tools (concurrently with error isolation)
 *   4. Filtering blocked tools
 *   5. Bridging discovered tools → BEMMS ToolDefinition
 *   6. Registering tools in the BEMMS tool registry
 *   7. Setting up approval policies for tools that need them
 *
 * Called lazily on the first copilot request when COPILOT_MCP_ENABLED=true.
 */

import { loadMCPConfig } from './config';
import {
  registerMCPServer,
  connectServer,
  callMCPTool,
  getMCPStatus,
  disconnectAll,
} from './client-manager';
import { bridgeMCPTool, clearMCPToolJsonSchemas } from './tool-bridge';
import { registerMCPApprovalPolicies } from './approval-policies';
import { getAllTools, registerTool, unregisterToolsByPrefix } from '../tools/registry';
import type { MCPServerState, MCPConfig, MCPServerConfig } from './types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:mcp:registry');

// ── Initialization state ──────────────────────────────────────────────────────

let initialized = false;
let initPromise: Promise<void> | null = null;
let activeConfig: MCPConfig | null = null;

/**
 * Initialize all configured MCP servers.
 * Safe to call multiple times — only runs once.
 *
 * Returns immediately if already initialized or if MCP is disabled.
 */
export async function initializeMCPServers(overrideConfig?: MCPConfig): Promise<void> {
  if (initialized) return;
  if (initPromise) return initPromise;

  initPromise = doInitialize(overrideConfig);
  try {
    await initPromise;
  } finally {
    initPromise = null;
  }
}

async function doInitialize(overrideConfig?: MCPConfig): Promise<void> {
  try {
    // 1. Load configuration (allow DB-merged override config or sync env/JSON loader)
    const config = overrideConfig ?? loadMCPConfig();
    activeConfig = config;

    if (!config.enabled) {
      log.debug('MCP integration disabled');
      initialized = true;
      return;
    }

    if (config.servers.length === 0) {
      log.info('MCP enabled but no servers configured');
      initialized = true;
      return;
    }

    const enabledServers = config.servers.filter((s) => s.enabled !== false);
    for (const s of config.servers) {
      if (s.enabled === false) {
        log.debug('Skipping disabled MCP server', { serverId: s.id });
      }
    }

    log.info('Initializing MCP servers', {
      serverCount: enabledServers.length,
      serverIds: enabledServers.map((s) => s.id),
    });

    // 2. Connect and register servers concurrently with full per-server error isolation
    const counts = await Promise.allSettled(
      enabledServers.map((serverConfig) => initializeSingleServer(serverConfig)),
    );

    const totalToolsRegistered = counts.reduce((acc, res) => {
      return res.status === 'fulfilled' ? acc + res.value : acc;
    }, 0);

    log.info('MCP initialization complete', {
      totalToolsRegistered,
      serversAttempted: enabledServers.length,
    });

    initialized = true;
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    log.error('MCP initialization failed', { error: errorMessage });
    initialized = true; // Don't retry on every request if config itself threw
  }
}

async function initializeSingleServer(serverConfig: MCPServerConfig): Promise<number> {
  try {
    registerMCPServer(serverConfig);

    const discoveredTools = await connectServer(serverConfig.id);
    if (discoveredTools.length === 0) {
      log.warn('MCP server returned no tools', { serverId: serverConfig.id });
      return 0;
    }

    // Filter out blocked tools
    const blockedSet = new Set(serverConfig.blockedTools || []);
    const allowedTools = discoveredTools.filter((tool) => {
      if (blockedSet.has(tool.name)) {
        log.debug('Blocking MCP tool', { serverId: serverConfig.id, toolName: tool.name });
        return false;
      }
      return true;
    });

    if (allowedTools.length === 0) {
      log.info('All tools blocked for MCP server', { serverId: serverConfig.id });
      return 0;
    }

    for (const discovered of allowedTools) {
      const tool = bridgeMCPTool(discovered, serverConfig, callMCPTool);
      registerTool(tool);
    }

    registerMCPApprovalPolicies(serverConfig, allowedTools);

    log.info('MCP server tools registered', {
      serverId: serverConfig.id,
      totalDiscovered: discoveredTools.length,
      blocked: discoveredTools.length - allowedTools.length,
      registered: allowedTools.length,
    });

    return allowedTools.length;
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    log.error('Failed to initialize MCP server', {
      serverId: serverConfig.id,
      error: errorMessage,
    });
    return 0;
  }
}

// ── Status queries ────────────────────────────────────────────────────────────

/**
 * Check if MCP servers have been initialized.
 */
export function isMCPInitialized(): boolean {
  return initialized;
}

/**
 * Check if MCP integration is enabled in the configuration.
 */
export function isMCPEnabled(): boolean {
  return activeConfig?.enabled ?? false;
}

/**
 * Get the state of all registered MCP servers.
 */
export function getMCPServerRegistry(): MCPServerState[] {
  return getMCPStatus();
}

/**
 * Get the loaded MCP config (for diagnostics).
 */
export function getMCPConfig(): MCPConfig | null {
  return activeConfig;
}

/**
 * Summarize currently registered MCP tools for system prompt injection.
 */
export function getMCPToolsForPrompt(): Array<{ name: string; description: string; requiresApproval: boolean }> {
  return getAllTools()
    .filter((tool) => tool.name.startsWith('mcp.'))
    .map((tool) => ({
      name: tool.name,
      description: tool.description,
      requiresApproval: tool.requiresApproval,
    }));
}

// ── Cleanup ───────────────────────────────────────────────────────────────────

/**
 * Disconnect all MCP servers, unregister bridged MCP tools, and reset state.
 */
export async function shutdownMCPServers(): Promise<void> {
  await disconnectAll();
  unregisterToolsByPrefix('mcp.');
  clearMCPToolJsonSchemas();
  initialized = false;
  initPromise = null;
  activeConfig = null;
  log.info('MCP servers shut down');
}

/**
 * Reset MCP registry state (for testing).
 * @internal
 */
export function resetMCPRegistry(): void {
  initialized = false;
  initPromise = null;
  activeConfig = null;
}
