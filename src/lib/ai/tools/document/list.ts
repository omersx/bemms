/**
 * BEMMS AI Tool — Document List
 *
 * List all available knowledge base documents with summary information.
 * Useful for the agent to know what knowledge is available.
 */

import { z } from 'zod';
import { registerTool } from '../registry';
import { ensureUnifiedIndex, listDocuments, getDocumentCount } from '../../knowledge/documents/service';
import type { ToolDefinition, ToolResult } from '../types';
import type { DocumentListItem } from '../../knowledge/documents/types';

const inputSchema = z.object({
  category: z.enum([
    'manufacturer-manual',
    'sop',
    'troubleshooting',
    'training',
    'regulatory',
    'reference',
  ]).optional().describe(
    'Filter by document category. Omit to list all categories.',
  ),
});

type DocumentListInput = z.infer<typeof inputSchema>;

interface DocumentListResult {
  documents: DocumentListItem[];
  totalDocuments: number;
  categories: Record<string, number>;
}

const documentListTool: ToolDefinition<DocumentListInput, DocumentListResult> = {
  name: 'document.list',
  description:
    'List all available knowledge base documents with summary information (title, category, equipment types, section count). ' +
    'Use this to discover what knowledge is available before searching.',
  category: 'read',
  inputSchema,
  requiresApproval: false,

  async execute(input, actor): Promise<ToolResult<DocumentListResult>> {
    try {
      await ensureUnifiedIndex();
      const orgId = actor.organizationId ?? undefined;
      const documents = listDocuments(input.category, orgId);

      // Build category counts
      const categories: Record<string, number> = {};
      for (const doc of documents) {
        categories[doc.category] = (categories[doc.category] || 0) + 1;
      }

      return {
        success: true,
        data: {
          documents,
          totalDocuments: getDocumentCount(orgId),
          categories,
        },
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Document listing failed',
      };
    }
  },
};

registerTool(documentListTool);
export { documentListTool };
