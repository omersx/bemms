/**
 * BEMMS AI — MCP Model Tool Helpers
 *
 * Prepares registered MCP tools for LLM provider function/tool calling
 * and builds the system prompt awareness section.
 *
 * Handles provider name restrictions cleanly:
 * - OpenAI requires tool names matching /^[a-zA-Z0-9_-]+$/
 * - Anthropic requires /^[a-zA-Z0-9_-]{1,64}$/
 * - Gemini requires /^[a-zA-Z_][a-zA-Z0-9_.:-]{0,63}$/
 *
 * Internal dotted names (`mcp.<serverId>.<toolName>`) are mapped to
 * provider-safe aliases (`mcp__<serverId>__<sanitizedToolName>`) with a
 * deterministic lookup table back to the underlying ToolDefinition.
 */

import type { ModelToolDefinition } from '../providers/types';
import type { ToolDefinition } from '../tools/types';
import { getAllTools } from '../tools/registry';
import { getMCPToolJsonSchema } from './tool-bridge';

export interface PreparedMCPTools {
  /** Provider-safe tool definitions to send in ModelGenerateParams.tools */
  llmTools: ModelToolDefinition[];
  /** Lookup map: llmToolName -> registered ToolDefinition */
  toolMap: Map<string, ToolDefinition>;
}

const MAX_TOOL_NAME_LENGTH = 64;

/**
 * Convert an internal dotted MCP tool name (`mcp.<serverId>.<toolName>`)
 * into a tool name valid across OpenAI, Anthropic, and Google Gemini.
 */
export function toLLMToolName(internalName: string, usedNames?: Set<string>): string {
  // Replace dots and unsupported characters with underscores
  let base = internalName
    .replace(/\./g, '__')
    .replace(/[^a-zA-Z0-9_-]/g, '_');

  if (!/^[a-zA-Z_]/.test(base)) {
    base = `mcp_${base}`;
  }

  let candidate = base.slice(0, MAX_TOOL_NAME_LENGTH);
  if (usedNames) {
    let counter = 2;
    while (usedNames.has(candidate)) {
      const suffix = `_${counter}`;
      candidate = `${base.slice(0, MAX_TOOL_NAME_LENGTH - suffix.length)}${suffix}`;
      counter++;
    }
    usedNames.add(candidate);
  }

  return candidate;
}

/**
 * Collect all currently registered MCP tools (`mcp.*`) and build both the
 * provider-safe definitions and reverse lookup map.
 */
export function prepareMCPToolsForModel(): PreparedMCPTools {
  const mcpTools = getAllTools().filter((t) => t.name.startsWith('mcp.'));
  const llmTools: ModelToolDefinition[] = [];
  const toolMap = new Map<string, ToolDefinition>();
  const usedNames = new Set<string>();

  for (const tool of mcpTools) {
    const llmName = toLLMToolName(tool.name, usedNames);
    const jsonSchema = getMCPToolJsonSchema(tool.name) || { type: 'object', properties: {} };

    llmTools.push({
      name: llmName,
      description: tool.description,
      parameters: jsonSchema,
    });
    toolMap.set(llmName, tool);
  }

  return { llmTools, toolMap };
}

/**
 * Build an optional system prompt section describing available external MCP tools.
 * Returns empty string when no MCP tools are registered.
 */
export function buildMCPSystemPromptSection(prepared: PreparedMCPTools): string {
  if (prepared.llmTools.length === 0) return '';

  const lines = prepared.llmTools.map((llmTool) => {
    const def = prepared.toolMap.get(llmTool.name);
    const approvalNote = def?.requiresApproval ? ' *(requires user confirmation before execution)*' : '';
    return `- \`${llmTool.name}\` (${def?.name || llmTool.name}): ${llmTool.description}${approvalNote}`;
  });

  return [
    '## External MCP Tools',
    '',
    'You also have access to the following external MCP tools when internal BEMMS records do not contain sufficient information:',
    ...lines,
    '',
    'Rules for external MCP tools:',
    '- Prefer internal BEMMS records first for hospital devices, tickets, and maintenance history.',
    '- Use external MCP tools for manufacturer documentation, external web search, web scraping, or configured filesystem reads.',
    '- Clearly distinguish external MCP findings from internal BEMMS records and cite URLs or file paths returned by the tool.',
    '- Never fabricate external tool results.',
  ].join('\n');
}
