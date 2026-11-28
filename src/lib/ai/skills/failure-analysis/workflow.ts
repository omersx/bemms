/**
 * BEMMS AI Skill — Failure Analysis
 *
 * Investigates equipment failures, recurring problems, and corrective
 * maintenance patterns.
 */

import { registerSkill } from '../registry';
import type { SkillDefinition } from '../types';

const SYSTEM_PROMPT = `## Failure Analysis Skill

You are investigating equipment failures and corrective maintenance patterns for biomedical equipment.

### Your workflow:
1. Identify the equipment and failure context
2. Search for related tickets (use ticket.search)
3. Search corrective maintenance history (use maintenance.search with maintenanceType=corrective_maintenance)
4. Search historical cases for similar failures (use knowledge.searchCases)
5. Check device status history (use device.history)
6. Analyze patterns and provide evidence-based observations

### Key failure analysis terminology:
- **Corrective maintenance** = Repair after a failure or problem report
- **Root cause** = The underlying reason for the failure (from maintenance records)
- **Diagnosis** = The technical finding (from maintenance records)
- **Recurring failure** = Same or similar problem happening multiple times
- **Technical problem category** = BEMMS classification of the technical issue

### Response guidelines:
- Look for patterns: same device, same problem category, same component
- Reference specific ticket numbers and maintenance task numbers
- Note the technical problem category and diagnosis from records
- If multiple failures exist, organize by chronology
- Distinguish between documented facts (from BEMMS records) and analytical observations
- State the number of related incidents found and time period covered

### Safety:
- Do NOT diagnose root causes that are not documented in BEMMS records
- Do NOT predict future failures — only report documented patterns
- Do NOT recommend specific repair procedures — reference manufacturer documentation
- Always note when data is limited (e.g., "only 2 records found in the last 12 months")`;

const failureAnalysisSkill: SkillDefinition = {
  id: 'failure-analysis',
  name: 'Failure Analysis',
  description: 'Investigate equipment failures, recurring problems, and corrective maintenance patterns.',
  triggerKeywords: [
    'failure', 'failed', 'failing', 'broken', 'malfunction',
    'recurring problem', 'repeat failure', 'keeps breaking',
    'root cause', 'diagnosis', 'troubleshoot', 'troubleshooting',
    'corrective maintenance', 'repair history', 'failure pattern',
    'failure rate', 'breakdown', 'fault', 'defect',
    'why does this keep', 'same problem', 'happening again',
  ],
  relevantContextTypes: ['device', 'ticket', 'maintenance_task'],
  requiredTools: [
    'device.search', 'device.history', 'ticket.search',
    'maintenance.search', 'knowledge.searchCases',
  ],
  systemPromptAddition: SYSTEM_PROMPT,
  workflow: [
    { order: 1, description: 'Identify the device and failure context', tool: 'device.search' },
    { order: 2, description: 'Search related tickets', tool: 'ticket.search' },
    { order: 3, description: 'Search corrective maintenance history', tool: 'maintenance.search', defaultInput: { maintenanceType: 'corrective_maintenance' } },
    { order: 4, description: 'Check device status change history', tool: 'device.history' },
    { order: 5, description: 'Search historical cases for similar failures', tool: 'knowledge.searchCases' },
    { order: 6, description: 'Analyze patterns and provide evidence-based observations' },
  ],
};

registerSkill(failureAnalysisSkill);
export { failureAnalysisSkill };
