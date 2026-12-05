import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockFindFirst } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    query: {
      users: {
        findFirst: mockFindFirst,
      },
    },
  },
}));

import { PgDialect } from 'drizzle-orm/pg-core';
import { findUserByLoginIdentifier } from '../login-lookup';

describe('ISS-06: findUserByLoginIdentifier', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('passes unescaped underscored usernames like qa_nurse into exact lookup', async () => {
    mockFindFirst.mockResolvedValue({
      id: 'u-1',
      email: 'qa.nurse@bemms.local',
      employeeIdentifier: 'qa_nurse',
    });

    const user = await findUserByLoginIdentifier('  qa_nurse  ');
    expect(user?.employeeIdentifier).toBe('qa_nurse');
    expect(mockFindFirst).toHaveBeenCalledTimes(1);

    const whereArg = mockFindFirst.mock.calls[0][0].where;
    const query = new PgDialect().sqlToQuery(whereArg);
    expect(query.params).toContain('qa_nurse');
    expect(query.params).not.toContain('qa\\_nurse');
  });

  it('returns null for blank identifier without querying database', async () => {
    const user = await findUserByLoginIdentifier('   ');
    expect(user).toBeNull();
    expect(mockFindFirst).not.toHaveBeenCalled();
  });
});
