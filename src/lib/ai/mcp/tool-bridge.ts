/**
 * BEMMS AI — MCP Tool Bridge
 *
 * Adapts MCP-discovered tools into the BEMMS ToolDefinition format.
 * This is the core adapter that lets MCP tools participate in the
 * BEMMS tool registry, approval flow, LLM tool calling, and audit logging.
 *
 * Key responsibilities:
 *   - Convert JSON Schema (from MCP) → Zod schema (for BEMMS validation)
 *   - Preserve the original JSON Schema for LLM tool definitions
 *   - Validate inputs and execute calls through the MCP client manager
 *   - Record audit events (`mcp_tool_call`) for authenticated actors
 *   - Extract text content from MCP content blocks
 */

import { z } from 'zod';
import type { SessionUser } from '@/lib/auth/types';
import type { ToolDefinition, ToolResult } from '../tools/types';
import { createAgentAuditEvent } from '../audit';
import type { MCPDiscoveredTool, MCPServerConfig, MCPContentBlock, MCPToolCallResult } from './types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:mcp:bridge');

// ── Original JSON Schema retention ────────────────────────────────────────────
// Preserves each bridged MCP tool's original JSON Schema so LLM providers
// receive exact parameter schemas without lossy Zod -> JSON Schema conversion.

const mcpToolJsonSchemas = new Map<string, Record<string, unknown>>();

/** Get the original MCP JSON Schema for a bridged tool name (e.g. 'mcp.brave.web_search'). */
export function getMCPToolJsonSchema(toolName: string): Record<string, unknown> | undefined {
  return mcpToolJsonSchemas.get(toolName);
}

/** Clear retained JSON Schemas (used on MCP shutdown/tests). */
export function clearMCPToolJsonSchemas(): void {
  mcpToolJsonSchemas.clear();
}

function normalizeInputJsonSchema(rawSchema: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!rawSchema || typeof rawSchema !== 'object' || Object.keys(rawSchema).length === 0) {
    return { type: 'object', properties: {} };
  }
  if (!rawSchema.type) {
    return { type: 'object', ...rawSchema };
  }
  return rawSchema;
}

// ── JSON Schema → Zod conversion ─────────────────────────────────────────────

/**
 * Convert a JSON Schema definition to a Zod schema.
 *
 * Handles common types: string, number, integer, boolean, object, array, enum,
 * nullable, anyOf/oneOf nullable wrappers, and required/optional fields.
 * Falls back to z.any() for exotic schemas.
 */
