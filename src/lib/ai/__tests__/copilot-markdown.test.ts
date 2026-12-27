/**
 * BEMMS AI — Copilot Markdown Parser & URL Safety Tests
 */

import { describe, it, expect } from 'vitest';
import { isSafeHref, parseMarkdownBlocks } from '../orchestrator/markdown';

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
});
