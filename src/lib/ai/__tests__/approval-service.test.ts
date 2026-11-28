/**
 * BEMMS AI — Approval System Tests
 *
 * Tests for:
 * - Approval types and policies
 * - Approval step types
 * - Write tool input validation
 * - Policy registry operations
 */

import { describe, it, expect, beforeEach } from 'vitest';

// ── Side-effect imports: register built-in policies ──────────────────────────
import '../approvals/policies';

// ── Side-effect imports: register write tools ────────────────────────────────
import '../tools/maintenance/propose-create';
import '../tools/maintenance/propose-assign';
import '../tools/ticket/propose-create';

import {
  getApprovalPolicy,
  requiresApproval,
  registerApprovalPolicy,
  getExpirationMinutes,
} from '../approvals/policies';

import type {
  ApprovalPolicy,
  ApprovalRecord,
  ApprovalRequest,
  ApprovalReviewInput,
  ApprovalResult,
  ApprovalStatus,
} from '../approvals/types';

import { getTool, getAllTools, getReadTools } from '../tools/registry';
import type { AgentStep } from '../orchestrator/steps';

// ── Approval Policy Tests ────────────────────────────────────────────────────

describe('Approval Policies', () => {
  it('has policy for maintenance.propose_create', () => {
    const policy = getApprovalPolicy('maintenance.propose_create');
    expect(policy).toBeDefined();
    expect(policy!.toolName).toBe('maintenance.propose_create');
    expect(policy!.requiresApproval).toBe(true);
    expect(policy!.approvalLevel).toBe('confirmation');
    expect(policy!.expiresAfterMinutes).toBe(30);
    expect(policy!.actionLabel).toBe('Create Maintenance Task');
  });

  it('has policy for maintenance.propose_assign', () => {
    const policy = getApprovalPolicy('maintenance.propose_assign');
    expect(policy).toBeDefined();
    expect(policy!.toolName).toBe('maintenance.propose_assign');
    expect(policy!.requiresApproval).toBe(true);
    expect(policy!.actionLabel).toBe('Assign Maintenance Task');
  });

  it('has policy for ticket.propose_create', () => {
    const policy = getApprovalPolicy('ticket.propose_create');
    expect(policy).toBeDefined();
    expect(policy!.toolName).toBe('ticket.propose_create');
    expect(policy!.requiresApproval).toBe(true);
    expect(policy!.actionLabel).toBe('Create Helpdesk Ticket');
  });

  it('returns undefined for read tools', () => {
    expect(getApprovalPolicy('device.search')).toBeUndefined();
    expect(getApprovalPolicy('maintenance.search')).toBeUndefined();
    expect(getApprovalPolicy('nonexistent.tool')).toBeUndefined();
  });

  it('requiresApproval returns true for write tools', () => {
    expect(requiresApproval('maintenance.propose_create')).toBe(true);
    expect(requiresApproval('maintenance.propose_assign')).toBe(true);
    expect(requiresApproval('ticket.propose_create')).toBe(true);
  });

  it('requiresApproval returns false for read tools', () => {
    expect(requiresApproval('device.search')).toBe(false);
    expect(requiresApproval('maintenance.search')).toBe(false);
    expect(requiresApproval('unknown.tool')).toBe(false);
  });

  it('getExpirationMinutes returns correct value', () => {
    expect(getExpirationMinutes('maintenance.propose_create')).toBe(30);
    expect(getExpirationMinutes('unknown.tool')).toBe(30); // default
  });

  it('allows registering a custom policy', () => {
    registerApprovalPolicy({
      toolName: 'test.custom_write',
      actionLabel: 'Custom Write',
      requiresApproval: true,
      approvalLevel: 'admin_approval',
      expiresAfterMinutes: 60,
    });

    const policy = getApprovalPolicy('test.custom_write');
    expect(policy).toBeDefined();
    expect(policy!.approvalLevel).toBe('admin_approval');
    expect(policy!.expiresAfterMinutes).toBe(60);
  });
});

