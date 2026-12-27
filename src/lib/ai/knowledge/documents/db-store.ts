/**
 * BEMMS AI — Knowledge Base PostgreSQL Store & Binary PDF Confinement
 *
 * Persists uploaded PDFs and structured PageIndex tree nodes in PostgreSQL
 * (`ai_knowledge_documents`, `ai_knowledge_nodes`) while keeping original PDF
 * binaries safely inside `uploads/knowledge-base/` (non-public, auth-gated).
 */

import { existsSync, mkdirSync, unlinkSync, writeFileSync, readFileSync } from 'fs';
import { basename, join, resolve, sep } from 'path';
import { db } from '@/lib/db';
import { aiKnowledgeDocuments, aiKnowledgeNodes } from '@/lib/db/schema';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { getLogger } from '@/lib/logger';
import type {
  DocumentCategory,
  DocumentIndexMode,
  DocumentIngestionStatus,
  DocumentSection,
  DocumentSourceType,
  IndexedDocument,
} from './types';

const log = getLogger('ai:documents:db-store');

let kbTablesEnsured = false;

/**
 * Confined directory for stored original PDF files (gitignored via `/uploads/`).
 * Never placed under `public/` so downloads always pass auth & org checks.
 */
export function getKnowledgeBaseBinaryDir(): string {
  return resolve(join(process.cwd(), 'uploads', 'knowledge-base'));
}

export function resolveSafeBinaryPath(storageKey: string): string | null {
  const cleanName = basename(storageKey);
  if (!cleanName || cleanName !== storageKey || cleanName.includes('..')) {
    return null;
  }
  const baseDir = getKnowledgeBaseBinaryDir();
  const resolved = resolve(baseDir, cleanName);
  if (!resolved.startsWith(baseDir + sep)) {
    return null;
  }
  return resolved;
}

export function saveBinaryPdfFile(slug: string, buffer: Buffer): string {
  const dir = getKnowledgeBaseBinaryDir();
  mkdirSync(dir, { recursive: true });
  const safeSlug = slug.replace(/[^a-z0-9-_]/gi, '_').slice(0, 80);
  const fileName = `${safeSlug}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`;
  const fullPath = resolveSafeBinaryPath(fileName);
  if (!fullPath) {
    throw new Error('Failed to resolve safe storage path for PDF');
  }
  writeFileSync(fullPath, buffer);
  return fileName;
}

export function readBinaryPdfFile(storageKey: string): Buffer | null {
  const safePath = resolveSafeBinaryPath(storageKey);
  if (!safePath || !existsSync(safePath)) return null;
  return readFileSync(safePath);
}

