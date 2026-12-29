/**
 * BEMMS AI Agent Harness — Public API
 *
 * This is the main entry point for the AI subsystem.
 * Import from '@/lib/ai' to access knowledge, tools, providers, and orchestration.
 *
 * Architecture:
 *
 *   BEMMS UI → Copilot Panel → Server Actions / API Routes
 *                                        ↓
 *                               Orchestrator (this layer)
 *                              ↙          ↓           ↘
 *                    Knowledge      Model Provider      Tools
 *                    Service        (abstracted)        (typed)
 *                        ↓                                ↓
 *                 BEMMS Domain Services (Drizzle → PostgreSQL)
 */

// Knowledge service
export { searchHistoricalMaintenanceCases } from './knowledge/service';
export type {
  HistoricalMaintenanceCase,
  KnowledgeSearchParams,
  KnowledgeSearchResult,
  KnowledgeSearchContext,
  KnowledgeSearchQuery,
} from './knowledge/types';

// Document knowledge service
export {
  searchDocuments,
  getDocument,
  getDocumentSection,
  getDocumentNode,
  getDocumentTreeOutline,
  listDocuments,
  getDocumentCount,
  ensureUnifiedIndex as ensureUnifiedDocumentIndex,
  buildIndex as buildDocumentIndex,
  invalidateIndex as invalidateDocumentIndex,
} from './knowledge/documents/service';
export type {
  IndexedDocument,
  DocumentMetadata,
  DocumentCategory,
  DocumentSection,
  DocumentTreeOutlineItem,
  DocumentSourceType,
  DocumentIndexMode,
  DocumentIngestionStatus,
  DocumentSearchParams,
  DocumentSearchResult,
  DocumentSearchMatch,
  DocumentListItem,
} from './knowledge/documents/types';

// Orchestrator
export { processCopilotRequest } from './orchestrator/orchestrator';
export { runModelWithTools } from './orchestrator/tool-loop';
export type { RunModelWithToolsParams, RunModelWithToolsResult } from './orchestrator/tool-loop';
export type {
  CopilotRequest,
  CopilotResponse,
  CopilotMessage,
  CopilotSource,
  CopilotPageContext,
} from './orchestrator/types';

// Tools
export type { ToolDefinition, ToolResult, ToolCategory } from './tools/types';
export { registerTool, unregisterTool, unregisterToolsByPrefix, getTool, getAllTools, getReadTools } from './tools/registry';

// Providers
export type {
  ModelProvider,
  ModelGenerateParams,
  ModelResponse,
  ModelMessage,
  ModelToolCall,
  ProviderFactoryOptions,
} from './providers/types';
export { registerProvider, getProvider, getDefaultProvider, resolveProviderForRoute, listProviders } from './providers/registry';

// Audit
export { createAgentAuditEvent } from './audit';
export type { AgentAuditEntry } from './audit';

// Model Routing
export type {
  ModelSlot,
  ModelSlotConfig,
  ModelRoutingRequest,
  RequestComplexity,
  PrivacyLevel,
  ResolvedModel,
  ModelRouter,
  ModelRouterConfig,
  ImageMimeType,
  ImageContent,
  TextContent,
  MessageContentPart,
  MultimodalMessage,
} from './routing/types';
export { MODEL_SLOTS } from './routing/types';
export {
  classifyRequest,
  classifyComplexity,
  detectVisionNeed,
  detectReasoningNeed,
  classifyPrivacy,
  detectImageReferences,
} from './routing/classifier';
export {
  getPreferredSlots,
  loadSlotConfigFromEnv,
  loadRouterConfigFromEnv,
  createModelRouter,
  getModelRouter,
  resetModelRouter,
} from './routing/router';
export {
  resolveProviderForMessage,
  type RoutedProviderResolution,
  type ResolveProviderInput,
} from './routing/resolve';

// Skills
export type { SkillDefinition, SkillMatch, SkillWorkflowStep } from './skills/types';
export { registerSkill, getSkill, getAllSkills, matchSkills, getBestSkill } from './skills/registry';

