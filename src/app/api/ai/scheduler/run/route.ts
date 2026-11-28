/**
 * BEMMS AI — Background Scheduler Execution Route
 *
 * POST /api/ai/scheduler/run
 *
 * Triggers due scheduled background agents (or a specific org schedule when
 * invoked manually by an authorized manager).
 *
 * Authentication modes:
 * 1. Cron worker Bearer token: `Authorization: Bearer <CRON_SECRET>`
 *    Runs all enabled, due schedules across active copilot-enabled orgs.
 * 2. Authenticated admin/manager session (`SYS_ADMIN`, `ORG_ADMIN`, `HOSP_ADMIN`, `BIOMED_MGR`):
 *    Runs either `scheduleId` (if supplied in JSON body) or due schedules strictly
 *    within the user's organization (requires `copilotEnabled`).
 */

import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/auth/rbac';
import { runDueSchedules, runScheduleById } from '@/lib/ai/scheduler/service';
import { isOrganizationBackgroundAgentsAllowed } from '@/lib/ai/scheduler/service-account';
import { scheduleRunSchema } from '@/lib/validators/ai';
import type { SessionUser } from '@/lib/auth/types';
import { getLogger } from '@/lib/logger';

const log = getLogger('api:ai:scheduler:run');

function isValidCronBearerToken(request: NextRequest): boolean {
  const configuredSecret = process.env.CRON_SECRET;
  if (!configuredSecret) return false;

  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;

  const providedToken = authHeader.slice(7).trim();
  const expectedBuf = Buffer.from(configuredSecret, 'utf8');
  const providedBuf = Buffer.from(providedToken, 'utf8');

  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}

export async function POST(request: NextRequest) {
  // 1. Check cron secret authorization first
  if (isValidCronBearerToken(request)) {
    try {
      const results = await runDueSchedules();
      return NextResponse.json(
        { executed: results.length, results },
        { status: 200, headers: { 'Cache-Control': 'no-store' } },
      );
    } catch (error: unknown) {
      log.error('Cron scheduler run failed', error);
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'Scheduler run failed' },
        { status: 500 },
      );
    }
  }

  // 2. Otherwise require authenticated manager/admin session
  const session = await auth();
  const user = session?.user as SessionUser | undefined;

  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  if (!hasRole(user.roles, 'SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN', 'BIOMED_MGR')) {
    return NextResponse.json({ error: 'Insufficient role permissions' }, { status: 403 });
  }

  if (!user.organizationId) {
    return NextResponse.json({ error: 'Organization required' }, { status: 403 });
  }

  const allowed = await isOrganizationBackgroundAgentsAllowed(user.organizationId);
  if (!allowed) {
    return NextResponse.json({ error: 'Engineering Copilot is not enabled' }, { status: 403 });
  }

  // Parse optional body ({ scheduleId?: uuid })
  let scheduleId: string | undefined;
  const contentLength = request.headers.get('content-length');
  if (contentLength && Number(contentLength) > 0) {
    try {
      const body = await request.json();
      if (body && typeof body === 'object' && 'scheduleId' in body) {
        const parsed = scheduleRunSchema.safeParse(body);
        if (!parsed.success) {
          return NextResponse.json(
            { error: 'Invalid scheduleId', details: parsed.error.flatten() },
            { status: 400 },
          );
        }
        scheduleId = parsed.data.scheduleId;
      }
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }
  }

  try {
    if (scheduleId) {
      const result = await runScheduleById(user, scheduleId, 'manual');
      return NextResponse.json(
        { executed: 1, results: [result] },
        { status: 200, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const results = await runDueSchedules({ organizationId: user.organizationId });
    return NextResponse.json(
      { executed: results.length, results },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Scheduler run failed';
    const status = message === 'Schedule not found' ? 404 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
