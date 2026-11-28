/**
 * BEMMS AI Write Tool — maintenance.propose_create
 *
 * Proposes creating a new maintenance task. The AI builds the payload
 * from conversation context, validates it, and stores it as a pending
 * approval. The user reviews and confirms before BEMMS creates the task.
 *
 * Execution path: AI proposes → human confirms → createMaintenanceTask()
 */

import { z } from 'zod';
import { registerTool } from '../registry';
import type { ToolDefinition, ToolResult } from '../types';
import { createApproval } from '../../approvals/service';
import { getApprovalPolicy } from '../../approvals/policies';
import type { SessionUser } from '@/lib/auth/types';

const inputSchema = z.object({
  deviceId: z.string().uuid().describe('The device this task is for'),
  organizationId: z.string().uuid().describe('Organization ID'),
  hospitalId: z.string().uuid().describe('Hospital ID'),
  departmentId: z.string().uuid().optional().describe('Department ID'),
  locationId: z.string().uuid().optional().describe('Location ID'),
  serviceTicketId: z.string().uuid().optional().describe('Related ticket ID'),
  maintenanceType: z.enum([
    'preventive_maintenance', 'corrective_maintenance', 'troubleshooting',
    'inspection', 'calibration', 'electrical_safety_testing',
    'performance_testing', 'installation_commissioning',
    'software_configuration', 'decommissioning',
  ]).describe('Type of maintenance'),
  technicalProblemCategory: z.enum([
    'electrical_power', 'display_user_interface', 'alarm_safety',
    'sensor_measurement', 'mechanical', 'software_configuration',
    'performance_output', 'accessory_consumable', 'physical_damage',
    'communication_network', 'no_fault_found', 'other',
  ]).optional().describe('Technical problem category'),
  title: z.string().min(5).max(200).describe('Task title'),
  description: z.string().optional().describe('Task description'),
  assignedEngineerUserId: z.string().uuid().optional().describe('Engineer to assign'),
  priorityCode: z.enum(['p1_critical', 'p2_high', 'p3_normal', 'p4_low']).default('p3_normal').describe('Priority level'),
  dueDate: z.string().datetime().optional().describe('Due date (ISO 8601)'),
  sessionId: z.string().uuid().describe('Current copilot session ID'),
});

type ProposeCreateInput = z.infer<typeof inputSchema>;

const tool: ToolDefinition<ProposeCreateInput, { approvalId: string; summary: string }> = {
  name: 'maintenance.propose_create',
  description:
    'Propose creating a new maintenance task. The proposal is stored for human review — ' +
    'the task is NOT created until the user confirms. Requires deviceId, organizationId, ' +
    'hospitalId, maintenanceType, and title at minimum.',
  category: 'write',
  inputSchema,
  requiresApproval: true,

  async execute(input: ProposeCreateInput, actor: SessionUser): Promise<ToolResult<{ approvalId: string; summary: string }>> {
    try {
      // Build the payload that will be passed to createMaintenanceTask on confirmation
      const payload: Record<string, unknown> = {
        deviceId: input.deviceId,
        organizationId: input.organizationId,
        hospitalId: input.hospitalId,
        departmentId: input.departmentId,
        locationId: input.locationId,
        serviceTicketId: input.serviceTicketId,
        maintenanceType: input.maintenanceType,
        technicalProblemCategory: input.technicalProblemCategory,
        title: input.title,
        description: input.description,
        assignedEngineerUserId: input.assignedEngineerUserId,
        priorityCode: input.priorityCode,
        dueDate: input.dueDate,
      };

      // Remove undefined values
      for (const key of Object.keys(payload)) {
        if (payload[key] === undefined) delete payload[key];
      }

      const summary =
        `Create ${input.maintenanceType.replace(/_/g, ' ')} task: "${input.title}" ` +
        `(Priority: ${input.priorityCode.replace('_', ' ')})`;

      const approval = await createApproval(
        {
          toolName: 'maintenance.propose_create',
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
export { tool as maintenanceProposeCreateTool };
