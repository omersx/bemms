/**
 * BEMMS AI — PageIndex-Style Hierarchical Tree Builder
 *
 * Converts extracted PDF pages + bookmark outlines (or unstructured PDF text)
 * into a navigable hierarchical node tree with:
 *   - Stable hierarchical node IDs (`nodeId`, `parentNodeId`)
 *   - Exact PDF page ranges (`pageStart`..`pageEnd`)
 *   - Concise per-node summaries (fast LLM slot when configured, or deterministic fallback)
 *   - Unbounded section splitting so huge chapters never exceed retrieval limits
 */

import type {
  DocumentIndexMode,
  DocumentSection,
} from './types';
import type { PDFExtractionResult, PDFOutlineNode, PDFPageContent } from './pdf-extractor';
import { buildExtractiveSummary, formatNodeId } from './parser';
import { hydrateRuntimeAIConfig } from '../../settings/runtime-config';
import { resolveProviderForMessage } from '../../routing/resolve';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:documents:tree-builder');

const MAX_WORDS_PER_NODE = 1200;
const FALLBACK_WINDOW_WORDS = 800;
const AI_SUMMARY_BATCH_SIZE = 12;
const MAX_NODES_FOR_AI_SUMMARY = 60;

export interface TreeBuildResult {
  sections: DocumentSection[];
  indexMode: DocumentIndexMode;
  hasAiSummaries: boolean;
  rawContent: string;
}

interface FlatOutlineRef {
  title: string;
  depth: number;
  pageStart: number;
  parentOrderIdx: number | null;
  headingPath: string;
}

/**
 * Build concatenated page text preserving explicit page markers for raw preview.
 */
export function buildRawPagesText(pages: PDFPageContent[]): string {
  return pages
    .map((p) => `--- Page ${p.pageNumber} ---\n${p.text || '(No selectable text on this page)'}`)
    .join('\n\n');
}

/**
 * Flatten a recursive PDF outline into depth-first nodes with valid page starts.
 */
function flattenOutline(
  nodes: PDFOutlineNode[],
  totalPages: number,
  depth = 1,
  parentOrderIdx: number | null = null,
  ancestors: string[] = [],
  lastKnownPage = 1,
): FlatOutlineRef[] {
  const flat: FlatOutlineRef[] = [];
  let runningPage = lastKnownPage;

  for (const node of nodes) {
    const pageStart = node.pageNumber
      ? Math.min(Math.max(1, node.pageNumber), Math.max(1, totalPages))
      : runningPage;
    runningPage = pageStart;

    const path = [...ancestors, node.title];
    const orderIdx = flat.length;
    flat.push({
      title: node.title,
      depth: Math.min(depth, 6),
      pageStart,
      parentOrderIdx,
      headingPath: path.join(' > '),
    });

    if (node.children.length > 0) {
      const children = flattenOutline(
        node.children,
        totalPages,
        depth + 1,
        orderIdx,
        path,
        pageStart,
      );
      // Adjust parentOrderIdx relative to outer array when nested
      const offset = flat.length;
      for (let i = 0; i < children.length; i++) {
        const c = children[i];
        flat.push({
          ...c,
          parentOrderIdx: c.parentOrderIdx === orderIdx ? orderIdx : c.parentOrderIdx !== null ? offset + c.parentOrderIdx : orderIdx,
        });
      }
      if (children.length > 0) {
        runningPage = Math.max(runningPage, children[children.length - 1].pageStart);
      }
    }
  }

  return flat;
}

/**
 * Split oversized text into word-bounded parts while keeping page tracking.
 */
function splitLongContent(content: string, maxWords = MAX_WORDS_PER_NODE): string[] {
  const words = content.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return [content];

  const paragraphs = content.split(/\n{2,}/);
  const chunks: string[] = [];
  let current: string[] = [];
  let currentWords = 0;

  for (const para of paragraphs) {
    const pWords = para.split(/\s+/).filter(Boolean).length;
    if (currentWords > 0 && currentWords + pWords > maxWords) {
      chunks.push(current.join('\n\n'));
      current = [para];
      currentWords = pWords;
    } else {
      current.push(para);
      currentWords += pWords;
    }
  }
  if (current.length > 0) {
    chunks.push(current.join('\n\n'));
  }

  // Fallback hard split if a single paragraph exceeded maxWords
  const finalChunks: string[] = [];
  for (const chunk of chunks) {
    const cWords = chunk.split(/\s+/).filter(Boolean);
    if (cWords.length <= maxWords * 1.4) {
      finalChunks.push(chunk);
    } else {
      for (let i = 0; i < cWords.length; i += maxWords) {
        finalChunks.push(cWords.slice(i, i + maxWords).join(' '));
      }
    }
  }
  return finalChunks;
}

