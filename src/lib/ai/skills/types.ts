/**
 * BEMMS AI — Skill System Types
 *
 * Skills are self-contained capability packages that the orchestrator loads
 * on demand based on user intent and page context. Each skill injects
 * domain-specific instructions and tool requirements into the model context.
 *
 * Key design decisions:
 * - Skills are NOT loaded into every prompt — only when activated
 * - Each skill declares which tools it needs
 * - Skill prompts come from SKILL.md files (loaded at registration time)
 * - Workflow steps are optional guidance, not rigid pipelines
 */

// ── Skill definition ──────────────────────────────────────────────────────────

export interface SkillDefinition {
  /** Unique skill identifier, e.g. 'preventive-maintenance' */
  id: string;

  /** Human-readable name */
  name: string;

  /** Short description of what this skill does */
  description: string;

  /** Keywords/phrases that trigger this skill when found in user message */
  triggerKeywords: string[];

  /** Context types where this skill is especially relevant */
  relevantContextTypes: Array<'device' | 'ticket' | 'maintenance_task' | 'department' | 'general'>;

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
