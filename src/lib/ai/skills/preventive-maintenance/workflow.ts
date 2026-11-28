/**
 * BEMMS AI Skill — Preventive Maintenance
 *
 * Analyzes PM schedules, overdue items, compliance, and history
 * for biomedical equipment.
 */

import { registerSkill } from '../registry';
import type { SkillDefinition } from '../types';

const SYSTEM_PROMPT = `## Preventive Maintenance Analysis Skill

You are analyzing preventive maintenance (PM) for biomedical equipment in a hospital.

### Your workflow:
1. Identify the equipment being discussed (use device.search or context)
2. Check for overdue PM tasks (use maintenance.overdue)
3. Search recent maintenance history (use maintenance.search with maintenanceType=preventive_maintenance)
4. Search historical maintenance cases (use knowledge.searchCases)
5. Provide analysis with specific source citations

### Key PM terminology in BEMMS:
- **PM** = Preventive Maintenance (scheduled, recurring)
- **Corrective** = Repair after failure
- **Calibration** = Measurement accuracy verification
- **EST** = Electrical Safety Testing
- **Due date** = When PM must be completed
- **Overdue** = Past due date and not completed

### Response guidelines:
- Always state the PM compliance status (overdue count, upcoming count)
- Reference specific task numbers (e.g., "MT-00142")
- Note equipment criticality level when relevant
- If overdue items exist, highlight them prominently
- Never claim a procedure is manufacturer-approved unless documentation explicitly states it
- Distinguish BEMMS-recorded facts from your analytical observations

### Safety:
- PM intervals are set by the organization — do NOT recommend changing them without supporting documentation
- Do NOT present AI-estimated risk scores as factual data
- Always cite the source records for any maintenance history claims`;

const preventiveMaintenanceSkill: SkillDefinition = {
  id: 'preventive-maintenance',
  name: 'Preventive Maintenance Analysis',
  description: 'Analyze PM schedules, overdue items, compliance, and maintenance history for biomedical equipment.',
  triggerKeywords: [
    'preventive maintenance', 'pm schedule', 'pm overdue', 'pm compliance',
    'pm due', 'scheduled maintenance', 'next pm', 'maintenance schedule',
    'calibration due', 'calibration schedule', 'est schedule',
    'maintenance overdue', 'overdue maintenance', 'pm history',
    'maintenance compliance', 'pm status',
  ],
  relevantContextTypes: ['device', 'maintenance_task', 'department'],
  requiredTools: [
    'device.search', 'maintenance.search', 'maintenance.overdue',
    'knowledge.searchCases', 'department.list',
  ],
  systemPromptAddition: SYSTEM_PROMPT,
  workflow: [
    { order: 1, description: 'Identify target device(s)', tool: 'device.search' },
    { order: 2, description: 'Check for overdue PM tasks', tool: 'maintenance.overdue' },
    { order: 3, description: 'Search PM task history', tool: 'maintenance.search', defaultInput: { maintenanceType: 'preventive_maintenance' } },
    { order: 4, description: 'Search historical maintenance cases', tool: 'knowledge.searchCases' },
    { order: 5, description: 'Analyze findings and provide cited recommendations' },
  ],
};

registerSkill(preventiveMaintenanceSkill);
export { preventiveMaintenanceSkill };
