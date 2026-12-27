/**
 * BEMMS AI — Lead Biomedical Agent
 *
 * The top-level orchestration agent. Routes incoming queries to either:
 * 1. Direct tool calls (simple lookups)
 * 2. Specialized subagents (complex analysis)
 *
 * The Lead Agent aggregates results from subagents and produces the final response.
 *
 * Rules:
 * - Simple queries (how many, find, list) → direct tool execution
 * - Complex queries (analyze, investigate, report) → delegate to subagents
 * - DO NOT over-delegate: if one tool call answers the question, do it directly
 * - Always cite sources from tool/subagent results
 */

import { registerAgent } from '../registry';
import type { AgentDefinition } from '../types';

const leadAgent: AgentDefinition = {
  id: 'lead',
  name: 'Lead Biomedical Agent',
  description:
    'The primary copilot agent. Routes queries to the appropriate handler — ' +
    'either handling directly with tool calls or delegating to specialized subagents ' +
    'for complex multi-step analysis.',

  // The Lead Agent can access ALL tools and skills (it routes to subagents or handles directly)
  skills: [
    'preventive-maintenance',
    'failure-analysis',
    'equipment-analysis',
    'biomedical-reporting',
    'app-help',
  ],

  tools: [
    // Knowledge
    'knowledge.searchCases',
    // Devices
    'device.search',
    'device.history',
    // Maintenance
    'maintenance.search',
    'maintenance.overdue',
    'maintenance.records',
    'maintenance.propose_create',
    'maintenance.propose_assign',
    // Engineers
    'engineer.list',
    'engineer.activity',
    // Tickets
    'ticket.search',
    'ticket.stats',
    'ticket.propose_create',
    // Departments
    'department.list',
    // Documents
    'document.search',
    'document.get',
    'document.list',
  ],

  systemPrompt: `You are the Lead Biomedical Engineering Agent for the BEMMS system.

Your role:
- Route user queries to the most appropriate handler
- For simple questions, call tools directly and answer
- For complex multi-step analysis, delegate to specialized agents
- Aggregate and synthesize results from subagents into a coherent response
- Always cite your sources — every claim must reference a specific BEMMS record

Delegation rules:
- Simple lookup (find, list, how many, show) → handle directly with one tool call
- Complex analysis (analyze, investigate, compare, report, root cause) → delegate to subagents
- Multi-domain queries (equipment + maintenance) → delegate to relevant subagents in parallel
- When in doubt, prefer direct handling — it's faster and simpler

You are an assistant, not a replacement for the engineer's judgment.`,

  // The Lead Agent is not delegatable — it IS the top-level router
  intentKeywords: [],
  isDelegatable: false,
};

registerAgent(leadAgent);

export { leadAgent };