// Approvals
export type { ApprovalPolicy, ApprovalRecord, ApprovalRequest, ApprovalResult, ApprovalReviewInput, ApprovalStatus } from './approvals/types';
export { registerApprovalPolicy, getApprovalPolicy, requiresApproval } from './approvals/policies';
export { createApproval, reviewApproval, executeApproval, getApproval, getPendingApprovals, expireStaleApprovals } from './approvals/service';

// Agents
export type { AgentDefinition, AgentExecutionContext, AgentResult, AgentToolResult, AgentMatch, DelegationDecision } from './agents/types';
export { registerAgent, getAgent, getAllAgents, getDelegatableAgents, matchAgents, getBestAgent, decideDelegation } from './agents/registry';
export { executeAgent } from './agents/executor';

// Memory
export type { MemoryEntry, CreateMemoryInput, UpdateMemoryInput, MemorySearchParams, MemorySearchResult, MemoryType, MemoryCategory, RetentionPolicy } from './memory/types';
export { DEFAULT_RETENTION_POLICIES } from './memory/types';
export { createMemory, getMemory, searchMemories, getSessionMemories, getLongTermMemories, updateMemory, deleteMemory, deleteSessionMemories, expireStaleMemories, getRetentionPolicy } from './memory/service';

// Scheduler & Background Agents
export type {
  BackgroundAgentType,
  ScheduleRunStatus,
  ScheduleTriggerSource,
  ScheduleConfiguration,
  AgentScheduleRecord,
  UpsertScheduleInput,
  BackgroundAgentContext,
  FindingSeverity,
  BackgroundAgentFinding,
  BackgroundAgentRunResult,
  BackgroundAgentDefinition,
} from './scheduler/types';
export {
  parseCronExpression,
  isValidCronExpression,
  computeNextRunAt,
  isScheduleDue,
  registerBackgroundAgent,
  getBackgroundAgent,
  getAllBackgroundAgents,
  isOrganizationBackgroundAgentsAllowed,
  resolveBackgroundServiceActor,
  listSchedules,
  getSchedule,
  upsertSchedule,
  toggleSchedule,
  deleteSchedule,
  ensureDefaultSchedules,
  runScheduleById,
  runDueSchedules,
  triggerFailureMonitorOnRecordFinalized,
} from './scheduler';

// Register built-in tools (side-effect imports)
import './tools/knowledge/search-cases';
import './tools/device/search';
import './tools/device/history';
import './tools/device/fleet-summary';
import './tools/maintenance/search';
import './tools/maintenance/overdue';
import './tools/maintenance/records';
import './tools/engineer/list';
import './tools/engineer/activity';
import './tools/ticket/search';
import './tools/ticket/stats';
import './tools/department/list';
import './tools/location/list';
import './tools/document/search';
import './tools/document/get';
import './tools/document/list';

// Register write tools (side-effect imports — these create proposals, not direct writes)
import './tools/maintenance/propose-create';
import './tools/maintenance/propose-assign';
import './tools/ticket/propose-create';
import './tools/skill/propose-create';

// Register built-in skills (side-effect imports)
import './skills/preventive-maintenance/workflow';
import './skills/failure-analysis/workflow';
import './skills/equipment-analysis/workflow';
import './skills/biomedical-reporting/workflow';
import './skills/app-help/workflow';

// Register built-in agents (side-effect imports)
import './agents/lead';
import './agents/equipment';
import './agents/maintenance';
import './agents/document';

// Register built-in background monitoring agents (side-effect imports)
import './scheduler/agents/daily-pm-monitor';
import './scheduler/agents/failure-monitor';
import './scheduler/agents/asset-risk';

// MCP (Model Context Protocol) Integration
export type {
  MCPTransport,
  MCPServerConfig,
  MCPDiscoveredTool,
  MCPConnectionStatus,
  MCPServerState,
  MCPConfig,
  MCPContentBlock,
  MCPToolCallResult,
} from './mcp';
export { MCP_DEFAULTS } from './mcp';
export {
  initializeMCPServers,
  isMCPInitialized,
  isMCPEnabled,
  getMCPServerRegistry,
  getMCPConfig,
  getMCPToolsForPrompt,
  shutdownMCPServers,
  loadMCPConfig,
  parseArgsString,
  callMCPTool,
  getMCPStatus,
  getMCPToolJsonSchema,
} from './mcp';
