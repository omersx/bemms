/**
 * BEMMS AI — Approval Service
 *
 * Manages the lifecycle of AI-proposed write actions:
 *   create (pending) → review (approved/rejected) → execute → store result
 *
 * Critical rules:
 * - Only pending, non-expired approvals can be reviewed
 * - Execution calls the existing BEMMS server actions (no duplicate logic)
 * - The reviewer must have the same org scope as the proposer
 * - Everything is audited in the agent_audit_events table
 */

import { db } from '@/lib/db';
import { agentApprovals } from '@/lib/db/schema';
import { eq, and, lt, desc } from 'drizzle-orm';
import type { SessionUser } from '@/lib/auth/types';
import type { ApprovalRequest, ApprovalRecord, ApprovalReviewInput, ApprovalResult } from './types';
import { getExpirationMinutes } from './policies';
import { createAgentAuditEvent } from '../audit';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:approvals');

// ── Create a new approval proposal ───────────────────────────────────────────

export async function createApproval(
  request: ApprovalRequest,
  actor: SessionUser,
): Promise<ApprovalRecord> {
  const expirationMinutes = getExpirationMinutes(request.toolName);
  const expiresAt = new Date(Date.now() + expirationMinutes * 60 * 1000);

  const [approval] = await db.insert(agentApprovals).values({
    sessionId: request.sessionId,
    userId: request.userId,
    organizationId: request.organizationId,
    toolName: request.toolName,
    proposedPayload: request.proposedPayload,
    proposalSummary: request.proposalSummary,
    status: 'pending',
    expiresAt,
  }).returning();

  log.info(`Approval created: ${request.toolName}`, {
    approvalId: approval.id,
    toolName: request.toolName,
    sessionId: request.sessionId,
    expiresAt: expiresAt.toISOString(),
  });

  await createAgentAuditEvent({
    organizationId: request.organizationId,
    userId: actor.id,
    sessionId: request.sessionId,
    eventType: 'tool_call',
    toolName: request.toolName,
    metadata: {
      action: 'proposal_created',
      approvalId: approval.id,
      proposalSummary: request.proposalSummary,
    },
  });

  return mapToApprovalRecord(approval);
}

// ── Get a single approval by ID ──────────────────────────────────────────────

export async function getApproval(approvalId: string): Promise<ApprovalRecord | null> {
  const approval = await db.query.agentApprovals.findFirst({
    where: eq(agentApprovals.id, approvalId),
  });

  if (!approval) return null;
  return mapToApprovalRecord(approval);
}

// ── Get pending approvals for a session ──────────────────────────────────────

export async function getPendingApprovals(
  sessionId: string,
  organizationId: string,
): Promise<ApprovalRecord[]> {
  const results = await db.query.agentApprovals.findMany({
    where: and(
      eq(agentApprovals.sessionId, sessionId),
      eq(agentApprovals.organizationId, organizationId),
      eq(agentApprovals.status, 'pending'),
    ),
    orderBy: [desc(agentApprovals.createdAt)],
  });

  return results.map(mapToApprovalRecord);
}

// ── Review (approve or reject) a proposal ────────────────────────────────────

export async function reviewApproval(
  input: ApprovalReviewInput,
  actor: SessionUser,
): Promise<ApprovalResult> {
  // 1. Load the approval
  const approval = await db.query.agentApprovals.findFirst({
    where: eq(agentApprovals.id, input.approvalId),
  });

  if (!approval) {
    return { approvalId: input.approvalId, status: 'failed', error: 'Approval not found' };
  }

  // 2. Verify org scope — reviewer must be in the same org
  if (approval.organizationId !== actor.organizationId) {
    log.warn('Cross-org approval review attempt blocked', {
      approvalId: input.approvalId,
      approvalOrg: approval.organizationId,
      actorOrg: actor.organizationId,
    });
    return { approvalId: input.approvalId, status: 'failed', error: 'Organization mismatch' };
  }

  // 3. Check if still pending
  if (approval.status !== 'pending') {
    return {
      approvalId: input.approvalId,
      status: approval.status as ApprovalResult['status'],
      error: `Approval is already ${approval.status}`,
    };
  }

  // 4. Check if expired
  if (new Date() > approval.expiresAt) {
    await db.update(agentApprovals)
      .set({ status: 'expired' })
      .where(eq(agentApprovals.id, input.approvalId));

    log.info('Approval expired during review', { approvalId: input.approvalId });
    return { approvalId: input.approvalId, status: 'expired', error: 'Proposal has expired' };
  }

  // 5. Apply the decision
  const now = new Date();

  if (input.decision === 'rejected') {
    await db.update(agentApprovals)
      .set({
        status: 'rejected',
        reviewedByUserId: actor.id,
        reviewedAt: now,
        rejectionReason: input.rejectionReason || null,
      })
      .where(eq(agentApprovals.id, input.approvalId));

    log.info('Approval rejected', {
      approvalId: input.approvalId,
      reviewedBy: actor.id,
      reason: input.rejectionReason,
    });

    await createAgentAuditEvent({
      organizationId: approval.organizationId,
      userId: actor.id,
      sessionId: approval.sessionId,
      eventType: 'tool_call',
      toolName: approval.toolName,
      metadata: {
        action: 'proposal_rejected',
        approvalId: input.approvalId,
        rejectionReason: input.rejectionReason,
      },
    });

    return { approvalId: input.approvalId, status: 'rejected' };
  }

  // 6. Approved — mark as approved (execution is a separate step)
  await db.update(agentApprovals)
    .set({
      status: 'approved',
      reviewedByUserId: actor.id,
      reviewedAt: now,
    })
    .where(eq(agentApprovals.id, input.approvalId));

  log.info('Approval approved', {
    approvalId: input.approvalId,
    reviewedBy: actor.id,
    toolName: approval.toolName,
  });

  await createAgentAuditEvent({
    organizationId: approval.organizationId,
    userId: actor.id,
    sessionId: approval.sessionId,
    eventType: 'tool_call',
    toolName: approval.toolName,
    metadata: {
      action: 'proposal_approved',
      approvalId: input.approvalId,
    },
  });

  return { approvalId: input.approvalId, status: 'approved' };
}

