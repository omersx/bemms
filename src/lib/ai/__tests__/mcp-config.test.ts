/**
 * BEMMS AI — MCP Config Tests
 *
 * Tests the MCP configuration loader: env var parsing, JSON loading,
 * merge behavior, and validation.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { parseArgsString } from '../mcp/config';

// We test the functions by dynamically importing after modifying env
let loadMCPConfig: typeof import('../mcp/config').loadMCPConfig;

describe('parseArgsString', () => {
  it('splits simple space-separated args', () => {
    expect(parseArgsString('-y @modelcontextprotocol/server-brave-search')).toEqual([
      '-y',
      '@modelcontextprotocol/server-brave-search',
    ]);
  });

  it('preserves double-quoted tokens with spaces', () => {
    expect(parseArgsString('-y server "C:\\Program Files\\docs"')).toEqual([
      '-y',
      'server',
      'C:\\Program Files\\docs',
    ]);
  });

  it('preserves single-quoted tokens', () => {
    expect(parseArgsString("--path '/usr/local/my dir'")).toEqual([
      '--path',
      '/usr/local/my dir',
    ]);
  });

  it('handles empty string', () => {
    expect(parseArgsString('')).toEqual([]);
  });

  it('handles whitespace-only string', () => {
    expect(parseArgsString('   ')).toEqual([]);
  });

  it('handles extra whitespace between args', () => {
    expect(parseArgsString('  -y   server   ')).toEqual(['-y', 'server']);
  });

  it('handles empty quoted string', () => {
    expect(parseArgsString('--arg ""')).toEqual(['--arg', '']);
  });
});

describe('MCP Config Loader', () => {
  const originalEnv = { ...process.env };

  beforeEach(async () => {
    // Clear all COPILOT_MCP_ env vars
    for (const key of Object.keys(process.env)) {
      if (key.startsWith('COPILOT_MCP_')) {
        delete process.env[key];
      }
    }
    // Fresh import to avoid caching
    const mod = await import('../mcp/config');
    loadMCPConfig = mod.loadMCPConfig;
  });

  afterEach(() => {
    // Restore original env
    for (const key of Object.keys(process.env)) {
      if (key.startsWith('COPILOT_MCP_')) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, originalEnv);
    vi.restoreAllMocks();
  });

  describe('disabled state', () => {
    it('returns disabled when COPILOT_MCP_ENABLED is not set', () => {
      const config = loadMCPConfig();
      expect(config.enabled).toBe(false);
      expect(config.servers).toEqual([]);
    });

    it('returns disabled when COPILOT_MCP_ENABLED is "false"', () => {
      process.env.COPILOT_MCP_ENABLED = 'false';
      const config = loadMCPConfig();
      expect(config.enabled).toBe(false);
      expect(config.servers).toEqual([]);
    });

    it('returns disabled when COPILOT_MCP_ENABLED is empty', () => {
      process.env.COPILOT_MCP_ENABLED = '';
      const config = loadMCPConfig();
      expect(config.enabled).toBe(false);
    });
  });

  describe('env var parsing', () => {
    it('parses a stdio server from env vars', () => {
      process.env.COPILOT_MCP_ENABLED = 'true';
      process.env.COPILOT_MCP_BRAVE_COMMAND = 'npx';
      process.env.COPILOT_MCP_BRAVE_ARGS = '-y @modelcontextprotocol/server-brave-search';
      process.env.COPILOT_MCP_BRAVE_NAME = 'Brave Search';

      const config = loadMCPConfig();
      expect(config.enabled).toBe(true);
      expect(config.servers).toHaveLength(1);

      const server = config.servers[0];
      expect(server.id).toBe('brave');
      expect(server.name).toBe('Brave Search');
      expect(server.transport).toBe('stdio');
      expect(server.command).toBe('npx');
      expect(server.args).toEqual(['-y', '@modelcontextprotocol/server-brave-search']);
    });

    it('parses an SSE server from env vars', () => {
      process.env.COPILOT_MCP_ENABLED = 'true';
      process.env.COPILOT_MCP_BRIGHTDATA_URL = 'https://mcp.brightdata.com/sse';
      process.env.COPILOT_MCP_BRIGHTDATA_NAME = 'Bright Data';

      const config = loadMCPConfig();
      expect(config.servers).toHaveLength(1);

      const server = config.servers[0];
      expect(server.id).toBe('brightdata');
      expect(server.transport).toBe('sse');
      expect(server.url).toBe('https://mcp.brightdata.com/sse');
    });

    it('extracts server-specific env vars', () => {
      process.env.COPILOT_MCP_ENABLED = 'true';
      process.env.COPILOT_MCP_FIRECRAWL_COMMAND = 'npx';
      process.env.COPILOT_MCP_FIRECRAWL_ARGS = '-y firecrawl-mcp';
      process.env.COPILOT_MCP_FIRECRAWL_ENV_FIRECRAWL_API_KEY = 'fc-test123';
      process.env.COPILOT_MCP_FIRECRAWL_ENV_NODE_ENV = 'production';

      const config = loadMCPConfig();
      const server = config.servers[0];
      expect(server.env).toEqual({
        FIRECRAWL_API_KEY: 'fc-test123',
        NODE_ENV: 'production',
      });
    });

    it('parses approval and blocked tool lists', () => {
      process.env.COPILOT_MCP_ENABLED = 'true';
      process.env.COPILOT_MCP_FS_COMMAND = 'npx';
      process.env.COPILOT_MCP_FS_ARGS = '-y @modelcontextprotocol/server-filesystem';
      process.env.COPILOT_MCP_FS_APPROVAL = 'write_file, delete_file';
      process.env.COPILOT_MCP_FS_BLOCKED = 'rm_rf';

      const config = loadMCPConfig();
      const server = config.servers[0];
      expect(server.approvalRequired).toEqual(['write_file', 'delete_file']);
      expect(server.blockedTools).toEqual(['rm_rf']);
    });

    it('handles multiple servers from env vars', () => {
      process.env.COPILOT_MCP_ENABLED = 'true';
      process.env.COPILOT_MCP_BRAVE_COMMAND = 'npx';
      process.env.COPILOT_MCP_BRAVE_ARGS = '-y brave-mcp';
      process.env.COPILOT_MCP_FIRECRAWL_COMMAND = 'npx';
      process.env.COPILOT_MCP_FIRECRAWL_ARGS = '-y firecrawl-mcp';

      const config = loadMCPConfig();
      expect(config.servers).toHaveLength(2);
      const ids = config.servers.map((s) => s.id).sort();
      expect(ids).toEqual(['brave', 'firecrawl']);
    });

    it('skips servers without COMMAND or URL', () => {
      process.env.COPILOT_MCP_ENABLED = 'true';
      process.env.COPILOT_MCP_BROKEN_NAME = 'No command or URL';

      const config = loadMCPConfig();
      expect(config.servers).toHaveLength(0);
    });

    it('defaults server name to ID when NAME is not set', () => {
      process.env.COPILOT_MCP_ENABLED = 'true';
      process.env.COPILOT_MCP_MYSERVER_COMMAND = 'node';
      process.env.COPILOT_MCP_MYSERVER_ARGS = 'server.js';

      const config = loadMCPConfig();
      expect(config.servers[0].name).toBe('myserver');
    });

    it('returns empty servers when enabled with no server env vars', () => {
      process.env.COPILOT_MCP_ENABLED = 'true';

      const config = loadMCPConfig();
      expect(config.enabled).toBe(true);
      expect(config.servers).toEqual([]);
    });

    it('collects HTTP headers from HEADER_ env vars', () => {
      process.env.COPILOT_MCP_ENABLED = 'true';
      process.env.COPILOT_MCP_BRIGHTDATA_URL = 'https://mcp.brightdata.com/sse';
      process.env.COPILOT_MCP_BRIGHTDATA_HEADER_AUTHORIZATION = 'Bearer test-token';
      process.env.COPILOT_MCP_BRIGHTDATA_HEADER_X_CUSTOM = 'custom-value';

      const config = loadMCPConfig();
      const server = config.servers[0];
      expect(server.headers).toEqual({
        authorization: 'Bearer test-token',
        'x-custom': 'custom-value',
      });
    });

    it('parses streamable-http transport', () => {
      process.env.COPILOT_MCP_ENABLED = 'true';
      process.env.COPILOT_MCP_MYAPI_URL = 'https://api.example.com/mcp';
      process.env.COPILOT_MCP_MYAPI_TRANSPORT = 'streamable-http';

      const config = loadMCPConfig();
      const server = config.servers[0];
      expect(server.transport).toBe('streamable-http');
    });

    it('parses CWD and timeout env vars', () => {
      process.env.COPILOT_MCP_ENABLED = 'true';
      process.env.COPILOT_MCP_LOCAL_COMMAND = 'node';
      process.env.COPILOT_MCP_LOCAL_ARGS = 'server.js';
      process.env.COPILOT_MCP_LOCAL_CWD = '/opt/mcp';
      process.env.COPILOT_MCP_LOCAL_CALL_TIMEOUT_MS = '60000';

      const config = loadMCPConfig();
      const server = config.servers[0];
      expect(server.cwd).toBe('/opt/mcp');
      expect(server.callTimeoutMs).toBe(60000);
    });
  });

  describe('JSON file config + env override merge', () => {
    let tempDir: string;

    beforeEach(() => {
      tempDir = mkdtempSync(join(tmpdir(), 'bemms-mcp-test-'));
    });

    afterEach(() => {
      rmSync(tempDir, { recursive: true, force: true });
    });

    it('loads valid servers from JSON config file and skips invalid ones cleanly', () => {
      const configPath = join(tempDir, 'mcp-servers.json');
      writeFileSync(
        configPath,
        JSON.stringify({
          servers: [
            {
              id: 'filesystem',
              name: 'Hospital Manuals FS',
              transport: 'stdio',
              command: 'npx',
              args: ['-y', '@modelcontextprotocol/server-filesystem', '/docs'],
              approvalRequired: ['write_file'],
            },
            {
              id: 'broken-sse',
              name: 'Broken SSE',
              transport: 'sse',
              url: 'not-a-valid-url',
            },
          ],
        }),
        'utf-8',
      );

      process.env.COPILOT_MCP_ENABLED = 'true';
      process.env.COPILOT_MCP_CONFIG_PATH = configPath;

      const config = loadMCPConfig();
      expect(config.enabled).toBe(true);
      expect(config.servers).toHaveLength(1);
      expect(config.servers[0].id).toBe('filesystem');
      expect(config.servers[0].approvalRequired).toEqual(['write_file']);
    });

    it('merges env overrides on top of JSON config and merges env/headers maps', () => {
      const configPath = join(tempDir, 'mcp-servers.json');
      writeFileSync(
        configPath,
        JSON.stringify({
          servers: [
            {
              id: 'bright-data',
              name: 'Bright Data JSON',
              transport: 'sse',
              url: 'https://mcp.brightdata.com/sse',
              headers: { 'x-json-header': 'from-json' },
              env: { BASE_VAR: 'json-val' },
            },
          ],
        }),
        'utf-8',
      );

      process.env.COPILOT_MCP_ENABLED = 'true';
      process.env.COPILOT_MCP_CONFIG_PATH = configPath;
      process.env.COPILOT_MCP_BRIGHT_DATA_NAME = 'Bright Data Override';
      process.env.COPILOT_MCP_BRIGHT_DATA_TRANSPORT = 'streamable-http';
      process.env.COPILOT_MCP_BRIGHT_DATA_HEADER_AUTHORIZATION = 'Bearer env-token';
      process.env.COPILOT_MCP_BRIGHT_DATA_ENV_EXTRA_VAR = 'env-val';

      const config = loadMCPConfig();
      expect(config.servers).toHaveLength(1);
      const server = config.servers[0];
      expect(server.name).toBe('Bright Data Override');
      expect(server.transport).toBe('streamable-http');
      expect(server.headers).toEqual({
        'x-json-header': 'from-json',
        authorization: 'Bearer env-token',
      });
      expect(server.env).toEqual({
        BASE_VAR: 'json-val',
        EXTRA_VAR: 'env-val',
      });
    });
  });
});
