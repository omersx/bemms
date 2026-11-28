/**
 * BEMMS AI — MCP Integration
 *
 * Public API for the MCP (Model Context Protocol) integration layer.
 *
 * MCP enables the BEMMS AI agent to consume external tool servers
 * (Firecrawl, Brave Search, Bright Data, Filesystem, custom) as
 * additional tool sources, transparently bridging them into the
 * existing tool registry, approval flow, LLM tool calling, and audit logging.
 */

// Types
export type {
  MCPTransport,
  MCPServerConfig,
  MCPDiscoveredTool,
  MCPConnectionStatus,
  MCPServerState,
  MCPConfig,
  MCPContentBlock,
  MCPToolCallResult,
} from './types';
export { MCP_DEFAULTS } from './types';

// Configuration
export {
  loadMCPConfig,
  loadMCPServerSources,
  mergeServerConfigs,
  normalizeMCPServerId,
  parseArgsString,
} from './config';
export { mcpServerConfigSchema, mcpConfigSchema } from './config';

// Client Manager
export {
  registerMCPServer,
  connectServer,
  disconnectServer,
  disconnectAll,
  callMCPTool,
  getMCPStatus,
  isServerConnected,
  getServerTools,
  probeMCPServerConnection,
  resetMCPClientManager,
} from './client-manager';

// Tool Bridge
export {
  bridgeMCPTool,
  jsonSchemaToZod,
  extractTextContent,
  getMCPToolJsonSchema,
  clearMCPToolJsonSchemas,
} from './tool-bridge';

// Model Tool Helpers
export {
  toLLMToolName,
  prepareMCPToolsForModel,
  buildMCPSystemPromptSection,
  type PreparedMCPTools,
} from './model-tools';

// Approval Policies
export { registerMCPApprovalPolicies } from './approval-policies';

// Server Registry (top-level orchestration)
export {
  initializeMCPServers,
  isMCPInitialized,
  isMCPEnabled,
  getMCPServerRegistry,
  getMCPConfig,
  getMCPToolsForPrompt,
  shutdownMCPServers,
  resetMCPRegistry,
} from './server-registry';
