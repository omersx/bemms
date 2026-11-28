/**
 * BEMMS AI — Document Knowledge Service
 *
 * Indexes and searches markdown documents from the knowledge-base/ directory.
 * Documents are loaded on first access, cached in memory, and refreshed
 * when the index is explicitly invalidated.
 *
 * Architecture:
 *   knowledge-base/*.md → Parser → In-Memory Index → Search/Retrieve
 *
 * No database required — everything is file-based and Git-tracked.
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'fs';
import { join, relative, extname } from 'path';
import { getLogger } from '@/lib/logger';
import { parseDocument } from './parser';
import type {
  IndexedDocument,
  DocumentSearchParams,
  DocumentSearchResult,
  DocumentSearchMatch,
  DocumentListItem,
  DocumentSection,
} from './types';

const log = getLogger('ai:documents');

// ── Configuration ─────────────────────────────────────────────────────────────

/**
 * Root directory for knowledge base documents.
 * Resolved relative to the project root (process.cwd()).
 */
function getKnowledgeBasePath(): string {
  return join(process.cwd(), 'knowledge-base');
}

/** Maximum section content length returned in search results (chars) */
const MAX_SECTION_CONTENT = 2000;

/** Default maximum search results */
const DEFAULT_SEARCH_LIMIT = 10;

// ── In-Memory Document Index ──────────────────────────────────────────────────

let documentIndex: Map<string, IndexedDocument> = new Map();
let isIndexed = false;

/**
 * Build the document index by scanning all .md files in knowledge-base/.
 * Called lazily on first access.
 */
export function buildIndex(): void {
  const basePath = getKnowledgeBasePath();

  if (!existsSync(basePath)) {
    log.warn(`Knowledge base directory not found: ${basePath}`);
    isIndexed = true;
    return;
  }

  const newIndex = new Map<string, IndexedDocument>();
  const files = findMarkdownFiles(basePath);

  for (const filePath of files) {
    try {
      const rawContent = readFileSync(filePath, 'utf-8');
      const id = relative(basePath, filePath).replace(/\\/g, '/');

      // Skip README files
      if (id.toLowerCase() === 'readme.md') continue;

      const doc = parseDocument(rawContent, filePath, id);
      newIndex.set(id, doc);

      log.debug(`Indexed document: ${doc.metadata.title}`, {
        sections: doc.sections.length,
        category: doc.metadata.category,
      });
    } catch (error: any) {
      log.error(`Failed to index document ${filePath}: ${error.message}`);
    }
  }

  documentIndex = newIndex;
  isIndexed = true;

  log.info(`Document index built: ${newIndex.size} documents`);
}

/**
 * Recursively find all .md files in a directory.
 */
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

/**
 * Ensure the index is built. Called before any read operation.
 */
function ensureIndexed(): void {
  if (!isIndexed) {
    buildIndex();
  }
}

/**
 * Invalidate the index so it rebuilds on next access.
 * Useful after documents are added, modified, or removed.
 */
export function invalidateIndex(): void {
  documentIndex.clear();
  isIndexed = false;
  log.debug('Document index invalidated');
}

// ── Search ────────────────────────────────────────────────────────────────────

/**
 * Search the knowledge base for sections matching the query.
 *
 * Search strategy:
 * 1. Tokenize the query into terms
 * 2. For each document, check frontmatter keywords + section content
 * 3. Score each section by term matches (title > keyword > heading > content)
 * 4. Apply category and equipment type filters
 * 5. Return top results sorted by score
 */
