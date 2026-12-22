import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: { query: {} },
}));

import { hasRole } from '../rbac';
import { isDefaultRolePermissionAllowed } from '../role-permissions';

describe('hasRole', () => {
  it('returns true when user has the specified role', () => {
    const userRoles = ['BIOMED_ENG', 'STAFF'];
    expect(hasRole(userRoles, 'BIOMED_ENG')).toBe(true);
  });

  it('returns true when user has at least one of multiple requested roles', () => {
    const userRoles = ['BIOMED_TECH'];
    expect(hasRole(userRoles, 'BIOMED_ENG', 'BIOMED_TECH', 'SYS_ADMIN')).toBe(true);
  });

  it('returns false when user does not have the specified role', () => {
    const userRoles = ['STAFF'];
    expect(hasRole(userRoles, 'SYS_ADMIN', 'ORG_ADMIN')).toBe(false);
  });

  it('returns false for empty user roles', () => {
    expect(hasRole([], 'SYS_ADMIN')).toBe(false);
  });
});

describe('isDefaultRolePermissionAllowed', () => {
  it('grants BIOMED_MGR access to REPORTS, SIGNATURES, MAINTENANCE, and AUDIT', () => {
    expect(isDefaultRolePermissionAllowed('BIOMED_MGR', 'REPORTS', 'VIEW')).toBe(true);
    expect(isDefaultRolePermissionAllowed('BIOMED_MGR', 'SIGNATURES', 'RELEASE')).toBe(true);
    expect(isDefaultRolePermissionAllowed('BIOMED_MGR', 'MAINTENANCE', 'APPROVE')).toBe(true);
    expect(isDefaultRolePermissionAllowed('BIOMED_MGR', 'AUDIT', 'VIEW')).toBe(true);
    expect(isDefaultRolePermissionAllowed('BIOMED_MGR', 'ADMIN', 'MANAGE_POLICY')).toBe(false);
  });

  it('denies SIGNATURES and MAINTENANCE for pure administrator roles (Separation of Duties)', () => {
    for (const adminRole of ['SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN']) {
      expect(isDefaultRolePermissionAllowed(adminRole, 'SIGNATURES', 'SIGN')).toBe(false);
      expect(isDefaultRolePermissionAllowed(adminRole, 'MAINTENANCE', 'CREATE')).toBe(false);
      expect(isDefaultRolePermissionAllowed(adminRole, 'REPORTS', 'VIEW')).toBe(true);
    }
  });

  it('restricts AUDITOR to VIEW and EXPORT only', () => {
    expect(isDefaultRolePermissionAllowed('AUDITOR', 'AUDIT', 'VIEW')).toBe(true);
    expect(isDefaultRolePermissionAllowed('AUDITOR', 'REPORTS', 'EXPORT')).toBe(true);
    expect(isDefaultRolePermissionAllowed('AUDITOR', 'DEVICES', 'EDIT')).toBe(false);
  });
});

