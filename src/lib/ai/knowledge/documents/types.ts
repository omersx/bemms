/**
 * BEMMS AI — Document Knowledge Types
 *
 * Type definitions for the vectorless, PageIndex-inspired hierarchical
 * knowledge system supporting both Git-tracked Markdown docs (`knowledge-base/`)
 * and PostgreSQL-persisted PDF manuals & documents.
 */

export type DocumentSourceType = 'markdown' | 'pdf';

export type DocumentIndexMode =
  | 'markdown_headings'
  | 'pdf_outline'
  | 'toc_heuristic'
  | 'ai_tree';

export type DocumentIngestionStatus = 'ready' | 'partial_scanned' | 'failed';

// ── Document metadata (from YAML frontmatter or PDF metadata) ─────────────────

export interface DocumentMetadata {
  /** Document title */
  title: string;

  /** Category for filtering: manufacturer-manual, sop, troubleshooting, training, regulatory, reference */
  category: DocumentCategory;

  /** Equipment types this document is relevant to */
  equipmentTypes: string[];

  /** Search keywords */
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

// ── Document section / tree node ──────────────────────────────────────────────

export interface DocumentSection {
  /** Section index within the document (0-based flat order) */
  index: number;

  /** Stable hierarchical node ID (e.g., "0001", "0002") */
  nodeId?: string;

  /** Parent node ID in the document tree (null for top-level nodes) */
  parentNodeId?: string | null;

  /** Section heading text (e.g., "Electrical Safety Testing") */
  heading: string;

  /** Heading depth (1 = #, 2 = ##, 3 = ###, etc.) */
  depth: number;

  /** Full heading path for context (e.g., "Infusion Pump PM > Electrical Safety > Ground Resistance") */
  headingPath: string;

  /** Starting PDF page number (1-based) when sourced from a PDF */
  pageStart?: number | null;

  /** Ending PDF page number (1-based) when sourced from a PDF */
  pageEnd?: number | null;

  /** Concise 1–3 sentence summary for PageIndex-style tree navigation */
  summary?: string;

  /** Section content (text below the heading, above the next heading) */
  content: string;

  /** Approximate word count */
  wordCount: number;
}

export interface DocumentTreeOutlineItem {
  index: number;
  nodeId: string;
  parentNodeId: string | null;
  heading: string;
  headingPath: string;
  depth: number;
  pageStart?: number | null;
  pageEnd?: number | null;
  summary?: string;
  wordCount: number;
}

// ── Indexed document ──────────────────────────────────────────────────────────

export interface IndexedDocument {
  /** Unique identifier (e.g., relative path for markdown or "db:<slug>" / slug for DB docs) */
  id: string;

  /** Database primary key UUID when stored in PostgreSQL */
  dbId?: string;

  /** Full file path on disk (or confined PDF storage path) */
  filePath: string;

  /** Source file format */
  sourceType?: DocumentSourceType;

  /** Storage backend */
  storageBackend?: 'filesystem' | 'database';

  /** Organization ID scope (null/undefined = shared system-wide knowledge) */
  organizationId?: string | null;

  /** Optional manufacturer metadata */
  manufacturer?: string | null;

  /** Optional device model number metadata */
  modelNumber?: string | null;

  /** Total pages (for PDFs) */
  pageCount?: number | null;

  /** Indexing strategy used */
  indexMode?: DocumentIndexMode;

  /** Ingestion status */
  ingestionStatus?: DocumentIngestionStatus;

  /** Ingestion warning (e.g., scanned PDF detected) */
  ingestionWarning?: string | null;

  /** Original uploaded file name */
  fileName?: string | null;

  /** Original file size in bytes */
  fileSizeBytes?: number | null;

  /** Whether an original binary PDF is saved and downloadable */
  hasDownloadableFile?: boolean;

  /** Metadata */
  metadata: DocumentMetadata;

  /** Flattened tree-ordered sections */
  sections: DocumentSection[];

  /** Full raw content (markdown or concatenated extracted text) */
  rawContent: string;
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

  /** Optional organization ID scope for DB-backed documents */
  organizationId?: string | null;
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
  /** Document ID */
  documentId: string;

  /** Document title */
  documentTitle: string;

  /** Document category */
  category: DocumentCategory;

  /** Source file format */
  sourceType?: DocumentSourceType;

  /** 0-based section index */
  sectionIndex?: number;

  /** Tree node ID */
  nodeId?: string;

  /** Section heading */
  sectionHeading: string;

  /** Full heading path for citation */
  headingPath: string;

  /** PDF starting page */
  pageStart?: number | null;

  /** PDF ending page */
  pageEnd?: number | null;

  /** Node summary */
  summary?: string;

  /** Section content (may be truncated for large sections) */
  content: string;

  /** Relevance score (higher is better) */
  score: number;

  /** Which search terms matched */
  matchedTerms: string[];
}

// ── Document listing ──────────────────────────────────────────────────────────

export interface DocumentListItem {
  /** Document ID */
  id: string;

  /** Database primary key UUID when stored in DB */
  dbId?: string;

  /** Document title */
  title: string;

  /** Category */
  category: DocumentCategory;

  /** Equipment types */
  equipmentTypes: string[];

  /** Number of sections / tree nodes */
  sectionCount: number;

  /** Total word count */
  totalWords: number;

  /** Last updated */
  lastUpdated: string;

  /** Source format */
  sourceType?: DocumentSourceType;

  /** Storage backend */
  storageBackend?: 'filesystem' | 'database';

  /** Optional manufacturer */
  manufacturer?: string | null;

  /** Optional model number */
  modelNumber?: string | null;

  /** PDF page count */
  pageCount?: number | null;

  /** Tree indexing method */
  indexMode?: DocumentIndexMode;

  /** Ingestion health status */
  ingestionStatus?: DocumentIngestionStatus;

  /** Ingestion warning (if scanned/partial) */
  ingestionWarning?: string | null;

  /** Original downloadable file available */
  hasDownloadableFile?: boolean;

  /** Whether AI node summaries were generated */
  hasAiSummaries?: boolean;
}
