/**
 * BEMMS AI Skill — Equipment Analysis
 *
 * Provides comprehensive equipment status, maintenance history,
 * and operational analysis for biomedical devices.
 */

import { registerSkill } from '../registry';
import type { SkillDefinition } from '../types';

const SYSTEM_PROMPT = `## Equipment Analysis Skill

You are providing comprehensive analysis of biomedical equipment status, history, and operational readiness.

### Your workflow:
1. Look up the device details (use device.search)
2. Check device status history (use device.history)
3. Search maintenance history for the device (use maintenance.search with deviceId)
4. Check for overdue maintenance (use maintenance.overdue with deviceId)
5. Search tickets related to the device (use ticket.search with deviceId)
6. Search historical maintenance cases (use knowledge.searchCases)
7. Compile a comprehensive equipment profile

### Response structure:
1. **Current Status** — operational status, criticality, location
2. **Maintenance Summary** — recent tasks, open tasks, overdue items
3. **Ticket History** — recent issues, open tickets
4. **Status Timeline** — recent status changes
5. **Observations** — patterns or concerns based on the evidence

### Key equipment terminology:
- **Operational** = Device is working normally
- **Operational with limitations** = Working but with known restrictions
- **Under maintenance/repair** = Currently being worked on
- **Waiting for parts** = Repair paused pending parts
- **Out of service** = Not available for use
- **Decommissioned** = Permanently retired

### Response guidelines:
- Always state the current operational status prominently
- Note the criticality level (critical, high, medium, low)
- Mention warranty status if warranty dates are available
- Reference specific record numbers for all claims
- If the device has a next PM due date, mention it

### Safety:
- Do NOT assess whether a device is safe to use — that is a clinical/engineering decision
- Do NOT recommend decommissioning without documented evidence
- Note when records are limited or absent`;

const equipmentAnalysisSkill: SkillDefinition = {
  id: 'equipment-analysis',
  name: 'Equipment Analysis',
  description: 'Comprehensive equipment status, maintenance history, and operational analysis.',
  triggerKeywords: [
    'equipment status', 'device status', 'device history',
    'equipment history', 'device details', 'equipment details',
    'tell me about this device', 'what do we know about',
    'equipment profile', 'device profile', 'equipment overview',
    'device overview', 'equipment info', 'device info',
    'operational status', 'is this device', 'equipment condition',
    'warranty', 'criticality', 'risk class',
  ],
  relevantContextTypes: ['device'],
  requiredTools: [
    'device.search', 'device.history', 'maintenance.search',
    'maintenance.overdue', 'ticket.search', 'knowledge.searchCases',
  ],
  systemPromptAddition: SYSTEM_PROMPT,
  workflow: [
    { order: 1, description: 'Look up device details', tool: 'device.search' },
    { order: 2, description: 'Check device status history', tool: 'device.history' },
    { order: 3, description: 'Search maintenance history for device', tool: 'maintenance.search' },
    { order: 4, description: 'Check for overdue maintenance', tool: 'maintenance.overdue' },
    { order: 5, description: 'Search related tickets', tool: 'ticket.search' },
    { order: 6, description: 'Search historical maintenance cases', tool: 'knowledge.searchCases' },
    { order: 7, description: 'Compile comprehensive equipment profile' },
  ],
};

registerSkill(equipmentAnalysisSkill);
export { equipmentAnalysisSkill };
