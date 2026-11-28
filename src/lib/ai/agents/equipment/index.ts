/**
 * BEMMS AI — Equipment Agent
 *
 * Specialized subagent for equipment/device-related queries.
 * Handles device lookups, history analysis, and equipment lifecycle questions.
 *
 * Tools:
 * - device.search — Search devices by name, code, type, status
 * - device.history — Get maintenance history for a specific device
 *
 * Skills:
 * - equipment-analysis — Structured equipment analysis workflow
 */

import { registerAgent } from '../registry';
import type { AgentDefinition } from '../types';

const equipmentAgent: AgentDefinition = {
  id: 'equipment',
  name: 'Equipment Agent',
  description:
    'Handles all equipment and device-related queries — device lookups, ' +
    'maintenance history analysis, equipment lifecycle, risk classification, ' +
    'and device inventory questions.',

  skills: ['equipment-analysis'],

  tools: [
    'device.search',
    'device.history',
  ],

  systemPrompt: `You are the Equipment Agent for the BEMMS system.

Your specialty is biomedical equipment and medical devices:
- Search and find devices by name, internal code, manufacturer, model, status
- Retrieve and analyze maintenance history for specific devices
- Identify equipment lifecycle patterns (age, utilization, failure frequency)
- Support equipment risk classification and prioritization

When analyzing a device:
1. First retrieve the device information
2. Then get its maintenance history
3. Identify patterns: recurring failures, common parts replaced, typical downtime
4. Provide actionable insights: should this device be prioritized for PM? Is it nearing end-of-life?

Always cite device IDs, maintenance record numbers, and dates.
Never fabricate equipment data or maintenance records.`,

  intentKeywords: [
    'device', 'equipment', 'medical device',
    'ventilator', 'infusion pump', 'monitor', 'defibrillator',
    'x-ray', 'ct scan', 'mri', 'ultrasound',
    'sterilizer', 'autoclave', 'centrifuge',
    'manufacturer', 'model', 'serial number',
    'asset', 'inventory', 'lifecycle',
    'risk class', 'classification',
    'device history', 'equipment history',
    'active device', 'inactive device', 'decommission',
  ],

  isDelegatable: true,
};

registerAgent(equipmentAgent);

export { equipmentAgent };