export function searchDocuments(params: DocumentSearchParams): DocumentSearchResult {
  ensureIndexed();

  const limit = params.limit ?? DEFAULT_SEARCH_LIMIT;
  const allMatches: DocumentSearchMatch[] = [];

  // If no search text, return all documents' first sections (filtered by category/equipment)
  const searchTerms = params.text
    ? tokenizeQuery(params.text)
    : [];

  for (const doc of documentIndex.values()) {
    // Apply category filter
    if (params.category && doc.metadata.category !== params.category) {
      continue;
    }

    // Apply equipment type filter
    if (params.equipmentType) {
      const equipLower = params.equipmentType.toLowerCase();
      const hasMatch = doc.metadata.equipmentTypes.some(
        (et) => et.toLowerCase().includes(equipLower) || equipLower.includes(et.toLowerCase()),
      );
      if (!hasMatch && doc.metadata.equipmentTypes.length > 0) {
        // If the doc has equipment types but none match, skip
        // (docs with empty equipment_types are considered universal)
        continue;
      }
    }

    // If no search terms, include the document with its intro section
    if (searchTerms.length === 0) {
      const introSection = doc.sections[0];
      if (introSection) {
        allMatches.push({
          documentId: doc.id,
          documentTitle: doc.metadata.title,
          category: doc.metadata.category,
          sectionHeading: introSection.heading,
          headingPath: introSection.headingPath,
          content: truncateContent(introSection.content),
          score: 1,
          matchedTerms: [],
        });
      }
      continue;
    }

    // Score each section
    for (const section of doc.sections) {
      const { score, matchedTerms } = scoreSection(doc, section, searchTerms);

      if (score > 0) {
        allMatches.push({
          documentId: doc.id,
          documentTitle: doc.metadata.title,
          category: doc.metadata.category,
          sectionHeading: section.heading,
          headingPath: section.headingPath,
          content: truncateContent(section.content),
          score,
          matchedTerms,
        });
      }
    }
  }

  // Sort by score descending
  allMatches.sort((a, b) => b.score - a.score);

  // Deduplicate documents (keep best section per document, up to 2 per doc)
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

/**
 * Score how well a section matches the search terms.
 * Weights: title match (5), keyword match (3), heading match (2), content match (1).
 */
function scoreSection(
  doc: IndexedDocument,
  section: DocumentSection,
  searchTerms: string[],
): { score: number; matchedTerms: string[] } {
  let score = 0;
  const matchedTerms: string[] = [];

  const titleLower = doc.metadata.title.toLowerCase();
  const keywordsLower = doc.metadata.keywords.map((k) => k.toLowerCase());
  const headingLower = section.heading.toLowerCase();
  const contentLower = section.content.toLowerCase();

  for (const term of searchTerms) {
    const termLower = term.toLowerCase();
    let termScore = 0;

    // Title match (highest weight)
    if (titleLower.includes(termLower)) {
      termScore += 5;
    }

    // Keyword match
    if (keywordsLower.some((kw) => kw.includes(termLower) || termLower.includes(kw))) {
      termScore += 3;
    }

    // Heading match
    if (headingLower.includes(termLower)) {
      termScore += 2;
    }

    // Content match
    if (contentLower.includes(termLower)) {
      termScore += 1;
    }

    if (termScore > 0) {
      score += termScore;
      matchedTerms.push(term);
    }
  }

  return { score, matchedTerms };
}

/**
 * Tokenize a search query into meaningful terms.
 * Keeps multi-word phrases when they appear as known compound terms.
 */
function tokenizeQuery(text: string): string[] {
  // First, extract quoted phrases
  const phrases: string[] = [];
  const withoutQuotes = text.replace(/"([^"]+)"/g, (_, phrase) => {
    phrases.push(phrase.trim());
    return '';
  });

  // Split remaining text into individual words
  const words = withoutQuotes
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 1) // Drop single chars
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

// ── Get/List ──────────────────────────────────────────────────────────────────

/**
 * Get a specific document by ID with all its sections.
 */
export function getDocument(documentId: string): IndexedDocument | undefined {
  ensureIndexed();
  return documentIndex.get(documentId);
}

/**
 * Get a specific section of a document.
 */
export function getDocumentSection(
  documentId: string,
  sectionIndex: number,
): { document: IndexedDocument; section: DocumentSection } | undefined {
  ensureIndexed();
  const doc = documentIndex.get(documentId);
  if (!doc) return undefined;

  const section = doc.sections[sectionIndex];
  if (!section) return undefined;

  return { document: doc, section };
}

/**
 * List all available documents with summary info.
 */
export function listDocuments(category?: string): DocumentListItem[] {
  ensureIndexed();

  const items: DocumentListItem[] = [];

  for (const doc of documentIndex.values()) {
    if (category && doc.metadata.category !== category) {
      continue;
    }

    const totalWords = doc.sections.reduce((sum, s) => sum + s.wordCount, 0);

    items.push({
      id: doc.id,
      title: doc.metadata.title,
      category: doc.metadata.category,
      equipmentTypes: doc.metadata.equipmentTypes,
      sectionCount: doc.sections.length,
      totalWords,
      lastUpdated: doc.metadata.lastUpdated,
    });
  }

  // Sort by category then title
  items.sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));

  return items;
}

/**
 * Get the total count of indexed documents.
 */
export function getDocumentCount(): number {
  ensureIndexed();
  return documentIndex.size;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function truncateContent(content: string): string {
  if (content.length <= MAX_SECTION_CONTENT) return content;
  return content.slice(0, MAX_SECTION_CONTENT) + '\n\n… (truncated)';
}
