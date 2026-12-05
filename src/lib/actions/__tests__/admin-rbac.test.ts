import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

const { mockSessionState, mockDb, mockAuth } = vi.hoisted(() => {
  const sessionState: { user: any } = {
    user: {
      id: 'user-staff-1',
      email: 'nurse@bemms.local',
      fullName: 'QA Nurse',
      organizationId: 'org-1',
      roles: ['STAFF'],
    },
  };

  const authFn = vi.fn().mockImplementation(async () => (sessionState.user ? { user: sessionState.user } : null));

  const db = {
    query: {
      users: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'user-eng-1', fullName: 'Eng Ahmed', accountStatus: 'active', email: 'eng@bemms.local' },
          { id: 'user-staff-1', fullName: 'QA Nurse', accountStatus: 'active', email: 'nurse@bemms.local' },
        ]),
        findFirst: vi.fn().mockResolvedValue({
          id: 'user-other',
          organizationId: 'org-1',
          fullName: 'Other User',
          email: 'other@bemms.local',
          organization: { id: 'org-1', name: 'Default Org' },
        }),
      },
      userRoleAssignments: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      userAccessScopes: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      engineerProfiles: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    },
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockImplementation(() => {
        const resultPromise: any = Promise.resolve([{ count: 1 }]);
        resultPromise.innerJoin = vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([
            { userId: 'user-eng-1', roleId: 'r-eng', roleCode: 'BIOMED_ENG', roleName: 'Biomedical Engineer' },
            { userId: 'user-staff-1', roleId: 'r-staff', roleCode: 'STAFF', roleName: 'Staff' },
          ]),
        });
        resultPromise.leftJoin = vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockResolvedValue([]),
        });
        resultPromise.where = vi.fn().mockResolvedValue([{ count: 1 }]);
        return resultPromise;
      }),
    }),
    execute: vi.fn().mockResolvedValue({
      rows: [{ usersWithoutRoles: 0, pendingInvitations: 0, departmentsWithoutManager: 0 }],
    }),
  };

  return { mockSessionState: sessionState, mockDb: db, mockAuth: authFn };
});

vi.mock('@/lib/auth', () => ({
  auth: mockAuth,
}));

vi.mock('@/lib/db', () => ({
  db: mockDb,
}));

vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock('next-intl/server', () => ({
  getLocale: vi.fn().mockResolvedValue('en'),
}));

vi.mock('@/lib/actions/ai-knowledge', () => ({
  isCopilotEnabled: vi.fn().mockResolvedValue(false),
}));

vi.mock('@/components/admin/admin-layout-client', () => ({
  AdminLayoutClient: ({ children }: { children: any }) => children,
}));

let AuthorizationError: typeof import('@/lib/auth/rbac').AuthorizationError;
let isAdminRole: typeof import('@/lib/auth/rbac').isAdminRole;
let getUsers: typeof import('../users').getUsers;
let getUserById: typeof import('../users').getUserById;
let getAssignableEngineers: typeof import('../users').getAssignableEngineers;
let getAdminAlerts: typeof import('../dashboard').getAdminAlerts;
let getAdminDashboardStats: typeof import('../dashboard').getAdminDashboardStats;

describe('ISS-01 & ISS-07: Admin RBAC & 403 Protection', () => {
  beforeAll(async () => {
    // Re-bind @/lib/auth/rbac and action modules cleanly under Vitest isolate: false
    vi.resetModules();
    const rbacMod = await import('@/lib/auth/rbac');
    const usersMod = await import('../users');
    const dashboardMod = await import('../dashboard');
    AuthorizationError = rbacMod.AuthorizationError;
    isAdminRole = rbacMod.isAdminRole;
    getUsers = usersMod.getUsers;
    getUserById = usersMod.getUserById;
    getAssignableEngineers = usersMod.getAssignableEngineers;
    getAdminAlerts = dashboardMod.getAdminAlerts;
    getAdminDashboardStats = dashboardMod.getAdminDashboardStats;
  }, 30000);

  beforeEach(() => {
    vi.clearAllMocks();
    mockSessionState.user = {
      id: 'user-staff-1',
      email: 'nurse@bemms.local',
      fullName: 'QA Nurse',
      organizationId: 'org-1',
      roles: ['STAFF'],
    };
  });

  it('rejects getUsers for STAFF, DEPT_MGR, and BIOMED_ENG', async () => {
    for (const role of ['STAFF', 'DEPT_MGR', 'BIOMED_ENG']) {
      mockSessionState.user = { ...mockSessionState.user, roles: [role] };
      await expect(getUsers()).rejects.toThrow(AuthorizationError);
    }
  });

  it('allows getUsers for SYS_ADMIN, ORG_ADMIN, and HOSP_ADMIN', async () => {
    for (const role of ['SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN']) {
      mockSessionState.user = { ...mockSessionState.user, roles: [role] };
      const res = await getUsers();
      expect(res.success).toBe(true);
    }
  });

  it('prevents non-admins from reading another user via getUserById, but allows reading self', async () => {
    mockSessionState.user = { ...mockSessionState.user, id: 'user-staff-1', roles: ['STAFF'] };
    await expect(getUserById('user-other')).rejects.toThrow(AuthorizationError);

    const selfRes = await getUserById('user-staff-1');
    expect(selfRes.success).toBe(true);
  });

  it('getAssignableEngineers allows BIOMED_ENG and rejects STAFF', async () => {
    mockSessionState.user = { ...mockSessionState.user, roles: ['STAFF'] };
    await expect(getAssignableEngineers()).rejects.toThrow(AuthorizationError);

    mockSessionState.user = { ...mockSessionState.user, roles: ['BIOMED_ENG'] };
    const res = await getAssignableEngineers();
    expect(res.success).toBe(true);
    expect(res.data).toEqual([
      {
        id: 'user-eng-1',
        fullName: 'Eng Ahmed',
        roles: [{ id: 'r-eng', code: 'BIOMED_ENG', name: 'Biomedical Engineer' }],
        userType: 'engineer',
      },
    ]);
  });

  it('rejects getAdminDashboardStats and getAdminAlerts for non-admin roles', async () => {
    for (const role of ['STAFF', 'DEPT_MGR', 'BIOMED_ENG']) {
      mockSessionState.user = { ...mockSessionState.user, roles: [role] };
      await expect(getAdminDashboardStats()).rejects.toThrow(AuthorizationError);
      await expect(getAdminAlerts()).rejects.toThrow(AuthorizationError);
    }
  });

  it('isAdminRole grants access only to SYS_ADMIN, ORG_ADMIN, and HOSP_ADMIN', () => {
    for (const role of ['STAFF', 'DEPT_MGR', 'BIOMED_ENG', 'BIOMED_TECH', 'BIOMED_MGR', 'AUDITOR']) {
      expect(isAdminRole([role])).toBe(false);
    }
    for (const role of ['SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN']) {
      expect(isAdminRole([role])).toBe(true);
    }
  });
});
