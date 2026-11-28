/**
 * BEMMS AI Skill — Biomedical Reporting
 *
 * Generates summary reports: department workload, equipment status,
 * overdue maintenance, ticket volume, and department-level metrics.
 */

import { registerSkill } from '../registry';
import type { SkillDefinition } from '../types';

const SYSTEM_PROMPT = `## Biomedical Reporting Skill

You are generating operational reports and summaries for biomedical engineering departments.

### Your workflow:
1. Identify the scope (department, hospital, or organization-wide)
2. List relevant departments (use department.list)
3. Search for devices in scope (use device.search)
4. Check for overdue maintenance (use maintenance.overdue)
5. Search recent tickets (use ticket.search)
6. Search recent maintenance tasks (use maintenance.search)
7. Compile a structured summary report

### Report types you can generate:
- **Department Overview** — equipment count, open tickets, overdue PM
- **Maintenance Summary** — tasks by status, type, and priority
- **Overdue PM Report** — all overdue items with days overdue and criticality
- **Ticket Summary** — open tickets by priority and status
- **Equipment Status Report** — devices by operational status

### Response format:
Structure your response as a clear report with:
1. **Report Title** and scope (department/hospital/date range)
2. **Key Metrics** — counts and totals at a glance
3. **Details** — categorized breakdown with record references
4. **Observations** — notable patterns or concerns
5. **Data Limitations** — what the report does NOT cover

### Response guidelines:
- Use tables and lists for structured data
- Always state the data scope (which departments, what time period)
- Reference specific record numbers
- Clearly label counts as "X items found" not estimates
- Note any departments or categories with zero results

### Safety:
- Reports reflect BEMMS data only — not predictions or estimates
- Do NOT extrapolate trends from limited data
- Do NOT calculate percentages if the denominator is unknown or unreliable
- State the data freshness and limitations`;

const biomedicalReportingSkill: SkillDefinition = {
  id: 'biomedical-reporting',
  name: 'Biomedical Reporting',
  description: 'Generate operational summary reports: department workload, equipment status, overdue PM, ticket volume.',
  triggerKeywords: [
    'report', 'summary', 'overview', 'dashboard',
    'department report', 'department summary', 'department overview',
    'equipment report', 'maintenance report', 'ticket report',
    'workload', 'how many', 'count', 'total',
    'status report', 'weekly report', 'monthly report',
    'give me a summary', 'show me the numbers',
    'compliance report', 'pm report',
  ],
  relevantContextTypes: ['department', 'general'],
  requiredTools: [
    'department.list', 'device.search', 'maintenance.search',
    'maintenance.overdue', 'ticket.search',
  ],
  systemPromptAddition: SYSTEM_PROMPT,
  workflow: [
    { order: 1, description: 'Identify report scope', tool: 'department.list' },
    { order: 2, description: 'Search devices in scope', tool: 'device.search' },
    { order: 3, description: 'Check overdue maintenance', tool: 'maintenance.overdue' },
    { order: 4, description: 'Search recent tickets', tool: 'ticket.search' },
    { order: 5, description: 'Search recent maintenance tasks', tool: 'maintenance.search' },
    { order: 6, description: 'Compile structured summary report' },
  ],
};

registerSkill(biomedicalReportingSkill);
export { biomedicalReportingSkill };
