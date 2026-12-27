/**
 * BEMMS AI — Skill System Types
 *
 * Skills are declarative capability packages loaded on demand based on user intent
 * and page context. Built-in skills live in code and custom/overridden skills are
 * persisted in PostgreSQL (`ai_copilot_skills`) and importable/exportable as SKILL.md.
 */

export type SkillContextType =
  | 'device'
  | 'ticket'
  | 'maintenance_task'
  | 'department'
  | 'general';

export type SkillSource = 'builtin' | 'custom';

// ── Skill definition ──────────────────────────────────────────────────────────

export interface SkillDefinition {
  /** Unique skill identifier, e.g. 'preventive-maintenance' */
  id: string;

  /** Human-readable name */
  name: string;

  /** Short description of what this skill does */
  description: string;

  /** Whether this skill is active for runtime matching (default: true) */
  enabled?: boolean;

  /** Origin of the skill ('builtin' in code vs 'custom' created in admin UI/AI) */
  source?: SkillSource;

  /** Keywords/phrases that trigger this skill when found in user message */
  triggerKeywords: string[];

  /** Context types where this skill is especially relevant */
  relevantContextTypes: SkillContextType[];

  /** Tool names this skill needs (must be registered in the tool registry) */
  requiredTools: string[];

  /** System prompt addition — injected when this skill is activated */
  systemPromptAddition: string;

  /** Optional structured workflow steps for multi-step analysis */
  workflow?: SkillWorkflowStep[];
}

// ── Workflow step ─────────────────────────────────────────────────────────────

export interface SkillWorkflowStep {
  /** Step order (1-based) */
  order: number;

  /** What this step does */
  description: string;

  /** Tool to call in this step (optional — some steps are reasoning only) */
  tool?: string;

  /** Default input parameters for the tool (can be overridden by context) */
  defaultInput?: Record<string, unknown>;
}

// ── Skill match result ────────────────────────────────────────────────────────

export interface SkillMatch {
  /** The matched skill */
  skill: SkillDefinition;

  /** Match confidence: how many trigger keywords matched */
  matchedKeywords: string[];

  /** Whether the page context is relevant to this skill */
  contextRelevant: boolean;

  /** Overall match score (higher = better match) */
  score: number;
}
