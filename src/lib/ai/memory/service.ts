/**
 * BEMMS AI — Memory Service
 *
 * CRUD operations and search for the three-tier memory system.
 * All operations are scoped to the user's organization.
 *
 * Memory lifecycle:
 * 1. Orchestrator creates short-term memory during a session
 * 2. Session memory is extracted from investigation context
 * 3. Long-term memory is created only with explicit consent
 * 4. Expired memory is cleaned up by expireStaleMemories()
 */

import { db } from '@/lib/db';
import { agentMemory } from '@/lib/db/schema';
import { eq, and, lte, gt, isNull, or, ilike, desc } from 'drizzle-orm';
import type { SessionUser } from '@/lib/auth/types';
import type {
  MemoryEntry,
  CreateMemoryInput,
  UpdateMemoryInput,
  MemorySearchParams,
  MemorySearchResult,
  MemoryType,
  RetentionPolicy,
} from './types';
import { DEFAULT_RETENTION_POLICIES } from './types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:memory');

// ── Create ────────────────────────────────────────────────────────────────────

/**
 * Store a new memory entry.
 *
 * @param actor - The authenticated user
 * @param input - Memory creation input
 * @returns The created memory entry
 */
export async function createMemory(
  actor: SessionUser,
  input: CreateMemoryInput,
): Promise<MemoryEntry> {
  if (!actor.organizationId) {
    throw new Error('User has no organization — cannot create memory.');
  }

  // Validate session-scoped memory has a session ID
  if ((input.memoryType === 'short_term' || input.memoryType === 'session') && !input.sessionId) {
    throw new Error(`Memory type "${input.memoryType}" requires a sessionId.`);
  }

  // Enforce long-term memory governance rules
  if (input.memoryType === 'long_term') {
    if (input.explicitConsent === false) {
      throw new Error('Long-term memory creation requires explicit user consent.');
    }
    if (input.category === 'investigation_context' || input.category === 'pending_action') {
      throw new Error('Operational investigation and pending action data cannot be stored as long-term memory.');
    }
  }

  if (input.ttlHours !== undefined && input.ttlHours <= 0) {
    throw new Error('ttlHours must be greater than 0.');
  }

  // Calculate expiration based on retention policy
  const expiresAt = calculateExpiry(input.memoryType, input.ttlHours);

  const [entry] = await db.insert(agentMemory).values({
    organizationId: actor.organizationId,
    userId: actor.id,
    sessionId: input.sessionId || null,
    memoryType: input.memoryType,
    category: input.category,
    content: input.content,
    metadata: input.metadata || null,
    expiresAt,
  }).returning();

  log.debug('Memory created', {
    id: entry.id,
    type: input.memoryType,
    category: input.category,
    expiresAt: expiresAt?.toISOString(),
  });

  return mapToMemoryEntry(entry);
}

// ── Read ──────────────────────────────────────────────────────────────────────

/**
 * Get a memory entry by ID (scoped to user's organization).
 */
export async function getMemory(
  actor: SessionUser,
  memoryId: string,
): Promise<MemoryEntry | null> {
  if (!actor.organizationId) return null;

  const entry = await db.query.agentMemory.findFirst({
    where: and(
      eq(agentMemory.id, memoryId),
      eq(agentMemory.organizationId, actor.organizationId),
      eq(agentMemory.userId, actor.id),
    ),
  });

  return entry ? mapToMemoryEntry(entry) : null;
}

/**
 * Search memory entries for the current user.
 */
export async function searchMemories(
  actor: SessionUser,
  params: MemorySearchParams = {},
): Promise<MemorySearchResult> {
  if (!actor.organizationId) {
    return { memories: [], total: 0 };
  }

  const conditions = [
    eq(agentMemory.organizationId, actor.organizationId),
    eq(agentMemory.userId, actor.id),
  ];

  // Filter by memory type
  if (params.memoryType) {
    conditions.push(eq(agentMemory.memoryType, params.memoryType));
  }

  // Filter by category
  if (params.category) {
    conditions.push(eq(agentMemory.category, params.category));
  }

  // Filter by session ID
  if (params.sessionId) {
    conditions.push(eq(agentMemory.sessionId, params.sessionId));
  }

  // Exclude expired memories by default
  if (!params.includeExpired) {
    conditions.push(
      or(
        isNull(agentMemory.expiresAt),
        gt(agentMemory.expiresAt, new Date()),
      )!,
    );
  }

  // Text search
  if (params.query) {
    conditions.push(ilike(agentMemory.content, `%${params.query}%`));
  }

  const limit = Math.min(params.limit || 20, 100);

  const results = await db
    .select()
    .from(agentMemory)
    .where(and(...conditions))
    .orderBy(desc(agentMemory.updatedAt))
    .limit(limit);

  return {
    memories: results.map(mapToMemoryEntry),
    total: results.length,
  };
}

/**
 * Get all session memories for a specific session.
 * Returns both short_term and session memories tied to this session ID.
 */
