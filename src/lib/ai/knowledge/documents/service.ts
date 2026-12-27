/**
 * BEMMS AI — Unified Document Knowledge Service
 *
 * Indexes and searches both:
 *   1. Git-tracked Markdown documents in `knowledge-base/*.md`
 *   2. PostgreSQL-persisted PDF manuals & documents (`ai_knowledge_documents` + `ai_knowledge_nodes`)
 *
 * Architecture (Hybrid Vectorless PageIndex):
 *   Markdown / PDF → Tree Builder → Unified In-Memory Index →
 *     Stage 1: Deterministic keyword + error-code + equipment filter
 *     Stage 2: Tree-outline reasoning via `document.get` (nodes + summaries + pages)
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'fs';
import { join, relative, extname } from 'path';
import { getLogger } from '@/lib/logger';
import { parseDocument } from './parser';
import { loadKnowledgeDocumentsFromDb } from './db-store';
import type {
  IndexedDocument,
  DocumentSearchParams,
  DocumentSearchResult,
  DocumentSearchMatch,
  DocumentListItem,
  DocumentSection,
  DocumentTreeOutlineItem,
} from './types';

const log = getLogger('ai:documents');

// ── Configuration ─────────────────────────────────────────────────────────────

function getKnowledgeBasePath(): string {
  return join(process.cwd(), 'knowledge-base');
}

const MAX_SECTION_CONTENT = 2400;
const DEFAULT_SEARCH_LIMIT = 10;
const DB_SYNC_TTL_MS = 15_000;

// ── In-Memory Document Index ──────────────────────────────────────────────────

let documentIndex: Map<string, IndexedDocument> = new Map();
let isIndexed = false;
let lastDbSyncAt = 0;

/**
 * Build the synchronous disk index by scanning all `.md` files in `knowledge-base/`.
 * Preserves existing DB-backed documents currently in memory if any.
 */