export function jsonSchemaToZod(schema: Record<string, unknown>): z.ZodType {
  if (!schema || typeof schema !== 'object') {
    return z.any();
  }

  const description = typeof schema.description === 'string' ? schema.description : undefined;
  const applyDescription = (zodSchema: z.ZodType): z.ZodType =>
    description ? zodSchema.describe(description) : zodSchema;

  // Handle simple nullable/single-type anyOf or oneOf (common in FastMCP / Pydantic schemas)
  const unionCandidates = (schema.anyOf || schema.oneOf) as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(unionCandidates) && unionCandidates.length > 0) {
    const nonNull = unionCandidates.filter((s) => s && s.type !== 'null');
    const hasNull = unionCandidates.some((s) => s && s.type === 'null');
    if (nonNull.length === 1) {
      const inner = jsonSchemaToZod({
        ...nonNull[0],
        ...(description && !nonNull[0].description ? { description } : {}),
      });
      return hasNull ? inner.nullable() : inner;
    }
    return applyDescription(z.any());
  }

  const type = schema.type as string | string[] | undefined;

  // Handle nullable (type as array: ["string", "null"])
  if (Array.isArray(type)) {
    const nonNullTypes = type.filter((t) => t !== 'null');
    const isNullable = type.includes('null');
    if (nonNullTypes.length === 1) {
      const inner = jsonSchemaToZod({ ...schema, type: nonNullTypes[0] });
      return isNullable ? inner.nullable() : inner;
    }
    return applyDescription(z.any());
  }

  // Handle enum
  if (schema.enum && Array.isArray(schema.enum)) {
    const values = schema.enum as [string, ...string[]];
    if (values.length > 0 && values.every((v) => typeof v === 'string')) {
      return applyDescription(z.enum(values as [string, ...string[]]));
    }
    return applyDescription(z.any());
  }

  switch (type) {
    case 'string': {
      let s = z.string();
      if (typeof schema.minLength === 'number') s = s.min(schema.minLength);
      if (typeof schema.maxLength === 'number') s = s.max(schema.maxLength);
      if (typeof schema.pattern === 'string') {
        try {
          s = s.regex(new RegExp(schema.pattern));
        } catch {
          // Invalid regex — skip constraint
        }
      }
      if (typeof schema.default === 'string') return applyDescription(s.default(schema.default));
      return applyDescription(s);
    }

    case 'number':
    case 'integer': {
      let n = type === 'integer' ? z.number().int() : z.number();
      if (typeof schema.minimum === 'number') n = n.min(schema.minimum);
      if (typeof schema.maximum === 'number') n = n.max(schema.maximum);
      if (typeof schema.default === 'number') return applyDescription(n.default(schema.default));
      return applyDescription(n);
    }

    case 'boolean':
      if (typeof schema.default === 'boolean') return applyDescription(z.boolean().default(schema.default));
      return applyDescription(z.boolean());

    case 'array': {
      const items = schema.items as Record<string, unknown> | undefined;
      const itemSchema = items ? jsonSchemaToZod(items) : z.any();
      let arr = z.array(itemSchema);
      if (typeof schema.minItems === 'number') arr = arr.min(schema.minItems);
      if (typeof schema.maxItems === 'number') arr = arr.max(schema.maxItems);
      return applyDescription(arr);
    }

    case 'object': {
      const properties = schema.properties as Record<string, Record<string, unknown>> | undefined;
      const required = new Set((schema.required as string[]) || []);

      if (!properties || Object.keys(properties).length === 0) {
        return applyDescription(z.record(z.any()));
      }

      const shape: Record<string, z.ZodType> = {};
      for (const [key, propSchema] of Object.entries(properties)) {
        let zodProp = jsonSchemaToZod(propSchema);
        if (!required.has(key)) {
          zodProp = zodProp.optional();
        }
        shape[key] = zodProp;
      }

      const additionalProperties = schema.additionalProperties;
      if (additionalProperties === false) {
        return applyDescription(z.object(shape).strict());
      }
      return applyDescription(z.object(shape).passthrough());
    }

    default:
      return applyDescription(z.any());
  }
}

// ── Audit helper ──────────────────────────────────────────────────────────────

async function auditMCPToolCall(
  actor: SessionUser | undefined,
  toolName: string,
  discovered: MCPDiscoveredTool,
  latencyMs: number,
  success: boolean,
  errorCategory?: string,
  errorMessage?: string,
): Promise<void> {
  if (!actor?.organizationId || !actor?.id) return;

  await createAgentAuditEvent({
    organizationId: actor.organizationId,
    userId: actor.id,
    eventType: 'mcp_tool_call',
    toolName,
    latencyMs,
    errorCategory,
    metadata: {
      serverId: discovered.serverId,
      serverName: discovered.serverName,
      mcpToolName: discovered.name,
      success,
      ...(errorMessage ? { error: errorMessage.substring(0, 300) } : {}),
    },
  });
}

// ── Tool bridge ───────────────────────────────────────────────────────────────

/**
 * Bridge an MCP-discovered tool into a BEMMS ToolDefinition.
 *
 * The resulting tool:
 *   - Has a namespaced name: mcp.<serverId>.<toolName>
 *   - Validates inputs via Zod (converted from the MCP JSON Schema)
 *   - Preserves the original JSON Schema for LLM tool calling
 *   - Calls the MCP server through callMCPTool() on execute
 *   - Records an agent_audit_events row (mcp_tool_call) for authenticated actors
 *   - Integrates with approval flow if the tool is in approvalRequired
 */
