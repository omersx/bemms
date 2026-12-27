/**
 * BEMMS AI Tool — Document Search
 *
 * Search the local knowledge base (markdown documents) for relevant
 * sections matching the user's query. Returns ranked section results
 * with citations.
 *
 * This tool does NOT require RBAC scope enforcement because knowledge-base
 * documents are shared organizational knowledge, not patient/device data.
 */

import { z } from 'zod';
import { registerTool } from '../registry';
import { ensureUnifiedIndex, searchDocuments } from '../../knowledge/documents/service';
import type { ToolDefinition, ToolResult } from '../types';
import type { DocumentSearchResult } from '../../knowledge/documents/types';

const inputSchema = z.object({
  text: z.string().max(500).describe(
    'Free-text search query to find relevant knowledge base sections',
  ),
  category: z.enum([
    'manufacturer-manual',
    'sop',
    'troubleshooting',
    'training',
    'regulatory',
    'reference',
  ]).optional().describe(
    'Filter by document category',
  ),
  equipmentType: z.string().max(100).optional().describe(
    'Filter by equipment type (e.g., "infusion-pump", "ventilator", "patient-monitor")',
  ),
  limit: z.number().int().min(1).max(20).default(5).describe(
    'Maximum number of section results to return',
  ),
});

type DocumentSearchInput = z.infer<typeof inputSchema>;

const documentSearchTool: ToolDefinition<DocumentSearchInput, DocumentSearchResult> = {
  name: 'document.search',
  description:
    'Search the local knowledge base of biomedical engineering documents (PDF manufacturer manuals, ' +
    'SOPs, troubleshooting guides, and training materials). Returns ranked sections with nodeId, ' +
    'pageStart/pageEnd, summary, and citations. Follow up with document.get for full tree outlines or node text.',
  category: 'read',
  inputSchema,
  requiresApproval: false,

  async execute(input, actor): Promise<ToolResult<DocumentSearchResult>> {
    try {
      await ensureUnifiedIndex();
      const result = searchDocuments({
        text: input.text,
        category: input.category,
        equipmentType: input.equipmentType,
        limit: input.limit,
        organizationId: actor.organizationId ?? undefined,
      });

      return {
        success: true,
        data: result,
        sourceRecordIds: result.results.map((r) => `doc:${r.documentId}${r.nodeId ? `#${r.nodeId}` : ''}`),
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Document search failed',
      };
    }
  },
};

registerTool(documentSearchTool);
export { documentSearchTool };
