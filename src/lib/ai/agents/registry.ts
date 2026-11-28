/**
 * BEMMS AI — Agent Registry
 *
 * Central registry for all BEMMS AI agents.
 * Agents register themselves on import; the orchestrator looks up agents
 * to decide whether a query should be handled directly or delegated.
 *
 * Key design rules:
 * - Simple queries go direct — the Lead Agent handles them with tools
 * - Complex multi-step queries delegate to specialized subagents
 * - DO NOT overuse delegation — if one tool call answers the question, don't delegate
 */

import type { AgentDefinition, AgentMatch, DelegationDecision } from './types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:agents');

const registry = new Map<string, AgentDefinition>();

// ── Registration ──────────────────────────────────────────────────────────────

/**
 * Register an agent in the global registry.
 */
export function registerAgent(agent: AgentDefinition): void {
  if (registry.has(agent.id)) {
    log.warn(`Agent "${agent.id}" is already registered — overwriting`);
  }
  registry.set(agent.id, agent);
  log.debug(`Agent registered: ${agent.id}`, {
    name: agent.name,
    tools: agent.tools.length,
    skills: agent.skills.length,
    isDelegatable: agent.isDelegatable,
  });
}

// ── Lookup ────────────────────────────────────────────────────────────────────

/**
 * Get an agent by ID.
 */
export function getAgent(id: string): AgentDefinition | undefined {
  return registry.get(id);
}

/**
 * Get all registered agents.
 */
export function getAllAgents(): AgentDefinition[] {
  return Array.from(registry.values());
}

/**
 * Get all delegatable agents (excluding the Lead Agent).
 */
export function getDelegatableAgents(): AgentDefinition[] {
  return getAllAgents().filter((a) => a.isDelegatable);
}

// ── Intent matching ───────────────────────────────────────────────────────────

/**
 * Match a user message against all delegatable agents to determine
 * which subagent(s) are most relevant.
 *
 * Uses keyword matching against each agent's intentKeywords.
 * Returns agents ranked by relevance score.
 */
export function matchAgents(userMessage: string): AgentMatch[] {
  const messageLower = userMessage.toLowerCase();
  const matches: AgentMatch[] = [];

  for (const agent of registry.values()) {
    if (!agent.isDelegatable) continue;

    const matchedKeywords: string[] = [];

    for (const keyword of agent.intentKeywords) {
      if (messageLower.includes(keyword.toLowerCase())) {
        matchedKeywords.push(keyword);
      }
    }

    if (matchedKeywords.length > 0) {
      matches.push({
        agent,
        matchedKeywords,
        score: matchedKeywords.length,
      });
    }
  }

  // Sort by score descending
  matches.sort((a, b) => b.score - a.score);
  return matches;
}

/**
 * Get the best matching agent for a user message, or undefined if no match.
 */
export function getBestAgent(
  userMessage: string,
  minScore = 1,
): AgentDefinition | undefined {
  const matches = matchAgents(userMessage);
  if (matches.length > 0 && matches[0].score >= minScore) {
    return matches[0].agent;
  }
  return undefined;
}

// ── Delegation decision ───────────────────────────────────────────────────────

/**
 * Complexity heuristics for deciding whether to delegate.
 *
 * Delegation indicators (from IMPLEMENTATION-STATUS.md Section 27):
 * - Message contains "analyze", "compare", "investigate", "report" → likely complex
 * - Message references multiple domains (equipment + maintenance) → delegate to both
 * - Message asks for a comprehensive report → delegate
 *
 * Direct handling indicators:
 * - Simple lookup: "how many", "find", "list", "show", "what is"
 * - Single domain question
 * - Single tool call answers the question
 */
const COMPLEXITY_KEYWORDS = [
  'analyze', 'analysis', 'investigate', 'investigation',
  'compare', 'comparison', 'correlate', 'correlation',
  'report', 'comprehensive', 'detailed', 'in-depth',
  'trend', 'pattern', 'root cause', 'failure rate',
  'why', 'explain why', 'what caused',
];

const SIMPLE_KEYWORDS = [
  'how many', 'find', 'list', 'show', 'search',
  'what is', 'where is', 'get', 'look up',
  'count', 'status',
];

/**
 * Decide whether a query should be handled directly or delegated to subagents.
 *
 * Rules:
 * 1. Simple lookup queries → direct (even if agents match)
 * 2. Complex analysis queries with 2+ agent matches → delegate to multiple
 * 3. Complex query with 1 agent match → delegate to that agent
 * 4. No complexity indicators → direct
 */
export function decideDelegation(userMessage: string): DelegationDecision {
  const messageLower = userMessage.toLowerCase();

  // Check if it's a simple query
  const isSimple = SIMPLE_KEYWORDS.some((kw) => messageLower.includes(kw));
  const isComplex = COMPLEXITY_KEYWORDS.some((kw) => messageLower.includes(kw));

  // If it looks simple and not complex, handle directly
  if (isSimple && !isComplex) {
    return {
      type: 'direct',
      reason: 'Simple lookup query — no delegation needed',
    };
  }

  // Find matching agents
  const agentMatches = matchAgents(userMessage);

  // No matching agents → direct
  if (agentMatches.length === 0) {
    return {
      type: 'direct',
      reason: 'No specialized agents matched the query',
    };
  }

  // Complex query → delegate
  if (isComplex) {
    // For complex queries, include agents above a reasonable threshold
    const relevantAgents = agentMatches
      .filter((m) => m.score >= 1)
      .map((m) => m.agent);

    if (relevantAgents.length > 0) {
      return {
        type: 'delegate',
        agents: relevantAgents,
        reason: `Complex analysis query — delegating to ${relevantAgents.map((a) => a.name).join(', ')}`,
      };
    }
  }

  // Not clearly complex, but agents matched → still direct for efficiency
  return {
    type: 'direct',
    reason: 'Query matched agents but complexity threshold not met — handling directly',
  };
}
