import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { rolePermissions, permissions, userAccessScopes, userRoleAssignments, roles as rolesTable } from '@/lib/db/schema';
import { eq, and, or } from 'drizzle-orm';
import { RoleCode, SessionUser } from '@/lib/auth/types';
import { isDefaultRolePermissionAllowed } from '@/lib/auth/role-permissions';

export class AuthorizationError extends Error {
  statusCode: number;
  constructor(message: string = 'Unauthorized', statusCode: number = 403) {
    super(message);
    this.name = 'AuthorizationError';
    this.statusCode = statusCode;
  }
}

export function getHttpStatusForError(error: unknown): number {
  if (error instanceof AuthorizationError) {
    return error.statusCode;
  }
  return 500;
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const session = await auth();
  return session?.user as SessionUser | null;
}

export async function requireAuth(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new AuthorizationError('Authentication required', 401);
  }
  return user;
}

export const ADMIN_ROLES: RoleCode[] = ['SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN'];
export const ORG_LEVEL_ADMIN_ROLES: RoleCode[] = ['SYS_ADMIN', 'ORG_ADMIN'];
export const RESTRICTED_ADMIN_ROLES: RoleCode[] = ['SYS_ADMIN', 'ORG_ADMIN'];

export function hasRole(userRoles: string[], ...roles: RoleCode[]): boolean {
  return roles.some(role => userRoles.includes(role));
}

export function isAdminRole(userRoles: string[]): boolean {
  return hasRole(userRoles, ...ADMIN_ROLES);
}

export function isOrgLevelAdmin(userRoles: string[]): boolean {
  return hasRole(userRoles, ...ORG_LEVEL_ADMIN_ROLES);
}

/**
 * Returns the hospital IDs a user is authorized to access/manage.
 * - `null`: unrestricted / organization-wide access (SYS_ADMIN, ORG_ADMIN, or explicit org-level scope).
 * - `string[]`: restricted to the listed hospital IDs (empty array = no hospital scope assigned, fail-closed).
 */
export async function getScopedHospitalIds(user: SessionUser): Promise<string[] | null> {
  if (isOrgLevelAdmin(user.roles || [])) {
    return null;
  }

  const scopes = await db.query.userAccessScopes.findMany({
    where: eq(userAccessScopes.userId, user.id),
  });

  if (scopes.some((s) => s.scopeType === 'organization' || (!s.hospitalId && !s.departmentId))) {
    return null;
  }

  return Array.from(
    new Set(
      scopes
        .map((s) => s.hospitalId)
        .filter((id): id is string => Boolean(id))
    )
  );
}

export async function requireRole(...roles: RoleCode[]): Promise<SessionUser> {
  const user = await requireAuth();
  if (!hasRole(user.roles, ...roles)) {
    throw new AuthorizationError('Insufficient role permissions');
  }
  return user;
}

export async function requireScope(params: { organizationId?: string, hospitalId?: string, departmentId?: string, locationId?: string }): Promise<SessionUser> {
  const user = await requireAuth();
  
  if (user.roles.includes('SYS_ADMIN')) {
    return user;
  }
  
  const scopes = await db.query.userAccessScopes.findMany({
    where: eq(userAccessScopes.userId, user.id)
  });
  
  const hasScope = scopes.some(scope => {
    let match = true;
    if (params.organizationId && scope.organizationId && scope.organizationId !== params.organizationId) match = false;
    if (params.hospitalId && scope.hospitalId && scope.hospitalId !== params.hospitalId) match = false;
    if (params.departmentId && scope.departmentId && scope.departmentId !== params.departmentId) match = false;
    if (params.locationId && scope.locationId && scope.locationId !== params.locationId) match = false;
    return match;
  });

  if (!hasScope) {
    throw new AuthorizationError('Insufficient access scope');
  }
  
  return user;
}

export async function hasPermission(
  userId: string,
  userRoles: string[],
  module: string,
  action: string
): Promise<boolean> {
  if (userRoles.includes('SYS_ADMIN')) {
    return true;
  }

  const assignedRoles = await db
    .select({ roleId: userRoleAssignments.roleId, roleCode: rolesTable.code })
    .from(userRoleAssignments)
    .innerJoin(rolesTable, eq(userRoleAssignments.roleId, rolesTable.id))
    .where(and(
      eq(userRoleAssignments.userId, userId),
      eq(userRoleAssignments.status, 'active')
    ));

  if (!assignedRoles.length) {
    return false;
  }

  const roleIds = assignedRoles.map((r) => r.roleId);

  const permCheck = await db
    .select({ id: rolePermissions.permissionId })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(
      and(
        or(...roleIds.map((id) => eq(rolePermissions.roleId, id))),
        eq(permissions.module, module as any),
        eq(permissions.action, action as any)
      )
    )
    .limit(1);

  if (permCheck.length > 0) {
    return true;
  }

  // Fallback for existing databases where role_permissions were only seeded for SYS_ADMIN
  const existingRolePerm = await db
    .select({ id: rolePermissions.permissionId })
    .from(rolePermissions)
    .where(or(...roleIds.map((id) => eq(rolePermissions.roleId, id))))
    .limit(1);

  if (existingRolePerm.length === 0) {
    return assignedRoles.some((r) => isDefaultRolePermissionAllowed(r.roleCode, module, action));
  }

  return false;
}

export async function requirePermission(module: string, action: string): Promise<SessionUser> {
  const user = await requireAuth();
  
  if (user.roles.includes('SYS_ADMIN')) {
    return user;
  }

  const allowed = await hasPermission(user.id, user.roles || [], module, action);
  if (!allowed) {
    throw new AuthorizationError(`Missing permission: ${module}:${action}`);
  }

  return user;
}

