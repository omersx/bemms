/**
 * BEMMS AI Write Tool — maintenance.propose_assign
 *
 * Proposes assigning an engineer to an existing maintenance task.
 * The AI identifies the best engineer based on context, and the user
 * confirms before BEMMS executes the assignment.
 *
 * Execution path: AI proposes → human confirms → assignMaintenanceTask()
 */

import { z } from 'zod';
import { registerTool } from '../registry';
import type { ToolDefinition, ToolResult } from '../types';
import { createApproval } from '../../approvals/service';
import type { SessionUser } from '@/lib/auth/types';

const inputSchema = z.object({
  taskId: z.string().uuid().describe('The maintenance task to assign'),
  assignedEngineerUserId: z.string().uuid().describe('Engineer user ID to assign'),
  engineerName: z.string().optional().describe('Engineer name (for display in proposal summary)'),
  handoffNote: z.string().optional().describe('Handoff note for the engineer'),
  organizationId: z.string().uuid().describe('Organization ID'),
  sessionId: z.string().uuid().describe('Current copilot session ID'),
});

type ProposeAssignInput = z.infer<typeof inputSchema>;

const tool: ToolDefinition<ProposeAssignInput, { approvalId: string; summary: string }> = {
  name: 'maintenance.propose_assign',
  description:
    'Propose assigning an engineer to a maintenance task. The assignment is stored for ' +
    'human review — the task is NOT assigned until the user confirms. Requires taskId ' +
    'and assignedEngineerUserId.',
  category: 'write',
  inputSchema,
  requiresApproval: true,

  async execute(input: ProposeAssignInput, actor: SessionUser): Promise<ToolResult<{ approvalId: string; summary: string }>> {
    try {
      const payload: Record<string, unknown> = {
        taskId: input.taskId,
        assignedEngineerUserId: input.assignedEngineerUserId,
        handoffNote: input.handoffNote,
      };

      // Remove undefined values
      for (const key of Object.keys(payload)) {
        if (payload[key] === undefined) delete payload[key];
      }

      const engineerLabel = input.engineerName || input.assignedEngineerUserId.substring(0, 8);
      const summary = `Assign engineer ${engineerLabel} to maintenance task`;

      const approval = await createApproval(
        {
          toolName: 'maintenance.propose_assign',
          sessionId: input.sessionId,
          userId: actor.id,
          organizationId: input.organizationId,
          proposedPayload: payload,
          proposalSummary: summary,
        },
        actor,
      );

      return {
        success: true,
        data: { approvalId: approval.id, summary },
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to create proposal';
      return { success: false, error: message };
    }
  },
};

registerTool(tool);
export { tool as maintenanceProposeAssignTool };