/**
 * Strategy 1: Build tree from embedded PDF outline bookmarks.
 */
function buildFromOutline(extraction: PDFExtractionResult): DocumentSection[] {
  const totalPages = Math.max(1, extraction.totalPages);
  const flatOutline = flattenOutline(extraction.outline, totalPages);
  if (flatOutline.length === 0) return [];

  const sections: DocumentSection[] = [];
  const orderToNodeId = new Map<number, string>();

  // Assign pageEnd based on next bookmark page (keeping same page when sibling headings share a page)
  for (let i = 0; i < flatOutline.length; i++) {
    const item = flatOutline[i];
    const nextItem = flatOutline[i + 1];
    const pageEnd = nextItem
      ? Math.max(item.pageStart, nextItem.pageStart > item.pageStart ? nextItem.pageStart - 1 : item.pageStart)
      : totalPages;

    const pageSlice = extraction.pages.filter(
      (p) => p.pageNumber >= item.pageStart && p.pageNumber <= pageEnd,
    );
    const fullText = pageSlice.map((p) => p.text).filter(Boolean).join('\n\n');
    const parts = splitLongContent(fullText || '');

    const parentNodeId = item.parentOrderIdx !== null ? orderToNodeId.get(item.parentOrderIdx) ?? null : null;

    parts.forEach((partText, partIdx) => {
      const idx = sections.length;
      const nodeId = formatNodeId(idx);
      if (partIdx === 0) {
        orderToNodeId.set(i, nodeId);
      }

      const heading = parts.length > 1 ? `${item.title} (Part ${partIdx + 1}/${parts.length})` : item.title;
      const headingPath = parts.length > 1 ? `${item.headingPath} (Part ${partIdx + 1})` : item.headingPath;

      sections.push({
        index: idx,
        nodeId,
        parentNodeId: partIdx === 0 ? parentNodeId : orderToNodeId.get(i) ?? parentNodeId,
        heading,
        depth: partIdx === 0 ? item.depth : Math.min(6, item.depth + 1),
        headingPath,
        pageStart: item.pageStart,
        pageEnd,
        summary: buildExtractiveSummary(partText, heading),
        content: partText,
        wordCount: partText.split(/\s+/).filter(Boolean).length,
      });
    });
  }

  return sections;
}

// Heading heuristics for PDFs without bookmarks:
// - Markdown headings: "# Title"
// - Numbered sections: "1. Safety", "2.3.1 Alarm Codes", "4-2 Calibration"
// - Keyword chapters: "CHAPTER 4: ...", "SECTION 2 - ...", "APPENDIX A ..."
const NUMBERED_HEADING_RE = /^(\d+(?:\.\d+){0,3})[\s.\-:]+([A-Z][^\n]{2,90})$/;
const CHAPTER_HEADING_RE = /^(?:CHAPTER|SECTION|APPENDIX|PART)\s+[A-Z0-9]+(?:[\s:\-.]+.+)?$/i;
const MARKDOWN_HEADING_RE = /^(#{1,6})\s+(.+?)\s*$/;

interface DetectedHeading {
  title: string;
  depth: number;
}

function detectPdfHeading(line: string): DetectedHeading | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 100 || trimmed.length < 3) return null;

  const md = trimmed.match(MARKDOWN_HEADING_RE);
  if (md) {
    return { title: md[2].trim(), depth: md[1].length };
  }

  if (CHAPTER_HEADING_RE.test(trimmed)) {
    return { title: trimmed, depth: 1 };
  }

  const numbered = trimmed.match(NUMBERED_HEADING_RE);
  if (numbered) {
    // Skip dates or table data lines ending with punctuation/units
    if (/[;,.]$/.test(numbered[2])) return null;
    const dotCount = numbered[1].split('.').length;
    return { title: `${numbered[1]} ${numbered[2].trim()}`, depth: Math.min(4, dotCount) };
  }

  // Short ALL-CAPS standalone heading lines (excluding single codes or symbols)
  if (
    trimmed.length >= 5 &&
    trimmed.length <= 65 &&
    /[A-Z]{3}/.test(trimmed) &&
    trimmed === trimmed.toUpperCase() &&
    !/[0-9]{4,}|[=<>]/.test(trimmed)
  ) {
    return { title: trimmed, depth: 1 };
  }

  return null;
}

/**
 * Strategy 2: Build tree from heading heuristics across extracted pages.
 */
