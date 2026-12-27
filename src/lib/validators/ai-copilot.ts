/**
 * BEMMS AI — Copilot Admin Settings Validators
 *
 * Strict Zod validation schemas for `/admin/copilot` server actions:
 *   - Model provider setup & routing slots
 *   - Curated MCP server presets & remote HTTP/SSE configs
 *   - Per-tool approval/blocked permissions
 *   - Knowledge base markdown document creation/upload/deletion
 */

import { z } from 'zod';
import { MCP_SERVER_PRESETS, type MCPServerPresetId } from '@/lib/ai/settings/presets';

export const copilotProviderIdSchema = z.enum([
  'openai',
  'anthropic',
  'google',
  'openrouter',
  'ollama',
  'custom',
]);

const safeHttpUrlSchema = z
  .string()
  .trim()
  .url('Must be a valid HTTP or HTTPS URL')
  .refine(
    (val) => {
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'Only http:// and https:// URLs are permitted' },
  );

const optionalBaseUrlSchema = z
  .union([safeHttpUrlSchema, z.literal('')])
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined));

export const providerConfigUpdateSchema = z.object({
  providerId: copilotProviderIdSchema,
  model: z.string().trim().min(1, 'Model ID is required').max(150),
  baseUrl: optionalBaseUrlSchema,
  apiKey: z.string().trim().max(500).optional(),
  clearApiKey: z.boolean().optional(),
  changeReason: z.string().trim().max(300).optional(),
}).refine(
  (data) => data.providerId !== 'custom' || Boolean(data.baseUrl),
  { message: 'Base URL is required for custom OpenAI-compatible providers', path: ['baseUrl'] },
);

export const providerTestSchema = z.object({
  providerId: copilotProviderIdSchema,
  model: z.string().trim().max(150).optional(),
  baseUrl: optionalBaseUrlSchema,
  apiKey: z.string().trim().max(500).optional(),
  slot: z.enum(['default', 'fast', 'reasoning', 'vision', 'local']).default('default'),
});

export const routingSlotConfigInputSchema = z.object({
  enabled: z.boolean(),
  providerId: copilotProviderIdSchema,
  modelId: z.string().trim().max(150),
  baseUrl: optionalBaseUrlSchema,
  apiKey: z.string().trim().max(500).optional(),
  clearApiKey: z.boolean().optional(),
}).refine(
  (data) => !data.enabled || data.modelId.length > 0,
  { message: 'Enabled routing slot requires a Model ID', path: ['modelId'] },
);

export const routingConfigUpdateSchema = z.object({
  slots: z.object({
    fast: routingSlotConfigInputSchema,
    reasoning: routingSlotConfigInputSchema,
    vision: routingSlotConfigInputSchema,
    local: routingSlotConfigInputSchema,
  }),
  changeReason: z.string().trim().max(300).optional(),
});

// ── MCP Validation ────────────────────────────────────────────────────────────

export const mcpServerIdSchema = z
  .string()
  .trim()
  .min(2)
  .max(50)
  .regex(
    /^[a-z0-9][a-z0-9_-]*$/,
    'Server ID must start with a lowercase letter/number and contain only a-z, 0-9, -, _',
  );

export const mcpPresetIdSchema = z.enum([
  'brave-search',
  'firecrawl',
  'filesystem',
  'brightdata',
  'custom-remote',
]);

export const secretKeyValueUpdateSchema = z.object({
  key: z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/, 'Key may only contain letters, numbers, - and _'),
  value: z.string().max(2000).optional(),
  remove: z.boolean().optional(),
});

export const mcpGlobalToggleSchema = z.object({
  enabled: z.boolean(),
  changeReason: z.string().trim().max(300).optional(),
});