export async function getSessionMemories(
  actor: SessionUser,
  sessionId: string,
): Promise<MemoryEntry[]> {
  if (!actor.organizationId) return [];

  const results = await db
    .select()
    .from(agentMemory)
    .where(and(
      eq(agentMemory.organizationId, actor.organizationId),
      eq(agentMemory.userId, actor.id),
      eq(agentMemory.sessionId, sessionId),
      or(
        isNull(agentMemory.expiresAt),
        gt(agentMemory.expiresAt, new Date()),
      ),
    ))
    .orderBy(desc(agentMemory.createdAt));

  return results.map(mapToMemoryEntry);
}

/**
 * Get long-term memories for a user (across all sessions).
 * These persist beyond individual sessions.
 */
export async function getLongTermMemories(
  actor: SessionUser,
  category?: MemorySearchParams['category'],
): Promise<MemoryEntry[]> {
  if (!actor.organizationId) return [];

  const conditions = [
    eq(agentMemory.organizationId, actor.organizationId),
    eq(agentMemory.userId, actor.id),
    eq(agentMemory.memoryType, 'long_term'),
    or(
      isNull(agentMemory.expiresAt),
      gt(agentMemory.expiresAt, new Date()),
    )!,
  ];

  if (category) {
    conditions.push(eq(agentMemory.category, category));
  }

  const results = await db
    .select()
    .from(agentMemory)
    .where(and(...conditions))
    .orderBy(desc(agentMemory.updatedAt));

  return results.map(mapToMemoryEntry);
}

// ── Update ────────────────────────────────────────────────────────────────────

/**
 * Update an existing memory entry.
 */
export async function updateMemory(
  actor: SessionUser,
  memoryId: string,
  input: UpdateMemoryInput,
): Promise<MemoryEntry | null> {
  if (!actor.organizationId) return null;

  const [updated] = await db
    .update(agentMemory)
    .set({
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      updatedAt: new Date(),
    })
    .where(and(
      eq(agentMemory.id, memoryId),
      eq(agentMemory.organizationId, actor.organizationId),
      eq(agentMemory.userId, actor.id),
    ))
    .returning();

  if (!updated) return null;

  log.debug('Memory updated', { id: memoryId });
  return mapToMemoryEntry(updated);
}

// ── Delete ────────────────────────────────────────────────────────────────────

/**
 * Delete a specific memory entry.
 */
export async function deleteMemory(
  actor: SessionUser,
  memoryId: string,
): Promise<boolean> {
  if (!actor.organizationId) return false;

  const result = await db
    .delete(agentMemory)
    .where(and(
      eq(agentMemory.id, memoryId),
      eq(agentMemory.organizationId, actor.organizationId),
      eq(agentMemory.userId, actor.id),
    ))
    .returning();

  if (result.length > 0) {
    log.debug('Memory deleted', { id: memoryId });
    return true;
  }
  return false;
}

/**
 * Delete all memories for a session (cleanup when session is archived).
 */
export async function deleteSessionMemories(
  actor: SessionUser,
  sessionId: string,
): Promise<number> {
  if (!actor.organizationId) return 0;

  const result = await db
    .delete(agentMemory)
    .where(and(
      eq(agentMemory.sessionId, sessionId),
      eq(agentMemory.organizationId, actor.organizationId),
      eq(agentMemory.userId, actor.id),
    ))
    .returning();

  if (result.length > 0) {
    log.debug('Session memories deleted', { sessionId, count: result.length });
  }
  return result.length;
}

// ── Expiration ────────────────────────────────────────────────────────────────

/**
 * Delete all expired memories across the system.
 * Run periodically (e.g., daily) to enforce retention policies.
 *
 * @returns Number of expired memories deleted
 */
export async function expireStaleMemories(): Promise<number> {
  const now = new Date();

  const result = await db
    .delete(agentMemory)
    .where(lte(agentMemory.expiresAt, now))
    .returning();

  if (result.length > 0) {
    log.info('Expired stale memories', { count: result.length });
  }

  return result.length;
}

// ── Retention Policy ──────────────────────────────────────────────────────────

/**
 * Return the documented retention policy for a memory type.
 */
export function getRetentionPolicy(memoryType: MemoryType): RetentionPolicy {
  return DEFAULT_RETENTION_POLICIES[memoryType];
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Calculate expiration date based on retention policy and optional TTL override.
 */
function calculateExpiry(memoryType: MemoryType, ttlHours?: number): Date | null {
  const policy = DEFAULT_RETENTION_POLICIES[memoryType];

  let hours: number | null;

  if (ttlHours !== undefined) {
    // User-specified TTL — clamp to max if policy has one
    hours = policy.maxTtlHours !== null
      ? Math.min(ttlHours, policy.maxTtlHours)
      : ttlHours;
  } else {
    // Use default from policy
    hours = policy.defaultTtlHours;
  }

  if (hours === null) return null;

  return new Date(Date.now() + hours * 60 * 60 * 1000);
}

/**
 * Map a database row to the MemoryEntry interface.
 */
function mapToMemoryEntry(row: typeof agentMemory.$inferSelect): MemoryEntry {
  return {
    id: row.id,
    organizationId: row.organizationId,
    userId: row.userId,
    sessionId: row.sessionId,
    memoryType: row.memoryType,
    category: row.category,
    content: row.content,
    metadata: row.metadata as Record<string, unknown> | null,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
