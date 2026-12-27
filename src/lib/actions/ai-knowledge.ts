'use server';

/**
 * BEMMS AI — Knowledge Server Actions
 *
 * Server actions for AI knowledge retrieval and copilot interaction.
 * Follows the same patterns as all other BEMMS server actions:
 * requireAuth() → Zod validate → scope check → execute → audit.
 */

import { requireAuth } from '@/lib/auth/rbac';
import type { SessionUser } from '@/lib/auth/types';
import { searchHistoricalMaintenanceCases } from '@/lib/ai/knowledge/service';
import { processCopilotRequest } from '@/lib/ai/orchestrator/orchestrator';
import { knowledgeSearchSchema, copilotMessageSchema, approvalReviewSchema, memoryCreateSchema, memorySearchSchema, memoryDeleteSchema } from '@/lib/validators/ai';
import { systemSettingsSchema } from '@/lib/validators/system-settings';
import { createAgentAuditEvent } from '@/lib/ai/audit';
import { isCopilotModelConfigured } from '@/lib/ai/settings/runtime-config';
import { reviewApproval, executeApproval, getApproval, getPendingApprovals } from '@/lib/ai/approvals/service';
import { createMemory, searchMemories, deleteMemory } from '@/lib/ai/memory/service';
import { db } from '@/lib/db';
import { agentSessions, agentMessages, organizations } from '@/lib/db/schema';
import { eq, and, desc } from 'drizzle-orm';
import { z } from 'zod';

// ── Helper: Check if Engineering Copilot feature is enabled ─────────────────

export async function isCopilotEnabled(orgId?: string): Promise<boolean> {
  try {
    const session = await requireAuth();
    const targetOrgId = orgId || session.organizationId;

    let org = targetOrgId
      ? await db.query.organizations.findFirst({ where: eq(organizations.id, targetOrgId) })
      : undefined;

    if (!org && session.roles.includes('SYS_ADMIN')) {
      org = await db.query.organizations.findFirst();
    }
    if (!org) return false;

    const parsed = systemSettingsSchema.safeParse(org.settings || {});
    if (!parsed.success) return false;

    return parsed.data.features?.copilotEnabled ?? false;
  } catch {
    return false;
  }
}

export async function hasConfiguredCopilotProvider(): Promise<boolean> {
  try {
    const session = await requireAuth();
    const enabled = await isCopilotEnabled(session.organizationId ?? undefined);
    if (!enabled) return false;
    return await isCopilotModelConfigured();
  } catch {
    return false;
  }
}

// ── Knowledge Search ──────────────────────────────────────────────────────────

/**
 * Search finalized historical maintenance cases.
 * Returns structured cases with source links. No model involved.
 */
export async function searchKnowledgeCases(input: z.infer<typeof knowledgeSearchSchema>) {
  const user = await requireAuth();

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    const data = knowledgeSearchSchema.parse(input);

    const result = await searchHistoricalMaintenanceCases(user, {
      context: data.context,
      query: data.query,
    });

    return { success: true, data: result };
  } catch (error: any) {
    console.error('Knowledge search failed:', error);
    return { success: false, error: error.message };
  }
}

// ── Copilot Chat ──────────────────────────────────────────────────────────────

/**
 * Send a message to the Engineering Copilot.
 * Retrieves evidence, optionally calls a model, returns a cited response.
 */
export async function sendCopilotMessage(input: z.infer<typeof copilotMessageSchema>) {
  const user = await requireAuth();

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    const data = copilotMessageSchema.parse(input);

    const response = await processCopilotRequest(user, {
      message: data.message,
      sessionId: data.sessionId,
      context: data.context,
    });

    return { success: true, data: response };
  } catch (error: any) {
    console.error('Copilot message failed:', error);
    return { success: false, error: error.message };
  }
}

// ── Session Management ────────────────────────────────────────────────────────

/**
 * Get the user's active copilot sessions.
 */
