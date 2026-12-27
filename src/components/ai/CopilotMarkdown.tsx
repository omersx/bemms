'use client';

/**
 * BEMMS AI — Safe React Markdown Renderer for Copilot Messages
 *
 * Zero-dependency, XSS-safe renderer (no `dangerouslySetInnerHTML`) supporting:
 * - Headings (# .. ######)
 * - Fenced code blocks (```lang ... ```)
 * - Paragraphs with line breaks
 * - Unordered (- / * / •) and ordered (1.) lists
 * - Blockquotes (> ...)
 * - Horizontal rules (--- / *** / ___)
 * - GFM pipe tables (| a | b |)
 * - Inline **bold**, *italic*, ***bold italic***, ~~strike~~, `code`, and safe links
 *
 * Designed for streaming output: incomplete markers render cleanly as text.
 */

import React, { Fragment } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import {
  isSafeHref,
  parseMarkdownBlocks,
  type MarkdownBlock,
} from '@/lib/ai/orchestrator/markdown';

export { isSafeHref, parseMarkdownBlocks, type MarkdownBlock };

/**
 * Combined inline token regex:
 * 1: inline code `...`
 * 2/3: link [label](url)
 * 4: bold+italic ***...***
 * 5: bold **...**
 * 6: bold __...__
 * 7: strikethrough ~~...~~
 * 8: italic *...*
 * 9: italic _..._
 */
const INLINE_RE =
  /`([^`\n]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*\*([^*\n]+?)\*\*\*|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|~~([^~\n]+?)~~|\*([^*\n]+?)\*|(?<![\p{L}\p{N}])_([^_\n]+?)_(?![\p{L}\p{N}])/gu;

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let tokenIdx = 0;
  INLINE_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = INLINE_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const key = `${keyPrefix}-${tokenIdx++}`;
    const [full, code, linkLabel, linkUrl, boldItalic, boldStar, boldUnder, strike, italicStar, italicUnder] = match;

    if (code !== undefined) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-background/80 border border-border/60 px-1 py-0.5 font-mono text-[0.82em] break-all"
        >
          {code}
        </code>,
      );
    } else if (linkLabel !== undefined && linkUrl !== undefined) {
      if (isSafeHref(linkUrl)) {
        const isInternal = linkUrl.startsWith('/') || linkUrl.startsWith('#');
        if (isInternal) {
          nodes.push(
            <Link
              key={key}
              href={linkUrl}
              className="text-primary underline underline-offset-2 hover:opacity-80 font-medium"
            >
              {renderInline(linkLabel, `${key}-lnk`)}
            </Link>,
          );
        } else {
          nodes.push(
            <a
              key={key}
              href={linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline underline-offset-2 hover:opacity-80 font-medium"
            >
              {renderInline(linkLabel, `${key}-lnk`)}
            </a>,
          );
        }
      } else {
        nodes.push(full);
      }
    } else if (boldItalic !== undefined) {
      nodes.push(
        <strong key={key} className="font-semibold">
          <em>{renderInline(boldItalic, `${key}-bi`)}</em>
        </strong>,
      );
    } else if (boldStar !== undefined || boldUnder !== undefined) {
      const inner = boldStar ?? boldUnder ?? '';
      nodes.push(
        <strong key={key} className="font-semibold text-foreground">
          {renderInline(inner, `${key}-b`)}
        </strong>,
      );
    } else if (strike !== undefined) {
      nodes.push(
        <del key={key} className="line-through opacity-75">
          {renderInline(strike, `${key}-s`)}
        </del>,
      );
    } else if (italicStar !== undefined || italicUnder !== undefined) {
      const inner = italicStar ?? italicUnder ?? '';
      nodes.push(
        <em key={key} className="italic">
          {renderInline(inner, `${key}-i`)}
        </em>,
      );
    } else {
      nodes.push(full);
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

interface CopilotMarkdownProps {
  content: string;
  className?: string;
}

export function CopilotMarkdown({ content, className }: CopilotMarkdownProps) {
  const blocks = parseMarkdownBlocks(content);

  return (
    <div className={cn('space-y-2 text-sm leading-relaxed break-words min-w-0', className)}>
      {blocks.map((block, idx) => {
        const key = `md-${idx}`;

        switch (block.type) {
          case 'heading': {
            const headingClasses =
              block.level === 1
                ? 'text-base font-bold pt-1'
                : block.level === 2
                  ? 'text-[15px] font-semibold pt-1'
                  : 'text-sm font-semibold pt-0.5';
            return (
              <div key={key} role="heading" aria-level={block.level} className={cn(headingClasses, 'text-foreground')}>
                {renderInline(block.text, key)}
              </div>
            );
          }

          case 'code':
            return (
              <div key={key} className="rounded-lg border border-border/70 bg-background/80 overflow-hidden my-1">
                {block.language && (
                  <div className="border-b border-border/60 bg-muted/60 px-2.5 py-1 text-[10px] font-mono text-muted-foreground uppercase">
                    {block.language}
                  </div>
                )}
                <pre className="overflow-x-auto p-2.5 text-xs font-mono leading-relaxed">
                  <code>{block.code}</code>
                </pre>
              </div>
            );

          case 'hr':
            return <hr key={key} className="my-2 border-border/60" />;

          case 'blockquote':
            return (
              <blockquote
                key={key}
                className="border-s-2 border-primary/50 ps-3 text-muted-foreground italic space-y-1"
              >
                {block.lines.map((qLine, qIdx) => (
                  <p key={`${key}-q-${qIdx}`}>{renderInline(qLine, `${key}-q-${qIdx}`)}</p>
                ))}
              </blockquote>
            );

          case 'ul':
            return (
              <ul key={key} className="list-disc ps-5 space-y-1 marker:text-muted-foreground">
                {block.items.map((item, itemIdx) => (
                  <li key={`${key}-li-${itemIdx}`} className="leading-relaxed">
                    {renderInline(item, `${key}-li-${itemIdx}`)}
                  </li>
                ))}
              </ul>
            );

          case 'ol':
            return (
              <ol key={key} className="list-decimal ps-5 space-y-1 marker:text-muted-foreground">
                {block.items.map((item, itemIdx) => (
                  <li key={`${key}-oli-${itemIdx}`} className="leading-relaxed">
                    {renderInline(item, `${key}-oli-${itemIdx}`)}
                  </li>
                ))}
              </ol>
            );

          case 'table':
            return (
              <div key={key} className="overflow-x-auto rounded-md border border-border/70 my-1">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-background/70">
                    <tr>
                      {block.headers.map((h, hIdx) => (
                        <th
                          key={`${key}-th-${hIdx}`}
                          className="border-b border-border/70 px-2.5 py-1.5 text-start font-semibold text-foreground"
                        >
                          {renderInline(h, `${key}-th-${hIdx}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr key={`${key}-tr-${rIdx}`} className="border-b border-border/40 last:border-b-0">
                        {row.map((cell, cIdx) => (
                          <td key={`${key}-td-${rIdx}-${cIdx}`} className="px-2.5 py-1.5 align-top">
                            {renderInline(cell, `${key}-td-${rIdx}-${cIdx}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case 'paragraph':
            return (
              <p key={key} className="leading-relaxed">
                {block.lines.map((pLine, pIdx) => (
                  <Fragment key={`${key}-p-${pIdx}`}>
                    {pIdx > 0 && <br />}
                    {renderInline(pLine, `${key}-p-${pIdx}`)}
                  </Fragment>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
}