// ── Write Tool Registration Tests ────────────────────────────────────────────

describe('Write Tool Registration', () => {
  it('maintenance.propose_create is registered', () => {
    const tool = getTool('maintenance.propose_create');
    expect(tool).toBeDefined();
    expect(tool!.category).toBe('write');
    expect(tool!.requiresApproval).toBe(true);
    expect(tool!.description).toContain('maintenance task');
  });

  it('maintenance.propose_assign is registered', () => {
    const tool = getTool('maintenance.propose_assign');
    expect(tool).toBeDefined();
    expect(tool!.category).toBe('write');
    expect(tool!.requiresApproval).toBe(true);
    expect(tool!.description).toContain('engineer');
  });

  it('ticket.propose_create is registered', () => {
    const tool = getTool('ticket.propose_create');
    expect(tool).toBeDefined();
    expect(tool!.category).toBe('write');
    expect(tool!.requiresApproval).toBe(true);
    expect(tool!.description).toContain('ticket');
  });

  it('write tools are NOT returned by getReadTools', () => {
    const readTools = getReadTools();
    const readToolNames = readTools.map((t) => t.name);
    expect(readToolNames).not.toContain('maintenance.propose_create');
    expect(readToolNames).not.toContain('maintenance.propose_assign');
    expect(readToolNames).not.toContain('ticket.propose_create');
  });

  it('write tools are returned by getAllTools', () => {
    const allTools = getAllTools();
    const allToolNames = allTools.map((t) => t.name);
    expect(allToolNames).toContain('maintenance.propose_create');
    expect(allToolNames).toContain('maintenance.propose_assign');
    expect(allToolNames).toContain('ticket.propose_create');
  });
});

// ── Approval Types Tests ─────────────────────────────────────────────────────

describe('Approval Types', () => {
  it('ApprovalStatus includes all valid values', () => {
    const statuses: ApprovalStatus[] = ['pending', 'approved', 'rejected', 'expired', 'executed', 'failed'];
    expect(statuses).toHaveLength(6);
  });

  it('ApprovalRequest has the required shape', () => {
    const request: ApprovalRequest = {
      toolName: 'maintenance.propose_create',
      sessionId: '00000000-0000-0000-0000-000000000001',
      userId: '00000000-0000-0000-0000-000000000002',
      organizationId: '00000000-0000-0000-0000-000000000003',
      proposedPayload: { title: 'Test Task', deviceId: '00000000-0000-0000-0000-000000000004' },
      proposalSummary: 'Create corrective maintenance task: "Test Task"',
    };

    expect(request.toolName).toBe('maintenance.propose_create');
    expect(request.proposedPayload).toHaveProperty('title');
    expect(request.proposalSummary).toContain('Test Task');
  });

  it('ApprovalReviewInput requires decision', () => {
    const approve: ApprovalReviewInput = {
      approvalId: '00000000-0000-0000-0000-000000000001',
      decision: 'approved',
    };
    expect(approve.decision).toBe('approved');

    const reject: ApprovalReviewInput = {
      approvalId: '00000000-0000-0000-0000-000000000001',
      decision: 'rejected',
      rejectionReason: 'Not the right device',
    };
    expect(reject.rejectionReason).toBe('Not the right device');
  });

  it('ApprovalResult has the expected shape', () => {
    const result: ApprovalResult = {
      approvalId: '00000000-0000-0000-0000-000000000001',
      status: 'executed',
      executionResult: { success: true, data: { taskNumber: 'TSK-202611-ABC123' } },
    };

    expect(result.status).toBe('executed');
    expect(result.executionResult).toHaveProperty('success');
  });

  it('ApprovalPolicy enforces requiresApproval = true', () => {
    const policy: ApprovalPolicy = {
      toolName: 'test.policy',
      actionLabel: 'Test',
      requiresApproval: true,
      approvalLevel: 'confirmation',
      expiresAfterMinutes: 15,
    };

    expect(policy.requiresApproval).toBe(true);
  });
});

