/**
 * BEMMS AI — Memory System Types
 *
 * Defines the typed interfaces for the three-tier memory system:
 *
 * 1. Short-term: Current conversation context (session lifetime)
 * 2. Session: Investigation context (configurable days)
 * 3. Long-term: Reusable facts (configurable months, requires consent)
 *
 * Design rules:
 * - Do NOT automatically save arbitrary conversation content
 * - Session memory stores investigation context (device, patterns, conclusions)
 * - Long-term memory requires explicit user consent
 * - All memory has a documented retention policy
 */

// ── Memory types ──────────────────────────────────────────────────────────────

export type MemoryType = 'short_term' | 'session' | 'long_term';

export type MemoryCategory =
  | 'investigation_context'
  | 'identified_pattern'
  | 'conclusion'
  | 'pending_action'
  | 'user_preference'
  | 'department_policy'
  | 'general';

// ── Memory entry ──────────────────────────────────────────────────────────────

export interface MemoryEntry {
  id: string;
  organizationId: string;
  userId: string;
  sessionId: string | null;
  memoryType: MemoryType;
  category: MemoryCategory;
  content: string;
  metadata: Record<string, unknown> | null;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

// ── Create / update inputs ────────────────────────────────────────────────────

export interface CreateMemoryInput {
  memoryType: MemoryType;
  category: MemoryCategory;
  content: string;
  metadata?: Record<string, unknown>;
  /** Session ID — required for short_term and session memory */
  sessionId?: string;
  /** Custom TTL override in hours (uses defaults if omitted) */
  ttlHours?: number;
  /** Explicit consent flag for long_term memories (rejects if explicitly false) */
  explicitConsent?: boolean;
}

export interface UpdateMemoryInput {
  content?: string;
  metadata?: Record<string, unknown>;
  category?: MemoryCategory;
}

// ── Query inputs ──────────────────────────────────────────────────────────────

export interface MemorySearchParams {
  /** Filter by memory type */
  memoryType?: MemoryType;
  /** Filter by category */
  category?: MemoryCategory;
  /** Filter by session ID */
  sessionId?: string;
  /** Text search within content */
  query?: string;
  /** Maximum results */
  limit?: number;
  /** Include expired memories (default: false) */
  includeExpired?: boolean;
}

export interface MemorySearchResult {
  memories: MemoryEntry[];
  total: number;
}

// ── Retention policy ──────────────────────────────────────────────────────────

export interface RetentionPolicy {
  /** Memory type this policy applies to */
  memoryType: MemoryType;
  /** Default TTL in hours (null = no expiry) */
  defaultTtlHours: number | null;
  /** Maximum TTL in hours (null = no limit) */
  maxTtlHours: number | null;
  /** Description of the policy */
  description: string;
}

/** Default retention policies per memory type */
export const DEFAULT_RETENTION_POLICIES: Record<MemoryType, RetentionPolicy> = {
  short_term: {
    memoryType: 'short_term',
    defaultTtlHours: 24,       // 1 day — session lifetime
    maxTtlHours: 72,           // 3 days max
    description: 'Current conversation context. Expires after 24 hours.',
  },
  session: {
    memoryType: 'session',
    defaultTtlHours: 24 * 7,   // 7 days — investigation lifetime
    maxTtlHours: 24 * 30,      // 30 days max
    description: 'Investigation context (device, patterns, conclusions). Expires after 7 days.',
  },
  long_term: {
    memoryType: 'long_term',
    defaultTtlHours: 24 * 180, // 6 months
    maxTtlHours: null,         // No max — but all long-term memory needs consent
    description: 'Reusable facts (preferences, policies). Requires explicit consent. Default 6 months.',
  },
};
