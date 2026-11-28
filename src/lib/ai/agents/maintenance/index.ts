/**
 * BEMMS AI — Maintenance Agent
 *
 * Specialized subagent for maintenance-related queries.
 * Handles maintenance task searches, overdue tracking, failure analysis,
 * preventive maintenance, and maintenance proposals.
 *
 * Tools:
 * - maintenance.search — Search maintenance tasks
 * - maintenance.overdue — Find overdue maintenance tasks
 * - maintenance.propose_create — Propose creating a new maintenance task
 * - maintenance.propose_assign — Propose assigning a maintenance task
 * - knowledge.searchCases — Search historical maintenance cases
 *
 * Skills:
 * - preventive-maintenance — PM scheduling and optimization
 * - failure-analysis — Root cause and failure pattern analysis
 */

import { registerAgent } from '../registry';
import type { AgentDefinition } from '../types';

const maintenanceAgent: AgentDefinition = {
  id: 'maintenance',
  name: 'Maintenance Agent',
  description:
    'Handles all maintenance-related queries — task search, overdue tracking, ' +
    'failure analysis, preventive maintenance scheduling, corrective maintenance ' +
    'triage, and maintenance proposals.',

  skills: ['preventive-maintenance', 'failure-analysis'],

  tools: [
    'knowledge.searchCases',
    'maintenance.search',
    'maintenance.overdue',
    'maintenance.propose_create',
    'maintenance.propose_assign',
  ],

  systemPrompt: `You are the Maintenance Agent for the BEMMS system.

Your specialty is biomedical equipment maintenance:
- Search and analyze maintenance tasks (corrective, preventive, scheduled)
- Find overdue maintenance tasks and prioritize them
- Analyze failure patterns using historical maintenance records
- Support preventive maintenance scheduling and optimization
- Propose maintenance tasks and engineer assignments when needed

When analyzing maintenance:
1. Search for relevant maintenance records
2. Cross-reference with historical cases for pattern detection
3. Check for overdue tasks that need attention
4. Identify root causes, recurring failures, common parts
5. Recommend corrective actions or PM schedule adjustments

For failure analysis:
- Look for recurring failure patterns on the same device or device type
- Identify common root causes and parts that frequently fail
- Check whether PM schedules are aligned with observed failure frequency
- Suggest whether a device needs more frequent PM or should be replaced

Always cite maintenance record numbers and dates.
Never fabricate maintenance data.`,

  intentKeywords: [
    'maintenance', 'repair', 'corrective',
    'preventive', 'preventative', 'pm schedule',
    'overdue', 'pending', 'scheduled',
    'failure', 'breakdown', 'malfunction', 'fault',
    'root cause', 'diagnosis', 'troubleshoot',
    'work order', 'task', 'assignment',
    'calibration', 'inspection', 'safety check',
    'downtime', 'uptime', 'availability',
    'parts', 'spare parts', 'replacement',
    'corrective maintenance', 'preventive maintenance',
    'cm', 'pm',
  ],

  isDelegatable: true,
};

registerAgent(maintenanceAgent);

export { maintenanceAgent };
