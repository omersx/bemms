import { db } from '@/lib/db';
import { userAccessScopes } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';

export interface DeviceScopeContext {
  unrestricted: boolean;
  organizationId: string | null;
  departmentIds: string[] | null;
}

export async function getDeviceScopeContext(session: {
  id: string;
  organizationId?: string | null;
  roles: string[];
}): Promise<DeviceScopeContext> {
  const roles = session.roles || [];
  if (roles.includes('SYS_ADMIN')) {
    return { unrestricted: true, organizationId: null, departmentIds: null };
  }

  const hasOrgWideDeviceAccess = roles.some((r) =>
    ['ORG_ADMIN', 'HOSP_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG', 'BIOMED_TECH', 'AUDITOR'].includes(r)
  );

  if (hasOrgWideDeviceAccess) {
    return {
      unrestricted: false,
      organizationId: session.organizationId || null,
      departmentIds: null,
    };
  }

  const scopes = await db.query.userAccessScopes.findMany({
    where: eq(userAccessScopes.userId, session.id),
  });
  const departmentIds = scopes
    .map((s) => s.departmentId)
    .filter((id): id is string => Boolean(id));

  return {
    unrestricted: false,
    organizationId: session.organizationId || null,
    departmentIds,
  };
}

export function isDeviceInScope(
  device: { organizationId: string; departmentId: string },
  scope: DeviceScopeContext
): boolean {
  if (scope.unrestricted) return true;
  if (scope.organizationId && device.organizationId !== scope.organizationId) return false;
  if (scope.departmentIds !== null && !scope.departmentIds.includes(device.departmentId)) return false;
  return true;
}
