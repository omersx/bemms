/**
 * BEMMS AI — Copilot Streaming API Route
 *
 * POST /api/ai/copilot/stream
 *
 * Streams AgentStep events via Server-Sent Events (SSE) for the
 * agent-style copilot UI. Each step is sent as a JSON-serialized
 * `data:` line.
 *
 * Security:
 * - Requires session authentication (same as all BEMMS routes)
 * - Feature flag check (copilotEnabled)
 * - Organization-scoped (user's org resolved server-side)
 * - Cache-Control: no-store (streaming, user-specific)
 */

import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { processCopilotRequest } from '@/lib/ai/orchestrator/orchestrator';
import { copilotMessageSchema } from '@/lib/validators/ai';
import { systemSettingsSchema } from '@/lib/validators/system-settings';
import { db } from '@/lib/db';
import { organizations } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import type { SessionUser } from '@/lib/auth/types';
import type { AgentStep } from '@/lib/ai/orchestrator/steps';
import { getLogger } from '@/lib/logger';

const log = getLogger('api:ai:copilot:stream');

export async function POST(request: NextRequest) {
  // 1. Authenticate
  const session = await auth();
  const user = session?.user as SessionUser | undefined;

  if (!user) {
    return NextResponse.json(
      { error: 'Authentication required' },
      { status: 401 },
    );
  }

  if (!user.organizationId) {
    return NextResponse.json(
      { error: 'Organization required' },
      { status: 403 },
    );
  }

  // 2. Feature flag check
  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, user.organizationId),
  });
  const parsed = systemSettingsSchema.safeParse(org?.settings || {});
  if (!parsed.success || !(parsed.data.features?.copilotEnabled)) {
    return NextResponse.json(
      { error: 'Engineering Copilot is not enabled' },
      { status: 403 },
    );
  }

  // 3. Parse and validate input
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON' },
      { status: 400 },
    );
  }

  const parseResult = copilotMessageSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      { error: 'Invalid request', details: parseResult.error.flatten() },
      { status: 400 },
    );
  }

  const data = parseResult.data;

  // 4. Create SSE stream
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (step: AgentStep) => {
        try {
          const line = `data: ${JSON.stringify(step)}\n\n`;
          controller.enqueue(encoder.encode(line));
        } catch {
          // Stream may be closed by client — silently ignore
        }
      };

      try {
        await processCopilotRequest(
          user,
          {
            message: data.message,
            sessionId: data.sessionId,
            context: data.context,
            locale: data.locale,
          },
          emit,
        );
      } catch (error: any) {
        log.error('Copilot stream error', error);
        emit({ type: 'error', message: 'An unexpected error occurred.' });
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed
        }
      }
    },
  });

  // 5. Return SSE response
  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-store',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no', // Disable nginx buffering
    },
  });
}