export async function getCopilotSessions() {
  const user = await requireAuth();

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    const sessions = await db.query.agentSessions.findMany({
      where: and(
        eq(agentSessions.userId, user.id),
        eq(agentSessions.status, 'active'),
      ),
      orderBy: [desc(agentSessions.updatedAt)],
      columns: {
        id: true,
        title: true,
        contextType: true,
        contextId: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return { success: true, data: sessions };
  } catch (error: any) {
    console.error('Failed to get copilot sessions:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Get messages for a specific copilot session.
 */
export async function getCopilotSessionMessages(sessionId: string) {
  const user = await requireAuth();

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    // Verify session ownership
    const session = await db.query.agentSessions.findFirst({
      where: and(
        eq(agentSessions.id, sessionId),
        eq(agentSessions.userId, user.id),
      ),
    });

    if (!session) {
      return { success: false, error: 'Session not found' };
    }

    const messages = await db.query.agentMessages.findMany({
      where: eq(agentMessages.sessionId, sessionId),
      orderBy: [agentMessages.createdAt],
      columns: {
        id: true,
        role: true,
        content: true,
        sourceRecordIds: true,
        modelId: true,
        createdAt: true,
      },
    });

    return { success: true, data: { session, messages } };
  } catch (error: any) {
    console.error('Failed to get session messages:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Archive a copilot session.
 */
export async function archiveCopilotSession(sessionId: string) {
  const user = await requireAuth();

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    // Verify session ownership
    const session = await db.query.agentSessions.findFirst({
      where: and(
        eq(agentSessions.id, sessionId),
        eq(agentSessions.userId, user.id),
      ),
    });

    if (!session) {
      return { success: false, error: 'Session not found' };
    }

    await db.update(agentSessions)
      .set({ status: 'archived', updatedAt: new Date() })
      .where(eq(agentSessions.id, sessionId));

    await createAgentAuditEvent({
      organizationId: session.organizationId,
      userId: user.id,
      sessionId,
      eventType: 'session_archived',
    });

    return { success: true };
  } catch (error: any) {
    console.error('Failed to archive copilot session:', error);
    return { success: false, error: error.message };
  }
}


// ── Approval Flow ─────────────────────────────────────────────────────────────

/**
 * Get pending approval proposals for a copilot session.
 */
export async function getCopilotProposals(sessionId: string) {
  const user = await requireAuth();

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    // Verify session ownership
    const session = await db.query.agentSessions.findFirst({
      where: and(
        eq(agentSessions.id, sessionId),
        eq(agentSessions.userId, user.id),
      ),
    });

    if (!session) {
      return { success: false, error: 'Session not found' };
    }

    const proposals = await getPendingApprovals(sessionId, user.organizationId);
    return { success: true, data: proposals };
  } catch (error: any) {
    console.error('Failed to get copilot proposals:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Review (approve or reject) a copilot proposal.
 * After approval, automatically executes the proposed action.
 */
export async function reviewCopilotProposal(input: z.infer<typeof approvalReviewSchema>) {
  const user = await requireAuth();

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    const data = approvalReviewSchema.parse(input);

    // 1. Review the proposal
    const reviewResult = await reviewApproval(
      {
        approvalId: data.approvalId,
        decision: data.decision,
        rejectionReason: data.rejectionReason,
      },
      user,
    );

    // 2. If rejected or errored, return immediately
    if (reviewResult.status !== 'approved') {
      return { success: true, data: reviewResult };
    }

    // 3. If approved, execute it
    const approval = await getApproval(data.approvalId);
    if (!approval) {
      return { success: false, error: 'Approval not found after review' };
    }

    const executionResult = await executeApproval(
      data.approvalId,
      async (payload) => {
        return executeProposedAction(approval.toolName, payload, user);
      },
      user,
    );

    return { success: true, data: executionResult };
  } catch (error: any) {
    console.error('Failed to review copilot proposal:', error);
    return { success: false, error: error.message };
  }
}

// ── Proposal Execution Dispatch ──────────────────────────────────────────────

/**
 * Routes an approved proposal to the correct BEMMS server action.
 * This is the bridge between AI proposals and the existing BEMMS actions.
 *
 * IMPORTANT: We import and call the existing actions — no duplicate business logic.
 */
async function executeProposedAction(
  toolName: string,
  payload: Record<string, unknown>,
  _actor: SessionUser,
): Promise<{ success: boolean; data?: unknown; error?: string }> {
  switch (toolName) {
    case 'maintenance.propose_create': {
      // Dynamic import to avoid circular dependencies (actions import from actions)
      const { createMaintenanceTask } = await import('@/lib/actions/maintenance-tasks');
      return createMaintenanceTask(payload as any);
    }

    case 'maintenance.propose_assign': {
      const { assignMaintenanceTask } = await import('@/lib/actions/maintenance-tasks');
      const { taskId, ...assignPayload } = payload as { taskId: string; [key: string]: unknown };
      return assignMaintenanceTask(taskId, assignPayload as any);
    }

    case 'ticket.propose_create': {
      const { createTicket } = await import('@/lib/actions/tickets');
      return createTicket(payload);
    }

    case 'skill.propose_create': {
      if (!(_actor.roles || []).includes('SYS_ADMIN')) {
        return {
          success: false,
          error: 'Only System Administrators (SYS_ADMIN) can approve creating Copilot skills.',
        };
      }
      const { skillProposeInputSchema, filterSafeSkillTools } = await import('@/lib/ai/tools/skill/propose-create');
      const { upsertSkillInDb } = await import('@/lib/ai/skills/db-store');
      const { createAuditLog } = await import('@/lib/audit');

      const parsed = skillProposeInputSchema.safeParse(payload);
      if (!parsed.success) {
        return {
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid skill proposal payload',
        };
      }

      const d = parsed.data;
      const saved = await upsertSkillInDb({
        skillId: d.skillId,
        name: d.name,
        description: d.description,
        enabled: true,
        triggerKeywords: d.triggerKeywords,
        relevantContextTypes: d.relevantContextTypes,
        requiredTools: filterSafeSkillTools(d.requiredTools),
        systemPromptAddition: d.systemPromptAddition,
        actorUserId: _actor.id,
      });

      await createAuditLog({
        actionType: 'CREATE',
        entityType: 'ai_copilot_skill',
        entityId: saved.id,
        actorUserId: _actor.id,
        organizationId: _actor.organizationId,
        newState: {
          name: saved.name,
          triggerKeywords: saved.triggerKeywords,
          requiredTools: saved.requiredTools,
        },
        changeReason: `Approved AI-created Copilot skill "${saved.name}" (${saved.id})`,
      });

      return {
        success: true,
        data: {
          skillId: saved.id,
          name: saved.name,
          text: `Agent Skill "${saved.name}" (${saved.id}) has been created and activated.`,
        },
      };
    }

    default: {
      if (toolName.startsWith('mcp.')) {
        const { initializeMCPServers } = await import('@/lib/ai/mcp/server-registry');
        const { getTool } = await import('@/lib/ai/tools/registry');
        await initializeMCPServers();
        const mcpTool = getTool(toolName);
        if (!mcpTool) {
          return { success: false, error: `MCP tool "${toolName}" is not available or is blocked` };
        }
        return mcpTool.execute(payload, _actor);
      }
      return { success: false, error: `Unknown tool: ${toolName}` };
    }
  }
}

// ── Memory Management ─────────────────────────────────────────────────────────

/**
 * Search/list the authenticated user's active copilot memories.
 */
export async function getCopilotMemories(input?: z.input<typeof memorySearchSchema>) {
  const user = await requireAuth();

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    const params = memorySearchSchema.parse(input ?? {});
    const result = await searchMemories(user, params);
    return { success: true as const, data: result };
  } catch (error: any) {
    console.error('Failed to get copilot memories:', error);
    return { success: false as const, error: error.message };
  }
}

/**
 * Explicitly save a memory entry (long-term memory requires explicitConsent: true).
 */
export async function saveCopilotMemory(input: z.infer<typeof memoryCreateSchema>) {
  const user = await requireAuth();

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    const data = memoryCreateSchema.parse(input);
    const entry = await createMemory(user, data);
    return { success: true as const, data: entry };
  } catch (error: any) {
    console.error('Failed to save copilot memory:', error);
    return { success: false as const, error: error.message };
  }
}

/**
 * Delete a specific copilot memory entry owned by the authenticated user.
 */
export async function deleteCopilotMemory(memoryId: string) {
  const user = await requireAuth();

  if (!user.organizationId || !(await isCopilotEnabled(user.organizationId))) {
    return { success: false as const, error: 'Engineering Copilot is not enabled' };
  }

  try {
    const { memoryId: validatedId } = memoryDeleteSchema.parse({ memoryId });
    const deleted = await deleteMemory(user, validatedId);
    return { success: true as const, data: { deleted } };
  } catch (error: any) {
    console.error('Failed to delete copilot memory:', error);
    return { success: false as const, error: error.message };
  }
}
