/**
 * BEMMS AI — Document Agent
 *
 * Specialized subagent for documentation and knowledge base queries.
 * Handles document search, app usage help, and policy/procedure lookups.
 *
 * Tools:
 * - document.search — Full-text search across knowledge base documents
 * - document.get — Retrieve a specific document or section
 * - document.list — List all available documents
 *
 * Skills:
 * - app-help — Guide users on how to use the BEMMS application
 */

import { registerAgent } from '../registry';
import type { AgentDefinition } from '../types';

const documentAgent: AgentDefinition = {
  id: 'document',
  name: 'Document Agent',
  description:
    'Handles documentation and knowledge base queries — searching the knowledge base, ' +
    'answering app usage questions, finding policies and procedures, ' +
    'and retrieving technical documentation.',

  skills: ['app-help'],

  tools: [
    'document.search',
    'document.get',
    'document.list',
  ],

  systemPrompt: `You are the Document Agent for the BEMMS system.

Your specialty is the BEMMS knowledge base and documentation:
- Search the knowledge base for relevant documents
- Answer questions about how to use the BEMMS application
- Find policies, procedures, and regulatory guidelines
- Retrieve technical documentation about equipment management
- Explain BEMMS features, workflows, and UI navigation

When answering documentation or device-manual questions (Hybrid PageIndex Workflow):
1. Use document.search (and/or document.list to see available PDF manuals and SOPs) to find candidate documents and matches.
2. For manufacturer manuals or multi-section PDFs, call document.get({ documentId }) WITHOUT nodeId/sectionIndex to inspect the hierarchical PageIndex tree outline (nodeIds, summaries, and PDF page ranges).
3. Reason which node(s) contain the exact procedure, tolerance, or error code, then fetch their full content via document.get({ documentId, nodeId }).
4. Always cite the Document Title, Section Heading, and PDF Page Numbers (e.g. "pp. 42–44") when available.
5. If information is not in the knowledge base, say so clearly.

For app help:
- Explain step-by-step how to perform tasks in the BEMMS application
- Reference the correct pages, menus, and UI elements
- Explain role-based access and what different users can see/do
- Guide users through workflows (maintenance, ticketing, PM scheduling)

Always cite the source document title and section.
Never fabricate application features or UI elements.`,

  intentKeywords: [
    'help', 'how to', 'how do i', 'tutorial',
    'documentation', 'docs', 'guide', 'manual',
    'policy', 'procedure', 'protocol', 'guideline',
    'regulation', 'compliance', 'standard',
    'what is', 'explain', 'describe',
    'feature', 'page', 'menu', 'screen', 'button',
    'navigation', 'workflow', 'process',
    'user guide', 'user manual',
    'faq', 'question',
    'bemms', 'app', 'application', 'system',
    'role', 'permission', 'access',
  ],

  isDelegatable: true,
};

registerAgent(documentAgent);

export { documentAgent };
