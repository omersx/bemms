/**
 * BEMMS AI Tool — Document Get (PageIndex Tree & Section Reader)
 *
 * Retrieve a document's hierarchical PageIndex tree outline (node IDs, page ranges,
 * and summaries) OR retrieve the full text of a specific node/section.
 */

import { z } from 'zod';
import { registerTool } from '../registry';
import {
  ensureUnifiedIndex,
  getDocument,
  getDocumentNode,
  getDocumentSection,
  getDocumentTreeOutline,
} from '../../knowledge/documents/service';
import type { DocumentTreeOutlineItem } from '../../knowledge/documents/types';
import type { ToolDefinition, ToolResult } from '../types';

const inputSchema = z.object({
  documentId: z.string().max(500).describe(
    'Document ID (e.g., "sops/electrical-safety-testing.md" or "db:manufacturer-manuals/philips-mx500")',
  ),
  nodeId: z.string().max(40).optional().describe(
    'Hierarchical PageIndex node ID to retrieve (e.g., "0004"). Omit both nodeId and sectionIndex to get the full tree outline with summaries & page ranges.',
  ),
  sectionIndex: z.number().int().min(0).optional().describe(
    '0-based section index to retrieve (alternative to nodeId). Omit both to get the tree outline.',
  ),
  includeChildren: z.boolean().optional().default(false).describe(
    'When retrieving a parent node by nodeId, also include immediate child sections.',
  ),
});

type DocumentGetInput = z.infer<typeof inputSchema>;

interface DocumentGetSectionView {
  index: number;
  nodeId?: string;
  parentNodeId?: string | null;
  heading: string;
  headingPath: string;
  pageStart?: number | null;
  pageEnd?: number | null;
  summary?: string;
  content: string;
  wordCount: number;
}

interface DocumentGetResult {
  documentId: string;
  title: string;
  category: string;
  sourceType?: string;
  manufacturer?: string | null;
  modelNumber?: string | null;
  pageCount?: number | null;
  indexMode?: string;
  author: string;
  lastUpdated: string;
  section?: DocumentGetSectionView;
  childSections?: DocumentGetSectionView[];
  outline?: DocumentTreeOutlineItem[];
  outlineTruncated?: boolean;
}

const MAX_OUTLINE_ITEMS = 120;

const documentGetTool: ToolDefinition<DocumentGetInput, DocumentGetResult> = {
  name: 'document.get',
  description:
    'Retrieve a knowledge base document or specific node/section by ID. ' +
    'Omit both nodeId and sectionIndex to inspect the PageIndex hierarchical tree outline ' +
    '(nodeIds, parentNodeIds, summaries, and PDF page ranges) so you can reason which node to read next. ' +
    'Provide nodeId (preferred) or sectionIndex to read the full section text.',
  category: 'read',
  inputSchema,
  requiresApproval: false,

  async execute(input, actor): Promise<ToolResult<DocumentGetResult>> {
    try {
      await ensureUnifiedIndex();
      const orgId = actor.organizationId ?? undefined;

      if (input.nodeId) {
        const res = getDocumentNode(input.documentId, input.nodeId, orgId);
        if (!res) {
          return {
            success: false,
            error: `Node "${input.nodeId}" not found in document "${input.documentId}"`,
          };
        }

        const { document: doc, section, children } = res;
        return {
          success: true,
          data: {
            documentId: doc.id,
            title: doc.metadata.title,
            category: doc.metadata.category,
            sourceType: doc.sourceType ?? 'markdown',
            manufacturer: doc.manufacturer ?? null,
            modelNumber: doc.modelNumber ?? null,
            pageCount: doc.pageCount ?? null,
            indexMode: doc.indexMode,
            author: doc.metadata.author,
            lastUpdated: doc.metadata.lastUpdated,
            section: {
              index: section.index,
              nodeId: section.nodeId,
              parentNodeId: section.parentNodeId ?? null,
              heading: section.heading,
              headingPath: section.headingPath,
              pageStart: section.pageStart ?? null,
              pageEnd: section.pageEnd ?? null,
              summary: section.summary,
              content: section.content,
              wordCount: section.wordCount,
            },
            ...(input.includeChildren && children.length > 0
              ? {
                  childSections: children.map((c) => ({
                    index: c.index,
                    nodeId: c.nodeId,
                    parentNodeId: c.parentNodeId ?? null,
                    heading: c.heading,
                    headingPath: c.headingPath,
                    pageStart: c.pageStart ?? null,
                    pageEnd: c.pageEnd ?? null,
                    summary: c.summary,
                    content: c.content,
                    wordCount: c.wordCount,
                  })),
                }
              : {}),
          },
          sourceRecordIds: [`doc:${doc.id}#${section.nodeId || section.index}`],
        };
      }

      if (input.sectionIndex !== undefined) {
        const result = getDocumentSection(input.documentId, input.sectionIndex, orgId);
        if (!result) {
          return {
            success: false,
            error: `Section ${input.sectionIndex} not found in document "${input.documentId}"`,
          };
        }

        const { document: doc, section } = result;
        return {
          success: true,
          data: {
            documentId: doc.id,
            title: doc.metadata.title,
            category: doc.metadata.category,
            sourceType: doc.sourceType ?? 'markdown',
            manufacturer: doc.manufacturer ?? null,
            modelNumber: doc.modelNumber ?? null,
            pageCount: doc.pageCount ?? null,
            indexMode: doc.indexMode,
            author: doc.metadata.author,
            lastUpdated: doc.metadata.lastUpdated,
            section: {
              index: section.index,
              nodeId: section.nodeId,
              parentNodeId: section.parentNodeId ?? null,
              heading: section.heading,
              headingPath: section.headingPath,
              pageStart: section.pageStart ?? null,
              pageEnd: section.pageEnd ?? null,
              summary: section.summary,
              content: section.content,
              wordCount: section.wordCount,
            },
          },
          sourceRecordIds: [`doc:${doc.id}#${section.nodeId || section.index}`],
        };
      }

      const doc = getDocument(input.documentId, orgId);
      const fullOutline = getDocumentTreeOutline(input.documentId, orgId);
      if (!doc || !fullOutline) {
        return { success: false, error: `Document not found: "${input.documentId}"` };
      }

      const outlineTruncated = fullOutline.length > MAX_OUTLINE_ITEMS;
      const outline = outlineTruncated
        ? fullOutline.slice(0, MAX_OUTLINE_ITEMS)
        : fullOutline;

      return {
        success: true,
        data: {
          documentId: doc.id,
          title: doc.metadata.title,
          category: doc.metadata.category,
          sourceType: doc.sourceType ?? 'markdown',
          manufacturer: doc.manufacturer ?? null,
          modelNumber: doc.modelNumber ?? null,
          pageCount: doc.pageCount ?? null,
          indexMode: doc.indexMode,
          author: doc.metadata.author,
          lastUpdated: doc.metadata.lastUpdated,
          outline,
          ...(outlineTruncated ? { outlineTruncated: true } : {}),
        },
        sourceRecordIds: [`doc:${doc.id}`],
      };
    } catch (error: unknown) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Document retrieval failed',
      };
    }
  },
};

registerTool(documentGetTool);
export { documentGetTool };
