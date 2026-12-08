/**
 * BEMMS AI — Document Parser
 *
 * Parses markdown files with YAML frontmatter into structured documents
 * with section-level chunks for search and retrieval.
 */

import type {
  DocumentMetadata,
  DocumentCategory,
  DocumentSection,
  IndexedDocument,
} from './types';

// ── Frontmatter parsing ───────────────────────────────────────────────────────

const FRONTMATTER_REGEX = /^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/;

/**
 * Parse YAML frontmatter from a markdown string.
 * Uses a simple key-value parser (no external YAML dependency needed).
 */
export function parseFrontmatter(content: string): {
  metadata: DocumentMetadata;
  body: string;
} {
  const normalizedContent = content.replace(/\r\n?/g, '\n');
  const match = normalizedContent.match(FRONTMATTER_REGEX);

  if (!match) {
    return {
      metadata: {
        title: 'Untitled Document',
        category: 'reference',
        equipmentTypes: [],
        keywords: [],
        author: 'Unknown',
        lastUpdated: '',
      },
      body: normalizedContent,
    };
  }

  const [, frontmatterRaw, body] = match;
  const metadata = parseFrontmatterYaml(frontmatterRaw);

  return { metadata, body };
}

/**
 * Simple YAML-like parser for frontmatter fields.
 * Handles: strings, arrays (bracket and dash syntax), dates.
 */
function parseFrontmatterYaml(raw: string): DocumentMetadata {
  const lines = raw.split('\n');
  const data: Record<string, string | string[]> = {};

  for (const line of lines) {
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const key = line.slice(0, colonIdx).trim();
    let value = line.slice(colonIdx + 1).trim();

    // Strip surrounding quotes
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    // Parse bracket arrays: [item1, item2, item3]
    if (value.startsWith('[') && value.endsWith(']')) {
      const inner = value.slice(1, -1);
      data[key] = inner
        .split(',')
        .map((item) => item.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else {
      data[key] = value;
    }
  }

  return {
    title: (data.title as string) || 'Untitled Document',
    category: (data.category as DocumentCategory) || 'reference',
    equipmentTypes: Array.isArray(data.equipment_types) ? data.equipment_types : [],
    keywords: Array.isArray(data.keywords) ? data.keywords : [],
    author: (data.author as string) || 'Unknown',
    lastUpdated: (data.last_updated as string) || '',
  };
}

// ── Section splitting ─────────────────────────────────────────────────────────

const HEADING_REGEX = /^(#{1,6})\s+(.+?)\s*$/;

/**
 * Split markdown body into sections by headings.
 * Each section includes its heading, depth, content, and a hierarchical heading path.
 */
export function splitIntoSections(body: string): DocumentSection[] {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const sections: DocumentSection[] = [];
  const headingStack: Array<{ text: string; depth: number }> = [];

  let currentHeading = '';
  let currentDepth = 0;
  let currentContent: string[] = [];
  let sectionIndex = 0;

  function flushSection(): void {
    const content = currentContent.join('\n').trim();
    if (content || currentHeading) {
      sections.push({
        index: sectionIndex++,
        heading: currentHeading || '(Introduction)',
        depth: currentDepth,
        headingPath: buildHeadingPath(headingStack, currentHeading, currentDepth),
        content,
        wordCount: content.split(/\s+/).filter(Boolean).length,
      });
    }
    currentContent = [];
  }

  for (const line of lines) {
    const headingMatch = line.match(HEADING_REGEX);

    if (headingMatch) {
      // Flush previous section
      flushSection();

      const depth = headingMatch[1].length;
      const text = headingMatch[2].trim();

      // Update heading stack: pop everything at the same or deeper level
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].depth >= depth) {
        headingStack.pop();
      }
      headingStack.push({ text, depth });

      currentHeading = text;
      currentDepth = depth;
    } else {
      currentContent.push(line);
    }
  }

  // Flush last section
  flushSection();

  return sections;
}

/**
 * Build a hierarchical heading path like "Parent > Child > Current".
 */
function buildHeadingPath(
  stack: Array<{ text: string; depth: number }>,
  currentHeading: string,
  _currentDepth: number,
): string {
  if (!currentHeading) return '(Introduction)';

  const path = stack.map((h) => h.text);
  // If the current heading is the last in the stack, the path already includes it
  if (path[path.length - 1] !== currentHeading) {
    path.push(currentHeading);
  }
  return path.join(' > ');
}

// ── Full document parsing ─────────────────────────────────────────────────────

/**
 * Parse a complete markdown document from raw content and file path.
 */
export function parseDocument(rawContent: string, filePath: string, id: string): IndexedDocument {
  const { metadata, body } = parseFrontmatter(rawContent);
  const sections = splitIntoSections(body);

  return {
    id,
    filePath,
    metadata,
    sections,
    rawContent,
  };
}
