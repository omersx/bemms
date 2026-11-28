/**
 * BEMMS AI Tool — Document Get
 *
 * Retrieve a specific document or document section from the knowledge base.
 * Used when the agent needs the full content of a previously found section.
 */

import { z } from 'zod';
import { registerTool } from '../registry';
import { getDocument, getDocumentSection } from '../../knowledge/documents/service';
import type { ToolDefinition, ToolResult } from '../types';

const inputSchema = z.object({
  documentId: z.string().max(500).describe(
    'Document ID (relative path from knowledge-base/, e.g., "sops/electrical-safety-testing.md")',
  ),
  sectionIndex: z.number().int().min(0).optional().describe(
    'Specific section index to retrieve. Omit to get the full document outline.',
  ),
});

type DocumentGetInput = z.infer<typeof inputSchema>;

interface DocumentGetResult {
  documentId: string;
  title: string;
  category: string;
  author: string;
  lastUpdated: string;
  /** If sectionIndex is provided, the specific section content */
  section?: {
    index: number;
    heading: string;
    headingPath: string;
    content: string;
    wordCount: number;
  };
  /** If sectionIndex is NOT provided, the document outline (all section headings) */
  outline?: Array<{
    index: number;
    heading: string;
    depth: number;
    wordCount: number;
  }>;
}

const documentGetTool: ToolDefinition<DocumentGetInput, DocumentGetResult> = {
  name: 'document.get',
  description:
    'Retrieve a specific document or section from the knowledge base by its ID. ' +
    'If sectionIndex is provided, returns the full content of that section. ' +
    'If sectionIndex is omitted, returns the document outline (all section headings). ' +
    'Use after document.search to get more detail from a specific section.',
  category: 'read',
  inputSchema,
  requiresApproval: false,

  async execute(input, _actor): Promise<ToolResult<DocumentGetResult>> {
    try {
      if (input.sectionIndex !== undefined) {
        // Get a specific section
        const result = getDocumentSection(input.documentId, input.sectionIndex);
        if (!result) {
          return { success: false, error: `Section ${input.sectionIndex} not found in document "${input.documentId}"` };
        }

        return {
          success: true,
          data: {
            documentId: result.document.id,
            title: result.document.metadata.title,
            category: result.document.metadata.category,
            author: result.document.metadata.author,
            lastUpdated: result.document.metadata.lastUpdated,
            section: {
              index: result.section.index,
              heading: result.section.heading,
              headingPath: result.section.headingPath,
              content: result.section.content,
              wordCount: result.section.wordCount,
            },
          },
          sourceRecordIds: [`doc:${result.document.id}#${result.section.index}`],
        };
      }

      // Get document outline
      const doc = getDocument(input.documentId);
      if (!doc) {
        return { success: false, error: `Document not found: "${input.documentId}"` };
      }

      return {
        success: true,
        data: {
          documentId: doc.id,
          title: doc.metadata.title,
          category: doc.metadata.category,
          author: doc.metadata.author,
          lastUpdated: doc.metadata.lastUpdated,
          outline: doc.sections.map((s) => ({
            index: s.index,
            heading: s.heading,
            depth: s.depth,
            wordCount: s.wordCount,
          })),
        },
        sourceRecordIds: [`doc:${doc.id}`],
      };
    } catch (error: any) {
      return {
        success: false,
        error: error.message || 'Document retrieval failed',
      };
    }
  },
};

registerTool(documentGetTool);
export { documentGetTool };
