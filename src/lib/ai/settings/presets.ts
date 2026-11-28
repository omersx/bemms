/**
 * BEMMS AI — Provider & MCP Preset Definitions (Safe Metadata Only)
 *
 * Static catalogs for supported LLM providers and curated MCP server presets.
 * Presets enforce safe stdio command boundaries: the Admin UI only spawns
 * known, curated stdio packages (Brave Search, Firecrawl, Filesystem) or
 * connects to remote HTTP/SSE MCP endpoints.
 */

import type { MCPTransport } from '../mcp/types';

export type CopilotProviderId =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'openrouter'
  | 'ollama'
  | 'custom';

export interface ProviderPresetInfo {
  id: CopilotProviderId;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  defaultModel: string;
  suggestedModels: string[];
  requiresApiKey: boolean;
  defaultBaseUrl?: string;
  supportsCustomBaseUrl: boolean;
}

export const AI_PROVIDER_PRESETS: readonly ProviderPresetInfo[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    nameAr: 'OpenAI (GPT)',
    description: 'GPT-4o, GPT-4.1, and o3 reasoning models via OpenAI API.',
    descriptionAr: 'نماذج GPT-4o و GPT-4.1 والاستدلال المتقدم عبر واجهة OpenAI.',
    defaultModel: 'gpt-4o',
    suggestedModels: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'o3-mini'],
    requiresApiKey: true,
    defaultBaseUrl: 'https://api.openai.com/v1',
    supportsCustomBaseUrl: true,
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    nameAr: 'Anthropic Claude',
    description: 'Claude Sonnet & Opus models with deep technical reasoning.',
    descriptionAr: 'نماذج Claude Sonnet و Opus للتحليل الهندسي المتعمق.',
    defaultModel: 'claude-sonnet-4-20250514',
    suggestedModels: [
      'claude-sonnet-4-20250514',
      'claude-3-5-haiku-20241022',
      'claude-opus-4-20250514',
    ],
    requiresApiKey: true,
    supportsCustomBaseUrl: true,
  },
  {
    id: 'google',
    name: 'Google Gemini',
    nameAr: 'Google Gemini',
    description: 'Gemini 2.0/2.5 Flash and Pro multimodal models.',
    descriptionAr: 'نماذج Gemini 2.0/2.5 Flash و Pro متعددة الوسائط.',
    defaultModel: 'gemini-2.0-flash',
    suggestedModels: ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'],
    requiresApiKey: true,
    supportsCustomBaseUrl: false,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    nameAr: 'OpenRouter',
    description: 'Unified API gateway to 100+ cloud models.',
    descriptionAr: 'بوابة موحدة للوصول إلى أكثر من 100 نموذج ذكاء اصطناعي.',
    defaultModel: 'openai/gpt-4o',
    suggestedModels: [
      'openai/gpt-4o',
      'anthropic/claude-sonnet-4',
      'google/gemini-2.0-flash-001',
      'meta-llama/llama-3.3-70b-instruct',
    ],
    requiresApiKey: true,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    supportsCustomBaseUrl: true,
  },
  {
    id: 'ollama',
    name: 'Ollama (Local)',
    nameAr: 'Ollama (تشغيل محلي)',
    description: 'Self-hosted private models inside your hospital network.',
    descriptionAr: 'نماذج محلية خاصة داخل شبكة المستشفى دون إرسال بيانات للخارج.',
    defaultModel: 'llama3.2',
    suggestedModels: ['llama3.2', 'qwen2.5:14b', 'mistral', 'llava'],
    requiresApiKey: false,
    defaultBaseUrl: 'http://localhost:11434/v1',
    supportsCustomBaseUrl: true,
  },
  {
    id: 'custom',
    name: 'Custom OpenAI-Compatible',
    nameAr: 'مزود متوافق مع OpenAI',
    description: 'vLLM, Azure OpenAI proxy, LiteLLM, or private gateway.',
    descriptionAr: 'بوابات خاصة أو vLLM أو LiteLLM متوافقة مع OpenAI.',
    defaultModel: '',
    suggestedModels: [],
    requiresApiKey: false,
    supportsCustomBaseUrl: true,
  },
] as const;

export function getProviderPreset(providerId: string): ProviderPresetInfo | undefined {
  return AI_PROVIDER_PRESETS.find((p) => p.id === providerId);
}

// ── Curated MCP Server Presets ────────────────────────────────────────────────

export type MCPServerPresetId =
  | 'brave-search'
  | 'firecrawl'
  | 'filesystem'
  | 'brightdata'
  | 'custom-remote';

export const ALLOWED_STDIO_PRESETS = new Set<MCPServerPresetId>([
  'brave-search',
  'firecrawl',
  'filesystem',
]);

export interface MCPPresetEnvField {
  key: string;
  label: string;
  labelAr: string;
  required: boolean;
  placeholder: string;
}

export interface MCPPresetHeaderField {
  key: string;
  label: string;
  labelAr: string;
  required: boolean;
  placeholder: string;
}