// ── Approval Step Type Tests ─────────────────────────────────────────────────

describe('Approval Step Type', () => {
  it('approval_proposed step has the correct shape', () => {
    const step: AgentStep = {
      type: 'approval_proposed',
      approvalId: '00000000-0000-0000-0000-000000000001',
      toolName: 'maintenance.propose_create',
      actionLabel: 'Create Maintenance Task',
      summary: 'Create corrective maintenance task for VENT-003',
      payload: { title: 'Fix ventilator alarm', maintenanceType: 'corrective_maintenance' },
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    };

    expect(step.type).toBe('approval_proposed');
    if (step.type === 'approval_proposed') {
      expect(step.approvalId).toBeDefined();
      expect(step.toolName).toBe('maintenance.propose_create');
      expect(step.actionLabel).toBe('Create Maintenance Task');
      expect(step.payload).toHaveProperty('title');
      expect(step.expiresAt).toBeDefined();
    }
  });

  it('approval_proposed is part of the AgentStep union', () => {
    const steps: AgentStep[] = [
      { type: 'thinking', message: 'Analyzing request...' },
      { type: 'tool_start', tool: 'device.search', description: 'Searching devices', input: {} },
      { type: 'tool_end', tool: 'device.search', summary: 'Found 1 device', durationMs: 50 },
      {
        type: 'approval_proposed',
        approvalId: 'test-id',
        toolName: 'maintenance.propose_create',
        actionLabel: 'Create Maintenance Task',
        summary: 'Test',
        payload: {},
        expiresAt: new Date().toISOString(),
      },
      { type: 'done', latencyMs: 500 },
    ];

    expect(steps).toHaveLength(5);
    expect(steps[3].type).toBe('approval_proposed');
  });
});

// ── Validator Tests ──────────────────────────────────────────────────────────

describe('Approval Validators', () => {
  // Test the Zod schemas from validators/ai.ts
  it('approvalReviewSchema validates approve decision', async () => {
    const { approvalReviewSchema } = await import('@/lib/validators/ai');
    const result = approvalReviewSchema.safeParse({
      approvalId: '00000000-0000-0000-0000-000000000001',
      decision: 'approved',
    });
    expect(result.success).toBe(true);
  });

  it('approvalReviewSchema validates reject with reason', async () => {
    const { approvalReviewSchema } = await import('@/lib/validators/ai');
    const result = approvalReviewSchema.safeParse({
      approvalId: '00000000-0000-0000-0000-000000000001',
      decision: 'rejected',
      rejectionReason: 'Wrong device',
    });
    expect(result.success).toBe(true);
  });

  it('approvalReviewSchema rejects reject without reason', async () => {
    const { approvalReviewSchema } = await import('@/lib/validators/ai');
    const result = approvalReviewSchema.safeParse({
      approvalId: '00000000-0000-0000-0000-000000000001',
      decision: 'rejected',
    });
    expect(result.success).toBe(false);
  });

  it('approvalReviewSchema rejects invalid UUID', async () => {
    const { approvalReviewSchema } = await import('@/lib/validators/ai');
    const result = approvalReviewSchema.safeParse({
      approvalId: 'not-a-uuid',
      decision: 'approved',
    });
    expect(result.success).toBe(false);
  });

  it('approvalReviewSchema rejects invalid decision', async () => {
    const { approvalReviewSchema } = await import('@/lib/validators/ai');
    const result = approvalReviewSchema.safeParse({
      approvalId: '00000000-0000-0000-0000-000000000001',
      decision: 'maybe',
    });
    expect(result.success).toBe(false);
  });

  it('approvalExecuteSchema validates correctly', async () => {
    const { approvalExecuteSchema } = await import('@/lib/validators/ai');
    const valid = approvalExecuteSchema.safeParse({
      approvalId: '00000000-0000-0000-0000-000000000001',
    });
    expect(valid.success).toBe(true);

    const invalid = approvalExecuteSchema.safeParse({ approvalId: 'nope' });
    expect(invalid.success).toBe(false);
  });
});

