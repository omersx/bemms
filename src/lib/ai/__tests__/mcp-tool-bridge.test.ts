/**
 * BEMMS AI — MCP Tool Bridge Tests
 *
 * Tests the JSON Schema → Zod conversion, the tool bridging adapter,
 * and the content extraction helper.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  jsonSchemaToZod,
  bridgeMCPTool,
  extractTextContent,
  getMCPToolJsonSchema,
  clearMCPToolJsonSchemas,
} from '../mcp/tool-bridge';
import { toLLMToolName, prepareMCPToolsForModel, buildMCPSystemPromptSection } from '../mcp/model-tools';
import { registerTool, unregisterToolsByPrefix } from '../tools/registry';
import * as auditModule from '../audit';
import type { MCPDiscoveredTool, MCPServerConfig, MCPContentBlock } from '../mcp/types';

describe('jsonSchemaToZod', () => {
  describe('primitive types', () => {
    it('converts string type', () => {
      const schema = jsonSchemaToZod({ type: 'string' });
      expect(schema.safeParse('hello').success).toBe(true);
      expect(schema.safeParse(123).success).toBe(false);
    });

    it('converts number type', () => {
      const schema = jsonSchemaToZod({ type: 'number' });
      expect(schema.safeParse(42.5).success).toBe(true);
      expect(schema.safeParse('hello').success).toBe(false);
    });

    it('converts integer type', () => {
      const schema = jsonSchemaToZod({ type: 'integer' });
      expect(schema.safeParse(42).success).toBe(true);
      expect(schema.safeParse(42.5).success).toBe(false);
    });

    it('converts boolean type', () => {
      const schema = jsonSchemaToZod({ type: 'boolean' });
      expect(schema.safeParse(true).success).toBe(true);
      expect(schema.safeParse('true').success).toBe(false);
    });
  });

  describe('string constraints', () => {
    it('applies minLength', () => {
      const schema = jsonSchemaToZod({ type: 'string', minLength: 3 });
      expect(schema.safeParse('ab').success).toBe(false);
      expect(schema.safeParse('abc').success).toBe(true);
    });

    it('applies maxLength', () => {
      const schema = jsonSchemaToZod({ type: 'string', maxLength: 5 });
      expect(schema.safeParse('abcdef').success).toBe(false);
      expect(schema.safeParse('abcde').success).toBe(true);
    });

    it('applies pattern', () => {
      const schema = jsonSchemaToZod({ type: 'string', pattern: '^[a-z]+$' });
      expect(schema.safeParse('hello').success).toBe(true);
      expect(schema.safeParse('Hello').success).toBe(false);
    });
  });

  describe('number constraints', () => {
    it('applies minimum', () => {
      const schema = jsonSchemaToZod({ type: 'number', minimum: 0 });
      expect(schema.safeParse(-1).success).toBe(false);
      expect(schema.safeParse(0).success).toBe(true);
    });

    it('applies maximum', () => {
      const schema = jsonSchemaToZod({ type: 'number', maximum: 100 });
      expect(schema.safeParse(101).success).toBe(false);
      expect(schema.safeParse(100).success).toBe(true);
    });
  });

  describe('enum type', () => {
    it('converts string enums', () => {
      const schema = jsonSchemaToZod({ enum: ['red', 'green', 'blue'] });
      expect(schema.safeParse('red').success).toBe(true);
      expect(schema.safeParse('yellow').success).toBe(false);
    });
  });

  describe('array type', () => {
    it('converts arrays with item schema', () => {
      const schema = jsonSchemaToZod({ type: 'array', items: { type: 'string' } });
      expect(schema.safeParse(['a', 'b']).success).toBe(true);
      expect(schema.safeParse([1, 2]).success).toBe(false);
    });

    it('applies minItems', () => {
      const schema = jsonSchemaToZod({ type: 'array', items: { type: 'string' }, minItems: 1 });
      expect(schema.safeParse([]).success).toBe(false);
      expect(schema.safeParse(['a']).success).toBe(true);
    });

    it('handles arrays without items schema', () => {
      const schema = jsonSchemaToZod({ type: 'array' });
      expect(schema.safeParse([1, 'a', true]).success).toBe(true);
    });
  });

  describe('object type', () => {
    it('converts objects with properties', () => {
      const schema = jsonSchemaToZod({
        type: 'object',
        properties: {
          name: { type: 'string' },
          age: { type: 'integer' },
        },
        required: ['name'],
      });
      expect(schema.safeParse({ name: 'Alice', age: 30 }).success).toBe(true);
      expect(schema.safeParse({ name: 'Alice' }).success).toBe(true);
      expect(schema.safeParse({ age: 30 }).success).toBe(false);
    });

    it('handles objects with no properties', () => {
      const schema = jsonSchemaToZod({ type: 'object' });
      expect(schema.safeParse({ anything: 'goes' }).success).toBe(true);
    });

    it('respects additionalProperties: false', () => {
      const schema = jsonSchemaToZod({
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
        additionalProperties: false,
      });
      expect(schema.safeParse({ name: 'test', extra: true }).success).toBe(false);
    });
  });

  describe('nullable type', () => {
    it('handles nullable via type array', () => {
      const schema = jsonSchemaToZod({ type: ['string', 'null'] });
      expect(schema.safeParse('hello').success).toBe(true);
      expect(schema.safeParse(null).success).toBe(true);
      expect(schema.safeParse(123).success).toBe(false);
    });
  });

  describe('defaults', () => {
    it('applies string defaults', () => {
      const schema = jsonSchemaToZod({ type: 'string', default: 'hello' });
      expect(schema.safeParse(undefined).success).toBe(true);
    });

    it('applies boolean defaults', () => {
      const schema = jsonSchemaToZod({ type: 'boolean', default: true });
      expect(schema.safeParse(undefined).success).toBe(true);
    });
  });

  describe('edge cases', () => {
    it('falls back to z.any() for null schema', () => {
      const schema = jsonSchemaToZod(null as any);
      expect(schema.safeParse('anything').success).toBe(true);
    });

    it('falls back to z.any() for empty object', () => {
      const schema = jsonSchemaToZod({});
      expect(schema.safeParse('anything').success).toBe(true);
    });

    it('falls back to z.any() for unknown type', () => {
      const schema = jsonSchemaToZod({ type: 'unknown_type' });
      expect(schema.safeParse('anything').success).toBe(true);
    });
  });
});

describe('bridgeMCPTool', () => {
  const mockDiscoveredTool: MCPDiscoveredTool = {
    serverId: 'brave',
    serverName: 'Brave Search',
    name: 'web_search',
    description: 'Search the web using Brave',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
      },
      required: ['query'],
    },
  };

  const mockServerConfig: MCPServerConfig = {
    id: 'brave',
    name: 'Brave Search',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'brave-mcp'],
  };

  it('creates a correctly namespaced tool name', () => {
    const mockCall = vi.fn();
    const tool = bridgeMCPTool(mockDiscoveredTool, mockServerConfig, mockCall);
    expect(tool.name).toBe('mcp.brave.web_search');
  });

  it('prefixes description with server name', () => {
    const mockCall = vi.fn();
    const tool = bridgeMCPTool(mockDiscoveredTool, mockServerConfig, mockCall);
    expect(tool.description).toBe('[Brave Search] Search the web using Brave');
  });

  it('sets category to read when no approval required', () => {
    const mockCall = vi.fn();
    const tool = bridgeMCPTool(mockDiscoveredTool, mockServerConfig, mockCall);
    expect(tool.category).toBe('read');
    expect(tool.requiresApproval).toBe(false);
  });

  it('sets category to write when approval is required', () => {
    const mockCall = vi.fn();
    const configWithApproval: MCPServerConfig = {
      ...mockServerConfig,
      approvalRequired: ['web_search'],
    };
    const tool = bridgeMCPTool(mockDiscoveredTool, configWithApproval, mockCall);
    expect(tool.category).toBe('write');
    expect(tool.requiresApproval).toBe(true);
  });

  it('execute calls callMCPTool with correct arguments', async () => {
    const mockCall = vi.fn().mockResolvedValue({
      content: [{ type: 'text', text: 'Search results here' }],
      isError: false,
    });

    const tool = bridgeMCPTool(mockDiscoveredTool, mockServerConfig, mockCall);
    const result = await tool.execute({ query: 'test' }, {} as any);

    expect(mockCall).toHaveBeenCalledWith('brave', 'web_search', { query: 'test' });
    expect(result.success).toBe(true);
    expect(result.data?.text).toBe('Search results here');
  });

  it('execute returns error for MCP error results', async () => {
    const mockCall = vi.fn().mockResolvedValue({
      content: [{ type: 'text', text: 'API key invalid' }],
      isError: true,
    });

    const tool = bridgeMCPTool(mockDiscoveredTool, mockServerConfig, mockCall);
    const result = await tool.execute({ query: 'test' }, {} as any);

    expect(result.success).toBe(false);
    expect(result.error).toContain('API key invalid');
  });

  it('execute handles thrown errors gracefully', async () => {
    const mockCall = vi.fn().mockRejectedValue(new Error('Connection refused'));

    const tool = bridgeMCPTool(mockDiscoveredTool, mockServerConfig, mockCall);
    const result = await tool.execute({ query: 'test' }, {} as any);

    expect(result.success).toBe(false);
    expect(result.error).toContain('Connection refused');
  });
});

describe('extractTextContent', () => {
  it('extracts text from a single text block', () => {
    const blocks: MCPContentBlock[] = [{ type: 'text', text: 'hello world' }];
    expect(extractTextContent(blocks)).toBe('hello world');
  });

  it('joins multiple text blocks with newlines', () => {
    const blocks: MCPContentBlock[] = [
      { type: 'text', text: 'line 1' },
      { type: 'text', text: 'line 2' },
    ];
    expect(extractTextContent(blocks)).toBe('line 1\nline 2');
  });

  it('filters out non-text blocks', () => {
    const blocks: MCPContentBlock[] = [
      { type: 'text', text: 'text content' },
      { type: 'image', data: 'base64...' },
      { type: 'text', text: 'more text' },
    ];
    expect(extractTextContent(blocks)).toBe('text content\nmore text');
  });

  it('returns empty string for empty array', () => {
    expect(extractTextContent([])).toBe('');
  });

  it('returns empty string for null/undefined', () => {
    expect(extractTextContent(null as any)).toBe('');
    expect(extractTextContent(undefined as any)).toBe('');
  });

  it('skips text blocks with undefined text', () => {
    const blocks: MCPContentBlock[] = [
      { type: 'text' },
      { type: 'text', text: 'valid' },
    ];
    expect(extractTextContent(blocks)).toBe('valid');
  });
});


describe('toLLMToolName', () => {
  it('converts dotted MCP name to double-underscore format', () => {
    expect(toLLMToolName('mcp.brave.web_search')).toBe('mcp__brave__web_search');
  });

  it('replaces unsupported characters with underscores', () => {
    expect(toLLMToolName('mcp.server.tool@v2')).toBe('mcp__server__tool_v2');
  });

  it('prefixes with mcp_ if name does not start with a letter', () => {
    expect(toLLMToolName('123.server.tool')).toMatch(/^mcp_/);
  });

  it('truncates to 64 characters max', () => {
    const longName = 'mcp.server.' + 'a'.repeat(100);
    const result = toLLMToolName(longName);
    expect(result.length).toBeLessThanOrEqual(64);
  });

  it('deduplicates names when usedNames set is provided', () => {
    const used = new Set<string>();
    const name1 = toLLMToolName('mcp.a.tool', used);
    const name2 = toLLMToolName('mcp.a.tool', used);
    expect(name1).not.toBe(name2);
    expect(used.has(name1)).toBe(true);
    expect(used.has(name2)).toBe(true);
  });
});


describe('jsonSchemaToZod nullable unions', () => {
  it('handles anyOf nullable wrapper cleanly', () => {
    const schema = jsonSchemaToZod({
      anyOf: [{ type: 'string', minLength: 2 }, { type: 'null' }],
    });
    expect(schema.safeParse('ok').success).toBe(true);
    expect(schema.safeParse(null).success).toBe(true);
    expect(schema.safeParse('x').success).toBe(false);
  });

  it('handles oneOf single-type wrapper', () => {
    const schema = jsonSchemaToZod({
      oneOf: [{ type: 'integer', minimum: 1 }],
    });
    expect(schema.safeParse(5).success).toBe(true);
    expect(schema.safeParse(0).success).toBe(false);
  });
});

describe('MCP tool bridge audit & schema retention', () => {
  beforeEach(() => {
    clearMCPToolJsonSchemas();
    vi.restoreAllMocks();
  });

  const actor = {
    id: 'user-1',
    organizationId: 'org-1',
    email: 'eng@hospital.org',
    fullName: 'Biomed Eng',
    roles: ['BIOMED_ENG'],
    avatarUrl: null,
  } as any;

  it('retains original JSON Schema and records mcp_tool_call audit event on success', async () => {
    const auditSpy = vi.spyOn(auditModule, 'createAgentAuditEvent').mockResolvedValue(undefined);
    const mockCall = vi.fn().mockResolvedValue({
      content: [{ type: 'text', text: 'Battery spec: 12V 7.2Ah' }],
      isError: false,
    });

    const tool = bridgeMCPTool(
      {
        serverId: 'brave',
        serverName: 'Brave Search',
        name: 'web_search',
        description: 'Search the web',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' }, count: { type: 'integer', minimum: 1 } },
          required: ['query'],
        },
      },
      { id: 'brave', name: 'Brave Search', transport: 'stdio', command: 'npx' },
      mockCall,
    );

    const savedSchema = getMCPToolJsonSchema('mcp.brave.web_search');
    expect(savedSchema).toMatchObject({
      type: 'object',
      properties: { query: { type: 'string' }, count: { type: 'integer', minimum: 1 } },
    });

    const result = await tool.execute({ query: 'R860 battery', count: 5 }, actor);
    expect(result.success).toBe(true);
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        userId: 'user-1',
        eventType: 'mcp_tool_call',
        toolName: 'mcp.brave.web_search',
        metadata: expect.objectContaining({
          serverId: 'brave',
          mcpToolName: 'web_search',
          success: true,
        }),
      }),
    );
  });

  it('rejects invalid input before invoking MCP and audits validation failure', async () => {
    const auditSpy = vi.spyOn(auditModule, 'createAgentAuditEvent').mockResolvedValue(undefined);
    const mockCall = vi.fn();

    const tool = bridgeMCPTool(
      {
        serverId: 'brave',
        serverName: 'Brave Search',
        name: 'web_search',
        description: 'Search',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        },
      },
      { id: 'brave', name: 'Brave Search', transport: 'stdio', command: 'npx' },
      mockCall,
    );

    const result = await tool.execute({}, actor);
    expect(result.success).toBe(false);
    expect(result.error).toContain('Invalid parameters');
    expect(mockCall).not.toHaveBeenCalled();
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'mcp_tool_call',
        errorCategory: 'mcp_validation_error',
      }),
    );
  });

  it('prepares registered MCP tools and builds system prompt guidance', () => {
    unregisterToolsByPrefix('mcp.');
    const tool = bridgeMCPTool(
      {
        serverId: 'firecrawl',
        serverName: 'Firecrawl',
        name: 'scrape',
        description: 'Scrape a webpage',
        inputSchema: {
          type: 'object',
          properties: { url: { type: 'string' } },
          required: ['url'],
        },
      },
      {
        id: 'firecrawl',
        name: 'Firecrawl',
        transport: 'stdio',
        command: 'npx',
        approvalRequired: ['scrape'],
      },
      vi.fn(),
    );

    registerTool(tool);
    try {
      const prepared = prepareMCPToolsForModel();
      const entry = prepared.llmTools.find((t) => t.name === 'mcp__firecrawl__scrape');
      expect(entry).toBeDefined();
      expect(prepared.toolMap.get('mcp__firecrawl__scrape')?.name).toBe('mcp.firecrawl.scrape');

      const promptSection = buildMCPSystemPromptSection(prepared);
      expect(promptSection).toContain('## External MCP Tools');
      expect(promptSection).toContain('mcp__firecrawl__scrape');
      expect(promptSection).toContain('requires user confirmation');
    } finally {
      unregisterToolsByPrefix('mcp.');
    }
  });
});