function buildFromPageHeuristics(pages: PDFPageContent[]): DocumentSection[] {
  interface RawBlock {
    heading: string;
    depth: number;
    pageStart: number;
    pageEnd: number;
    lines: string[];
  }

  const blocks: RawBlock[] = [];
  let current: RawBlock = {
    heading: 'Overview & Front Matter',
    depth: 1,
    pageStart: 1,
    pageEnd: 1,
    lines: [],
  };

  for (const page of pages) {
    const lines = page.text.split('\n');
    for (const line of lines) {
      const detected = detectPdfHeading(line);
      if (detected) {
        if (current.lines.join('\n').trim().length > 0 || blocks.length > 0) {
          blocks.push(current);
        }
        current = {
          heading: detected.title,
          depth: detected.depth,
          pageStart: page.pageNumber,
          pageEnd: page.pageNumber,
          lines: [],
        };
      } else {
        current.lines.push(line);
        current.pageEnd = page.pageNumber;
      }
    }
  }

  if (current.lines.join('\n').trim().length > 0 || blocks.length === 0) {
    blocks.push(current);
  }

  // If fewer than 2 headings were detected in a multi-page doc, fall back to page-window chunking
  if (blocks.length < 2 && pages.length > 1) {
    return buildPageWindows(pages);
  }

  const sections: DocumentSection[] = [];
  const stack: Array<{ title: string; depth: number; nodeId: string }> = [];

  for (const block of blocks) {
    const text = block.lines.join('\n').trim();
    if (!text && sections.length > 0) continue;

    while (stack.length > 0 && stack[stack.length - 1].depth >= block.depth) {
      stack.pop();
    }
    const parent = stack.length > 0 ? stack[stack.length - 1] : null;
    const baseHeadingPath = [...stack.map((s) => s.title), block.heading].join(' > ');

    const parts = splitLongContent(text);
    let primaryNodeId: string | null = null;

    parts.forEach((partText, partIdx) => {
      const idx = sections.length;
      const nodeId = formatNodeId(idx);
      if (partIdx === 0) {
        primaryNodeId = nodeId;
        stack.push({ title: block.heading, depth: block.depth, nodeId });
      }

      const heading = parts.length > 1 ? `${block.heading} (Part ${partIdx + 1}/${parts.length})` : block.heading;
      const headingPath = parts.length > 1 ? `${baseHeadingPath} (Part ${partIdx + 1})` : baseHeadingPath;

      sections.push({
        index: idx,
        nodeId,
        parentNodeId: partIdx === 0 ? (parent ? parent.nodeId : null) : primaryNodeId,
        heading,
        depth: partIdx === 0 ? block.depth : Math.min(6, block.depth + 1),
        headingPath,
        pageStart: block.pageStart,
        pageEnd: block.pageEnd,
        summary: buildExtractiveSummary(partText, heading),
        content: partText,
        wordCount: partText.split(/\s+/).filter(Boolean).length,
      });
    });
  }

  return sections;
}

/**
 * Strategy 3: Deterministic page-window chunks when a PDF has no headings/bookmarks.
 */
function buildPageWindows(pages: PDFPageContent[]): DocumentSection[] {
  const sections: DocumentSection[] = [];
  let windowPages: PDFPageContent[] = [];
  let windowWords = 0;

  const flushWindow = () => {
    if (windowPages.length === 0) return;
    const pageStart = windowPages[0].pageNumber;
    const pageEnd = windowPages[windowPages.length - 1].pageNumber;
    const combined = windowPages.map((p) => p.text).filter(Boolean).join('\n\n');
    const heading = pageStart === pageEnd ? `Page ${pageStart}` : `Pages ${pageStart}–${pageEnd}`;
    const idx = sections.length;

    sections.push({
      index: idx,
      nodeId: formatNodeId(idx),
      parentNodeId: null,
      heading,
      depth: 1,
      headingPath: heading,
      pageStart,
      pageEnd,
      summary: buildExtractiveSummary(combined, heading),
      content: combined,
      wordCount: combined.split(/\s+/).filter(Boolean).length,
    });

    windowPages = [];
    windowWords = 0;
  };

  for (const page of pages) {
    if (windowWords > 0 && windowWords + page.wordCount > FALLBACK_WINDOW_WORDS) {
      flushWindow();
    }
    windowPages.push(page);
    windowWords += page.wordCount;
  }
  flushWindow();

  return sections;
}

/**
 * Build a PageIndex-style tree from an extracted PDF document.
 * Optionally uses the configured `fast` LLM routing slot to enrich node summaries.
 */