export const mcpServerUpsertSchema = z.object({
  serverId: mcpServerIdSchema,
  name: z.string().trim().min(1, 'Display name is required').max(100),
  presetId: mcpPresetIdSchema,
  transport: z.enum(['stdio', 'sse', 'streamable-http']),
  enabled: z.boolean().default(true),
  url: optionalBaseUrlSchema,
  allowedDirectories: z.array(z.string().trim().min(1).max(400)).max(10).optional(),
  envUpdates: z.array(secretKeyValueUpdateSchema).max(20).optional(),
  headerUpdates: z.array(secretKeyValueUpdateSchema).max(20).optional(),
  approvalRequired: z.array(z.string().trim().min(1).max(120)).max(200).optional(),
  blockedTools: z.array(z.string().trim().min(1).max(120)).max(200).optional(),
  maxConcurrency: z.coerce.number().int().min(1).max(20).default(3),
  connectTimeoutMs: z.coerce.number().int().min(1000).max(120000).default(45000),
  callTimeoutMs: z.coerce.number().int().min(5000).max(120000).default(30000),
  idleTimeoutMs: z.coerce.number().int().min(10000).max(3600000).default(300000),
  changeReason: z.string().trim().max(300).optional(),
}).superRefine((data, ctx) => {
  const preset = MCP_SERVER_PRESETS.find((p) => p.id === (data.presetId as MCPServerPresetId));
  if (!preset) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Unknown MCP preset', path: ['presetId'] });
    return;
  }

  if (!preset.allowedTransports.includes(data.transport)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Preset "${data.presetId}" only permits transport: ${preset.allowedTransports.join(', ')}`,
      path: ['transport'],
    });
  }

  if (data.transport === 'sse' || data.transport === 'streamable-http') {
    if (!data.url) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Remote SSE / Streamable HTTP server requires a valid http(s) URL',
        path: ['url'],
      });
    }
  }

  if (data.presetId === 'filesystem') {
    if (!data.allowedDirectories || data.allowedDirectories.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Filesystem MCP server requires at least one allowed directory path',
        path: ['allowedDirectories'],
      });
    }
  }
});

export const mcpServerActionSchema = z.object({
  serverId: mcpServerIdSchema,
});

export const mcpServerToggleSchema = z.object({
  serverId: mcpServerIdSchema,
  enabled: z.boolean(),
});

export const mcpToolPermissionsSchema = z.object({
  serverId: mcpServerIdSchema,
  approvalRequired: z.array(z.string().trim().min(1).max(120)).max(300),
  blockedTools: z.array(z.string().trim().min(1).max(120)).max(300),
  changeReason: z.string().trim().max(300).optional(),
});

// ── Knowledge Base Validators ─────────────────────────────────────────────────

export const kbCategorySchema = z.enum([
  'manufacturer-manual',
  'sop',
  'troubleshooting',
  'training',
  'regulatory',
  'reference',
]);

export const kbDocumentUpsertSchema = z.object({
  title: z.string().trim().min(2, 'Title is required').max(150),
  category: kbCategorySchema,
  filename: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9-]*(\.md)?$/, 'Filename must be lowercase letters, numbers, and hyphens only'),
  equipmentTypes: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  keywords: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  author: z.string().trim().max(100).optional(),
  body: z.string().trim().min(10, 'Document content must be at least 10 characters').max(500000),
  overwrite: z.boolean().optional().default(false),
});

export const kbDocumentIdSchema = z
  .string()
  .trim()
  .min(3)
  .max(200)
  .refine(
    (val) => val.endsWith('.md') || /^db:[a-z0-9][a-z0-9/_-]*$/i.test(val),
    { message: 'Document must be a .md file or db: document slug' },
  )
  .refine((val) => !val.includes('..') && !val.startsWith('/') && !val.includes('\\'), {
    message: 'Invalid document identifier',
  });

export const kbPdfUploadMetaSchema = z.object({
  title: z.string().trim().min(2, 'Title is required').max(180),
  category: kbCategorySchema.default('manufacturer-manual'),
  filename: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'Slug must be lowercase letters, numbers, and hyphens only'),
  equipmentTypes: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  keywords: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  manufacturer: z.string().trim().max(100).optional(),
  modelNumber: z.string().trim().max(100).optional(),
  overwrite: z.boolean().default(false),
  generateAiSummaries: z.boolean().default(true),
  storeBinaryFile: z.boolean().default(true),
});

export const aiAuditEventFilterSchema = z.enum([
  'all',
  'knowledge_search',
  'model_call',
  'tool_call',
  'mcp_tool_call',
  'session_created',
  'session_archived',
  'background_agent_run',
  'error',
]);

export type AIAuditEventFilter = z.infer<typeof aiAuditEventFilterSchema>;

export const aiAuditQuerySchema = z.object({
  eventType: aiAuditEventFilterSchema.optional().default('all'),
  limit: z.coerce.number().int().min(5).max(100).default(40),
});

// ── Agent Skills Validators ───────────────────────────────────────────────────

export const skillIdSchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'Skill ID must use lowercase letters, numbers, and hyphens');

export const skillContextTypeSchema = z.enum([
  'device',
  'ticket',
  'maintenance_task',
  'department',
  'general',
]);

export const skillUpsertSchema = z.object({
  skillId: skillIdSchema,
  name: z.string().trim().min(2, 'Skill name is required').max(100),
  description: z.string().trim().min(5, 'Description is required').max(300),
  enabled: z.boolean().optional().default(true),
  triggerKeywords: z.array(z.string().trim().min(1).max(60)).min(1, 'Add at least one trigger keyword').max(25),
  relevantContextTypes: z.array(skillContextTypeSchema).min(1).default(['device', 'general']),
  requiredTools: z.array(z.string().trim().min(1).max(80)).max(15).default([]),
  systemPromptAddition: z.string().trim().min(20, 'Prompt instructions must be at least 20 characters').max(12000),
});

export const skillToggleSchema = z.object({
  skillId: skillIdSchema,
  enabled: z.boolean(),
});

export const skillAiDraftSchema = z.object({
  goal: z.string().trim().min(5, 'Describe what the new skill should do').max(1000),
  targetContext: skillContextTypeSchema.optional(),
});
