/**
 * BEMMS AI — MCP Integration Types
 *
 * Type definitions for the MCP (Model Context Protocol) integration layer.
 * MCP is used as an external integration boundary — connecting the BEMMS
 * agent to external tools (web search, scraping, file systems, etc.)
 * while keeping internal BEMMS operations as typed internal tools.
 *
 * Reference: agent-idea1.md Section 20 (MCP Architecture)
 */

// ── Transport ─────────────────────────────────────────────────────────────────

/** Transport type for connecting to an MCP server */
export type MCPTransport = 'stdio' | 'sse' | 'streamable-http';

// ── Server configuration ──────────────────────────────────────────────────────

/** Configuration for a single MCP server */
export interface MCPServerConfig {
  /** Unique server ID (e.g., 'firecrawl', 'brave-search') */
  id: string;

  /** Human-readable display name */
  name: string;

  /** Transport type */
  transport: MCPTransport;

  /** For stdio: command to spawn (e.g., 'npx', 'node') */
  command?: string;

  /** For stdio: command arguments (e.g., ['-y', '@modelcontextprotocol/server-brave-search']) */
  args?: string[];

  /** For stdio: optional working directory for the spawned process */
  cwd?: string;

  /** For SSE or Streamable HTTP: remote server URL */
  url?: string;

  /** For SSE or Streamable HTTP: optional HTTP headers (e.g., Authorization) */
  headers?: Record<string, string>;

  /** Environment variables to pass to the spawned process */
  env?: Record<string, string>;

  /** Whether this server is enabled (default: true) */
  enabled?: boolean;

  /** Tools from this server that require approval before execution */
  approvalRequired?: string[];

  /** Tools to block entirely (never expose to the agent) */
  blockedTools?: string[];

  /** Maximum concurrent tool calls to this server (default: 3) */
  maxConcurrency?: number;

  /** Connection timeout in ms (default: 10000) */
  connectTimeoutMs?: number;

  /** Idle disconnect timeout in ms (default: 300000 = 5 min) */
  idleTimeoutMs?: number;

  /** Per-call execution timeout in ms (default: 30000 = 30s) */
  callTimeoutMs?: number;
}

// ── Discovered tools ──────────────────────────────────────────────────────────

/** A tool discovered from an MCP server via listTools() */
export interface MCPDiscoveredTool {
  /** Server this tool belongs to */
  serverId: string;

  /** Server display name */
  serverName: string;

  /** Tool name as declared by the MCP server */
  name: string;

  /** Tool description from the MCP server */
  description: string;

  /** JSON Schema for the tool's input (from MCP protocol) */
  inputSchema: Record<string, unknown>;
}

// ── Connection state ──────────────────────────────────────────────────────────

/** Connection status for an MCP server */
export type MCPConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error'
  | 'cooldown';

/** Runtime state of an MCP server connection */
export interface MCPServerState {
  serverId: string;
  serverName: string;
  status: MCPConnectionStatus;
  discoveredTools: string[];
  lastConnectedAt?: Date;
  lastError?: string;
  /** When the server can be retried after an error */
  cooldownUntil?: Date;
}

// ── Full config ───────────────────────────────────────────────────────────────

/** Full MCP integration configuration */
export interface MCPConfig {
  /** Whether MCP integration is enabled globally */
  enabled: boolean;

  /** Configured MCP servers */
  servers: MCPServerConfig[];
}

// ── Tool call result (MCP protocol shape) ─────────────────────────────────────

/** Content block from an MCP tool call result */
export interface MCPContentBlock {
  type: 'text' | 'image' | 'resource';
  text?: string;
  data?: string;
  mimeType?: string;
}

/** Result of calling an MCP tool */
export interface MCPToolCallResult {
  content: MCPContentBlock[];
  isError: boolean;
}

// ── Defaults ──────────────────────────────────────────────────────────────────

export const MCP_DEFAULTS = {
  maxConcurrency: 3,
  connectTimeoutMs: 45_000,   // 45 seconds (allows npx package download/startup)
  idleTimeoutMs: 300_000,     // 5 minutes
  callTimeoutMs: 30_000,      // 30 seconds
  cooldownMs: 60_000,         // 1 minute after error
  reconnectDelayMs: 2_000,    // 2 seconds before retry
} as const;