export async function buildPdfDocumentTree(
  extraction: PDFExtractionResult,
  options: { title: string; generateAiSummaries?: boolean },
): Promise<TreeBuildResult> {
  const rawContent = buildRawPagesText(extraction.pages);

  if (extraction.isLikelyScanned && extraction.totalWords === 0) {
    const emptySection: DocumentSection = {
      index: 0,
      nodeId: formatNodeId(0),
      parentNodeId: null,
      heading: 'Scanned PDF (No Selectable Text)',
      depth: 1,
      headingPath: 'Scanned PDF (No Selectable Text)',
      pageStart: 1,
      pageEnd: Math.max(1, extraction.totalPages),
      summary: extraction.warning || 'Scanned image-only PDF with no selectable text.',
      content: extraction.warning || 'No selectable text could be extracted from this PDF.',
      wordCount: 0,
    };

    return {
      sections: [emptySection],
      indexMode: 'toc_heuristic',
      hasAiSummaries: false,
      rawContent,
    };
  }

  let indexMode: DocumentIndexMode = 'toc_heuristic';
  let sections: DocumentSection[];

  if (extraction.outline.length >= 2) {
    sections = buildFromOutline(extraction);
    indexMode = 'pdf_outline';
  } else {
    sections = buildFromPageHeuristics(extraction.pages);
    indexMode = 'toc_heuristic';
  }

  let hasAiSummaries = false;
  if (options.generateAiSummaries !== false && sections.length > 0) {
    const enriched = await enrichSectionsWithAISummaries(sections, options.title);
    if (enriched) {
      indexMode = 'ai_tree';
      hasAiSummaries = true;
    }
  }

  return {
    sections,
    indexMode,
    hasAiSummaries,
    rawContent,
  };
}

/**
 * Use the configured `fast` (or default) LLM provider to generate concise
 * 1–2 sentence node summaries for PageIndex-style outline reasoning.
 * Fails gracefully and leaves deterministic extractive summaries untouched if unavailable.
 */
export async function enrichSectionsWithAISummaries(
  sections: DocumentSection[],
  documentTitle: string,
): Promise<boolean> {
  try {
    await hydrateRuntimeAIConfig();
    const routed = resolveProviderForMessage({
      message: `Summarize document sections for ${documentTitle}`,
    });
    if (!routed?.provider) {
      return false;
    }

    const candidates = sections
      .filter((s) => s.wordCount >= 20 && s.nodeId)
      .slice(0, MAX_NODES_FOR_AI_SUMMARY);

    if (candidates.length === 0) return false;

    let anyUpdated = false;

    for (let i = 0; i < candidates.length; i += AI_SUMMARY_BATCH_SIZE) {
      const batch = candidates.slice(i, i + AI_SUMMARY_BATCH_SIZE);
      const itemsPrompt = batch
        .map((s) => {
          const snippet = s.content.slice(0, 700).replace(/\s+/g, ' ').trim();
          const pageTag = s.pageStart ? ` (pp. ${s.pageStart}${s.pageEnd && s.pageEnd !== s.pageStart ? `-${s.pageEnd}` : ''})` : '';
          return `- nodeId: "${s.nodeId}" | heading: "${s.headingPath}"${pageTag}\n  excerpt: "${snippet}"`;
        })
        .join('\n');

      try {
        const res = await routed.provider.generate({
          model: routed.modelId,
          temperature: 0.1,
          maxTokens: 900,
          systemPrompt:
            'You are indexing a biomedical engineering document into a PageIndex hierarchical tree. ' +
            'For each section, write a factual 1-2 sentence summary (max 30 words) describing what procedures, specs, error codes, or safety limits it covers. ' +
            'Return ONLY valid JSON: {"summaries":[{"nodeId":"0001","summary":"..."}]}.',
          messages: [
            {
              role: 'user',
              content: `Document: ${documentTitle}\n\nSections:\n${itemsPrompt}`,
            },
          ],
        });

        const parsed = extractSummaryJson(res.content);
        if (parsed.length > 0) {
          const map = new Map(parsed.map((p) => [p.nodeId, p.summary]));
          for (const sec of batch) {
            const aiSum = sec.nodeId ? map.get(sec.nodeId) : undefined;
            if (aiSum && aiSum.trim().length > 5) {
              sec.summary = aiSum.trim().slice(0, 320);
              anyUpdated = true;
            }
          }
        }
      } catch (err: unknown) {
        log.warn('AI tree summary batch skipped — keeping extractive summaries', {
          error: err instanceof Error ? err.message : 'Unknown error',
        });
      }
    }

    return anyUpdated;
  } catch (err: unknown) {
    log.debug('AI summary enrichment unavailable', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return false;
  }
}

function extractSummaryJson(raw: string): Array<{ nodeId: string; summary: string }> {
  try {
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return [];
    const data = JSON.parse(jsonMatch[0]) as { summaries?: Array<{ nodeId?: unknown; summary?: unknown }> };
    if (!Array.isArray(data.summaries)) return [];
    return data.summaries
      .filter((item) => typeof item.nodeId === 'string' && typeof item.summary === 'string')
      .map((item) => ({ nodeId: item.nodeId as string, summary: item.summary as string }));
  } catch {
    return [];
  }
}
