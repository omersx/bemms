/**
 * BEMMS AI — Approval System Types
 *
 * Defines types for the write-tool approval flow. The AI proposes actions,
 * humans review and confirm them, and BEMMS executes through its normal
 * validation → permission → state machine → audit pipeline.
 */

// ── Approval status ───────────────────────────────────────────────────────────

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired' | 'executed' | 'failed';

// ── Approval policy ───────────────────────────────────────────────────────────

export interface ApprovalPolicy {
  /** Tool name this policy applies to */
  toolName: string;

  /** Human-readable label for the action */
  actionLabel: string;

  /** Whether this tool always requires approval (write tools = always true) */
  requiresApproval: true;

  /** Approval level: 'confirmation' = same user can confirm, 'admin_approval' = needs manager */
  approvalLevel: 'confirmation' | 'admin_approval';

  /** How many minutes before the proposal expires (default 30) */
  expiresAfterMinutes: number;
}

// ── Approval request (creating a proposal) ────────────────────────────────────

export interface ApprovalRequest {
  /** The write tool that generated this proposal */
  toolName: string;

  /** The copilot session this proposal belongs to */
  sessionId: string;

  /** The user who triggered the AI proposal */
  userId: string;

  /** Organization scope */
  organizationId: string;

  /** The validated payload the tool wants to execute */
  proposedPayload: Record<string, unknown>;

  /** Human-readable summary of what the AI is proposing */
  proposalSummary: string;
}

// ── Approval record (from database) ──────────────────────────────────────────

export interface ApprovalRecord {
  id: string;
  sessionId: string;
  userId: string;
  organizationId: string;
  toolName: string;
  proposedPayload: Record<string, unknown>;
  proposalSummary: string;
  status: ApprovalStatus;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  rejectionReason: string | null;
  executionResult: Record<string, unknown> | null;
  expiresAt: Date;
  createdAt: Date;
}

// ── Approval review (user decision) ──────────────────────────────────────────

export interface ApprovalReviewInput {
  /** The approval ID */
  approvalId: string;

  /** The decision: approve or reject */
  decision: 'approved' | 'rejected';

  /** Reason for rejection (required when rejecting) */
  rejectionReason?: string;
}

// ── Approval result (after execution) ────────────────────────────────────────

export interface ApprovalResult {
  approvalId: string;
  status: ApprovalStatus;
  executionResult?: Record<string, unknown>;
  error?: string;
}
