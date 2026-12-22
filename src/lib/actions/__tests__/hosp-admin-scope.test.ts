import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';

const IDS = {
  org1: '00000000-0000-0000-0000-000000000001',
  hospA: '00000000-0000-0000-0000-000000000010',
  hospB: '00000000-0000-0000-0000-000000000020',
  deptA1: '00000000-0000-0000-0000-000000000100',
  deptB1: '00000000-0000-0000-0000-000000000200',
  hospAdminA: '00000000-0000-0000-0000-000000001000',
  userInA: '00000000-0000-0000-0000-000000001001',
  userInB: '00000000-0000-0000-0000-000000001002',
  orgAdmin: '00000000-0000-0000-0000-000000001003',
  roleOrgAdmin: '00000000-0000-0000-0000-000000002001',
  roleSysAdmin: '00000000-0000-0000-0000-000000002002',
  roleBiomedEng: '00000000-0000-0000-0000-000000002003',
  roleBiomedMgr: '00000000-0000-0000-0000-000000002004',
};

const { mockState, mockDb } = vi.hoisted(() => {
  const state = {
    session: {
      id: '00000000-0000-0000-0000-000000001000',
      email: 'hospadmin.a@bemms.local',
      fullName: 'Hospital A Manager',
      organizationId: '00000000-0000-0000-0000-000000000001',
      roles: ['BIOMED_MGR', 'HOSP_ADMIN'],
    } as any,
    scopesByUser: {} as Record<string, any[]>,
    usersById: {} as Record<string, any>,
    roleCodesByUser: {} as Record<string, string[]>,
    rolesList: [] as any[],
    hospitalsList: [] as any[],
    departmentsList: [] as any[],
    assignmentsById: {} as Record<string, any>,
  };

  const makeTx = () => ({
    query: {
      users: {
        findFirst: vi.fn().mockImplementation(async () => null),
      },
      roles: {
        findFirst: vi.fn().mockImplementation(async () => state.rolesList[0] || null),
        findMany: vi.fn().mockImplementation(async () => state.rolesList),
      },
      hospitals: {
        findFirst: vi.fn().mockImplementation(async () => state.hospitalsList[0] || null),
      },
      departments: {
        findFirst: vi.fn().mockImplementation(async () => state.departmentsList[0] || null),
      },
      userRoleAssignments: {
        findFirst: vi.fn().mockImplementation(async () => null),
      },
      userAccessScopes: {
        findMany: vi.fn().mockImplementation(async () => state.scopesByUser[state.session.id] || []),
      },
      engineerProfiles: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    },
    select: vi.fn().mockImplementation(() => ({
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([]),
        }),
      }),
    })),
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: 'new-id-1' }]),
      }),
    }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{ id: 'updated-id-1' }]),
        }),
      }),
    }),
    delete: vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    }),
  });

  const db: any = {
    query: {
      userAccessScopes: {
        findMany: vi.fn().mockImplementation(async () => state.scopesByUser[state.session.id] || []),
      },
      users: {
        findMany: vi.fn().mockImplementation(async () => Object.values(state.usersById)),
        findFirst: vi.fn().mockImplementation(async () => null),
      },
      roles: {
        findMany: vi.fn().mockImplementation(async () => state.rolesList),
        findFirst: vi.fn().mockImplementation(async () => null),
      },
      hospitals: {
        findMany: vi.fn().mockImplementation(async () => state.hospitalsList),
        findFirst: vi.fn().mockImplementation(async () => null),
      },
      departments: {
        findMany: vi.fn().mockImplementation(async () => state.departmentsList),
        findFirst: vi.fn().mockImplementation(async () => null),
      },
    },
    select: vi.fn().mockImplementation(() => {
      const result: any = Promise.resolve([]);
      result.from = vi.fn().mockImplementation(() => {
        const inner: any = Promise.resolve([]);
        inner.innerJoin = vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([]),
        });
        inner.leftJoin = vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockResolvedValue(
            Object.entries(state.scopesByUser).flatMap(([userId, scopes]) =>
              scopes.map((s) => ({
                userId,
                scopeType: s.scopeType,
                hospitalId: s.hospitalId,
                hospitalName: s.hospitalName || null,
                departmentId: s.departmentId || null,
                departmentName: s.departmentName || null,
              }))
            )
          ),
        });
        return inner;
      });
      return result;
    }),
    transaction: vi.fn().mockImplementation(async (cb: any) => cb(makeTx())),
  };

  return { mockState: state, mockDb: db };
});

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockImplementation(async () => ({ user: mockState.session })),
}));

