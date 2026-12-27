/**
 * BEMMS AI — PDF Extractor
 *
 * Extracts per-page text, PDF outline bookmarks, and metadata from uploaded
 * biomedical device manuals and PDFs using `unpdf` (serverless-safe PDF.js).
 * Detects image-only/scanned PDFs so the UI and Copilot can warn engineers.
 */

import type { OutlineItem } from 'unpdf';

export interface PDFPageContent {
  /** 1-based page number */
  pageNumber: number;
  /** Extracted normalized text */
  text: string;
  /** Approximate word count on this page */
  wordCount: number;
  /** Character count (trimmed) */
  charCount: number;
}

export interface PDFOutlineNode {
  title: string;
  pageNumber: number | null;
  children: PDFOutlineNode[];
}

export interface PDFExtractionResult {
  totalPages: number;
  pages: PDFPageContent[];
  outline: PDFOutlineNode[];
  meta: {
    title?: string;
    author?: string;
    keywords?: string[];
  };
  totalWords: number;
  totalChars: number;
  isLikelyScanned: boolean;
  warning?: string;
}

/**
 * Verify that the buffer starts with the PDF magic header `%PDF-`.
 */
export function isValidPdfBuffer(buffer: Uint8Array): boolean {
  if (buffer.byteLength < 5) return false;
  // Allow optional UTF-8 BOM / leading whitespace within first 16 bytes
  const headerSlice = Buffer.from(buffer.subarray(0, Math.min(16, buffer.byteLength))).toString('latin1');
  return headerSlice.includes('%PDF-');
}

function normalizePageText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function mapOutlineItems(items: OutlineItem[], totalPages: number): PDFOutlineNode[] {
  const result: PDFOutlineNode[] = [];
  for (const item of items) {
    const title = (item.title || '').replace(/\s+/g, ' ').trim();
    if (!title) continue;

    let pageNumber: number | null = null;
    if (typeof item.targetPageNumber === 'number' && Number.isFinite(item.targetPageNumber)) {
      pageNumber = Math.min(Math.max(1, Math.round(item.targetPageNumber)), Math.max(1, totalPages));
    }

    result.push({
      title,
      pageNumber,
      children: Array.isArray(item.items) ? mapOutlineItems(item.items, totalPages) : [],
    });
  }
  return result;
}

/**
 * Extract page-level text, bookmark outline, and scanned-PDF diagnostics from a PDF binary.
 */
export async function extractPdfContent(pdfBytes: Uint8Array | Buffer): Promise<PDFExtractionResult> {
  const uint8 = pdfBytes instanceof Buffer
    ? new Uint8Array(pdfBytes.buffer, pdfBytes.byteOffset, pdfBytes.byteLength)
    : pdfBytes;

  if (!isValidPdfBuffer(uint8)) {
    throw new Error('File does not appear to be a valid PDF (%PDF- header missing)');
  }

  const { getDocumentProxy, extractText, extractOutline, getMeta } = await import('unpdf');
  const proxy = await getDocumentProxy(uint8);

  try {
    const [textRes, rawOutline, metaRes] = await Promise.all([
      extractText(proxy, { mergePages: false }),
      extractOutline(proxy).catch(() => [] as OutlineItem[]),
      getMeta(proxy).catch(() => ({ info: {} as Record<string, unknown>, metadata: null })),
    ]);

    const totalPages = Math.max(textRes.totalPages || 0, textRes.text.length);
    const pages: PDFPageContent[] = textRes.text.map((raw, idx) => {
      const text = normalizePageText(raw || '');
      const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;
      return {
        pageNumber: idx + 1,
        text,
        wordCount,
        charCount: text.length,
      };
    });

    const totalWords = pages.reduce((sum, p) => sum + p.wordCount, 0);
    const totalChars = pages.reduce((sum, p) => sum + p.charCount, 0);
    const avgCharsPerPage = totalPages > 0 ? totalChars / totalPages : 0;
    const isLikelyScanned = totalPages > 0 && (totalWords < Math.max(15, totalPages * 4) || avgCharsPerPage < 25);

    const outline = mapOutlineItems(rawOutline || [], totalPages);

    const info = (metaRes?.info || {}) as Record<string, unknown>;
    const rawKeywords = typeof info.Keywords === 'string' ? info.Keywords : '';
    const keywords = rawKeywords
      .split(/[,;]+/)
      .map((k) => k.trim())
      .filter(Boolean)
      .slice(0, 20);

    return {
      totalPages,
      pages,
      outline,
      meta: {
        title: typeof info.Title === 'string' && info.Title.trim() ? info.Title.trim() : undefined,
        author: typeof info.Author === 'string' && info.Author.trim() ? info.Author.trim() : undefined,
        keywords: keywords.length > 0 ? keywords : undefined,
      },
      totalWords,
      totalChars,
      isLikelyScanned,
      warning: isLikelyScanned
        ? `Little or no selectable text extracted (${totalWords} words across ${totalPages} pages). This PDF appears to be a scanned image; run OCR before uploading or use a text-searchable PDF.`
        : undefined,
    };
  } finally {
    try {
      const closable = proxy as unknown as { destroy?: () => Promise<void>; cleanup?: () => Promise<void> };
      if (typeof closable.destroy === 'function') {
        await closable.destroy();
      } else if (typeof closable.cleanup === 'function') {
        await closable.cleanup();
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}
