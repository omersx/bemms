/**
 * BEMMS AI — SKILL.md Parser & Serializer
 *
 * Supports importing/exporting declarative AI skills using standard
 * YAML frontmatter + Markdown prompt instructions.
 */

import type { SkillContextType, SkillDefinition } from './types';

const VALID_CONTEXTS = new Set<SkillContextType>([
  'device',
  'ticket',
  'maintenance_task',
  'department',
  'general',
]);

export interface ParsedSkillMarkdown {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  triggerKeywords: string[];
  relevantContextTypes: SkillContextType[];
  requiredTools: string[];
  systemPromptAddition: string;
}

export function slugifySkillId(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/\.(md|markdown)$/i, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'custom-skill'
  );
}

function parseYamlFrontmatterBlock(raw: string): Record<string, string | string[]> {
  const lines = raw.split('\n');
  const data: Record<string, string | string[]> = {};
  let currentListKey: string | null = null;

  for (const line of lines) {
    const listMatch = line.match(/^\s*-\s+(.+?)\s*$/);
    if (listMatch && currentListKey) {
      const existing = Array.isArray(data[currentListKey]) ? (data[currentListKey] as string[]) : [];
      existing.push(listMatch[1].replace(/^["']|["']$/g, '').trim());
      data[currentListKey] = existing;
      continue;
    }

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) {
      currentListKey = null;
      continue;
    }

    const key = line.slice(0, colonIdx).trim();
    let value = line.slice(colonIdx + 1).trim();

    if (!value) {
      currentListKey = key;
      data[key] = [];
      continue;
    }

    currentListKey = null;

    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    if (value.startsWith('[') && value.endsWith(']')) {
      data[key] = value
        .slice(1, -1)
        .split(',')
        .map((v) => v.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else {
      data[key] = value;
    }
  }

  return data;
}

function toStringArray(val: string | string[] | undefined): string[] {
  if (!val) return [];
  if (Array.isArray(val)) return val.map((s) => s.trim()).filter(Boolean);
  return val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Parse a `SKILL.md` file (with optional YAML frontmatter) into a declarative Skill payload.
 */
export function parseSkillMarkdown(rawContent: string, fallbackFileName?: string): ParsedSkillMarkdown {
  const normalized = rawContent.replace(/\r\n?/g, '\n').trim();
  const fmMatch = normalized.match(/^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/);

  const fm = fmMatch ? parseYamlFrontmatterBlock(fmMatch[1]) : {};
  const body = (fmMatch ? fmMatch[2] : normalized).trim();

  // Extract heading fallback if name isn't explicitly set in frontmatter
  const headingMatch = body.match(/^#{1,3}\s+(.+?)\s*$/m);
  const rawName =
    (typeof fm.name === 'string' && fm.name) ||
    (typeof fm.title === 'string' && fm.title) ||
    headingMatch?.[1] ||
    fallbackFileName?.replace(/\.(md|markdown)$/i, '').replace(/[-_]+/g, ' ') ||
    'Custom Skill';

  const rawId =
    (typeof fm.id === 'string' && fm.id) ||
    (typeof fm.slug === 'string' && fm.slug) ||
    slugifySkillId(fallbackFileName || rawName);

  const rawDesc =
    (typeof fm.description === 'string' && fm.description) ||
    `${rawName} engineering workflow`;

  const triggerKeywords = toStringArray(fm.trigger_keywords ?? fm.triggerKeywords ?? fm.keywords);
  const contextsRaw = toStringArray(fm.relevant_contexts ?? fm.relevantContextTypes ?? fm.contexts);
  const relevantContextTypes = contextsRaw.filter((c): c is SkillContextType =>
    VALID_CONTEXTS.has(c as SkillContextType),
  );

  const requiredTools = toStringArray(fm.required_tools ?? fm.requiredTools ?? fm.tools);
  const enabledStr = typeof fm.enabled === 'string' ? fm.enabled.toLowerCase() : 'true';

  return {
    id: slugifySkillId(rawId),
    name: rawName.trim().slice(0, 100),
    description: rawDesc.trim().slice(0, 300),
    enabled: enabledStr !== 'false',
    triggerKeywords: triggerKeywords.length > 0 ? triggerKeywords : [rawName.toLowerCase()],
    relevantContextTypes: relevantContextTypes.length > 0 ? relevantContextTypes : ['device', 'general'],
    requiredTools,
    systemPromptAddition: body,
  };
}

/**
 * Serialize a SkillDefinition into portable `SKILL.md` format with YAML frontmatter.
 */
export function serializeSkillMarkdown(skill: SkillDefinition): string {
  const esc = (s: string) => s.replace(/"/g, "'").replace(/[\r\n]+/g, ' ').trim();
  const listFmt = (items: string[]) => `[${items.map((i) => `"${esc(i)}"`).join(', ')}]`;

  return [
    '---',
    `id: "${esc(skill.id)}"`,
    `name: "${esc(skill.name)}"`,
    `description: "${esc(skill.description)}"`,
    `enabled: ${skill.enabled !== false}`,
    `trigger_keywords: ${listFmt(skill.triggerKeywords)}`,
    `relevant_contexts: ${listFmt(skill.relevantContextTypes)}`,
    `required_tools: ${listFmt(skill.requiredTools)}`,
    '---',
    '',
    skill.systemPromptAddition.trim(),
    '',
  ].join('\n');
}
