/**
 * BEMMS AI — Approval Policies
 *
 * Defines per-tool approval policies. All write tools require human
 * confirmation before BEMMS executes the proposed action.
 *
 * Policies are configurable per tool:
 * - 'confirmation': the same user who triggered the AI can confirm
 * - 'admin_approval': a manager/admin must approve (future)
 */

import type { ApprovalPolicy } from './types';

// ── Policy registry ───────────────────────────────────────────────────────────

const policies = new Map<string, ApprovalPolicy>();

/**
 * Register an approval policy for a write tool.
 */
export function registerApprovalPolicy(policy: ApprovalPolicy): void {
  policies.set(policy.toolName, policy);
}

/**
 * Get the approval policy for a tool. Returns undefined for read tools.
 */
export function getApprovalPolicy(toolName: string): ApprovalPolicy | undefined {
  return policies.get(toolName);
}

/**
 * Check if a tool requires approval.
 */
export function requiresApproval(toolName: string): boolean {
  const policy = policies.get(toolName);
  return policy?.requiresApproval ?? false;
}

/**
 * Get the expiration time in minutes for a tool's proposals.
 */
export function getExpirationMinutes(toolName: string): number {
  const policy = policies.get(toolName);
  return policy?.expiresAfterMinutes ?? 30;
}

// ── Built-in policies ─────────────────────────────────────────────────────────

registerApprovalPolicy({
  toolName: 'maintenance.propose_create',
  actionLabel: 'Create Maintenance Task',
  requiresApproval: true,
  approvalLevel: 'confirmation',
  expiresAfterMinutes: 30,
});

registerApprovalPolicy({
  toolName: 'maintenance.propose_assign',
  actionLabel: 'Assign Maintenance Task',
  requiresApproval: true,
  approvalLevel: 'confirmation',
  expiresAfterMinutes: 30,
});

registerApprovalPolicy({
  toolName: 'ticket.propose_create',
  actionLabel: 'Create Helpdesk Ticket',
  requiresApproval: true,
  approvalLevel: 'confirmation',
  expiresAfterMinutes: 30,
});

registerApprovalPolicy({
  toolName: 'skill.propose_create',
  actionLabel: 'Create Agent Skill',
  requiresApproval: true,
  approvalLevel: 'admin_approval',
  expiresAfterMinutes: 30,
});
