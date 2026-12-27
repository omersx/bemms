/**
 * BEMMS AI — Pure Markdown Block Parser & URL Safety Helpers
 *
 * Framework-agnostic parser shared by the Copilot UI (`CopilotMarkdown.tsx`)
 * and unit tests without requiring JSX compilation in Node test runners.
 */

export type MarkdownBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'code'; language: string; code: string }
  | { type: 'hr' }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'paragraph'; lines: string[] };

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*$/;
const HR_RE = /^\s*(?:---+|\*\*\*+|___+)\s*$/;
const UL_ITEM_RE = /^\s*[-*•]\s+(.*)$/;
const OL_ITEM_RE = /^\s*\d+[.)]\s+(.*)$/;
const BLOCKQUOTE_RE = /^\s*>\s?(.*)$/;
const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/;

export type MarkdownInlineToken =
  | { type: 'text'; text: string }
  | { type: 'code'; code: string }
  | { type: 'link'; label: MarkdownInlineToken[]; url: string; raw: string }
  | { type: 'boldItalic'; children: MarkdownInlineToken[] }
  | { type: 'bold'; children: MarkdownInlineToken[] }
  | { type: 'strike'; children: MarkdownInlineToken[] }
  | { type: 'italic'; children: MarkdownInlineToken[] };

export const MAX_INLINE_DEPTH = 6;

const INLINE_PATTERN =
  '`([^`\\n]+)`|\\[([^\\]]+)\\]\\(([^)\\s]+)\\)|\\*\\*\\*([^*\\n]+?)\\*\\*\\*|\\*\\*([^*\\n]+?)\\*\\*|__([^_\\n]+?)__|~~([^~\\n]+?)~~|\\*([^*\\n]+?)\\*|(?<![\\p{L}\\p{N}])_([^_\\n]+?)_(?![\\p{L}\\p{N}])';

/**
 * Parse inline markdown into a safe AST.
 *
 * Uses a fresh `RegExp` instance per recursive call so nested formatting
 * (e.g. bold links or italic inside bold) can never reset a shared global
 * regex's `lastIndex` and cause an infinite loop.
 */
export function parseInlineTokens(text: string, depth = 0): MarkdownInlineToken[] {
  if (!text) return [];
  if (depth > MAX_INLINE_DEPTH) {
    return [{ type: 'text', text }];
  }

  const tokens: MarkdownInlineToken[] = [];
  let lastIndex = 0;
  const inlineRe = new RegExp(INLINE_PATTERN, 'gu');

  let match: RegExpExecArray | null;
  while ((match = inlineRe.exec(text)) !== null) {
    if (match[0].length === 0) {
      inlineRe.lastIndex++;
      continue;
    }

    if (match.index > lastIndex) {
      tokens.push({ type: 'text', text: text.slice(lastIndex, match.index) });
    }

    const [full, code, linkLabel, linkUrl, boldItalic, boldStar, boldUnder, strike, italicStar, italicUnder] = match;

    if (code !== undefined) {
      tokens.push({ type: 'code', code });
    } else if (linkLabel !== undefined && linkUrl !== undefined) {
      tokens.push({
        type: 'link',
        label: parseInlineTokens(linkLabel, depth + 1),
        url: linkUrl,
        raw: full,
      });
    } else if (boldItalic !== undefined) {
      tokens.push({ type: 'boldItalic', children: parseInlineTokens(boldItalic, depth + 1) });
    } else if (boldStar !== undefined || boldUnder !== undefined) {
      tokens.push({ type: 'bold', children: parseInlineTokens(boldStar ?? boldUnder ?? '', depth + 1) });
    } else if (strike !== undefined) {
      tokens.push({ type: 'strike', children: parseInlineTokens(strike, depth + 1) });
    } else if (italicStar !== undefined || italicUnder !== undefined) {
      tokens.push({ type: 'italic', children: parseInlineTokens(italicStar ?? italicUnder ?? '', depth + 1) });
    } else {
      tokens.push({ type: 'text', text: full });
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return tokens;
}

/**
 * Allow only safe relative app routes or http(s)/mailto URLs.
 */
export function isSafeHref(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  if (trimmed.startsWith('#')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableStart(lines: string[], index: number): boolean {
  if (index + 1 >= lines.length) return false;
  const headerLine = lines[index];
  const sepLine = lines[index + 1];
  return headerLine.includes('|') && TABLE_SEP_RE.test(sepLine);
}

/**
 * Parse markdown source into block-level nodes.
 */
export function parseMarkdownBlocks(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block (handles unclosed fences during streaming)
    const fenceMatch = line.match(/^\s*```([\w+-]*)\s*$/);
    if (fenceMatch) {
      const language = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    // Heading
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2],
      });
      i++;
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(line)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // GFM Table
    if (isTableStart(lines, i)) {
      const headers = splitTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (BLOCKQUOTE_RE.test(line)) {
      const qLines: string[] = [];
      while (i < lines.length) {
        const m = lines[i].match(BLOCKQUOTE_RE);
        if (!m) break;
        qLines.push(m[1]);
        i++;
      }
      blocks.push({ type: 'blockquote', lines: qLines });
      continue;
    }

    // Unordered list
    if (UL_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = lines[i].match(UL_ITEM_RE);
        if (!m) break;
        items.push(m[1]);
        i++;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list
    if (OL_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = lines[i].match(OL_ITEM_RE);
        if (!m) break;
        items.push(m[1]);
        i++;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Paragraph (consume until blank line or next block opener)
    const pLines: string[] = [];
    while (i < lines.length && lines[i].trim()) {
      const cur = lines[i];
      if (
        pLines.length > 0 &&
        (/^\s*```/.test(cur) ||
          HEADING_RE.test(cur) ||
          HR_RE.test(cur) ||
          BLOCKQUOTE_RE.test(cur) ||
          UL_ITEM_RE.test(cur) ||
          OL_ITEM_RE.test(cur) ||
          isTableStart(lines, i))
      ) {
        break;
      }
      pLines.push(cur);
      i++;
    }
    if (pLines.length > 0) {
      blocks.push({ type: 'paragraph', lines: pLines });
    }
  }

  return blocks;
}
