/**
 * BEMMS AI — Document Knowledge Types
 *
 * Type definitions for the markdown-based local knowledge system.
 * Documents are .md files with YAML frontmatter stored in `knowledge-base/`.
 */

// ── Document metadata (from YAML frontmatter) ────────────────────────────────

export interface DocumentMetadata {
  /** Document title from frontmatter */
  title: string;

  /** Category for filtering: manufacturer-manual, sop, troubleshooting, training, regulatory, reference */
  category: DocumentCategory;

  /** Equipment types this document is relevant to */
  equipmentTypes: string[];

  /** Search keywords from frontmatter */
  keywords: string[];

  /** Author name */
  author: string;

  /** Last updated date as ISO string */
  lastUpdated: string;
}

export type DocumentCategory =
  | 'manufacturer-manual'
  | 'sop'
  | 'troubleshooting'
  | 'training'
  | 'regulatory'
  | 'reference';

// ── Indexed document ──────────────────────────────────────────────────────────

export interface IndexedDocument {
  /** Unique identifier: relative path from knowledge-base/ root */
  id: string;

  /** Full file path on disk */
  filePath: string;

  /** Metadata from YAML frontmatter */
  metadata: DocumentMetadata;

  /** Document sections split by headings */
  sections: DocumentSection[];

  /** Full raw content (for reference) */
  rawContent: string;
}

// ── Document section (a chunk split by heading) ───────────────────────────────

export interface DocumentSection {
  /** Section index within the document */
  index: number;

  /** Section heading text (e.g., "## Electrical Safety Testing") */
  heading: string;

  /** Heading depth (1 = #, 2 = ##, 3 = ###, etc.) */
  depth: number;

  /** Full heading path for context (e.g., "Infusion Pump PM > Electrical Safety > Ground Resistance") */
  headingPath: string;

  /** Section content (text below the heading, above the next heading) */
  content: string;

  /** Approximate word count */
  wordCount: number;
}

// ── Search types ──────────────────────────────────────────────────────────────

export interface DocumentSearchParams {
  /** Free-text search query */
  text?: string;

  /** Filter by document category */
  category?: DocumentCategory;

  /** Filter by equipment type */
  equipmentType?: string;

  /** Maximum number of section results to return */
  limit?: number;
}

export interface DocumentSearchResult {
  /** Matched sections with relevance scores */
  results: DocumentSearchMatch[];

  /** Total number of matches found */
  totalMatches: number;

  /** Number of unique documents matched */
  documentsMatched: number;
}

export interface DocumentSearchMatch {
  /** Document ID (relative path) */
  documentId: string;

  /** Document title */
  documentTitle: string;

  /** Document category */
  category: DocumentCategory;

  /** Section heading */
  sectionHeading: string;

  /** Full heading path for citation */
  headingPath: string;

  /** Section content (may be truncated for large sections) */
  content: string;

  /** Relevance score (higher is better) */
  score: number;

  /** Which search terms matched */
  matchedTerms: string[];
}

// ── Document listing ──────────────────────────────────────────────────────────

export interface DocumentListItem {
  /** Document ID (relative path) */
  id: string;

  /** Document title */
  title: string;

  /** Category */
  category: DocumentCategory;

  /** Equipment types */
  equipmentTypes: string[];

  /** Number of sections */
  sectionCount: number;

  /** Total word count */
  totalWords: number;

  /** Last updated */
  lastUpdated: string;
}
