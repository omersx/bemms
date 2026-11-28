/**
 * BEMMS AI — Memory System Tests
 *
 * Tests for memory types, retention policies, and the memory service interface.
 * Database-dependent operations are tested against mocked DB calls.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock dependencies ─────────────────────────────────────────────────────────

vi.mock('@/lib/logger', () => ({
  getLogger: () => ({
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  }),
}));

// Mock the database — memory service uses drizzle directly
vi.mock('@/lib/db', () => {
  const mockReturning = vi.fn().mockResolvedValue([{
    id: 'mem-1',
    organizationId: 'org-1',
    userId: 'user-1',
    sessionId: 'session-1',
    memoryType: 'session',
    category: 'investigation_context',
    content: 'Investigating ICU ventilator failures',
    metadata: null,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    createdAt: new Date(),
    updatedAt: new Date(),
  }]);

  const mockLimit = vi.fn().mockResolvedValue([]);
  const mockOrderBy = vi.fn(() => Object.assign(Promise.resolve([]), { limit: mockLimit }));
  const mockWhere = vi.fn(() =>
    Object.assign(Promise.resolve([]), {
      orderBy: mockOrderBy,
      limit: mockLimit,
      returning: mockReturning,
    }),
  );
  const mockFrom = vi.fn().mockReturnValue({ where: mockWhere });
  const mockValues = vi.fn().mockReturnValue({ returning: mockReturning });
  const mockSet = vi.fn().mockReturnValue({ where: mockWhere });

  return {
    db: {
      insert: vi.fn().mockReturnValue({ values: mockValues }),
      select: vi.fn().mockReturnValue({ from: mockFrom }),
      update: vi.fn().mockReturnValue({ set: mockSet }),
      delete: vi.fn().mockReturnValue({ where: mockWhere }),
      query: {
        agentMemory: {
          findFirst: vi.fn().mockResolvedValue(null),
        },
      },
    },
  };
});

// Mock schema
vi.mock('@/lib/db/schema', () => ({
  agentMemory: {
    id: 'id',
    organizationId: 'organization_id',
    userId: 'user_id',
    sessionId: 'session_id',
    memoryType: 'memory_type',
    category: 'category',
    content: 'content',
    metadata: 'metadata',
    expiresAt: 'expires_at',
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  },
}));

// Mock drizzle-orm operators
vi.mock('drizzle-orm', () => ({
  eq: vi.fn((...args: unknown[]) => ({ type: 'eq', args })),
  and: vi.fn((...args: unknown[]) => ({ type: 'and', args })),
  lte: vi.fn((...args: unknown[]) => ({ type: 'lte', args })),
  gt: vi.fn((...args: unknown[]) => ({ type: 'gt', args })),
  isNull: vi.fn((...args: unknown[]) => ({ type: 'isNull', args })),
  or: vi.fn((...args: unknown[]) => ({ type: 'or', args })),
  ilike: vi.fn((...args: unknown[]) => ({ type: 'ilike', args })),
  desc: vi.fn((...args: unknown[]) => ({ type: 'desc', args })),
}));

import type { SessionUser } from '@/lib/auth/types';
import {
  DEFAULT_RETENTION_POLICIES,
  type MemoryType,
  type MemoryCategory,
  type RetentionPolicy,
} from '../memory/types';

// ── Test actor ────────────────────────────────────────────────────────────────

const testActor: SessionUser = {
  id: 'user-1',
  email: 'engineer@hospital.org',
  fullName: 'Test Engineer',
  organizationId: 'org-1',
  roles: ['BIOMED_ENG'],
  avatarUrl: null,
};

const noOrgActor: SessionUser = {
  id: 'user-2',
  email: 'noorg@test.com',
  fullName: 'No Org User',
  organizationId: undefined as any,
  roles: ['STAFF'],
  avatarUrl: null,
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('Memory Types', () => {
  it('should define three memory types', () => {
    const types: MemoryType[] = ['short_term', 'session', 'long_term'];
    expect(types).toHaveLength(3);
  });

  it('should define seven memory categories', () => {
    const categories: MemoryCategory[] = [
      'investigation_context', 'identified_pattern', 'conclusion',
      'pending_action', 'user_preference', 'department_policy', 'general',
    ];
    expect(categories).toHaveLength(7);
  });
});

describe('Retention Policies', () => {
  it('should have a policy for each memory type', () => {
    expect(DEFAULT_RETENTION_POLICIES.short_term).toBeDefined();
    expect(DEFAULT_RETENTION_POLICIES.session).toBeDefined();
    expect(DEFAULT_RETENTION_POLICIES.long_term).toBeDefined();
  });

  it('short_term should default to 24 hours', () => {
    const policy = DEFAULT_RETENTION_POLICIES.short_term;
    expect(policy.defaultTtlHours).toBe(24);
    expect(policy.maxTtlHours).toBe(72);
  });

  it('session should default to 7 days', () => {
    const policy = DEFAULT_RETENTION_POLICIES.session;
    expect(policy.defaultTtlHours).toBe(24 * 7);
    expect(policy.maxTtlHours).toBe(24 * 30);
  });

  it('long_term should default to 6 months', () => {
    const policy = DEFAULT_RETENTION_POLICIES.long_term;
    expect(policy.defaultTtlHours).toBe(24 * 180);
    expect(policy.maxTtlHours).toBeNull(); // No max
  });

  it('every policy should have a description', () => {
    for (const policy of Object.values(DEFAULT_RETENTION_POLICIES)) {
      expect(policy.description.length).toBeGreaterThan(10);
    }
  });

  it('short_term max should be >= default', () => {
    const p = DEFAULT_RETENTION_POLICIES.short_term;
    expect(p.maxTtlHours!).toBeGreaterThanOrEqual(p.defaultTtlHours!);
  });

  it('session max should be >= default', () => {
    const p = DEFAULT_RETENTION_POLICIES.session;
    expect(p.maxTtlHours!).toBeGreaterThanOrEqual(p.defaultTtlHours!);
  });
});

describe('Memory Service', () => {
  let createMemory: typeof import('../memory/service').createMemory;
  let getMemory: typeof import('../memory/service').getMemory;
  let searchMemories: typeof import('../memory/service').searchMemories;
  let getSessionMemories: typeof import('../memory/service').getSessionMemories;
  let getLongTermMemories: typeof import('../memory/service').getLongTermMemories;
  let updateMemory: typeof import('../memory/service').updateMemory;
  let deleteMemory: typeof import('../memory/service').deleteMemory;
  let deleteSessionMemories: typeof import('../memory/service').deleteSessionMemories;
  let expireStaleMemories: typeof import('../memory/service').expireStaleMemories;
  let getRetentionPolicy: typeof import('../memory/service').getRetentionPolicy;

  beforeEach(async () => {
    vi.clearAllMocks();
    const service = await import('../memory/service');
    createMemory = service.createMemory;
    getMemory = service.getMemory;
    searchMemories = service.searchMemories;
    getSessionMemories = service.getSessionMemories;
    getLongTermMemories = service.getLongTermMemories;
    updateMemory = service.updateMemory;
    deleteMemory = service.deleteMemory;
    deleteSessionMemories = service.deleteSessionMemories;
    expireStaleMemories = service.expireStaleMemories;
    getRetentionPolicy = service.getRetentionPolicy;
  });

  describe('createMemory', () => {
    it('should create a session memory', async () => {
      const result = await createMemory(testActor, {
        memoryType: 'session',
        category: 'investigation_context',
        content: 'Investigating ICU ventilator failures',
        sessionId: 'session-1',
      });

      expect(result).toBeDefined();
      expect(result.memoryType).toBe('session');
      expect(result.category).toBe('investigation_context');
    });

    it('should throw if user has no organization', async () => {
      await expect(createMemory(noOrgActor, {
        memoryType: 'session',
        category: 'general',
        content: 'test',
        sessionId: 'session-1',
      })).rejects.toThrow('User has no organization');
    });

    it('should throw if short_term memory has no session ID', async () => {
      await expect(createMemory(testActor, {
        memoryType: 'short_term',
        category: 'general',
        content: 'test',
      })).rejects.toThrow('requires a sessionId');
    });

    it('should throw if session memory has no session ID', async () => {
      await expect(createMemory(testActor, {
        memoryType: 'session',
        category: 'investigation_context',
        content: 'test',
      })).rejects.toThrow('requires a sessionId');
    });

    it('should allow long_term memory without session ID', async () => {
      const result = await createMemory(testActor, {
        memoryType: 'long_term',
        category: 'user_preference',
        content: 'Prefers PDF reports',
        explicitConsent: true,
      });
      expect(result).toBeDefined();
    });

    it('should reject long_term memory when explicitConsent is false', async () => {
      await expect(createMemory(testActor, {
        memoryType: 'long_term',
        category: 'user_preference',
        content: 'Prefers PDF reports',
        explicitConsent: false,
      })).rejects.toThrow('explicit user consent');
    });

    it('should block operational investigation data from long_term memory', async () => {
      await expect(createMemory(testActor, {
        memoryType: 'long_term',
        category: 'investigation_context',
        content: 'Patient ventilator failure notes',
        explicitConsent: true,
      })).rejects.toThrow('cannot be stored as long-term memory');

      await expect(createMemory(testActor, {
        memoryType: 'long_term',
        category: 'pending_action',
        content: 'Create task for pump repair',
        explicitConsent: true,
      })).rejects.toThrow('cannot be stored as long-term memory');
    });

    it('should reject non-positive ttlHours', async () => {
      await expect(createMemory(testActor, {
        memoryType: 'session',
        category: 'investigation_context',
        content: 'test',
        sessionId: 'session-1',
        ttlHours: 0,
      })).rejects.toThrow('ttlHours must be greater than 0');
    });
  });

  describe('getMemory', () => {
    it('should return null for user without organization', async () => {
      const result = await getMemory(noOrgActor, 'mem-1');
      expect(result).toBeNull();
    });
  });

  describe('searchMemories', () => {
    it('should return empty for user without organization', async () => {
      const result = await searchMemories(noOrgActor);
      expect(result.memories).toHaveLength(0);
      expect(result.total).toBe(0);
    });

    it('should accept search params', async () => {
      const result = await searchMemories(testActor, {
        memoryType: 'session',
        category: 'investigation_context',
        query: 'ventilator',
        limit: 5,
      });
      expect(result).toBeDefined();
    });
  });

  describe('getSessionMemories', () => {
    it('should return empty for user without organization', async () => {
      const result = await getSessionMemories(noOrgActor, 'session-1');
      expect(result).toHaveLength(0);
    });

    it('should return session memories for authenticated user', async () => {
      const result = await getSessionMemories(testActor, 'session-1');
      expect(Array.isArray(result)).toBe(true);
    });
  });

  describe('getLongTermMemories', () => {
    it('should return empty for user without organization', async () => {
      const result = await getLongTermMemories(noOrgActor);
      expect(result).toHaveLength(0);
    });

    it('should accept optional category filter', async () => {
      const result = await getLongTermMemories(testActor, 'user_preference');
      expect(Array.isArray(result)).toBe(true);
    });
  });

  describe('updateMemory', () => {
    it('should return null for user without organization', async () => {
      const result = await updateMemory(noOrgActor, 'mem-1', { content: 'updated' });
      expect(result).toBeNull();
    });

    it('should update a memory entry for authenticated user', async () => {
      const result = await updateMemory(testActor, 'mem-1', { content: 'updated' });
      expect(result).toBeDefined();
    });
  });

  describe('deleteMemory', () => {
    it('should return false for user without organization', async () => {
      const result = await deleteMemory(noOrgActor, 'mem-1');
      expect(result).toBe(false);
    });

    it('should delete a memory entry for authenticated user', async () => {
      const result = await deleteMemory(testActor, 'mem-1');
      expect(result).toBe(true);
    });
  });

  describe('deleteSessionMemories', () => {
    it('should return 0 for user without organization', async () => {
      const result = await deleteSessionMemories(noOrgActor, 'session-1');
      expect(result).toBe(0);
    });

    it('should delete session memories for authenticated user', async () => {
      const result = await deleteSessionMemories(testActor, 'session-1');
      expect(result).toBe(1);
    });
  });

  describe('expireStaleMemories', () => {
    it('should be callable and return a number', async () => {
      const result = await expireStaleMemories();
      expect(typeof result).toBe('number');
    });
  });

  describe('getRetentionPolicy', () => {
    it('should return retention policy for each memory type', () => {
      const shortTerm: RetentionPolicy = getRetentionPolicy('short_term');
      const session: RetentionPolicy = getRetentionPolicy('session');
      const longTerm: RetentionPolicy = getRetentionPolicy('long_term');

      expect(shortTerm.defaultTtlHours).toBe(24);
      expect(session.defaultTtlHours).toBe(24 * 7);
      expect(longTerm.defaultTtlHours).toBe(24 * 180);
    });
  });
});
