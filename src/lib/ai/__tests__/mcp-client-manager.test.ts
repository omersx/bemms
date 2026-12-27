/**
 * BEMMS AI — MCP Client Manager Tests
 *
 * Tests connection lifecycle, concurrent deduplication, paginated tool discovery,
 * transport creation & env isolation, concurrency limiting, error cooldown,
 * idle timeout auto-disconnect, and unexpected close handling.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const mockConnect = vi.fn();
const mockClose = vi.fn();
const mockListTools = vi.fn();
const mockCallTool = vi.fn();
const mockTransportStart = vi.fn();
const mockTransportClose = vi.fn();
let capturedClientInstances: any[] = [];
let capturedStdioOptions: any[] = [];
let capturedSseArgs: any[] = [];
let capturedStreamableArgs: any[] = [];

vi.mock('@modelcontextprotocol/sdk/client/index.js', () => {
  return {
    Client: vi.fn().mockImplementation(function MockClient(this: any) {
      this.connect = mockConnect;
      this.close = mockClose;
      this.listTools = mockListTools;
      this.callTool = mockCallTool;
      this.onclose = undefined;
      capturedClientInstances.push(this);
    }),
  };
});

vi.mock('@modelcontextprotocol/sdk/client/stdio.js', () => {
  return {
    getDefaultEnvironment: () => ({ PATH: '/usr/bin', SYSTEMROOT: 'C:\\Windows' }),
    StdioClientTransport: vi.fn().mockImplementation(function MockStdio(this: any, opts: any) {
      capturedStdioOptions.push(opts);
      this.start = mockTransportStart;
      this.close = mockTransportClose;
    }),
  };
});

vi.mock('@modelcontextprotocol/sdk/client/sse.js', () => {
  return {
    SSEClientTransport: vi.fn().mockImplementation(function MockSSE(this: any, url: any, opts: any) {
      capturedSseArgs.push({ url: url.toString(), opts });
      this.start = mockTransportStart;
      this.close = mockTransportClose;
    }),
  };
});

vi.mock('@modelcontextprotocol/sdk/client/streamableHttp.js', () => {
  return {
    StreamableHTTPClientTransport: vi.fn().mockImplementation(function MockStreamable(this: any, url: any, opts: any) {
      capturedStreamableArgs.push({ url: url.toString(), opts });
      this.start = mockTransportStart;
      this.close = mockTransportClose;
    }),
  };
});

import {
  registerMCPServer,
  connectServer,
  disconnectServer,
  callMCPTool,
  resolveFastStdioCommand,
  getMCPStatus,
  isServerConnected,
  getServerTools,
  resetMCPClientManager,
} from '../mcp/client-manager';

describe('MCP Client Manager', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    resetMCPClientManager();
    vi.clearAllMocks();
    capturedClientInstances = [];
    capturedStdioOptions = [];
    capturedSseArgs = [];
    capturedStreamableArgs = [];
    mockConnect.mockResolvedValue(undefined);
    mockClose.mockResolvedValue(undefined);
    mockTransportClose.mockResolvedValue(undefined);
    mockListTools.mockResolvedValue({
      tools: [
        { name: 'search', description: 'Search web', inputSchema: { type: 'object' } },
      ],
    });
    mockCallTool.mockResolvedValue({
      content: [{ type: 'text', text: 'OK' }],
      isError: false,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
    resetMCPClientManager();
  });

  it('connects lazily, isolates BEMMS env secrets, and deduplicates concurrent connects', async () => {
    process.env.DATABASE_URL = 'postgresql://super-secret-password@localhost:5432/bemms';

    registerMCPServer({
      id: 'brave',
      name: 'Brave Search',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-brave-search'],
      env: { BRAVE_API_KEY: 'bsa-123' },
    });

    expect(isServerConnected('brave')).toBe(false);

    const [t1, t2] = await Promise.all([connectServer('brave'), connectServer('brave')]);
    expect(mockConnect).toHaveBeenCalledTimes(1);
    expect(t1).toHaveLength(1);
    expect(t2).toHaveLength(1);
    expect(isServerConnected('brave')).toBe(true);
    expect(getServerTools('brave')[0].name).toBe('search');

    // Verify stdio env only gets default OS baseline + explicit server env (NO DATABASE_URL)
    expect(capturedStdioOptions).toHaveLength(1);
    expect(capturedStdioOptions[0].env).toEqual({
      PATH: '/usr/bin',
      SYSTEMROOT: 'C:\\Windows',
      BRAVE_API_KEY: 'bsa-123',
    });
    expect(capturedStdioOptions[0].env.DATABASE_URL).toBeUndefined();
  });

  it('supports cursor-paginated tool discovery across pages', async () => {
    mockListTools
      .mockResolvedValueOnce({
        tools: [{ name: 'tool_page_1', description: 'Page 1', inputSchema: {} }],
        nextCursor: 'cursor-2',
      })
      .mockResolvedValueOnce({
        tools: [{ name: 'tool_page_2', description: 'Page 2', inputSchema: {} }],
      });

    registerMCPServer({
      id: 'paged',
      name: 'Paged Server',
      transport: 'stdio',
      command: 'node',
    });

    const tools = await connectServer('paged');
    expect(mockListTools).toHaveBeenCalledTimes(2);
    expect(tools.map((t) => t.name)).toEqual(['tool_page_1', 'tool_page_2']);
  });

  it('supports SSE and Streamable HTTP transports with custom headers', async () => {
    registerMCPServer({
      id: 'bd-sse',
      name: 'Bright Data SSE',
      transport: 'sse',
      url: 'https://mcp.brightdata.com/sse',
      headers: { authorization: 'Bearer tok-sse' },
    });

    registerMCPServer({
      id: 'bd-http',
      name: 'Bright Data HTTP',
      transport: 'streamable-http',
      url: 'https://mcp.brightdata.com/mcp',
      headers: { authorization: 'Bearer tok-http' },
    });

    await connectServer('bd-sse');
    await connectServer('bd-http');

    expect(capturedSseArgs[0]).toEqual({
      url: 'https://mcp.brightdata.com/sse',
      opts: { requestInit: { headers: { authorization: 'Bearer tok-sse' } } },
    });
    expect(capturedStreamableArgs[0]).toEqual({
      url: 'https://mcp.brightdata.com/mcp',
      opts: { requestInit: { headers: { authorization: 'Bearer tok-http' } } },
    });
  });

  it('enforces cooldown after connection failure', async () => {
    mockConnect.mockRejectedValueOnce(new Error('Spawn ENOENT'));

    registerMCPServer({
      id: 'broken',
      name: 'Broken Server',
      transport: 'stdio',
      command: 'nonexistent-bin',
    });

    const first = await connectServer('broken');
    expect(first).toEqual([]);
    expect(isServerConnected('broken')).toBe(false);

    const status = getMCPStatus().find((s) => s.serverId === 'broken');
    expect(status?.status).toBe('error');
    expect(status?.lastError).toContain('Spawn ENOENT');
    expect(status?.cooldownUntil).toBeInstanceOf(Date);

    // Subsequent call during cooldown should NOT retry SDK connect yet
    await connectServer('broken');
    expect(mockConnect).toHaveBeenCalledTimes(1);
  });

  it('enforces per-server maxConcurrency limit on callMCPTool', async () => {
    let releaseFirstCall!: () => void;
    mockCallTool.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirstCall = () =>
            resolve({ content: [{ type: 'text', text: 'first done' }], isError: false });
        }),
    );

    registerMCPServer({
      id: 'limited',
      name: 'Limited Server',
      transport: 'stdio',
      command: 'npx',
      maxConcurrency: 1,
    });

    await connectServer('limited');

    const firstPromise = callMCPTool('limited', 'search', { q: '1' });
    // Let first call enter activeCalls++ after connect check
    await Promise.resolve();

    const blockedResult = await callMCPTool('limited', 'search', { q: '2' });
    expect(blockedResult.isError).toBe(true);
    expect(blockedResult.content[0].text).toContain('max concurrency');

    releaseFirstCall();
    const firstResult = await firstPromise;
    expect(firstResult.isError).toBe(false);
    expect(firstResult.content[0].text).toBe('first done');
  });

  it('disconnects automatically after idle timeout and reconnects lazily on next call', async () => {
    vi.useFakeTimers();

    registerMCPServer({
      id: 'idle-test',
      name: 'Idle Test',
      transport: 'stdio',
      command: 'npx',
      idleTimeoutMs: 15_000,
    });

    await connectServer('idle-test');
    expect(isServerConnected('idle-test')).toBe(true);

    // Advance past idleTimeoutMs
    await vi.advanceTimersByTimeAsync(15_100);
    expect(isServerConnected('idle-test')).toBe(false);
    expect(mockClose).toHaveBeenCalledTimes(1);

    // Calling tool again reconnects lazily
    const res = await callMCPTool('idle-test', 'search', { q: 'reconnect' });
    expect(res.isError).toBe(false);
    expect(mockConnect).toHaveBeenCalledTimes(2);
    expect(isServerConnected('idle-test')).toBe(true);
  });

  it('resets state cleanly when client.onclose fires unexpectedly', async () => {
    registerMCPServer({
      id: 'drop',
      name: 'Drop Server',
      transport: 'stdio',
      command: 'npx',
    });

    await connectServer('drop');
    expect(isServerConnected('drop')).toBe(true);

    const client = capturedClientInstances[0];
    expect(typeof client.onclose).toBe('function');
    client.onclose();

    expect(isServerConnected('drop')).toBe(false);
    const status = getMCPStatus().find((s) => s.serverId === 'drop');
    expect(status?.status).toBe('disconnected');
  });

  it('marks server error & closes broken transport on EPIPE error during tool call', async () => {
    mockCallTool.mockRejectedValueOnce(new Error('write EPIPE'));

    registerMCPServer({
      id: 'epipe',
      name: 'EPIPE Server',
      transport: 'stdio',
      command: 'npx',
    });

    await connectServer('epipe');
    const result = await callMCPTool('epipe', 'search', {});

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('EPIPE');
    expect(isServerConnected('epipe')).toBe(false);
    expect(getMCPStatus().find((s) => s.serverId === 'epipe')?.status).toBe('error');

    await disconnectServer('epipe');
  });

  it('resolveFastStdioCommand adds --prefer-offline for uncached npx packages and leaves other commands unchanged', () => {
    const nonNpx = resolveFastStdioCommand('node', ['server.js']);
    expect(nonNpx.command).toBe('node');
    expect(nonNpx.args).toEqual(['server.js']);
    expect(nonNpx.resolvedFromCache).toBe(false);

    const uncached = resolveFastStdioCommand('npx', ['-y', 'definitely-not-installed-bemms-mcp-pkg-xyz']);
    expect(uncached.command).toBe('npx');
    expect(uncached.args[0]).toBe('--prefer-offline');
    expect(uncached.resolvedFromCache).toBe(false);
  });
});
