/**
 * BEMMS AI — Background Service Account Resolution
 *
 * Resolves an explicit organization-scoped SessionUser for background agent runs.
 *
 * Security rules:
 * - Always verifies the target organization exists and is active
 * - If a specific serviceAccountUserId is configured, verifies the user belongs
 *   to the target organization and is active
 * - NEVER grants SYS_ADMIN unrestricted cross-org bypass in the returned SessionUser
 * - Uses role-filtered lookup within the target organization so RBAC scope works cleanly
 */

import { db } from '@/lib/db';
import {
  organizations,
  users,
  roles,
  userRoleAssignments,
} from '@/lib/db/schema';
import { eq, and, inArray, or, isNull } from 'drizzle-orm';
import type { RoleCode, SessionUser } from '@/lib/auth/types';
import { systemSettingsSchema } from '@/lib/validators/system-settings';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:scheduler:service-account');

const PREFERRED_SERVICE_ROLES: RoleCode[] = ['BIOMED_MGR', 'ORG_ADMIN', 'HOSP_ADMIN', 'BIOMED_ENG'];

/**
 * Check whether an organization exists, is active, and has copilotEnabled turned on.
 */
export async function isOrganizationBackgroundAgentsAllowed(organizationId: string): Promise<boolean> {
  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, organizationId),
  });

  if (!org || org.status !== 'active') return false;

  const parsed = systemSettingsSchema.safeParse(org.settings || {});
  if (!parsed.success) return false;

  return parsed.data.features?.copilotEnabled ?? false;
}

/**
 * Resolve an org-scoped SessionUser representing the system service account.
 * Throws if organization is invalid/inactive or no active org user exists.
 */
export async function resolveBackgroundServiceActor(
  organizationId: string,
  configuredServiceUserId?: string | null,
): Promise<SessionUser> {
  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, organizationId),
  });

  if (!org || org.status !== 'active') {
    throw new Error(`Organization "${organizationId}" not found or inactive`);
  }

  // 1. If a specific service account user was configured, verify strict org ownership & status
  if (configuredServiceUserId) {
    const user = await db.query.users.findFirst({
      where: and(
        eq(users.id, configuredServiceUserId),
        eq(users.organizationId, organizationId),
        eq(users.accountStatus, 'active'),
      ),
    });

    if (!user) {
      throw new Error(
        `Configured service account user "${configuredServiceUserId}" is not active in organization "${organizationId}"`,
      );
    }

    const userRoles = await loadOrgScopedRoles(user.id, organizationId);
    return buildScopedSessionUser(user, organizationId, userRoles);
  }

  // 2. Otherwise resolve an active manager/engineer user scoped to this organization
  const roleRows = await db.query.roles.findMany({
    where: inArray(roles.code, PREFERRED_SERVICE_ROLES),
    columns: { id: true, code: true },
  });

  if (roleRows.length > 0) {
    const roleIds = roleRows.map((r) => r.id);
    const assignments = await db.query.userRoleAssignments.findMany({
      where: and(
        inArray(userRoleAssignments.roleId, roleIds),
        or(eq(userRoleAssignments.status, 'active'), isNull(userRoleAssignments.status)),
      ),
      columns: { userId: true, organizationId: true },
    });

    const candidateUserIds = [
      ...new Set(
        assignments
          .filter((a) => !a.organizationId || a.organizationId === organizationId)
          .map((a) => a.userId),
      ),
    ];

    if (candidateUserIds.length > 0) {
      const candidate = await db.query.users.findFirst({
        where: and(
          inArray(users.id, candidateUserIds),
          eq(users.organizationId, organizationId),
          eq(users.accountStatus, 'active'),
        ),
      });

      if (candidate) {
        const userRoles = await loadOrgScopedRoles(candidate.id, organizationId);
        return buildScopedSessionUser(candidate, organizationId, userRoles);
      }
    }
  }

  // 3. Fallback: any active non-admin user in that org would not have manager permissions,
  // so check any active org member and grant minimal BIOMED_MGR scoped context only after verifying user exists in org
  const fallbackUser = await db.query.users.findFirst({
    where: and(
      eq(users.organizationId, organizationId),
      eq(users.accountStatus, 'active'),
    ),
  });

  if (!fallbackUser) {
    throw new Error(`No active user available to serve as service account in organization "${organizationId}"`);
  }

  log.warn('Using fallback active org user as background service account', {
    organizationId,
    userId: fallbackUser.id,
  });

  const fallbackRoles = await loadOrgScopedRoles(fallbackUser.id, organizationId);
  return buildScopedSessionUser(fallbackUser, organizationId, fallbackRoles);
}

async function loadOrgScopedRoles(userId: string, organizationId: string): Promise<RoleCode[]> {
  const assignments = await db
    .select({
      code: roles.code,
      assignmentOrgId: userRoleAssignments.organizationId,
    })
    .from(userRoleAssignments)
    .innerJoin(roles, eq(userRoleAssignments.roleId, roles.id))
    .where(and(
      eq(userRoleAssignments.userId, userId),
      or(eq(userRoleAssignments.status, 'active'), isNull(userRoleAssignments.status)),
    ));

  const filtered = assignments
    .filter((a) => !a.assignmentOrgId || a.assignmentOrgId === organizationId)
    .map((a) => a.code as RoleCode)
    // Explicitly strip SYS_ADMIN so background jobs NEVER bypass org/hospital scope checks
    .filter((code) => code !== 'SYS_ADMIN');

  return filtered.length > 0 ? filtered : ['BIOMED_ENG'];
}

function buildScopedSessionUser(
  user: { id: string; email: string; fullName: string; avatarUrl: string | null },
  organizationId: string,
  scopedRoles: RoleCode[],
): SessionUser {
  return {
    id: user.id,
    email: user.email,
    fullName: `${user.fullName} (Background Service)`,
    organizationId,
    roles: scopedRoles,
    avatarUrl: user.avatarUrl,
  };
}