export function buildIndex(): void {
  const basePath = getKnowledgeBasePath();
  const newIndex = new Map<string, IndexedDocument>();

  // Preserve DB-backed documents already hydrated into memory
  for (const [id, doc] of documentIndex.entries()) {
    if (doc.storageBackend === 'database') {
      newIndex.set(id, doc);
    }
  }

  if (!existsSync(basePath)) {
    log.warn(`Knowledge base directory not found: ${basePath}`);
    documentIndex = newIndex;
    isIndexed = true;
    return;
  }

  const files = findMarkdownFiles(basePath);

  for (const filePath of files) {
    try {
      const rawContent = readFileSync(filePath, 'utf-8');
      const id = relative(basePath, filePath).replace(/\\/g, '/');

      if (id.toLowerCase() === 'readme.md') continue;

      const doc = parseDocument(rawContent, filePath, id);
      newIndex.set(id, doc);

      log.debug(`Indexed markdown document: ${doc.metadata.title}`, {
        sections: doc.sections.length,
        category: doc.metadata.category,
      });
    } catch (error: unknown) {
      log.error(`Failed to index document ${filePath}: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  documentIndex = newIndex;
  isIndexed = true;

  log.info(`Document index built: ${newIndex.size} total documents`);
}

/**
 * Hydrate persisted DB documents (PDF manuals & DB docs) + disk markdown into memory.
 * Safe in test/offline environments — falls back to disk markdown if DB is unavailable.
 */
export async function ensureUnifiedIndex(forceRefresh = false): Promise<void> {
  if (!isIndexed || forceRefresh) {
    buildIndex();
  }

  if (!forceRefresh && lastDbSyncAt > 0 && Date.now() - lastDbSyncAt < DB_SYNC_TTL_MS) {
    return;
  }

  const dbDocs = await loadKnowledgeDocumentsFromDb();

  if (forceRefresh) {
    for (const [id, doc] of documentIndex.entries()) {
      if (doc.storageBackend === 'database') {
        documentIndex.delete(id);
      }
    }
  }

  for (const doc of dbDocs) {
    documentIndex.set(doc.id, doc);
  }

  lastDbSyncAt = Date.now();
}

/**
 * Immediately cache or update a DB-backed document without waiting for TTL.
 */
export function upsertCachedDocument(doc: IndexedDocument): void {
  ensureIndexed();
  documentIndex.set(doc.id, doc);
  lastDbSyncAt = Date.now();
}

/**
 * Immediately remove a document from the in-memory index cache.
 */
export function removeCachedDocument(documentId: string): void {
  documentIndex.delete(documentId);
  lastDbSyncAt = Date.now();
}

function findMarkdownFiles(dirPath: string): string[] {
  const results: string[] = [];

  if (!existsSync(dirPath)) return results;

  const entries = readdirSync(dirPath);

  for (const entry of entries) {
    const fullPath = join(dirPath, entry);
    const stat = statSync(fullPath);

    if (stat.isDirectory()) {
      results.push(...findMarkdownFiles(fullPath));
    } else if (stat.isFile() && extname(entry).toLowerCase() === '.md') {
      results.push(fullPath);
    }
  }

  return results;
}

function ensureIndexed(): void {
  if (!isIndexed) {
    buildIndex();
  }
}

/**
 * Invalidate both disk and DB caches so the index rebuilds cleanly on next access.
 */
export function invalidateIndex(): void {
  documentIndex.clear();
  isIndexed = false;
  lastDbSyncAt = 0;
  log.debug('Document index invalidated');
}

function isDocumentVisibleToOrg(doc: IndexedDocument, organizationId?: string | null): boolean {
  if (!doc.organizationId) return true; // System-wide / shared document
  if (!organizationId) return false;
  return doc.organizationId === organizationId;
}

// ── Search ────────────────────────────────────────────────────────────────────

/**
 * Stage-1 Hybrid Search across markdown sections and PDF PageIndex nodes.
 *
 * Weights:
 *   title (+5), keywords/equipment/manufacturer/model (+3),
 *   exact technical code/model match (+4), heading/path (+2),
 *   PageIndex node summary (+2), content (+1).
 */
export function searchDocuments(params: DocumentSearchParams): DocumentSearchResult {
  ensureIndexed();

  const limit = params.limit ?? DEFAULT_SEARCH_LIMIT;
  const allMatches: DocumentSearchMatch[] = [];

  const searchTerms = params.text ? tokenizeQuery(params.text) : [];

  for (const doc of documentIndex.values()) {
    if (!isDocumentVisibleToOrg(doc, params.organizationId)) {
      continue;
    }

    if (params.category && doc.metadata.category !== params.category) {
      continue;
    }

    if (params.equipmentType) {
      const equipLower = params.equipmentType.toLowerCase();
      const hasMatch = doc.metadata.equipmentTypes.some(
        (et) => et.toLowerCase().includes(equipLower) || equipLower.includes(et.toLowerCase()),
      );
      if (!hasMatch && doc.metadata.equipmentTypes.length > 0) {
        continue;
      }
    }

    if (searchTerms.length === 0) {
      const introSection = doc.sections[0];
      if (introSection) {
        allMatches.push({
          documentId: doc.id,
          documentTitle: doc.metadata.title,
          category: doc.metadata.category,
          sourceType: doc.sourceType ?? 'markdown',
          sectionIndex: introSection.index,
          nodeId: introSection.nodeId,
          sectionHeading: introSection.heading,
          headingPath: introSection.headingPath,
          pageStart: introSection.pageStart ?? null,
          pageEnd: introSection.pageEnd ?? null,
          summary: introSection.summary,
          content: truncateContent(introSection.content),
          score: 1,
          matchedTerms: [],
        });
      }
      continue;
    }

    for (const section of doc.sections) {
      const { score, matchedTerms } = scoreSection(doc, section, searchTerms);

      if (score > 0) {
        allMatches.push({
          documentId: doc.id,
          documentTitle: doc.metadata.title,
          category: doc.metadata.category,
          sourceType: doc.sourceType ?? 'markdown',
          sectionIndex: section.index,
          nodeId: section.nodeId,
          sectionHeading: section.heading,
          headingPath: section.headingPath,
          pageStart: section.pageStart ?? null,
          pageEnd: section.pageEnd ?? null,
          summary: section.summary,
          content: truncateContent(section.content),
          score,
          matchedTerms,
        });
      }
    }
  }

  allMatches.sort((a, b) => b.score - a.score);

  const perDocCount = new Map<string, number>();
  const results: DocumentSearchMatch[] = [];

  for (const match of allMatches) {
    const count = perDocCount.get(match.documentId) || 0;
    if (count < 2) {
      results.push(match);
      perDocCount.set(match.documentId, count + 1);
    }
    if (results.length >= limit) break;
  }

  const documentsMatched = new Set(results.map((r) => r.documentId)).size;

  return {
    results,
    totalMatches: allMatches.length,
    documentsMatched,
  };
}

// ── Scoring ───────────────────────────────────────────────────────────────────

function matchesTerm(text: string, termLower: string): boolean {
  if (!text || !termLower) return false;
  // For short plain terms (<= 3 chars, like "hi", "pm", "ct", "ac"), require
  // word boundaries so they do not spuriously match inside words ("this", "which", "machine").
  if (termLower.length <= 3 && !/[\s-]/.test(termLower)) {
    const escaped = termLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordBoundaryRe = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'u');
    return wordBoundaryRe.test(text);
  }
  return text.includes(termLower);
}

function scoreSection(
  doc: IndexedDocument,
  section: DocumentSection,
  searchTerms: string[],
): { score: number; matchedTerms: string[] } {
  let score = 0;
  const matchedTerms: string[] = [];

  const titleLower = doc.metadata.title.toLowerCase();
  const keywordsLower = doc.metadata.keywords.map((k) => k.toLowerCase());
  const equipLower = doc.metadata.equipmentTypes.map((e) => e.toLowerCase());
  const modelMetaLower = `${doc.manufacturer || ''} ${doc.modelNumber || ''}`.toLowerCase().trim();
  const headingLower = `${section.heading} ${section.headingPath}`.toLowerCase();
  const summaryLower = (section.summary || '').toLowerCase();
  const contentLower = section.content.toLowerCase();

  for (const term of searchTerms) {
    const termLower = term.toLowerCase();
    let termScore = 0;

    if (matchesTerm(titleLower, termLower)) {
      termScore += 5;
    }

    if (
      keywordsLower.some((kw) => matchesTerm(kw, termLower) || matchesTerm(termLower, kw)) ||
      equipLower.some((eq) => matchesTerm(eq, termLower) || matchesTerm(termLower, eq)) ||
      (modelMetaLower && matchesTerm(modelMetaLower, termLower))
    ) {
      termScore += 3;
    }

    if (matchesTerm(headingLower, termLower)) {
      termScore += 2;
    }

    if (summaryLower && matchesTerm(summaryLower, termLower)) {
      termScore += 2;
    }

    if (matchesTerm(contentLower, termLower)) {
      termScore += 1;
    }

    // Technical alphanumeric / error-code boost (e.g. "e-204", "mx500", "spo2")
    const looksLikeTechCode = /[a-z]/i.test(termLower) && /\d|-/.test(termLower) && termLower.length >= 3;
    if (
      looksLikeTechCode &&
      (matchesTerm(headingLower, termLower) || matchesTerm(summaryLower, termLower) || matchesTerm(contentLower, termLower))
    ) {
      termScore += 4;
    }

    if (termScore > 0) {
      score += termScore;
      matchedTerms.push(term);
    }
  }

  return { score, matchedTerms };
}

function tokenizeQuery(text: string): string[] {
  const phrases: string[] = [];
  const withoutQuotes = text.replace(/"([^"]+)"/g, (_, phrase) => {
    phrases.push(phrase.trim());
    return '';
  });

  const words = withoutQuotes
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((w) => w.length > 1)
    .filter((w) => !STOP_WORDS.has(w));

  return [...phrases, ...words];
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'as',
  'it', 'its', 'this', 'that', 'and', 'or', 'but', 'not', 'if', 'then',
  'do', 'does', 'did', 'has', 'have', 'had', 'can', 'could', 'will',
  'would', 'should', 'may', 'might', 'shall', 'must',
  'what', 'which', 'who', 'whom', 'how', 'when', 'where', 'why',
  'me', 'my', 'we', 'our', 'you', 'your', 'he', 'she', 'they', 'them',
]);

// ── Get / Outline / List ──────────────────────────────────────────────────────

export function getDocument(
  documentId: string,
  organizationId?: string | null,
): IndexedDocument | undefined {
  ensureIndexed();
  const doc = documentIndex.get(documentId);
  if (!doc) return undefined;
  if (organizationId !== undefined && !isDocumentVisibleToOrg(doc, organizationId)) {
    return undefined;
  }
  return doc;
}

export function getDocumentSection(
  documentId: string,
  sectionIndex: number,
  organizationId?: string | null,
): { document: IndexedDocument; section: DocumentSection } | undefined {
  const doc = getDocument(documentId, organizationId);
  if (!doc) return undefined;

  const section = doc.sections[sectionIndex];
  if (!section) return undefined;

  return { document: doc, section };
}

export function getDocumentNode(
  documentId: string,
  nodeId: string,
  organizationId?: string | null,
): { document: IndexedDocument; section: DocumentSection; children: DocumentSection[] } | undefined {
  const doc = getDocument(documentId, organizationId);
  if (!doc) return undefined;

  const section = doc.sections.find((s) => s.nodeId === nodeId);
  if (!section) return undefined;

  const children = doc.sections.filter((s) => s.parentNodeId === nodeId);
  return { document: doc, section, children };
}

export function getDocumentTreeOutline(
  documentId: string,
  organizationId?: string | null,
): DocumentTreeOutlineItem[] | undefined {
  const doc = getDocument(documentId, organizationId);
  if (!doc) return undefined;

  return doc.sections.map((s) => ({
    index: s.index,
    nodeId: s.nodeId || String(s.index + 1).padStart(4, '0'),
    parentNodeId: s.parentNodeId ?? null,
    heading: s.heading,
    headingPath: s.headingPath,
    depth: s.depth,
    pageStart: s.pageStart ?? null,
    pageEnd: s.pageEnd ?? null,
    summary: s.summary,
    wordCount: s.wordCount,
  }));
}

export function listDocuments(
  category?: string,
  organizationId?: string | null,
): DocumentListItem[] {
  ensureIndexed();

  const items: DocumentListItem[] = [];

  for (const doc of documentIndex.values()) {
    if (organizationId !== undefined && !isDocumentVisibleToOrg(doc, organizationId)) {
      continue;
    }
    if (category && doc.metadata.category !== category) {
      continue;
    }

    const totalWords = doc.sections.reduce((sum, s) => sum + s.wordCount, 0);

    items.push({
      id: doc.id,
      dbId: doc.dbId,
      title: doc.metadata.title,
      category: doc.metadata.category,
      equipmentTypes: doc.metadata.equipmentTypes,
      sectionCount: doc.sections.length,
      totalWords,
      lastUpdated: doc.metadata.lastUpdated,
      sourceType: doc.sourceType ?? 'markdown',
      storageBackend: doc.storageBackend ?? 'filesystem',
      manufacturer: doc.manufacturer ?? null,
      modelNumber: doc.modelNumber ?? null,
      pageCount: doc.pageCount ?? null,
      indexMode: doc.indexMode ?? 'markdown_headings',
      ingestionStatus: doc.ingestionStatus ?? 'ready',
      ingestionWarning: doc.ingestionWarning ?? null,
      hasDownloadableFile: doc.hasDownloadableFile ?? false,
      hasAiSummaries: doc.indexMode === 'ai_tree',
    });
  }

  items.sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));

  return items;
}

export function getDocumentCount(organizationId?: string | null): number {
  ensureIndexed();
  if (organizationId === undefined) {
    return documentIndex.size;
  }
  let count = 0;
  for (const doc of documentIndex.values()) {
    if (isDocumentVisibleToOrg(doc, organizationId)) count++;
  }
  return count;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function truncateContent(content: string): string {
  if (content.length <= MAX_SECTION_CONTENT) return content;
  return content.slice(0, MAX_SECTION_CONTENT) + '\n\n… (truncated)';
}
