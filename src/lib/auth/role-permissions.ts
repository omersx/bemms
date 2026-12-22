/**
 * Canonical module and action permissions per built-in BEMMS role.
 * Shared between database seeding (seed.ts), runtime fallback (rbac.ts),
 * and the Roles & Permissions Matrix UI (/admin/roles).
 */

export const SYSTEM_PERMISSION_MODULES = [
  'DEVICES',
  'TICKETS',
  'MAINTENANCE',
  'PM_CALIBRATION',
  'SIGNATURES',
  'REPORTS',
  'ADMIN',
  'AUDIT',
] as const;

export const SYSTEM_PERMISSION_ACTIONS = [
  'VIEW',
  'CREATE',
  'EDIT',
  'ASSIGN',
  'APPROVE',
  'SIGN',
  'RELEASE',
  'ARCHIVE',
  'EXPORT',
  'MANAGE_POLICY',
] as const;

export type PermissionModuleName = (typeof SYSTEM_PERMISSION_MODULES)[number];
export type PermissionActionName = (typeof SYSTEM_PERMISSION_ACTIONS)[number];

export const DEFAULT_ROLE_MODULE_PERMISSIONS: Record<string, PermissionModuleName[]> = {
  SYS_ADMIN: ['DEVICES', 'REPORTS', 'ADMIN', 'AUDIT'],
  ORG_ADMIN: ['DEVICES', 'REPORTS', 'ADMIN', 'AUDIT'],
  HOSP_ADMIN: ['DEVICES', 'REPORTS', 'ADMIN', 'AUDIT'],
  BIOMED_MGR: ['DEVICES', 'TICKETS', 'MAINTENANCE', 'PM_CALIBRATION', 'SIGNATURES', 'REPORTS', 'AUDIT'],
  BIOMED_ENG: ['DEVICES', 'TICKETS', 'MAINTENANCE', 'PM_CALIBRATION', 'SIGNATURES', 'REPORTS'],
  BIOMED_TECH: ['DEVICES', 'TICKETS', 'MAINTENANCE', 'PM_CALIBRATION', 'REPORTS'],
  DEPT_MGR: ['DEVICES', 'TICKETS', 'REPORTS'],
  STAFF: ['DEVICES', 'TICKETS'],
  AUDITOR: ['DEVICES', 'TICKETS', 'MAINTENANCE', 'PM_CALIBRATION', 'SIGNATURES', 'REPORTS', 'AUDIT'],
};

const DEFAULT_ROLE_ALLOWED_ACTIONS: Record<string, PermissionActionName[]> = {
  SYS_ADMIN: [...SYSTEM_PERMISSION_ACTIONS],
  ORG_ADMIN: ['VIEW', 'CREATE', 'EDIT', 'ASSIGN', 'APPROVE', 'ARCHIVE', 'EXPORT', 'MANAGE_POLICY'],
  HOSP_ADMIN: ['VIEW', 'CREATE', 'EDIT', 'ASSIGN', 'APPROVE', 'ARCHIVE', 'EXPORT'],
  BIOMED_MGR: [...SYSTEM_PERMISSION_ACTIONS],
  BIOMED_ENG: ['VIEW', 'CREATE', 'EDIT', 'ASSIGN', 'SIGN', 'EXPORT'],
  BIOMED_TECH: ['VIEW', 'CREATE', 'EDIT'],
  DEPT_MGR: ['VIEW', 'CREATE', 'EDIT', 'APPROVE', 'EXPORT'],
  STAFF: ['VIEW', 'CREATE', 'EDIT'],
  AUDITOR: ['VIEW', 'EXPORT'],
};

export function isDefaultRolePermissionAllowed(
  roleCode: string,
  moduleName: string,
  actionName: string
): boolean {
  const mod = moduleName.toUpperCase() as PermissionModuleName;
  const act = actionName.toUpperCase() as PermissionActionName;

  if (
    (roleCode === 'SYS_ADMIN' || roleCode === 'ORG_ADMIN' || roleCode === 'HOSP_ADMIN') &&
    (mod === 'SIGNATURES' || mod === 'MAINTENANCE')
  ) {
    return false;
  }

  const allowedModules = DEFAULT_ROLE_MODULE_PERMISSIONS[roleCode];
  if (!allowedModules || !allowedModules.includes(mod)) {
    return false;
  }

  const allowedActions = DEFAULT_ROLE_ALLOWED_ACTIONS[roleCode];
  if (!allowedActions) {
    return false;
  }

  return allowedActions.includes(act);
}