export function deleteBinaryPdfFile(storageKey: string | null | undefined): void {
  if (!storageKey) return;
  const safePath = resolveSafeBinaryPath(storageKey);
  if (safePath && existsSync(safePath)) {
    try {
      unlinkSync(safePath);
    } catch (err: unknown) {
      log.warn('Failed to remove binary PDF file', {
        storageKey,
        error: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  }
}

/**
 * Auto-ensure knowledge base tables exist in PostgreSQL (fail-safe in mocked test envs).
 */
export async function ensureKnowledgeTables(): Promise<void> {
  if (kbTablesEnsured) return;

  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS "ai_knowledge_documents" (
        "id" uuid PRIMARY KEY NOT NULL,
        "organization_id" uuid REFERENCES "organizations"("id"),
        "slug" text NOT NULL UNIQUE,
        "source_type" text DEFAULT 'pdf' NOT NULL,
        "title" text NOT NULL,
        "category" text DEFAULT 'manufacturer-manual' NOT NULL,
        "equipment_types" jsonb DEFAULT '[]'::jsonb NOT NULL,
        "keywords" jsonb DEFAULT '[]'::jsonb NOT NULL,
        "manufacturer" text,
        "model_number" text,
        "author" text DEFAULT 'System Admin' NOT NULL,
        "last_updated" text DEFAULT '' NOT NULL,
        "page_count" integer,
        "index_mode" text DEFAULT 'toc_heuristic' NOT NULL,
        "ingestion_status" text DEFAULT 'ready' NOT NULL,
        "ingestion_warning" text,
        "has_ai_summaries" boolean DEFAULT false NOT NULL,
        "file_name" text,
        "file_size_bytes" integer,
        "storage_key" text,
        "raw_content" text DEFAULT '' NOT NULL,
        "created_by_user_id" uuid REFERENCES "users"("id"),
        "created_at" timestamp with time zone DEFAULT now() NOT NULL,
        "updated_at" timestamp with time zone DEFAULT now() NOT NULL
      );
    `);

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS "ai_knowledge_nodes" (
        "id" uuid PRIMARY KEY NOT NULL,
        "document_id" uuid NOT NULL REFERENCES "ai_knowledge_documents"("id") ON DELETE CASCADE,
        "node_id" text NOT NULL,
        "parent_node_id" text,
        "order_index" integer NOT NULL,
        "depth" integer DEFAULT 1 NOT NULL,
        "title" text NOT NULL,
        "heading_path" text NOT NULL,
        "page_start" integer,
        "page_end" integer,
        "summary" text DEFAULT '' NOT NULL,
        "content" text DEFAULT '' NOT NULL,
        "word_count" integer DEFAULT 0 NOT NULL
      );
    `);

    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS "idx_ai_kb_docs_org_cat" ON "ai_knowledge_documents" ("organization_id", "category");
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS "idx_ai_kb_nodes_doc_order" ON "ai_knowledge_nodes" ("document_id", "order_index");
    `);

    kbTablesEnsured = true;
  } catch (err: unknown) {
    log.debug('Could not auto-ensure AI knowledge tables (may be mocked/test env)', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
  }
}

export interface UpsertKnowledgeDocumentInput {
  slug: string;
  organizationId?: string | null;
  sourceType: DocumentSourceType;
  title: string;
  category: DocumentCategory;
  equipmentTypes: string[];
  keywords: string[];
  manufacturer?: string | null;
  modelNumber?: string | null;
  author: string;
  lastUpdated: string;
  pageCount?: number | null;
  indexMode: DocumentIndexMode;
  ingestionStatus: DocumentIngestionStatus;
  ingestionWarning?: string | null;
  hasAiSummaries: boolean;
  fileName?: string | null;
  fileSizeBytes?: number | null;
  storageKey?: string | null;
  rawContent: string;
  sections: DocumentSection[];
  createdByUserId: string;
  overwrite?: boolean;
}

/**
 * Insert or replace a document + all of its PageIndex tree nodes in PostgreSQL.
 */
export async function upsertKnowledgeDocumentInDb(
  input: UpsertKnowledgeDocumentInput,
): Promise<IndexedDocument> {
  await ensureKnowledgeTables();

  const existing = await db.query.aiKnowledgeDocuments.findFirst({
    where: eq(aiKnowledgeDocuments.slug, input.slug),
  });

  if (existing && !input.overwrite) {
    throw new Error(`Document "${input.slug}" already exists. Enable overwrite or choose a different filename.`);
  }

  const now = new Date();
  const docUuid = existing?.id || crypto.randomUUID();
  const previousStorageKey = existing?.storageKey;

  await db.transaction(async (tx) => {
    if (existing) {
      await tx
        .update(aiKnowledgeDocuments)
        .set({
          organizationId: input.organizationId ?? null,
          sourceType: input.sourceType,
          title: input.title,
          category: input.category,
          equipmentTypes: input.equipmentTypes,
          keywords: input.keywords,
          manufacturer: input.manufacturer ?? null,
          modelNumber: input.modelNumber ?? null,
          author: input.author,
          lastUpdated: input.lastUpdated,
          pageCount: input.pageCount ?? null,
          indexMode: input.indexMode,
          ingestionStatus: input.ingestionStatus,
          ingestionWarning: input.ingestionWarning ?? null,
          hasAiSummaries: input.hasAiSummaries,
          fileName: input.fileName ?? null,
          fileSizeBytes: input.fileSizeBytes ?? null,
          storageKey: input.storageKey ?? null,
          rawContent: input.rawContent,
          updatedAt: now,
        })
        .where(eq(aiKnowledgeDocuments.id, docUuid));

      await tx.delete(aiKnowledgeNodes).where(eq(aiKnowledgeNodes.documentId, docUuid));
    } else {
      await tx.insert(aiKnowledgeDocuments).values({
        id: docUuid,
        organizationId: input.organizationId ?? null,
        slug: input.slug,
        sourceType: input.sourceType,
        title: input.title,
        category: input.category,
        equipmentTypes: input.equipmentTypes,
        keywords: input.keywords,
        manufacturer: input.manufacturer ?? null,
        modelNumber: input.modelNumber ?? null,
        author: input.author,
        lastUpdated: input.lastUpdated,
        pageCount: input.pageCount ?? null,
        indexMode: input.indexMode,
        ingestionStatus: input.ingestionStatus,
        ingestionWarning: input.ingestionWarning ?? null,
        hasAiSummaries: input.hasAiSummaries,
        fileName: input.fileName ?? null,
        fileSizeBytes: input.fileSizeBytes ?? null,
        storageKey: input.storageKey ?? null,
        rawContent: input.rawContent,
        createdByUserId: input.createdByUserId,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (input.sections.length > 0) {
      const nodeRows = input.sections.map((s, idx) => ({
        id: crypto.randomUUID(),
        documentId: docUuid,
        nodeId: s.nodeId || String(idx + 1).padStart(4, '0'),
        parentNodeId: s.parentNodeId ?? null,
        orderIndex: idx,
        depth: Math.max(1, Math.min(6, s.depth || 1)),
        title: s.heading,
        headingPath: s.headingPath,
        pageStart: s.pageStart ?? null,
        pageEnd: s.pageEnd ?? null,
        summary: s.summary || '',
        content: s.content || '',
        wordCount: s.wordCount || 0,
      }));

      // Insert in chunks of 100 to avoid oversized Postgres parameter lists on huge manuals
      for (let i = 0; i < nodeRows.length; i += 100) {
        await tx.insert(aiKnowledgeNodes).values(nodeRows.slice(i, i + 100));
      }
    }
  });

  if (previousStorageKey && previousStorageKey !== input.storageKey) {
    deleteBinaryPdfFile(previousStorageKey);
  }

  return {
    id: input.slug,
    dbId: docUuid,
    filePath: input.storageKey ? resolveSafeBinaryPath(input.storageKey) || input.slug : input.slug,
    sourceType: input.sourceType,
    storageBackend: 'database',
    organizationId: input.organizationId ?? null,
    manufacturer: input.manufacturer ?? null,
    modelNumber: input.modelNumber ?? null,
    pageCount: input.pageCount ?? null,
    indexMode: input.indexMode,
    ingestionStatus: input.ingestionStatus,
    ingestionWarning: input.ingestionWarning ?? null,
    fileName: input.fileName ?? null,
    fileSizeBytes: input.fileSizeBytes ?? null,
    hasDownloadableFile: Boolean(input.storageKey),
    metadata: {
      title: input.title,
      category: input.category,
      equipmentTypes: input.equipmentTypes,
      keywords: input.keywords,
      author: input.author,
      lastUpdated: input.lastUpdated,
    },
    sections: input.sections,
    rawContent: input.rawContent,
  };
}

/**
 * Load all persisted knowledge documents and their hierarchical nodes from PostgreSQL.
 */
export async function loadKnowledgeDocumentsFromDb(): Promise<IndexedDocument[]> {
  try {
    await ensureKnowledgeTables();

    const [docs, nodes] = await Promise.all([
      db
        .select()
        .from(aiKnowledgeDocuments)
        .orderBy(desc(aiKnowledgeDocuments.updatedAt)),
      db
        .select()
        .from(aiKnowledgeNodes)
        .orderBy(asc(aiKnowledgeNodes.documentId), asc(aiKnowledgeNodes.orderIndex)),
    ]);

    const nodesByDocId = new Map<string, DocumentSection[]>();
    for (const n of nodes) {
      const list = nodesByDocId.get(n.documentId) || [];
      list.push({
        index: n.orderIndex,
        nodeId: n.nodeId,
        parentNodeId: n.parentNodeId,
        heading: n.title,
        depth: n.depth,
        headingPath: n.headingPath,
        pageStart: n.pageStart,
        pageEnd: n.pageEnd,
        summary: n.summary,
        content: n.content,
        wordCount: n.wordCount,
      });
      nodesByDocId.set(n.documentId, list);
    }

    return docs.map((d) => ({
      id: d.slug,
      dbId: d.id,
      filePath: d.storageKey ? resolveSafeBinaryPath(d.storageKey) || d.slug : d.slug,
      sourceType: (d.sourceType as DocumentSourceType) || 'pdf',
      storageBackend: 'database',
      organizationId: d.organizationId,
      manufacturer: d.manufacturer,
      modelNumber: d.modelNumber,
      pageCount: d.pageCount,
      indexMode: (d.indexMode as DocumentIndexMode) || 'toc_heuristic',
      ingestionStatus: (d.ingestionStatus as DocumentIngestionStatus) || 'ready',
      ingestionWarning: d.ingestionWarning,
      fileName: d.fileName,
      fileSizeBytes: d.fileSizeBytes,
      hasDownloadableFile: Boolean(d.storageKey),
      metadata: {
        title: d.title,
        category: (d.category as DocumentCategory) || 'manufacturer-manual',
        equipmentTypes: Array.isArray(d.equipmentTypes) ? d.equipmentTypes : [],
        keywords: Array.isArray(d.keywords) ? d.keywords : [],
        author: d.author,
        lastUpdated: d.lastUpdated,
      },
      sections: nodesByDocId.get(d.id) || [],
      rawContent: d.rawContent,
    }));
  } catch (err: unknown) {
    log.debug('Skipping DB knowledge base load (falling back to disk markdown)', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return [];
  }
}

/**
 * Look up a single persisted DB document by slug or UUID (used for authenticated PDF download).
 */
export async function getDbKnowledgeDocumentRecord(slugOrId: string) {
  await ensureKnowledgeTables();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
  return db.query.aiKnowledgeDocuments.findFirst({
    where: isUuid ? eq(aiKnowledgeDocuments.id, slugOrId) : eq(aiKnowledgeDocuments.slug, slugOrId),
  });
}

/**
 * Delete a persisted knowledge base document by slug (cascades tree nodes & deletes binary PDF if present).
 */
export async function deleteKnowledgeDocumentFromDb(slug: string): Promise<{ deleted: boolean; title?: string }> {
  await ensureKnowledgeTables();
  const existing = await db.query.aiKnowledgeDocuments.findFirst({
    where: eq(aiKnowledgeDocuments.slug, slug),
  });
  if (!existing) return { deleted: false };

  await db.delete(aiKnowledgeDocuments).where(eq(aiKnowledgeDocuments.id, existing.id));
  deleteBinaryPdfFile(existing.storageKey);

  return { deleted: true, title: existing.title };
}
