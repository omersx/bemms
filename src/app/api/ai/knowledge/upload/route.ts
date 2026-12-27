/**
 * BEMMS AI — Knowledge Base PDF Upload & PageIndex Tree Ingestion API
 *
 * POST /api/ai/knowledge/upload
 *
 * Accepts multipart/form-data with a PDF file (<= 25 MB), validates magic bytes,
 * extracts per-page text + PDF bookmarks, detects scanned PDFs, builds a
 * PageIndex-style hierarchical node tree (optionally enriched via fast LLM),
 * persists to PostgreSQL (`ai_knowledge_documents` + `ai_knowledge_nodes`),
 * and refreshes the unified in-memory index immediately.
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthorizationError } from '@/lib/auth/rbac';
import { createAuditLog } from '@/lib/audit';
import { kbPdfUploadMetaSchema } from '@/lib/validators/ai-copilot';
import { extractPdfContent, isValidPdfBuffer } from '@/lib/ai/knowledge/documents/pdf-extractor';
import { buildPdfDocumentTree } from '@/lib/ai/knowledge/documents/tree-builder';
import {
  saveBinaryPdfFile,
  upsertKnowledgeDocumentInDb,
} from '@/lib/ai/knowledge/documents/db-store';
import {
  listDocuments,
  upsertCachedDocument,
} from '@/lib/ai/knowledge/documents/service';
import type { DocumentCategory } from '@/lib/ai/knowledge/documents/types';

export const dynamic = 'force-dynamic';

const MAX_PDF_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

const CATEGORY_DIR_MAP: Record<DocumentCategory, string> = {
  'manufacturer-manual': 'manufacturer-manuals',
  sop: 'sops',
  troubleshooting: 'troubleshooting',
  training: 'training',
  regulatory: 'regulatory',
  reference: 'app-guide',
};

function slugifyName(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/\.pdf$/i, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 75) || `manual-${Date.now()}`
  );
}

function parseTagList(raw: FormDataEntryValue | null): string[] {
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v).trim()).filter(Boolean);
      }
    } catch {
      // Fall back to comma split
    }
  }
  return trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function POST(request: NextRequest) {
  let actor;
  try {
    actor = await requireRole('SYS_ADMIN');
  } catch (err: unknown) {
    const status = err instanceof AuthorizationError ? 403 : 401;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Forbidden' },
      { status },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: 'Expected multipart/form-data upload' },
      { status: 400 },
    );
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'PDF file is required' }, { status: 400 });
  }

  const fileName = file.name || 'document.pdf';
  if (!fileName.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
    return NextResponse.json(
      { error: 'Only .pdf files are supported on this upload endpoint' },
      { status: 400 },
    );
  }

  if (file.size <= 0 || file.size > MAX_PDF_SIZE_BYTES) {
    return NextResponse.json(
      { error: `PDF file must be between 1 byte and ${MAX_PDF_SIZE_BYTES / (1024 * 1024)} MB` },
      { status: 400 },
    );
  }

  const rawTitle = typeof formData.get('title') === 'string' ? (formData.get('title') as string).trim() : '';
  const rawFilename = typeof formData.get('filename') === 'string' ? (formData.get('filename') as string).trim() : '';

  const parsedMeta = kbPdfUploadMetaSchema.safeParse({
    title: rawTitle || fileName.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' '),
    category: typeof formData.get('category') === 'string' ? formData.get('category') : 'manufacturer-manual',
    filename: slugifyName(rawFilename || rawTitle || fileName),
    equipmentTypes: parseTagList(formData.get('equipmentTypes')),
    keywords: parseTagList(formData.get('keywords')),
    manufacturer: typeof formData.get('manufacturer') === 'string' ? formData.get('manufacturer') : undefined,
    modelNumber: typeof formData.get('modelNumber') === 'string' ? formData.get('modelNumber') : undefined,
    overwrite: formData.get('overwrite') === 'true',
    generateAiSummaries: formData.get('generateAiSummaries') !== 'false',
    storeBinaryFile: formData.get('storeBinaryFile') !== 'false',
  });

  if (!parsedMeta.success) {
    return NextResponse.json(
      { error: parsedMeta.error.issues[0]?.message || 'Invalid document metadata' },
      { status: 400 },
    );
  }

  const meta = parsedMeta.data;
  const buffer = Buffer.from(await file.arrayBuffer());

  if (!isValidPdfBuffer(buffer)) {
    return NextResponse.json(
      { error: 'Invalid PDF file (missing %PDF- signature)' },
      { status: 400 },
    );
  }

  try {
    const extraction = await extractPdfContent(buffer);

    const tree = await buildPdfDocumentTree(extraction, {
      title: meta.title,
      generateAiSummaries: meta.generateAiSummaries,
    });

    const subdir = CATEGORY_DIR_MAP[meta.category];
    const slug = `db:${subdir}/${meta.filename}`;
    const storageKey = meta.storeBinaryFile ? saveBinaryPdfFile(meta.filename, buffer) : null;

    const mergedKeywords = Array.from(
      new Set([...meta.keywords, ...(extraction.meta.keywords || [])]),
    ).slice(0, 30);

    const savedDoc = await upsertKnowledgeDocumentInDb({
      slug,
      organizationId: null,
      sourceType: 'pdf',
      title: meta.title,
      category: meta.category,
      equipmentTypes: meta.equipmentTypes,
      keywords: mergedKeywords,
      manufacturer: meta.manufacturer || null,
      modelNumber: meta.modelNumber || null,
      author: extraction.meta.author || actor.fullName || 'System Admin',
      lastUpdated: new Date().toISOString().slice(0, 10),
      pageCount: extraction.totalPages,
      indexMode: tree.indexMode,
      ingestionStatus: extraction.isLikelyScanned ? 'partial_scanned' : 'ready',
      ingestionWarning: extraction.warning || null,
      hasAiSummaries: tree.hasAiSummaries,
      fileName,
      fileSizeBytes: file.size,
      storageKey,
      rawContent: tree.rawContent,
      sections: tree.sections,
      createdByUserId: actor.id,
      overwrite: meta.overwrite,
    });

    upsertCachedDocument(savedDoc);

    await createAuditLog({
      actionType: meta.overwrite ? 'UPDATE' : 'CREATE',
      entityType: 'ai_knowledge_document',
      entityId: slug,
      actorUserId: actor.id,
      organizationId: actor.organizationId,
      newState: {
        title: meta.title,
        category: meta.category,
        sourceType: 'pdf',
        pageCount: extraction.totalPages,
        sectionCount: tree.sections.length,
        indexMode: tree.indexMode,
        ingestionStatus: savedDoc.ingestionStatus,
      },
      changeReason: `Uploaded PDF knowledge document "${meta.title}" (${extraction.totalPages} pages, ${tree.sections.length} nodes)`,
    });

    return NextResponse.json({
      success: true,
      documentId: slug,
      pageCount: extraction.totalPages,
      sectionCount: tree.sections.length,
      indexMode: tree.indexMode,
      ingestionStatus: savedDoc.ingestionStatus,
      ingestionWarning: savedDoc.ingestionWarning,
      hasAiSummaries: tree.hasAiSummaries,
      documents: listDocuments(),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'PDF upload and indexing failed';
    const isConflict = message.toLowerCase().includes('already exists');
    return NextResponse.json(
      { error: message },
      { status: isConflict ? 409 : 500 },
    );
  }
}