vi.mock('@/lib/db', () => ({
  db: mockDb,
}));

vi.mock('@/lib/audit', () => ({
  createAuditLog: vi.fn().mockResolvedValue({ id: 'audit-1' }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

let getDeviceScopeContext: typeof import('@/lib/auth/device-scope').getDeviceScopeContext;
let isDeviceInScope: typeof import('@/lib/auth/device-scope').isDeviceInScope;
let getUsers: typeof import('../users').getUsers;
let inviteUser: typeof import('../users').inviteUser;
let assignUserRole: typeof import('../users').assignUserRole;
let deactivateUser: typeof import('../users').deactivateUser;
let getRoles: typeof import('../roles').getRoles;
let createDepartment: typeof import('../departments').createDepartment;

describe('Hospital-scoped HOSP_ADMIN isolation and privilege-escalation guards', () => {
  beforeAll(async () => {
    vi.resetModules();
    const deviceScopeMod = await import('@/lib/auth/device-scope');
    const usersMod = await import('../users');
    const rolesMod = await import('../roles');
    const deptMod = await import('../departments');
    getDeviceScopeContext = deviceScopeMod.getDeviceScopeContext;
    isDeviceInScope = deviceScopeMod.isDeviceInScope;
    getUsers = usersMod.getUsers;
    inviteUser = usersMod.inviteUser;
    assignUserRole = usersMod.assignUserRole;
    deactivateUser = usersMod.deactivateUser;
    getRoles = rolesMod.getRoles;
    createDepartment = deptMod.createDepartment;
  }, 30000);

  beforeEach(() => {
    vi.clearAllMocks();
    mockState.session = {
      id: IDS.hospAdminA,
      email: 'hospadmin.a@bemms.local',
      fullName: 'Hospital A Manager',
      organizationId: IDS.org1,
      roles: ['BIOMED_MGR', 'HOSP_ADMIN'],
    };
    mockState.rolesList = [
      { id: IDS.roleSysAdmin, code: 'SYS_ADMIN', name: 'System Administrator' },
      { id: IDS.roleOrgAdmin, code: 'ORG_ADMIN', name: 'Organization Administrator' },
      { id: IDS.roleBiomedMgr, code: 'BIOMED_MGR', name: 'Biomedical Manager' },
      { id: IDS.roleBiomedEng, code: 'BIOMED_ENG', name: 'Biomedical Engineer' },
    ];
    mockState.hospitalsList = [
      { id: IDS.hospA, organizationId: IDS.org1, name: 'Hospital A' },
      { id: IDS.hospB, organizationId: IDS.org1, name: 'Hospital B' },
    ];
    mockState.departmentsList = [
      { id: IDS.deptA1, organizationId: IDS.org1, hospitalId: IDS.hospA, name: 'ICU A' },
      { id: IDS.deptB1, organizationId: IDS.org1, hospitalId: IDS.hospB, name: 'ICU B' },
    ];
    mockState.usersById = {
      [IDS.userInA]: { id: IDS.userInA, organizationId: IDS.org1, fullName: 'Eng A', email: 'a@bemms.local' },
      [IDS.userInB]: { id: IDS.userInB, organizationId: IDS.org1, fullName: 'Eng B', email: 'b@bemms.local' },
      [IDS.orgAdmin]: { id: IDS.orgAdmin, organizationId: IDS.org1, fullName: 'Org Admin', email: 'org@bemms.local' },
    };
    mockState.scopesByUser = {
      [IDS.hospAdminA]: [{ userId: IDS.hospAdminA, organizationId: IDS.org1, scopeType: 'hospital', hospitalId: IDS.hospA, departmentId: null }],
      [IDS.userInA]: [{ userId: IDS.userInA, organizationId: IDS.org1, scopeType: 'hospital', hospitalId: IDS.hospA, departmentId: null }],
      [IDS.userInB]: [{ userId: IDS.userInB, organizationId: IDS.org1, scopeType: 'hospital', hospitalId: IDS.hospB, departmentId: null }],
      [IDS.orgAdmin]: [{ userId: IDS.orgAdmin, organizationId: IDS.org1, scopeType: 'organization', hospitalId: null, departmentId: null }],
    };
  });

  it('restricts device scope for Hospital A HOSP_ADMIN / BIOMED_MGR to Hospital A only', async () => {
    const scope = await getDeviceScopeContext(mockState.session);
    expect(scope.hospitalIds).toEqual([IDS.hospA]);
    expect(isDeviceInScope({ organizationId: IDS.org1, hospitalId: IDS.hospA, departmentId: IDS.deptA1 }, scope)).toBe(true);
    expect(isDeviceInScope({ organizationId: IDS.org1, hospitalId: IDS.hospB, departmentId: IDS.deptB1 }, scope)).toBe(false);
  });

  it('fails closed when HOSP_ADMIN has no assigned hospital scope', async () => {
    mockState.scopesByUser[IDS.hospAdminA] = [];
    const scope = await getDeviceScopeContext(mockState.session);
    expect(scope.hospitalIds).toEqual([]);
    expect(isDeviceInScope({ organizationId: IDS.org1, hospitalId: IDS.hospA, departmentId: IDS.deptA1 }, scope)).toBe(false);

    const usersRes = await getUsers();
    expect(usersRes.success).toBe(true);
    expect(usersRes.data).toEqual([]);
  });

  it('grants ORG_ADMIN org-wide device scope across both hospitals', async () => {
    const scope = await getDeviceScopeContext({
      id: IDS.orgAdmin,
      organizationId: IDS.org1,
      roles: ['ORG_ADMIN'],
    });
    expect(scope.hospitalIds).toBeNull();
    expect(isDeviceInScope({ organizationId: IDS.org1, hospitalId: IDS.hospA, departmentId: IDS.deptA1 }, scope)).toBe(true);
    expect(isDeviceInScope({ organizationId: IDS.org1, hospitalId: IDS.hospB, departmentId: IDS.deptB1 }, scope)).toBe(true);
  });

  it('filters getUsers to users within Hospital A for HOSP_ADMIN', async () => {
    const res = await getUsers();
    expect(res.success).toBe(true);
    const ids = (res.data || []).map((u: any) => u.id);
    expect(ids).toEqual([IDS.userInA]);
    expect(ids).not.toContain(IDS.userInB);
    expect(ids).not.toContain(IDS.orgAdmin);
  });

  it('hides SYS_ADMIN and ORG_ADMIN from getRoles for HOSP_ADMIN', async () => {
    const res = await getRoles();
    expect(res.success).toBe(true);
    const codes = (res.data || []).map((r: any) => r.code);
    expect(codes).toContain('BIOMED_MGR');
    expect(codes).toContain('BIOMED_ENG');
    expect(codes).not.toContain('SYS_ADMIN');
    expect(codes).not.toContain('ORG_ADMIN');
  });

  it('blocks HOSP_ADMIN from inviting a user without a hospitalId', async () => {
    const res = await inviteUser({
      fullName: 'New Engineer',
      email: 'new.eng@bemms.local',
      organizationId: IDS.org1,
      roleIds: [IDS.roleBiomedEng],
    });
    expect(res.success).toBe(false);
    expect((res as any).error).toContain('specific hospital');
  });

  it('blocks HOSP_ADMIN from inviting a user into Hospital B', async () => {
    await expect(
      inviteUser({
        fullName: 'New Engineer B',
        email: 'new.eng.b@bemms.local',
        organizationId: IDS.org1,
        hospitalId: IDS.hospB,
        roleIds: [IDS.roleBiomedEng],
      })
    ).rejects.toThrow(/Insufficient access scope/i);
  });

  it('blocks HOSP_ADMIN from assigning ORG_ADMIN or SYS_ADMIN via inviteUser', async () => {
    mockDb.transaction.mockImplementationOnce(async (cb: any) =>
      cb({
        query: {
          roles: {
            findMany: vi.fn().mockResolvedValue([
              { id: IDS.roleOrgAdmin, code: 'ORG_ADMIN', name: 'Organization Administrator' },
            ]),
          },
          hospitals: { findFirst: vi.fn() },
          departments: { findFirst: vi.fn() },
        },
      })
    );

    const res = await inviteUser({
      fullName: 'Escalation Attempt',
      email: 'esc@bemms.local',
      organizationId: IDS.org1,
      hospitalId: IDS.hospA,
      roleIds: [IDS.roleOrgAdmin],
    });
    expect(res.success).toBe(false);
    expect((res as any).error).toContain('cannot assign System Administrator or Organization Administrator');
  });

  it('blocks HOSP_ADMIN from deactivating their own account', async () => {
    const res = await deactivateUser(IDS.hospAdminA, 'test');
    expect(res.success).toBe(false);
    expect((res as any).error).toContain('cannot deactivate your own account');
  });

  it('allows HOSP_ADMIN to create a department in Hospital A and blocks Hospital B', async () => {
    const okRes = await createDepartment({
      organizationId: IDS.org1,
      hospitalId: IDS.hospA,
      name: 'Cardiology A',
      code: 'CARDA',
      status: 'active',
    });
    expect(okRes.success).toBe(true);

    await expect(
      createDepartment({
        organizationId: IDS.org1,
        hospitalId: IDS.hospB,
        name: 'Cardiology B',
        code: 'CARDB',
        status: 'active',
      })
    ).rejects.toThrow(/Insufficient access scope/i);
  });

  it('auto-links unassigned department managerUserId when assigning DEPT_MGR to a department-scoped user', async () => {
    const updateMock = vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{ id: IDS.deptA1 }]),
        }),
      }),
    });

    mockState.session = {
      id: IDS.orgAdmin,
      email: 'org@bemms.local',
      fullName: 'Org Admin',
      organizationId: IDS.org1,
      roles: ['ORG_ADMIN'],
    };

    const deptMgrRoleId = '00000000-0000-0000-0000-000000002005';
    mockDb.transaction.mockImplementationOnce(async (cb: any) =>
      cb({
        query: {
          roles: {
            findFirst: vi.fn().mockResolvedValue({ id: deptMgrRoleId, code: 'DEPT_MGR', name: 'Department Manager' }),
          },
          userRoleAssignments: {
            findFirst: vi.fn().mockResolvedValue(null),
          },
          userAccessScopes: {
            findMany: vi.fn().mockResolvedValue([
              { userId: IDS.userInA, organizationId: IDS.org1, scopeType: 'department', hospitalId: IDS.hospA, departmentId: IDS.deptA1 },
            ]),
          },
          engineerProfiles: {
            findFirst: vi.fn().mockResolvedValue(null),
          },
        },
        insert: vi.fn().mockReturnValue({
          values: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([{ id: 'assign-1', userId: IDS.userInA, roleId: deptMgrRoleId }]),
          }),
        }),
        update: updateMock,
      })
    );

    const res = await assignUserRole({
      userId: IDS.userInA,
      roleId: deptMgrRoleId,
    });
    expect(res.success).toBe(true);
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect((res as any).linkedDeptIds).toEqual([IDS.deptA1]);
  });
});
