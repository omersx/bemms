'use server';

import { db } from '@/lib/db';
import { isOrgLevelAdmin, requireAuth, requireRole, RESTRICTED_ADMIN_ROLES } from '@/lib/auth/rbac';

const RESTRICTED_ROLE_CODES = new Set<string>(RESTRICTED_ADMIN_ROLES);

export async function getRoles() {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  try {
    const data = await db.query.roles.findMany();
    if (!isOrgLevelAdmin(session.roles || [])) {
      return {
        success: true,
        data: data.filter((r) => !RESTRICTED_ROLE_CODES.has(r.code)),
      };
    }
    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function getPermissionsMatrix() {
  await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  try {
    const data = await db.query.rolePermissions.findMany({
      with: {
        role: true,
        permission: true,
      }
    });
    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}
