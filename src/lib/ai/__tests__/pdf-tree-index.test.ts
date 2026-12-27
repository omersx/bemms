/**
 * BEMMS AI — PageIndex PDF Tree Builder, Hybrid Search & Org Isolation Tests
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const mockDb = vi.hoisted(() => ({
  execute: vi.fn().mockResolvedValue(undefined),
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  transaction: vi.fn(),
  query: {
    aiKnowledgeDocuments: { findFirst: vi.fn() },
  },
}));

const mockResolveProvider = vi.hoisted(() => vi.fn());

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('../settings/runtime-config', () => ({
  hydrateRuntimeAIConfig: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../routing/resolve', () => ({
  resolveProviderForMessage: mockResolveProvider,
}));

import { isValidPdfBuffer, type PDFExtractionResult } from '../knowledge/documents/pdf-extractor';
import { buildPdfDocumentTree } from '../knowledge/documents/tree-builder';
import {
  getDocumentNode,
  getDocumentTreeOutline,
  invalidateIndex,
  listDocuments,
  removeCachedDocument,
  searchDocuments,
  upsertCachedDocument,
} from '../knowledge/documents/service';
import type { IndexedDocument } from '../knowledge/documents/types';

function makeExtraction(overrides?: Partial<PDFExtractionResult>): PDFExtractionResult {
  return {
    totalPages: 4,
    pages: [
      { pageNumber: 1, text: 'Philips IntelliVue MX500 Service Manual\nGeneral safety notices.', wordCount: 9, charCount: 68 },
      { pageNumber: 2, text: 'Preventive maintenance checks and leakage current limit 100 uA.', wordCount: 10, charCount: 64 },
      { pageNumber: 3, text: 'Alarm Error Code E-204 indicates SpO2 module communication timeout. Replace sensor cable.', wordCount: 12, charCount: 89 },
      { pageNumber: 4, text: 'Calibration verification steps for NIBP cuff pressure accuracy +/- 3 mmHg.', wordCount: 11, charCount: 73 },
    ],
    outline: [
      {
        title: 'Safety & Overview',
        pageNumber: 1,
        children: [
          { title: 'Leakage Current Limits', pageNumber: 2, children: [] },
        ],
      },
      {
        title: 'Troubleshooting & Error Codes',
        pageNumber: 3,
        children: [],
      },
      {
        title: 'NIBP Calibration',
        pageNumber: 4,
        children: [],
      },
    ],
    meta: { title: 'MX500 Service Manual', author: 'Philips' },
    totalWords: 42,
    totalChars: 294,
    isLikelyScanned: false,
    ...overrides,
  };
}

describe('PageIndex PDF Tree & Hybrid Search', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateIndex();
    mockResolveProvider.mockReturnValue(undefined);
  });

  it('validates PDF magic bytes accurately', () => {
    expect(isValidPdfBuffer(Buffer.from('%PDF-1.7\n1 0 obj'))).toBe(true);
    expect(isValidPdfBuffer(Buffer.from('not a pdf document'))).toBe(false);
    expect(isValidPdfBuffer(Buffer.from(''))).toBe(false);
  });

  it('builds hierarchical PageIndex tree from PDF outline bookmarks with page ranges', async () => {
    const extraction = makeExtraction();
    const tree = await buildPdfDocumentTree(extraction, {
      title: 'MX500 Service Manual',
      generateAiSummaries: false,
    });

    expect(tree.indexMode).toBe('pdf_outline');
    expect(tree.hasAiSummaries).toBe(false);
    expect(tree.sections).toHaveLength(4);

    const [safety, leakage, errorCodes, nibp] = tree.sections;
    expect(safety.nodeId).toBe('0001');
    expect(safety.parentNodeId).toBeNull();
    expect(safety.pageStart).toBe(1);
    expect(safety.pageEnd).toBe(1);

    expect(leakage.nodeId).toBe('0002');
    expect(leakage.parentNodeId).toBe('0001');
    expect(leakage.headingPath).toBe('Safety & Overview > Leakage Current Limits');
    expect(leakage.pageStart).toBe(2);
    expect(leakage.content).toContain('100 uA');

    expect(errorCodes.pageStart).toBe(3);
    expect(errorCodes.content).toContain('E-204');
    expect(nibp.pageStart).toBe(4);
  });

  it('falls back to heuristic heading detection when PDF has no outline bookmarks', async () => {
    const extraction = makeExtraction({
      outline: [],
      pages: [
        {
          pageNumber: 1,
          text: '1. Safety Warnings\nAlways disconnect AC mains before opening enclosure.',
          wordCount: 10,
          charCount: 68,
        },
        {
          pageNumber: 2,
          text: '2.1 Battery Replacement\nUse OEM lithium pack 10.8V only.',
          wordCount: 9,
          charCount: 57,
        },
      ],
      totalPages: 2,
    });

    const tree = await buildPdfDocumentTree(extraction, {
      title: 'Infusion Pump Manual',
      generateAiSummaries: false,
    });

    expect(tree.indexMode).toBe('toc_heuristic');
    expect(tree.sections.some((s) => s.heading.includes('Safety Warnings') && s.pageStart === 1)).toBe(true);
    expect(tree.sections.some((s) => s.heading.includes('Battery Replacement') && s.pageStart === 2)).toBe(true);
  });

  it('handles scanned image-only PDFs gracefully with warning node', async () => {
    const scanned = makeExtraction({
      totalPages: 12,
      pages: [{ pageNumber: 1, text: '', wordCount: 0, charCount: 0 }],
      outline: [],
      totalWords: 0,
      totalChars: 0,
      isLikelyScanned: true,
      warning: 'Little or no selectable text extracted (0 words across 12 pages).',
    });

    const tree = await buildPdfDocumentTree(scanned, {
      title: 'Scanned Legacy Manual',
      generateAiSummaries: true,
    });

    expect(tree.sections).toHaveLength(1);
    expect(tree.sections[0].heading).toContain('Scanned PDF');
    expect(tree.sections[0].pageStart).toBe(1);
    expect(tree.sections[0].pageEnd).toBe(12);
    expect(mockResolveProvider).not.toHaveBeenCalled();
  });

  it('enriches nodes with AI summaries when fast LLM provider returns valid JSON', async () => {
    mockResolveProvider.mockReturnValue({
      modelId: 'gpt-4o-mini',
      slot: 'fast',
      provider: {
        id: 'openai',
        name: 'OpenAI',
        generate: vi.fn().mockResolvedValue({
          content: JSON.stringify({
            summaries: [
              {
                nodeId: '0003',
                summary: 'Explains alarm E-204 SpO2 module timeout and sensor cable replacement.',
              },
            ],
          }),
        }),
      },
    });

    // Make candidate sections have >= 20 words so AI summary runs on them
    const richExtraction = makeExtraction({
      pages: [
        { pageNumber: 1, text: 'General safety ' + 'word '.repeat(25), wordCount: 27, charCount: 150 },
        { pageNumber: 2, text: 'Leakage limit ' + 'word '.repeat(25), wordCount: 27, charCount: 150 },
        {
          pageNumber: 3,
          text: 'Error Code E-204 indicates SpO2 module communication timeout during patient monitoring. Inspect interconnect cable pins and replace faulty SpO2 module cable.',
          wordCount: 22,
          charCount: 158,
        },
        { pageNumber: 4, text: 'Calibration ' + 'word '.repeat(25), wordCount: 26, charCount: 150 },
      ],
    });

    const tree = await buildPdfDocumentTree(richExtraction, {
      title: 'MX500 Service Manual',
      generateAiSummaries: true,
    });

    expect(tree.indexMode).toBe('ai_tree');
    expect(tree.hasAiSummaries).toBe(true);
    const errorNode = tree.sections.find((s) => s.nodeId === '0003');
    expect(errorNode?.summary).toContain('E-204 SpO2 module timeout');
  });

  it('supports hybrid search with technical code boost, tree outline retrieval, and org isolation', async () => {
    const extraction = makeExtraction();
    const tree = await buildPdfDocumentTree(extraction, {
      title: 'MX500 Service Manual',
      generateAiSummaries: false,
    });

    const sharedManual: IndexedDocument = {
      id: 'db:manufacturer-manuals/philips-mx500',
      dbId: '11111111-1111-1111-1111-111111111111',
      filePath: 'db:manufacturer-manuals/philips-mx500',
      sourceType: 'pdf',
      storageBackend: 'database',
      organizationId: null,
      manufacturer: 'Philips',
      modelNumber: 'MX500',
      pageCount: 4,
      indexMode: 'pdf_outline',
      ingestionStatus: 'ready',
      hasDownloadableFile: true,
      metadata: {
        title: 'MX500 Service Manual',
        category: 'manufacturer-manual',
        equipmentTypes: ['Patient Monitor'],
        keywords: ['E-204', 'SpO2', 'NIBP'],
        author: 'Philips',
        lastUpdated: '2026-12-08',
      },
      sections: tree.sections,
      rawContent: tree.rawContent,
    };

    const orgPrivateManual: IndexedDocument = {
      ...sharedManual,
      id: 'db:sops/org-a-private-sop',
      dbId: '22222222-2222-2222-2222-222222222222',
      organizationId: 'org-a',
      metadata: {
        ...sharedManual.metadata,
        title: 'Org A Secret SOP',
        category: 'sop',
      },
    };

    upsertCachedDocument(sharedManual);
    upsertCachedDocument(orgPrivateManual);

    // Search for technical error code E-204 from Org B -> sees shared manual, not Org A private SOP
    const searchOrgB = searchDocuments({
      text: 'E-204',
      organizationId: 'org-b',
    });

    expect(searchOrgB.results.length).toBeGreaterThan(0);
    expect(searchOrgB.results[0].documentId).toBe('db:manufacturer-manuals/philips-mx500');
    expect(searchOrgB.results[0].pageStart).toBe(3);
    expect(searchOrgB.results[0].nodeId).toBe('0003');
    expect(searchOrgB.results.some((r) => r.documentId === 'db:sops/org-a-private-sop')).toBe(false);

    // List docs respects org scope
    expect(listDocuments(undefined, 'org-a').some((d) => d.id === 'db:sops/org-a-private-sop')).toBe(true);
    expect(listDocuments(undefined, 'org-b').some((d) => d.id === 'db:sops/org-a-private-sop')).toBe(false);

    // Tree outline + node lookup
    const outline = getDocumentTreeOutline('db:manufacturer-manuals/philips-mx500', 'org-b');
    expect(outline).toHaveLength(4);
    expect(outline![1].parentNodeId).toBe('0001');

    const node = getDocumentNode('db:manufacturer-manuals/philips-mx500', '0001', 'org-b');
    expect(node?.children).toHaveLength(1);
    expect(node?.children[0].heading).toBe('Leakage Current Limits');

    removeCachedDocument('db:manufacturer-manuals/philips-mx500');
    removeCachedDocument('db:sops/org-a-private-sop');
  });

  it('uses word-boundary matching for short terms so "hi" does not match inside "which" or "this"', () => {
    const doc: IndexedDocument = {
      id: 'db:sops/word-boundary-test',
      filePath: 'db:sops/word-boundary-test',
      sourceType: 'markdown',
      storageBackend: 'database',
      organizationId: null,
      metadata: {
        title: 'Infusion Pump Checks',
        category: 'sop',
        equipmentTypes: ['Infusion Pump'],
        keywords: ['pm', 'battery'],
        author: 'BME',
        lastUpdated: '2026-12-27',
      },
      sections: [
        {
          index: 0,
          nodeId: '0001',
          parentNodeId: null,
          heading: 'Inspection',
          depth: 1,
          headingPath: 'Inspection',
          summary: 'Verify which machine requires PM servicing this week.',
          content: 'Verify which machine requires PM servicing this week while checking battery.',
          wordCount: 11,
        },
      ],
      rawContent: 'Verify which machine requires PM servicing this week while checking battery.',
    };

    upsertCachedDocument(doc);
    expect(searchDocuments({ text: 'hi' }).results.some((r) => r.documentId === doc.id)).toBe(false);
    expect(searchDocuments({ text: 'pm' }).results.some((r) => r.documentId === doc.id)).toBe(true);
    removeCachedDocument(doc.id);
  });
});
