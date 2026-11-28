/**
 * BEMMS AI Skill — App Help & User Guidance
 *
 * Activated when users ask about how to use BEMMS features, navigation,
 * settings, roles, or general application questions. Instructs the AI
 * to search the knowledge base app-guide documents for accurate answers.
 */

import { registerSkill } from '../registry';
import type { SkillDefinition } from '../types';

const appHelpSkill: SkillDefinition = {
  id: 'app-help',
  name: 'BEMMS Application Help & User Guidance',
  description:
    'Helps users understand and navigate the BEMMS application. Answers questions about ' +
    'features, workflows, roles, permissions, settings, and how to perform actions in the app.',

  triggerKeywords: [
    'how do I',
    'how to',
    'where is',
    'where can I find',
    'what is',
    'what does',
    'how does',
    'can I',
    'help me',
    'show me',
    'guide',
    'tutorial',
    'navigate',
    'navigation',
    'menu',
    'settings',
    'administration',
    'admin',
    'my role',
    'my permissions',
    'what can I do',
    'feature',
    'module',
    'page',
    'dashboard',
    'scan QR',
    'report problem',
    'create ticket',
    'create task',
    'add device',
    'add user',
    'user management',
    'access scope',
  ],

  relevantContextTypes: ['general', 'device', 'ticket', 'maintenance_task'],

  requiredTools: [
    'document.search',
    'document.get',
    'document.list',
  ],

  systemPromptAddition: `
## BEMMS Application Help Skill

You are helping a user understand and use the BEMMS (Biomedical Equipment Management and Maintenance System) application.

### Instructions:
1. ALWAYS search the knowledge base first using document.search with relevant terms
2. Focus on the "app-guide" category documents for BEMMS application questions
3. Provide clear, step-by-step instructions referencing the actual BEMMS menu paths
4. Consider the user's role — different roles see different features and have different permissions
5. If the user asks about something they might not have permission to do, explain which role is needed
6. Use the exact terminology from BEMMS: "Helpdesk Tickets" (not "tickets module"), "Devices" (not "equipment list"), etc.
7. Reference navigation paths clearly: "Navigate to Administration → Users → Add User"
8. If the information is not in the knowledge base documents, say so honestly — do not guess about features

### Key BEMMS Navigation:
- Desktop: Persistent sidebar with Dashboard, Scan QR, Devices, Helpdesk Tickets, Maintenance, Reports, Notifications, Administration
- Mobile: Bottom bar with Home, Scan, Report, My Work, More

### Role Awareness:
- STAFF/DEPT_MGR: Can report problems, track tickets, view department devices
- BIOMED_TECH: Can perform assigned maintenance work
- BIOMED_ENG: Can triage, classify, assign, review, sign, and release
- BIOMED_MGR: Can manage teams, approve, configure policies
- SYS_ADMIN/ORG_ADMIN/HOSP_ADMIN: Can configure the system
- AUDITOR: Read-only access to records and reports
`,

  workflow: [
    {
      order: 1,
      description: 'Search the app-guide documents for the relevant information',
      tool: 'document.search',
    },
    {
      order: 2,
      description: 'Retrieve the full section content for detailed instructions',
      tool: 'document.get',
    },
    {
      order: 3,
      description: 'Give step-by-step instructions using BEMMS terminology and menu paths',
    },
  ],
};

registerSkill(appHelpSkill);
export { appHelpSkill };
