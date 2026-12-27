/**
 * BEMMS AI Write Tool — skill.propose_create (Skill Creator)
 *
 * Allows an authenticated SYS_ADMIN to ask the Engineering Copilot in chat
 * to design a new declarative biomedical engineering Skill.
 *
 * Security invariants:
 * - Strictly SYS_ADMIN only (both in tool execution and approval execution)
 * - Declarative prompt + keyword + read-tool metadata only (never executable code)
 * - Mandatory human-in-the-loop approval via `agent_approvals` before persisting
 */

import { z } from 'zod';
import { getTool, registerTool } from '../registry';
import type { ToolDefinition, ToolResult } from '../types';
import { createApproval } from '../../approvals/service';
import type { SessionUser } from '@/lib/auth/types';
import type { ModelToolDefinition } from '../../providers/types';

export const skillProposeInputSchema = z.object({
  skillId: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'Skill ID must use lowercase letters, numbers, and hyphens')
    .describe('Unique lowercase slug ID, e.g., "mri-quench-safety"'),
  name: z.string().trim().min(2).max(100).describe('Human-readable skill title'),
  description: z.string().trim().min(5).max(300).describe('Short 1-sentence description of what the skill does'),
  triggerKeywords: z
    .array(z.string().trim().min(2).max(60))
    .min(1)
    .max(25)
    .describe('Keywords/phrases in user questions that automatically activate this skill'),
  relevantContextTypes: z
    .array(z.enum(['device', 'ticket', 'maintenance_task', 'department', 'general']))
    .min(1)
    .default(['device', 'general'])
    .describe('BEMMS page contexts where this skill applies'),
  requiredTools: z
    .array(z.string().trim().min(2).max(80))
    .max(15)
    .default([])
    .describe('Existing read-only BEMMS tool names (e.g., device.search, document.search, maintenance.search)'),
  systemPromptAddition: z
    .string()
    .trim()
    .min(20)
    .max(12000)
    .describe('Detailed Markdown workflow steps, biomedical terminology, and safety rules injected when activated'),
});

export type SkillProposeCreateInput = z.infer<typeof skillProposeInputSchema>;

/**
 * Filter requiredTools strictly to registered read-only tools.
 */
export function filterSafeSkillTools(requestedTools: string[]): string[] {
  return Array.from(
    new Set(
      requestedTools.filter((name) => {
        const registered = getTool(name);
        return !registered || registered.category === 'read';
      }),
    ),
  );
}

/**
 * Raw JSON Schema definition exposed to LLM tool-calling loops (when actor is SYS_ADMIN).
 */
export const SKILL_CREATOR_MODEL_TOOL: ModelToolDefinition = {
  name: 'skill__propose_create',
  description:
    'Propose creating a new declarative Copilot Skill (workflow instructions, trigger keywords, and read-only tools). ' +
    'Only call this when a System Administrator explicitly asks to create or install a new agent skill. ' +
    'The proposal is saved for human confirmation before becoming active.',
  parameters: {
    type: 'object',
    properties: {
      skillId: {
        type: 'string',
        description: 'Lowercase hyphenated slug ID, e.g., "mri-quench-safety"',
      },
      name: {
        type: 'string',
        description: 'Human-readable skill name',
      },
      description: {
        type: 'string',
        description: 'Concise 1-sentence description of this skill',
      },
      triggerKeywords: {
        type: 'array',
        items: { type: 'string' },
        description: 'List of phrases/keywords that trigger this skill',
      },
      relevantContextTypes: {
        type: 'array',
        items: {
          type: 'string',
          enum: ['device', 'ticket', 'maintenance_task', 'department', 'general'],
        },
        description: 'Relevant page contexts in BEMMS',
      },
      requiredTools: {
        type: 'array',
        items: { type: 'string' },
        description: 'Existing read tools like device.search, maintenance.search, knowledge.searchCases, document.search, document.get',
      },
      systemPromptAddition: {
        type: 'string',
        description: 'Markdown instructions, workflow steps, and safety guardrails for the Copilot',
      },
    },
    required: [
      'skillId',
      'name',
      'description',
      'triggerKeywords',
      'relevantContextTypes',
      'systemPromptAddition',
    ],
    additionalProperties: false,
  },
};

const tool: ToolDefinition<
  SkillProposeCreateInput & { sessionId?: string },
  { approvalId: string; summary: string }
> = {
  name: 'skill.propose_create',
  description:
    'Propose creating a new declarative Copilot Skill (SYS_ADMIN only). Requires human approval before activation.',
  category: 'write',
  inputSchema: skillProposeInputSchema,
  requiresApproval: true,

  async execute(input, actor: SessionUser): Promise<ToolResult<{ approvalId: string; summary: string }>> {
    if (!(actor.roles || []).includes('SYS_ADMIN')) {
      return {
        success: false,
        error: 'Only System Administrators (SYS_ADMIN) can create Copilot skills.',
      };
    }

    if (!actor.organizationId) {
      return {
        success: false,
        error: 'Organization context is required.',
      };
    }

    if (!input.sessionId) {
      return {
        success: false,
        error: 'Session ID is required to queue an approval proposal.',
      };
    }

    const safeTools = filterSafeSkillTools(input.requiredTools || []);
    const payload: Record<string, unknown> = {
      skillId: input.skillId,
      name: input.name,
      description: input.description,
      triggerKeywords: input.triggerKeywords,
      relevantContextTypes: input.relevantContextTypes,
      requiredTools: safeTools,
      systemPromptAddition: input.systemPromptAddition,
    };

    const summary = `Create Agent Skill "${input.name}" (${input.skillId}) with ${input.triggerKeywords.length} trigger keyword${input.triggerKeywords.length === 1 ? '' : 's'}`;

    const approval = await createApproval(
      {
        toolName: 'skill.propose_create',
        sessionId: input.sessionId,
        userId: actor.id,
        organizationId: actor.organizationId,
        proposedPayload: payload,
        proposalSummary: summary,
      },
      actor,
    );

    return {
      success: true,
      data: { approvalId: approval.id, summary },
    };
  },
};

registerTool(tool);
export { tool as skillProposeCreateTool };
