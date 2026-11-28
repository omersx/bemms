/**
 * BEMMS AI Write Tool — ticket.propose_create
 *
 * Proposes creating a new helpdesk ticket. The AI builds the payload
 * from conversation context (device, problem description, impact),
 * validates it, and stores it for human review.
 *
 * Execution path: AI proposes → human confirms → createTicket()
 */

import { z } from 'zod';
import { registerTool } from '../registry';
import type { ToolDefinition, ToolResult } from '../types';
import { createApproval } from '../../approvals/service';
import type { SessionUser } from '@/lib/auth/types';

const inputSchema = z.object({
  organizationId: z.string().uuid().describe('Organization ID'),
  deviceId: z.string().uuid().optional().describe('Device ID (if reporting a device problem)'),
  hospitalId: z.string().uuid().describe('Hospital ID'),
  departmentId: z.string().uuid().describe('Department ID'),
  locationId: z.string().uuid().optional().describe('Location ID'),
  source: z.enum(['qr_scan', 'department_device_selection', 'device_profile', 'manual_entry', 'import'])
    .default('manual_entry')
    .describe('How the ticket was initiated'),
  ticketType: z.enum([
    'device_problem', 'urgent_equipment_concern', 'maintenance_request',
    'inspection_request', 'calibration_request', 'pm_followup',
  ]).default('device_problem').describe('Ticket type'),
  title: z.string().min(5).max(200).describe('Ticket title'),
  description: z.string().min(10).max(2000).describe('Problem description'),
  reportedImpact: z.enum(['device_usable', 'device_not_usable', 'patient_care_affected'])
    .describe('Impact on device usability'),
  reportedProblemCategory: z.enum([
    'power_issue', 'device_not_starting', 'display_interface', 'alarm_problem',
    'sensor_accessory', 'electrical_concern', 'mechanical_damage',
    'software_configuration', 'performance_concern', 'maintenance_request', 'other',
  ]).optional().describe('Problem category'),
  requesterContactName: z.string().max(100).optional().describe('Contact name'),
  requesterContactPhone: z.string().max(30).optional().describe('Contact phone'),
  sessionId: z.string().uuid().describe('Current copilot session ID'),
});

type ProposeCreateTicketInput = z.infer<typeof inputSchema>;

const tool: ToolDefinition<ProposeCreateTicketInput, { approvalId: string; summary: string }> = {
  name: 'ticket.propose_create',
  description:
    'Propose creating a new helpdesk ticket. The ticket is stored for human review — ' +
    'it is NOT created until the user confirms. Requires organizationId, hospitalId, ' +
    'departmentId, title, description, and reportedImpact at minimum.',
  category: 'write',
  inputSchema,
  requiresApproval: true,

  async execute(input: ProposeCreateTicketInput, actor: SessionUser): Promise<ToolResult<{ approvalId: string; summary: string }>> {
    try {
      const payload: Record<string, unknown> = {
        organizationId: input.organizationId,
        deviceId: input.deviceId,
        hospitalId: input.hospitalId,
        departmentId: input.departmentId,
        locationId: input.locationId,
        source: input.source,
        ticketType: input.ticketType,
        title: input.title,
        description: input.description,
        reportedImpact: input.reportedImpact,
        reportedProblemCategory: input.reportedProblemCategory,
        requesterContactName: input.requesterContactName,
        requesterContactPhone: input.requesterContactPhone,
      };

      // Remove undefined values
      for (const key of Object.keys(payload)) {
        if (payload[key] === undefined) delete payload[key];
      }

      const impactLabel = input.reportedImpact.replace(/_/g, ' ');
      const summary = `Create ${input.ticketType.replace(/_/g, ' ')} ticket: "${input.title}" (Impact: ${impactLabel})`;

      const approval = await createApproval(
        {
          toolName: 'ticket.propose_create',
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
export { tool as ticketProposeCreateTool };