export function bridgeMCPTool(
  discovered: MCPDiscoveredTool,
  serverConfig: MCPServerConfig,
  callMCPToolFn: (serverId: string, toolName: string, args: Record<string, unknown>) => Promise<MCPToolCallResult>,
): ToolDefinition {
  const toolName = `mcp.${discovered.serverId}.${discovered.name}`;
  const needsApproval = serverConfig.approvalRequired?.includes(discovered.name) ?? false;

  // Store normalized raw JSON Schema for LLM tool definitions
  mcpToolJsonSchemas.set(toolName, normalizeInputJsonSchema(discovered.inputSchema));

  // Convert JSON Schema → Zod
  let inputSchema: z.ZodType;
  try {
    inputSchema = jsonSchemaToZod(discovered.inputSchema);
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    log.warn(`Failed to convert JSON Schema for ${toolName} — falling back to z.any()`, { error: errorMessage });
    inputSchema = z.any();
  }

  const tool: ToolDefinition = {
    name: toolName,
    description: `[${discovered.serverName}] ${discovered.description}`,
    category: needsApproval ? 'write' : 'read',
    inputSchema,
    requiresApproval: needsApproval,
    execute: async (input: unknown, actor: SessionUser): Promise<ToolResult> => {
      const startTime = Date.now();

      const parsed = inputSchema.safeParse(input);
      if (!parsed.success) {
        const latencyMs = Date.now() - startTime;
        const validationError = `Invalid parameters for ${toolName}: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`;
        log.warn('MCP tool input validation failed', { toolName, error: validationError });
        await auditMCPToolCall(actor, toolName, discovered, latencyMs, false, 'mcp_validation_error', validationError);
        return { success: false, error: validationError };
      }

      try {
        const args = (parsed.data && typeof parsed.data === 'object') ? parsed.data as Record<string, unknown> : {};
        const result = await callMCPToolFn(discovered.serverId, discovered.name, args);
        const latencyMs = Date.now() - startTime;

        if (result.isError) {
          const errorText = extractTextContent(result.content);
          log.warn('MCP tool returned error', { toolName, latencyMs, error: errorText });
          await auditMCPToolCall(actor, toolName, discovered, latencyMs, false, 'mcp_tool_error', errorText);
          return {
            success: false,
            error: errorText || 'MCP tool returned an error',
          };
        }

        const textContent = extractTextContent(result.content);
        log.debug('MCP tool call succeeded', { toolName, latencyMs, contentLength: textContent.length });
        await auditMCPToolCall(actor, toolName, discovered, latencyMs, true);

        return {
          success: true,
          data: {
            text: textContent,
            rawContent: result.content,
          },
        };
      } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : 'Unknown error';
        const latencyMs = Date.now() - startTime;
        log.error('MCP tool call failed', { toolName, latencyMs, error: errorMessage });
        await auditMCPToolCall(actor, toolName, discovered, latencyMs, false, 'mcp_execution_error', errorMessage);
        return {
          success: false,
          error: `MCP tool error: ${errorMessage}`,
        };
      }
    },
  };

  log.debug('Bridged MCP tool', {
    toolName,
    serverName: discovered.serverName,
    category: tool.category,
    requiresApproval: needsApproval,
  });

  return tool;
}

// ── Content extraction ────────────────────────────────────────────────────────

/**
 * Extract text content from MCP content blocks.
 * Joins all text blocks with newlines.
 */
export function extractTextContent(blocks: MCPContentBlock[]): string {
  if (!blocks || blocks.length === 0) return '';

  return blocks
    .filter((block) => block.type === 'text' && block.text)
    .map((block) => block.text!)
    .join('\n');
}
