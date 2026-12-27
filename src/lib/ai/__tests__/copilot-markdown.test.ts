/**
 * BEMMS AI — Copilot Markdown Parser & URL Safety Tests
 */

import { describe, it, expect } from 'vitest';
import { isSafeHref, parseInlineTokens, parseMarkdownBlocks } from '../orchestrator/markdown';

describe('CopilotMarkdown helpers', () => {
  it('parses headings, lists, paragraphs, code blocks, blockquotes, and tables', () => {
    const md = `# Overview

Intro paragraph line 1
line 2

- **Maintenance history** — past repairs
- *Failure patterns* — recurring issues

1. Check power
2. Check fuse

> Note: safety first

\`\`\`json
{"status": "ok"}
\`\`\`

| Code | Meaning |
| --- | --- |
| E-204 | SpO2 timeout |

---`;

    const blocks = parseMarkdownBlocks(md);
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'ul',
      'ol',
      'blockquote',
      'code',
      'table',
      'hr',
    ]);

    const table = blocks.find((b) => b.type === 'table');
    expect(table && table.type === 'table' ? table.headers : []).toEqual(['Code', 'Meaning']);
    expect(table && table.type === 'table' ? table.rows[0] : []).toEqual(['E-204', 'SpO2 timeout']);

    const code = blocks.find((b) => b.type === 'code');
    expect(code && code.type === 'code' ? code.language : '').toBe('json');
    expect(code && code.type === 'code' ? code.code : '').toContain('"status": "ok"');
  });

  it('handles unclosed fenced code blocks cleanly during streaming', () => {
    const blocks = parseMarkdownBlocks('Here is code:\n```ts\nconst x = 1;');
    expect(blocks).toHaveLength(2);
    expect(blocks[1]).toEqual({ type: 'code', language: 'ts', code: 'const x = 1;' });
  });

  it('allows only safe href protocols and internal app routes', () => {
    expect(isSafeHref('/devices/123')).toBe(true);
    expect(isSafeHref('/maintenance/abc#section')).toBe(true);
    expect(isSafeHref('https://example.com/manual.pdf')).toBe(true);
    expect(isSafeHref('http://localhost:3000/admin/copilot')).toBe(true);
    expect(isSafeHref('mailto:support@hospital.org')).toBe(true);

    expect(isSafeHref('javascript:alert(1)')).toBe(false);
    expect(isSafeHref('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeHref('//evil.com/phish')).toBe(false);
  });

  it('parses repeated and nested inline markdown without infinite regex recursion', () => {
    const sample =
      '**Scope:** All devices **Query:** `statusCode = waiting_for_parts` **Result: 1 device found** ' +
      '[**Patient Monitor**](/devices/123) ***bold italic*** ~~strike~~ _em_';

    const t0 = Date.now();
    const tokens = parseInlineTokens(sample);
    const elapsedMs = Date.now() - t0;

    expect(elapsedMs).toBeLessThan(100);
    expect(tokens.some((t) => t.type === 'bold')).toBe(true);
    expect(tokens.some((t) => t.type === 'code' && t.code === 'statusCode = waiting_for_parts')).toBe(true);
    const link = tokens.find((t) => t.type === 'link');
    expect(link && link.type === 'link' ? link.url : '').toBe('/devices/123');
    expect(link && link.type === 'link' ? link.label[0].type : '').toBe('bold');
  });

  it('terminates quickly on adversarial markdown inputs and deep nesting', () => {
    const bt = String.fromCharCode(96);
    const adversarial = [
      '*'.repeat(2000) + 'a',
      '**'.repeat(1000) + 'unclosed bold',
      '[link](http://example.com'.repeat(300),
      '['.repeat(1000) + 'a]b',
      '**الحالة:** جاهز ' + bt + 'HOSP-ICU-002' + bt + ' — [التفاصيل](/devices/123) '.repeat(200),
      'a'.repeat(50000),
      bt.repeat(1000) + 'code',
      '******~~__*deep*__~~******',
    ];

    for (const input of adversarial) {
      const t0 = Date.now();
      const tokens = parseInlineTokens(input);
      expect(Date.now() - t0).toBeLessThan(200);
      expect(tokens.length).toBeGreaterThan(0);
    }
  });
});
