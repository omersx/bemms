/**
 * BEMMS AI — Runtime Config Hydration Tests
 *
 * Verifies DB settings override .env fallback safely for providers,
 * model routing slots, and MCP server merging (JSON < DB < env).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const mockDb = vi.hoisted(() => ({
  execute: vi.fn().mockResolvedValue(undefined),
  query: {
    aiSystemConfig: {
      findFirst: vi.fn(),
    },
  },
  select: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: mockDb,
}));

import { encryptSecret, encryptSecretRecord } from '../crypto';
import {
  getDefaultProvider,
  resetProvidersForTesting,
} from '../providers/registry';
import { getModelRouter, resetModelRouter } from '../routing/router';
import {
  getEffectiveMCPConfig,
  hydrateRuntimeAIConfig,
  invalidateRuntimeAIConfig,
  isCopilotModelConfigured,
} from '../settings/runtime-config';

describe('Runtime AI Config Hydration', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    resetProvidersForTesting();
    resetModelRouter();
    invalidateRuntimeAIConfig();

    for (const key of Object.keys(process.env)) {
      if (key.startsWith('COPILOT_')) {
        delete process.env[key];
      }
    }
    process.env.AI_ENCRYPTION_KEY = 'runtime-config-test-encryption-key';

    mockDb.select.mockReturnValue({
      from: vi.fn().mockReturnValue({
        orderBy: vi.fn().mockResolvedValue([]),
      }),
    });
  });

  afterEach(() => {
    resetProvidersForTesting();
    resetModelRouter();
    invalidateRuntimeAIConfig();
    process.env = { ...originalEnv };
  });

  it('hydrates default provider and routing slots from DB over .env', async () => {
    process.env.COPILOT_PROVIDER = 'openai';
    process.env.COPILOT_MODEL = 'gpt-4o-mini';

    mockDb.query.aiSystemConfig.findFirst.mockResolvedValue({
      configKey: 'default',
      defaultProvider: 'anthropic',
      defaultModel: 'claude-sonnet-4-20250514',
      defaultBaseUrl: null,
      defaultApiKeyEncrypted: encryptSecret('sk-ant-test-key-123456'),
      defaultApiKeyHint: '••••••••3456',
      routingSlots: {
        fast: {
          enabled: true,
          providerId: 'google',
          modelId: 'gemini-2.0-flash',
          apiKeyEncrypted: encryptSecret('AIzaSy-test-key-9999'),
        },
      },
      mcpEnabled: false,
      knowledgeBaseConfig: null,
    });

    await hydrateRuntimeAIConfig(true);

    const defProvider = getDefaultProvider();
    expect(defProvider?.id).toBe('anthropic');

    const router = getModelRouter();
    const fastSelection = router.selectModel({
      complexity: 'simple',
      requiresVision: false,
      requiresReasoning: false,
      privacyLevel: 'standard',
      hasImages: false,
    });
    expect(fastSelection?.providerId).toBe('google');
    expect(fastSelection?.modelId).toBe('gemini-2.0-flash');
    expect(fastSelection?.apiKey).toBe('AIzaSy-test-key-9999');

    const complexSelection = router.selectModel({
      complexity: 'complex',
      requiresVision: false,
      requiresReasoning: true,
      privacyLevel: 'standard',
      hasImages: false,
    });
    // Preferred slots for complex are ['reasoning', 'fast'], so since reasoning is unset it falls back to fast
    expect(complexSelection?.providerId).toBe('google');
    expect(complexSelection?.modelId).toBe('gemini-2.0-flash');

    // Now test default provider fallback when slots are disabled
    mockDb.query.aiSystemConfig.findFirst.mockResolvedValue({
      configKey: 'default',
      defaultProvider: 'anthropic',
      defaultModel: 'claude-sonnet-4-20250514',
      defaultBaseUrl: null,
      defaultApiKeyEncrypted: encryptSecret('sk-ant-test-key-123456'),
      routingSlots: {
        fast: { enabled: false, providerId: 'google', modelId: 'gemini-2.0-flash' },
      },
    });
    await hydrateRuntimeAIConfig(true);
    const fallbackSelection = getModelRouter().selectModel({
      complexity: 'complex',
      requiresVision: false,
      requiresReasoning: true,
      privacyLevel: 'standard',
      hasImages: false,
    });
    expect(fallbackSelection?.providerId).toBe('anthropic');
    expect(fallbackSelection?.modelId).toBe('claude-sonnet-4-20250514');
    expect(fallbackSelection?.slot).toBe('default');
  });

  it('merges DB MCP servers with .env overrides cleanly', async () => {
    const { encrypted: braveEnv } = encryptSecretRecord({
      BRAVE_API_KEY: 'BSA-from-db-secret',
    });

    mockDb.query.aiSystemConfig.findFirst.mockResolvedValue({
      configKey: 'default',
      mcpEnabled: true,
    });

    mockDb.select.mockReturnValue({
      from: vi.fn().mockReturnValue({
        orderBy: vi.fn().mockResolvedValue([
          {
            id: '111',
            serverId: 'brave-search',
            name: 'Brave Search (DB)',
            presetId: 'brave-search',
            transport: 'stdio',
            command: 'npx',
            args: ['-y', '@modelcontextprotocol/server-brave-search'],
            cwd: null,
            url: null,
            encryptedHeaders: null,
            headerHints: null,
            encryptedEnv: braveEnv,
            envHints: { BRAVE_API_KEY: '••••••••cret' },
            enabled: true,
            approvalRequired: [],
            blockedTools: ['dangerous_tool'],
            maxConcurrency: 3,
            connectTimeoutMs: 10000,
            idleTimeoutMs: 300000,
            callTimeoutMs: 30000,
          },
        ]),
      }),
    });

    // Env overrides name on brave-search
    process.env.COPILOT_MCP_BRAVE_SEARCH_NAME = 'Brave Search (Env Override)';

    const mcp = await getEffectiveMCPConfig();
    expect(mcp.enabled).toBe(true);
    expect(mcp.servers).toHaveLength(1);
    expect(mcp.servers[0].id).toBe('brave-search');
    expect(mcp.servers[0].name).toBe('Brave Search (Env Override)');
    expect(mcp.servers[0].env).toEqual({ BRAVE_API_KEY: 'BSA-from-db-secret' });
    expect(mcp.servers[0].blockedTools).toEqual(['dangerous_tool']);
  });

  it('reports whether a copilot model provider is configured across DB, slots, and env', async () => {
    mockDb.query.aiSystemConfig.findFirst.mockResolvedValue(null);
    expect(await isCopilotModelConfigured(true)).toBe(false);

    mockDb.query.aiSystemConfig.findFirst.mockResolvedValue({
      configKey: 'default',
      defaultProvider: 'openai',
      defaultModel: 'gpt-4o-mini',
      routingSlots: null,
    });
    expect(await isCopilotModelConfigured(true)).toBe(true);

    mockDb.query.aiSystemConfig.findFirst.mockResolvedValue({
      configKey: 'default',
      defaultProvider: null,
      defaultModel: null,
      routingSlots: {
        fast: { enabled: true, providerId: 'google', modelId: 'gemini-2.0-flash' },
      },
    });
    expect(await isCopilotModelConfigured(true)).toBe(true);
  });
});