// ── Execute an approved proposal ─────────────────────────────────────────────

export async function executeApproval(
  approvalId: string,
  executor: (payload: Record<string, unknown>) => Promise<{ success: boolean; data?: unknown; error?: string }>,
  actor: SessionUser,
): Promise<ApprovalResult> {
  // 1. Load the approval
  const approval = await db.query.agentApprovals.findFirst({
    where: eq(agentApprovals.id, approvalId),
  });

  if (!approval) {
    return { approvalId, status: 'failed', error: 'Approval not found' };
  }

  // 2. Must be in 'approved' status
  if (approval.status !== 'approved') {
    return {
      approvalId,
      status: approval.status as ApprovalResult['status'],
      error: `Cannot execute: approval is ${approval.status}`,
    };
  }

  // 3. Execute via the provided callback (which calls the real BEMMS action)
  try {
    log.info(`Executing approved proposal: ${approval.toolName}`, {
      approvalId,
      toolName: approval.toolName,
    });

    const payload = approval.proposedPayload as Record<string, unknown>;
    const result = await executor(payload);

    if (result.success) {
      await db.update(agentApprovals)
        .set({
          status: 'executed',
          executionResult: { success: true, data: result.data } as Record<string, unknown>,
        })
        .where(eq(agentApprovals.id, approvalId));

      log.info('Approval executed successfully', {
        approvalId,
        toolName: approval.toolName,
      });

      await createAgentAuditEvent({
        organizationId: approval.organizationId,
        userId: actor.id,
        sessionId: approval.sessionId,
        eventType: 'tool_call',
        toolName: approval.toolName,
        metadata: {
          action: 'proposal_executed',
          approvalId,
          success: true,
        },
      });

      return {
        approvalId,
        status: 'executed',
        executionResult: { success: true, data: result.data } as Record<string, unknown>,
      };
    } else {
      await db.update(agentApprovals)
        .set({
          status: 'failed',
          executionResult: { success: false, error: result.error } as Record<string, unknown>,
        })
        .where(eq(agentApprovals.id, approvalId));

      log.error(`Approval execution failed: ${result.error}`, {
        approvalId,
        toolName: approval.toolName,
      });

      return { approvalId, status: 'failed', error: result.error };
    }
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown execution error';

    await db.update(agentApprovals)
      .set({
        status: 'failed',
        executionResult: { success: false, error: errorMessage } as Record<string, unknown>,
      })
      .where(eq(agentApprovals.id, approvalId));

    log.error(`Approval execution threw: ${errorMessage}`, {
      approvalId,
      toolName: approval.toolName,
    });

    return { approvalId, status: 'failed', error: errorMessage };
  }
}

// ── Expire stale proposals ───────────────────────────────────────────────────

export async function expireStaleApprovals(): Promise<number> {
  const now = new Date();

  const result = await db.update(agentApprovals)
    .set({ status: 'expired' })
    .where(
      and(
        eq(agentApprovals.status, 'pending'),
        lt(agentApprovals.expiresAt, now),
      ),
    )
    .returning({ id: agentApprovals.id });

  if (result.length > 0) {
    log.info(`Expired ${result.length} stale approval(s)`);
  }

  return result.length;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function mapToApprovalRecord(row: typeof agentApprovals.$inferSelect): ApprovalRecord {
  return {
    id: row.id,
    sessionId: row.sessionId,
    userId: row.userId,
    organizationId: row.organizationId,
    toolName: row.toolName,
    proposedPayload: row.proposedPayload as Record<string, unknown>,
    proposalSummary: row.proposalSummary,
    status: row.status as ApprovalRecord['status'],
    reviewedByUserId: row.reviewedByUserId,
    reviewedAt: row.reviewedAt,
    rejectionReason: row.rejectionReason,
    executionResult: row.executionResult as Record<string, unknown> | null,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  };
}
