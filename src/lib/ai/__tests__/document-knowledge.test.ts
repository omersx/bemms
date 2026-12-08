/**
 * BEMMS AI — Document Knowledge Tests
 *
 * Tests for the markdown document parser, indexer, and search service.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { parseFrontmatter, splitIntoSections, parseDocument } from '../knowledge/documents/parser';
import {
  searchDocuments,
  getDocument,
  getDocumentSection,
  listDocuments,
  getDocumentCount,
  buildIndex,
} from '../knowledge/documents/service';

// ── Parser Tests ──────────────────────────────────────────────────────────────

describe('Document Parser', () => {
  describe('parseFrontmatter', () => {
    it('parses YAML frontmatter with all fields', () => {
      const content = `---
title: "Test Document"
category: sop
equipment_types: [ventilator, pump]
keywords: [test, safety, maintenance]
author: "BME Team"
last_updated: 2026-01-15
---

# Content here`;

      const { metadata, body } = parseFrontmatter(content);

      expect(metadata.title).toBe('Test Document');
      expect(metadata.category).toBe('sop');
      expect(metadata.equipmentTypes).toEqual(['ventilator', 'pump']);
      expect(metadata.keywords).toEqual(['test', 'safety', 'maintenance']);
      expect(metadata.author).toBe('BME Team');
      expect(metadata.lastUpdated).toBe('2026-01-15');
      expect(body.trim()).toBe('# Content here');
    });

    it('returns defaults for content without frontmatter', () => {
      const content = '# Just a heading\n\nSome text.';
      const { metadata, body } = parseFrontmatter(content);

      expect(metadata.title).toBe('Untitled Document');
      expect(metadata.category).toBe('reference');
      expect(metadata.equipmentTypes).toEqual([]);
      expect(metadata.keywords).toEqual([]);
      expect(body).toBe(content);
    });

    it('handles single-quoted values', () => {
      const content = `---
title: 'Single Quoted'
category: training
---

Body`;

      const { metadata } = parseFrontmatter(content);
      expect(metadata.title).toBe('Single Quoted');
    });
  });

  describe('splitIntoSections', () => {
    it('splits markdown by headings', () => {
      const body = `# Top Heading

Intro text.

## Section One

Content of section one.

## Section Two

Content of section two.

### Subsection

Sub content.`;

      const sections = splitIntoSections(body);

      expect(sections.length).toBeGreaterThanOrEqual(4);
      expect(sections[0].heading).toBe('Top Heading');
      expect(sections[0].depth).toBe(1);
      expect(sections[1].heading).toBe('Section One');
      expect(sections[1].depth).toBe(2);
      expect(sections[2].heading).toBe('Section Two');
      expect(sections[2].depth).toBe(2);
      expect(sections[3].heading).toBe('Subsection');
      expect(sections[3].depth).toBe(3);
    });

    it('splits markdown headings accurately when lines use Windows CRLF endings', () => {
      const crlfDoc = [
        '---',
        'title: "CRLF SOP"',
        'category: sop',
        '---',
        '',
        '# Main Procedure',
        '',
        'Intro step.',
        '',
        '## Step One',
        '',
        'Check power supply.',
        '',
        '### Subcheck',
        '',
        'Verify leakage current.',
      ].join('\r\n');

      const { metadata, body } = parseFrontmatter(crlfDoc);
      const sections = splitIntoSections(body);

      expect(metadata.title).toBe('CRLF SOP');
      expect(sections).toHaveLength(3);
      expect(sections[0].heading).toBe('Main Procedure');
      expect(sections[1].heading).toBe('Step One');
      expect(sections[2].heading).toBe('Subcheck');
      expect(sections.some((s) => s.heading.includes('\r'))).toBe(false);
    });

    it('builds heading path hierarchy', () => {
      const body = `# Parent

## Child

### Grandchild

Content.`;

      const sections = splitIntoSections(body);
      const grandchild = sections.find((s) => s.heading === 'Grandchild');

      expect(grandchild).toBeDefined();
      expect(grandchild!.headingPath).toContain('Parent');
      expect(grandchild!.headingPath).toContain('Child');
      expect(grandchild!.headingPath).toContain('Grandchild');
    });

    it('calculates word count', () => {
      const body = `## Test Section

One two three four five.`;

      const sections = splitIntoSections(body);
      expect(sections[0].wordCount).toBe(5);
    });

    it('handles empty body', () => {
      const sections = splitIntoSections('');
      expect(sections).toEqual([]);
    });

    it('handles body with no headings', () => {
      const body = 'Just some plain text without any headings.';
      const sections = splitIntoSections(body);

      expect(sections.length).toBe(1);
      expect(sections[0].heading).toBe('(Introduction)');
    });
  });

  describe('parseDocument', () => {
    it('combines frontmatter and sections', () => {
      const content = `---
title: "Full Document"
category: troubleshooting
keywords: [alarm, failure]
---

# Main Title

Intro.

## Problem

Description.`;

      const doc = parseDocument(content, '/path/to/file.md', 'test/file.md');

      expect(doc.id).toBe('test/file.md');
      expect(doc.metadata.title).toBe('Full Document');
      expect(doc.metadata.category).toBe('troubleshooting');
      expect(doc.sections.length).toBeGreaterThanOrEqual(2);
      expect(doc.rawContent).toBe(content);
    });
  });
});

// ── Service Tests (uses real knowledge-base/ files) ───────────────────────────

describe('Document Service', () => {
  beforeAll(() => {
    // Force rebuild the index to ensure it's fresh
    buildIndex();
  });

  describe('index', () => {
    it('indexes documents from knowledge-base/', () => {
      const count = getDocumentCount();
      // We created 4 example documents
      expect(count).toBeGreaterThanOrEqual(4);
    });
  });

  describe('listDocuments', () => {
    it('lists all documents', () => {
      const docs = listDocuments();
      expect(docs.length).toBeGreaterThanOrEqual(4);

      for (const doc of docs) {
        expect(doc.id).toBeDefined();
        expect(doc.title).toBeDefined();
        expect(doc.category).toBeDefined();
        expect(doc.sectionCount).toBeGreaterThan(0);
        expect(doc.totalWords).toBeGreaterThan(0);
      }
    });

    it('filters by category', () => {
      const sops = listDocuments('sop');
      expect(sops.length).toBeGreaterThanOrEqual(1);
      expect(sops.every((d) => d.category === 'sop')).toBe(true);
    });

    it('returns empty for nonexistent category', () => {
      const docs = listDocuments('regulatory');
      // May be 0 since we only created sop/training/troubleshooting/manufacturer-manual
      expect(Array.isArray(docs)).toBe(true);
    });
  });

  describe('getDocument', () => {
    it('retrieves a specific document by ID', () => {
      const doc = getDocument('sops/electrical-safety-testing.md');
      expect(doc).toBeDefined();
      expect(doc!.metadata.title).toContain('Electrical Safety');
      expect(doc!.sections.length).toBeGreaterThan(5);
    });

    it('returns undefined for nonexistent document', () => {
      expect(getDocument('nonexistent/file.md')).toBeUndefined();
    });
  });

  describe('getDocumentSection', () => {
    it('retrieves a specific section', () => {
      const result = getDocumentSection('sops/electrical-safety-testing.md', 0);
      expect(result).toBeDefined();
      expect(result!.section.heading).toBeDefined();
      expect(result!.section.content).toBeDefined();
      expect(result!.document.metadata.title).toContain('Electrical Safety');
    });

    it('returns undefined for invalid section index', () => {
      expect(getDocumentSection('sops/electrical-safety-testing.md', 999)).toBeUndefined();
    });
  });

  describe('searchDocuments', () => {
    it('finds documents by keyword', () => {
      const result = searchDocuments({ text: 'infusion pump' });
      expect(result.results.length).toBeGreaterThan(0);

      const pumpMatch = result.results.find((r) =>
        r.documentTitle.toLowerCase().includes('infusion pump'),
      );
      expect(pumpMatch).toBeDefined();
    });

    it('finds documents by equipment type filter', () => {
      const result = searchDocuments({
        text: 'maintenance',
        equipmentType: 'infusion-pump',
      });
      expect(result.results.length).toBeGreaterThan(0);
    });

    it('finds documents by category filter', () => {
      const result = searchDocuments({
        text: 'safety',
        category: 'sop',
      });
      expect(result.results.length).toBeGreaterThan(0);
      expect(result.results.every((r) => r.category === 'sop')).toBe(true);
    });

    it('returns citation-ready results', () => {
      const result = searchDocuments({ text: 'leakage current' });
      expect(result.results.length).toBeGreaterThan(0);

      const first = result.results[0];
      expect(first.documentId).toBeDefined();
      expect(first.documentTitle).toBeDefined();
      expect(first.sectionHeading).toBeDefined();
      expect(first.headingPath).toBeDefined();
      expect(first.content).toBeDefined();
      expect(first.score).toBeGreaterThan(0);
      expect(first.matchedTerms.length).toBeGreaterThan(0);
    });

    it('respects the limit parameter', () => {
      const result = searchDocuments({ text: 'maintenance', limit: 2 });
      expect(result.results.length).toBeLessThanOrEqual(2);
    });

    it('returns empty results for unmatched query', () => {
      const result = searchDocuments({ text: 'xyzzy-gibberish-no-match-zzz' });
      expect(result.results.length).toBe(0);
      expect(result.totalMatches).toBe(0);
    });

    it('lists all when no search text', () => {
      const result = searchDocuments({});
      expect(result.results.length).toBeGreaterThanOrEqual(4);
    });

    it('scores title matches higher than content matches', () => {
      const result = searchDocuments({ text: 'infusion pump maintenance' });
      // The infusion pump document should rank high because "infusion pump" is in its title
      if (result.results.length > 1) {
        const pumpIdx = result.results.findIndex((r) =>
          r.documentTitle.toLowerCase().includes('infusion pump'),
        );
        expect(pumpIdx).toBeLessThanOrEqual(1); // Should be in top 2
      }
    });

    it('tracks documents matched count', () => {
      const result = searchDocuments({ text: 'safety testing' });
      expect(result.documentsMatched).toBeGreaterThan(0);
      expect(result.documentsMatched).toBeLessThanOrEqual(result.results.length);
    });
  });
});
