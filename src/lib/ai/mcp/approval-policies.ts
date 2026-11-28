/**
 * BEMMS AI — MCP Approval Policies
 *
 * Registers approval policies for MCP tools that require human confirmation
 * before execution. Uses the existing BEMMS approval system.
 *
 * Tools requiring approval are declared per-server in the MCP configuration
 * via the `approvalRequired` array. Each listed tool gets a 'confirmation'
 * level policy with a 15-minute expiration.
 */

import { registerApprovalPolicy } from '../approvals/policies';
import type { MCPDiscoveredTool, MCPServerConfig } from './types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:mcp:approval');

/**
 * Register approval policies for MCP tools that need human confirmation.
 *
 * @param serverConfig - The MCP server configuration (contains approvalRequired list)
 * @param tools - The discovered tools from this server
 */
export function registerMCPApprovalPolicies(
  serverConfig: MCPServerConfig,
  tools: MCPDiscoveredTool[],
): void {
  const approvalRequired = serverConfig.approvalRequired;
  if (!approvalRequired || approvalRequired.length === 0) return;

  const approvalSet = new Set(approvalRequired);

  for (const tool of tools) {
    if (!approvalSet.has(tool.name)) continue;

    const toolName = `mcp.${serverConfig.id}.${tool.name}`;
    const actionLabel = `MCP: ${tool.serverName} → ${tool.name}`;

    registerApprovalPolicy({
      toolName,
      actionLabel,
      requiresApproval: true,
      approvalLevel: 'confirmation',
      expiresAfterMinutes: 15,
    });

    log.debug('Registered MCP approval policy', { toolName, actionLabel });
  }

  log.info('MCP approval policies registered', {
    serverId: serverConfig.id,
    toolsRequiringApproval: approvalRequired.filter((t) =>
      tools.some((discovered) => discovered.name === t),
    ),
  });
}
