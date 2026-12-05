import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: { query: {} },
}));

import {
  AuthorizationError,
  getHttpStatusForError,
  hasRole,
  isAdminRole,
} from '../rbac';

describe('Security Matrix Regression (role x route/capability)', () => {
  const adminMatrix: Array<{ role: string; allowAdmin: boolean }> = [
    { role: 'SYS_ADMIN', allowAdmin: true },
    { role: 'ORG_ADMIN', allowAdmin: true },
    { role: 'HOSP_ADMIN', allowAdmin: true },
    { role: 'BIOMED_MGR', allowAdmin: false },
    { role: 'BIOMED_ENG', allowAdmin: false },
    { role: 'BIOMED_TECH', allowAdmin: false },
    { role: 'DEPT_MGR', allowAdmin: false },
    { role: 'STAFF', allowAdmin: false },
    { role: 'AUDITOR', allowAdmin: false },
  ];

  it.each(adminMatrix)('admin route guard for $role -> $allowAdmin', ({ role, allowAdmin }) => {
    expect(isAdminRole([role])).toBe(allowAdmin);
  });

  const deviceCreateMatrix: Array<{ role: string; allowCreate: boolean }> = [
    { role: 'SYS_ADMIN', allowCreate: true },
    { role: 'ORG_ADMIN', allowCreate: true },
    { role: 'BIOMED_MGR', allowCreate: true },
    { role: 'BIOMED_ENG', allowCreate: true },
    { role: 'BIOMED_TECH', allowCreate: false },
    { role: 'DEPT_MGR', allowCreate: false },
    { role: 'STAFF', allowCreate: false },
    { role: 'AUDITOR', allowCreate: false },
  ];

  it.each(deviceCreateMatrix)('device creation guard for $role -> $allowCreate', ({ role, allowCreate }) => {
    expect(hasRole([role], 'SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG')).toBe(allowCreate);
  });

  it('maps AuthorizationError to 401/403 HTTP status codes rather than 500', () => {
    expect(getHttpStatusForError(new AuthorizationError('Authentication required', 401))).toBe(401);
    expect(getHttpStatusForError(new AuthorizationError('Missing permission: REPORTS:VIEW', 403))).toBe(403);
    expect(getHttpStatusForError(new Error('Unexpected DB crash'))).toBe(500);
  });
});