export interface MCPServerPreset {
  id: MCPServerPresetId;
  defaultServerId: string;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  transport: MCPTransport;
  allowedTransports: MCPTransport[];
  stdioCommand?: string;
  stdioBaseArgs?: string[];
  supportsDirectoryScope?: boolean;
  defaultDirectories?: string[];
  defaultUrl?: string;
  envFields: MCPPresetEnvField[];
  headerFields: MCPPresetHeaderField[];
  defaultApprovalRequired: string[];
}

export const MCP_SERVER_PRESETS: readonly MCPServerPreset[] = [
  {
    id: 'brave-search',
    defaultServerId: 'brave-search',
    name: 'Brave Search',
    nameAr: 'بحث Brave',
    description: 'Web search for medical device safety recalls, service advisories, and public manufacturer specs.',
    descriptionAr: 'بحث ويب لاستدعاءات سلامة الأجهزة الطبية والنشرات الفنية للمصنعين.',
    transport: 'stdio',
    allowedTransports: ['stdio'],
    stdioCommand: 'npx',
    stdioBaseArgs: ['-y', '@modelcontextprotocol/server-brave-search'],
    envFields: [
      {
        key: 'BRAVE_API_KEY',
        label: 'Brave Search API Key',
        labelAr: 'مفتاح Brave Search API',
        required: true,
        placeholder: 'BSA...',
      },
    ],
    headerFields: [],
    defaultApprovalRequired: [],
  },
  {
    id: 'firecrawl',
    defaultServerId: 'firecrawl',
    name: 'Firecrawl Web Scraper',
    nameAr: 'استخلاص الويب Firecrawl',
    description: 'Extract clean markdown from manufacturer support portals and technical datasheets.',
    descriptionAr: 'استخلاص صفحات الويب الفنية وكتيبات الشركات بصيغة Markdown نظيفة.',
    transport: 'stdio',
    allowedTransports: ['stdio'],
    stdioCommand: 'npx',
    stdioBaseArgs: ['-y', 'firecrawl-mcp'],
    envFields: [
      {
        key: 'FIRECRAWL_API_KEY',
        label: 'Firecrawl API Key',
        labelAr: 'مفتاح Firecrawl API',
        required: true,
        placeholder: 'fc-...',
      },
    ],
    headerFields: [],
    defaultApprovalRequired: ['firecrawl_crawl'],
  },
  {
    id: 'filesystem',
    defaultServerId: 'filesystem',
    name: 'Filesystem Documents',
    nameAr: 'ملفات النظام المحلية (Filesystem)',
    description: 'Read and browse approved local directories (e.g., knowledge-base or manufacturer manuals folders).',
    descriptionAr: 'قراءة وتصفح المجلدات المحلية المعتمدة (مثل قاعدة المعرفة وكتيبات الصيانة).',
    transport: 'stdio',
    allowedTransports: ['stdio'],
    stdioCommand: 'npx',
    stdioBaseArgs: ['-y', '@modelcontextprotocol/server-filesystem'],
    supportsDirectoryScope: true,
    defaultDirectories: ['./knowledge-base'],
    envFields: [],
    headerFields: [],
    defaultApprovalRequired: ['write_file', 'edit_file', 'move_file', 'create_directory'],
  },
  {
    id: 'brightdata',
    defaultServerId: 'brightdata',
    name: 'Bright Data',
    nameAr: 'Bright Data السحابي',
    description: 'Managed remote web intelligence endpoint via SSE or Streamable HTTP.',
    descriptionAr: 'خادم سحابي لاستخلاص البيانات عبر بروتوكول SSE أو Streamable HTTP.',
    transport: 'sse',
    allowedTransports: ['sse', 'streamable-http'],
    defaultUrl: 'https://mcp.brightdata.com/sse',
    envFields: [],
    headerFields: [
      {
        key: 'authorization',
        label: 'Authorization Header',
        labelAr: 'ترويسة المصادقة (Authorization)',
        required: true,
        placeholder: 'Bearer ...',
      },
    ],
    defaultApprovalRequired: [],
  },
  {
    id: 'custom-remote',
    defaultServerId: 'custom-mcp',
    name: 'Custom Remote MCP Server',
    nameAr: 'خادم MCP بعيد مخصص',
    description: 'Connect any external MCP-compliant HTTP/SSE server endpoint.',
    descriptionAr: 'ربط أي خادم MCP خارجي متوافق عبر Streamable HTTP أو SSE.',
    transport: 'streamable-http',
    allowedTransports: ['streamable-http', 'sse'],
    defaultUrl: '',
    envFields: [],
    headerFields: [
      {
        key: 'authorization',
        label: 'Authorization Header (Optional)',
        labelAr: 'ترويسة المصادقة (اختياري)',
        required: false,
        placeholder: 'Bearer ...',
      },
    ],
    defaultApprovalRequired: [],
  },
] as const;

export function getMCPPreset(presetId: string): MCPServerPreset | undefined {
  return MCP_SERVER_PRESETS.find((p) => p.id === presetId);
}
