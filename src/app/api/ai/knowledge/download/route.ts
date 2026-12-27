/**
 * BEMMS AI — Authenticated Knowledge Base PDF Download Endpoint
 *
 * GET /api/ai/knowledge/download?id=db:...
 */

import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/auth/rbac';
import type { SessionUser } from '@/lib/auth/types';
import { isCopilotEnabled } from '@/lib/actions/ai-knowledge';
import {
  getDbKnowledgeDocumentRecord,
  readBinaryPdfFile,
} from '@/lib/ai/knowledge/documents/db-store';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const session = await auth();
  const user = session?.user as SessionUser | undefined;

  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const isAdmin = hasRole(user.roles || [], 'SYS_ADMIN', 'ORG_ADMIN');
  const copilotOn = await isCopilotEnabled(user.organizationId ?? undefined);
  if (!isAdmin && !copilotOn) {
    return NextResponse.json({ error: 'Engineering Copilot is not enabled' }, { status: 403 });
  }

  const docId = request.nextUrl.searchParams.get('id')?.trim();
  if (!docId) {
    return NextResponse.json({ error: 'Document id query parameter is required' }, { status: 400 });
  }

  const record = await getDbKnowledgeDocumentRecord(docId);
  if (!record || !record.storageKey) {
    return NextResponse.json({ error: 'Downloadable PDF not found' }, { status: 404 });
  }

  if (record.organizationId && record.organizationId !== user.organizationId) {
    return NextResponse.json({ error: 'Access denied' }, { status: 403 });
  }

  const buffer = readBinaryPdfFile(record.storageKey);
  if (!buffer) {
    return NextResponse.json({ error: 'Stored PDF file not found on server' }, { status: 404 });
  }

  const safeDownloadName = (record.fileName || `${record.title}.pdf`).replace(/[^\w.\- ]+/g, '_');

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${safeDownloadName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
