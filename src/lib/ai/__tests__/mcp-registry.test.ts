/**
 * BEMMS AI — MCP Server Registry Tests
 *
 * Tests the top-level MCP orchestration: initialization, tool filtering,
 * approval registration, and status queries.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Mock the MCP modules to avoid actual SDK usage
vi.mock('../mcp/config', () => ({
  loadMCPConfig: vi.fn(),
}));

vi.mock('../mcp/client-manager', () => ({
  registerMCPServer: vi.fn(),
  connectServer: vi.fn(),
  callMCPTool: vi.fn(),
  getMCPStatus: vi.fn().mockReturnValue([]),
  disconnectAll: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../tools/registry', () => ({
  registerTool: vi.fn(),
  unregisterToolsByPrefix: vi.fn(),
  getAllTools: vi.fn().mockReturnValue([]),
}));

vi.mock('../mcp/approval-policies', () => ({
  registerMCPApprovalPolicies: vi.fn(),
}));

import { loadMCPConfig } from '../mcp/config';
import { registerMCPServer, connectServer, getMCPStatus, disconnectAll } from '../mcp/client-manager';
import { registerTool, unregisterToolsByPrefix, getAllTools } from '../tools/registry';
import { registerMCPApprovalPolicies } from '../mcp/approval-policies';
import {
  initializeMCPServers,
  isMCPInitialized,
  isMCPEnabled,
  getMCPServerRegistry,
  getMCPToolsForPrompt,
  shutdownMCPServers,
  resetMCPRegistry,
} from '../mcp/server-registry';
import type { MCPConfig, MCPDiscoveredTool } from '../mcp/types';

describe('MCP Server Registry', () => {
  const mockLoadConfig = loadMCPConfig as unknown as ReturnType<typeof vi.fn>;
  const mockRegisterServer = registerMCPServer as unknown as ReturnType<typeof vi.fn>;
  const mockConnectServer = connectServer as unknown as ReturnType<typeof vi.fn>;
  const mockRegisterTool = registerTool as unknown as ReturnType<typeof vi.fn>;
  const mockRegisterApproval = registerMCPApprovalPolicies as unknown as ReturnType<typeof vi.fn>;
  const mockGetMCPStatus = getMCPStatus as unknown as ReturnType<typeof vi.fn>;
  const mockDisconnectAll = disconnectAll as unknown as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    resetMCPRegistry();
    vi.clearAllMocks();
  });

  afterEach(() => {
    resetMCPRegistry();
    vi.clearAllMocks();
  });

  describe('initializeMCPServers', () => {
    it('does nothing when MCP is disabled', async () => {
      mockLoadConfig.mockReturnValue({ enabled: false, servers: [] } satisfies MCPConfig);

      await initializeMCPServers();

      expect(isMCPInitialized()).toBe(true);
      expect(isMCPEnabled()).toBe(false);
      expect(mockRegisterServer).not.toHaveBeenCalled();
    });

    it('does nothing when no servers are configured', async () => {
      mockLoadConfig.mockReturnValue({ enabled: true, servers: [] } satisfies MCPConfig);

      await initializeMCPServers();

      expect(isMCPInitialized()).toBe(true);
      expect(isMCPEnabled()).toBe(true);
      expect(mockRegisterServer).not.toHaveBeenCalled();
    });

    it('registers, connects, and bridges tools for each server', async () => {
      const mockTools: MCPDiscoveredTool[] = [
        {
          serverId: 'brave',
          serverName: 'Brave Search',
          name: 'web_search',
          description: 'Search the web',
          inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
        },
        {
          serverId: 'brave',
          serverName: 'Brave Search',
          name: 'local_search',
          description: 'Search local businesses',
          inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
        },
      ];

      mockLoadConfig.mockReturnValue({
        enabled: true,
        servers: [{
          id: 'brave',
          name: 'Brave Search',
          transport: 'stdio' as const,
          command: 'npx',
          args: ['-y', 'brave-mcp'],
        }],
      } satisfies MCPConfig);

      mockConnectServer.mockResolvedValue(mockTools);

      await initializeMCPServers();

      expect(mockRegisterServer).toHaveBeenCalledTimes(1);
      expect(mockConnectServer).toHaveBeenCalledWith('brave');
      expect(mockRegisterTool).toHaveBeenCalledTimes(2);
      expect(mockRegisterApproval).toHaveBeenCalledTimes(1);
    });

    it('filters out blocked tools', async () => {
      const mockTools: MCPDiscoveredTool[] = [
        {
          serverId: 'fs',
          serverName: 'Filesystem',
          name: 'read_file',
          description: 'Read a file',
          inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
        },
        {
          serverId: 'fs',
          serverName: 'Filesystem',
          name: 'rm_rf',
          description: 'Delete recursively',
          inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
        },
      ];

      mockLoadConfig.mockReturnValue({
        enabled: true,
        servers: [{
          id: 'fs',
          name: 'Filesystem',
          transport: 'stdio' as const,
          command: 'npx',
          blockedTools: ['rm_rf'],
        }],
      } satisfies MCPConfig);

      mockConnectServer.mockResolvedValue(mockTools);

      await initializeMCPServers();

      // Only read_file should be registered (rm_rf blocked)
      expect(mockRegisterTool).toHaveBeenCalledTimes(1);
      const registeredTool = mockRegisterTool.mock.calls[0][0];
      expect(registeredTool.name).toBe('mcp.fs.read_file');
    });

    it('skips disabled servers', async () => {
      mockLoadConfig.mockReturnValue({
        enabled: true,
        servers: [{
          id: 'disabled-server',
          name: 'Disabled',
          transport: 'stdio' as const,
          command: 'npx',
          enabled: false,
        }],
      } satisfies MCPConfig);

      await initializeMCPServers();

      expect(mockRegisterServer).not.toHaveBeenCalled();
      expect(mockConnectServer).not.toHaveBeenCalled();
    });

    it('continues with other servers when one fails', async () => {
      const braveTools: MCPDiscoveredTool[] = [{
        serverId: 'brave',
        serverName: 'Brave',
        name: 'search',
        description: 'Search',
        inputSchema: {},
      }];

      mockLoadConfig.mockReturnValue({
        enabled: true,
        servers: [
          { id: 'broken', name: 'Broken', transport: 'stdio' as const, command: 'npx' },
          { id: 'brave', name: 'Brave', transport: 'stdio' as const, command: 'npx' },
        ],
      } satisfies MCPConfig);

      mockConnectServer
        .mockRejectedValueOnce(new Error('Connection failed'))
        .mockResolvedValueOnce(braveTools);

      // Suppress the registerMCPServer call that would fail
      mockRegisterServer.mockImplementation(() => {});

      await initializeMCPServers();

      // Should still register brave's tool despite broken failing
      expect(mockRegisterTool).toHaveBeenCalledTimes(1);
    });

    it('only initializes once (idempotent)', async () => {
      mockLoadConfig.mockReturnValue({ enabled: true, servers: [] } satisfies MCPConfig);

      await initializeMCPServers();
      await initializeMCPServers();
      await initializeMCPServers();

      expect(mockLoadConfig).toHaveBeenCalledTimes(1);
    });
  });

  describe('status queries', () => {
    it('isMCPInitialized returns false before init', () => {
      expect(isMCPInitialized()).toBe(false);
    });

    it('isMCPInitialized returns true after init', async () => {
      mockLoadConfig.mockReturnValue({ enabled: false, servers: [] });
      await initializeMCPServers();
      expect(isMCPInitialized()).toBe(true);
    });

    it('getMCPServerRegistry delegates to getMCPStatus', () => {
      const mockStatus = [{ serverId: 'test', status: 'connected' }];
      mockGetMCPStatus.mockReturnValue(mockStatus);

      const result = getMCPServerRegistry();
      expect(result).toEqual(mockStatus);
    });
  });

  describe('shutdown', () => {
    it('disconnects all servers and resets state', async () => {
      mockLoadConfig.mockReturnValue({ enabled: true, servers: [] });
      await initializeMCPServers();
      expect(isMCPInitialized()).toBe(true);

      await shutdownMCPServers();

      expect(mockDisconnectAll).toHaveBeenCalledTimes(1);
      expect(unregisterToolsByPrefix).toHaveBeenCalledWith('mcp.');
      expect(isMCPInitialized()).toBe(false);
      expect(isMCPEnabled()).toBe(false);
    });

    it('getMCPToolsForPrompt returns only mcp.* tools', () => {
      (getAllTools as unknown as ReturnType<typeof vi.fn>).mockReturnValue([
        { name: 'device.search', description: 'Internal', requiresApproval: false },
        { name: 'mcp.brave.search', description: '[Brave] Search', requiresApproval: false },
        { name: 'mcp.fs.write_file', description: '[FS] Write', requiresApproval: true },
      ]);

      const promptTools = getMCPToolsForPrompt();
      expect(promptTools).toEqual([
        { name: 'mcp.brave.search', description: '[Brave] Search', requiresApproval: false },
        { name: 'mcp.fs.write_file', description: '[FS] Write', requiresApproval: true },
      ]);
    });
  });
});