// ── Write Tool Input Validation Tests ────────────────────────────────────────

describe('Write Tool Input Schemas', () => {
  it('maintenance.propose_create validates minimal input', () => {
    const tool = getTool('maintenance.propose_create');
    expect(tool).toBeDefined();

    const result = tool!.inputSchema.safeParse({
      deviceId: '00000000-0000-0000-0000-000000000001',
      organizationId: '00000000-0000-0000-0000-000000000002',
      hospitalId: '00000000-0000-0000-0000-000000000003',
      maintenanceType: 'corrective_maintenance',
      title: 'Fix ventilator alarm',
      sessionId: '00000000-0000-0000-0000-000000000004',
    });
    expect(result.success).toBe(true);
  });

  it('maintenance.propose_create rejects missing required fields', () => {
    const tool = getTool('maintenance.propose_create');
    const result = tool!.inputSchema.safeParse({
      title: 'Missing device ID',
    });
    expect(result.success).toBe(false);
  });

  it('maintenance.propose_create rejects invalid maintenance type', () => {
    const tool = getTool('maintenance.propose_create');
    const result = tool!.inputSchema.safeParse({
      deviceId: '00000000-0000-0000-0000-000000000001',
      organizationId: '00000000-0000-0000-0000-000000000002',
      hospitalId: '00000000-0000-0000-0000-000000000003',
      maintenanceType: 'invalid_type',
      title: 'Test',
      sessionId: '00000000-0000-0000-0000-000000000004',
    });
    expect(result.success).toBe(false);
  });

  it('maintenance.propose_assign validates minimal input', () => {
    const tool = getTool('maintenance.propose_assign');
    const result = tool!.inputSchema.safeParse({
      taskId: '00000000-0000-0000-0000-000000000001',
      assignedEngineerUserId: '00000000-0000-0000-0000-000000000002',
      organizationId: '00000000-0000-0000-0000-000000000003',
      sessionId: '00000000-0000-0000-0000-000000000004',
    });
    expect(result.success).toBe(true);
  });

  it('ticket.propose_create validates minimal input', () => {
    const tool = getTool('ticket.propose_create');
    const result = tool!.inputSchema.safeParse({
      organizationId: '00000000-0000-0000-0000-000000000001',
      hospitalId: '00000000-0000-0000-0000-000000000002',
      departmentId: '00000000-0000-0000-0000-000000000003',
      title: 'Monitor screen flickering',
      description: 'Patient monitor screen keeps flickering during use',
      reportedImpact: 'device_usable',
      sessionId: '00000000-0000-0000-0000-000000000004',
    });
    expect(result.success).toBe(true);
  });

  it('ticket.propose_create rejects short description', () => {
    const tool = getTool('ticket.propose_create');
    const result = tool!.inputSchema.safeParse({
      organizationId: '00000000-0000-0000-0000-000000000001',
      hospitalId: '00000000-0000-0000-0000-000000000002',
      departmentId: '00000000-0000-0000-0000-000000000003',
      title: 'Test',
      description: 'Too short',
      reportedImpact: 'device_usable',
      sessionId: '00000000-0000-0000-0000-000000000004',
    });
    expect(result.success).toBe(false); // title < 5 chars
  });

  it('ticket.propose_create rejects invalid impact', () => {
    const tool = getTool('ticket.propose_create');
    const result = tool!.inputSchema.safeParse({
      organizationId: '00000000-0000-0000-0000-000000000001',
      hospitalId: '00000000-0000-0000-0000-000000000002',
      departmentId: '00000000-0000-0000-0000-000000000003',
      title: 'Monitor issue',
      description: 'Patient monitor has a problem that needs attention',
      reportedImpact: 'invalid_impact',
      sessionId: '00000000-0000-0000-0000-000000000004',
    });
    expect(result.success).toBe(false);
  });
});
