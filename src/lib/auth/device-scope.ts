import { db } from '@/lib/db';
import { userAccessScopes } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';

export interface DeviceScopeContext {
  unrestricted: boolean;
  organizationId: string | null;
  hospitalIds: string[] | null;
  departmentIds: string[] | null;
}

export async function getDeviceScopeContext(session: {
  id: string;
  organizationId?: string | null;
  roles: string[];
}): Promise<DeviceScopeContext> {
  const roles = session.roles || [];
  if (roles.includes('SYS_ADMIN')) {
    return { unrestricted: true, organizationId: null, hospitalIds: null, departmentIds: null };
  }

  if (roles.includes('ORG_ADMIN')) {
    return {
      unrestricted: false,
      organizationId: session.organizationId || null,
      hospitalIds: null,
      departmentIds: null,
    };
  }

  const isHospAdmin = roles.includes('HOSP_ADMIN');
  const hasElevatedDeviceRole = roles.some((r) =>
    ['HOSP_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG', 'BIOMED_TECH', 'AUDITOR'].includes(r)
  );

  const scopes = await db.query.userAccessScopes.findMany({
    where: eq(userAccessScopes.userId, session.id),
  });

  if (hasElevatedDeviceRole) {
    const hasOrgScope = scopes.some(
      (s) => s.scopeType === 'organization' || (!s.hospitalId && !s.departmentId)
    );

    if (hasOrgScope) {
      return {
        unrestricted: false,
        organizationId: session.organizationId || null,
        hospitalIds: null,
        departmentIds: null,
      };
    }

    const hospitalIds = Array.from(
      new Set(
        scopes
          .map((s) => s.hospitalId)
          .filter((id): id is string => Boolean(id))
      )
    );

    // Fail-closed for HOSP_ADMIN with no assigned scopes;
    // preserve backwards compatibility for legacy unscoped biomed/auditor accounts.
    if (isHospAdmin || hospitalIds.length > 0) {
      return {
        unrestricted: false,
        organizationId: session.organizationId || null,
        hospitalIds,
        departmentIds: null,
      };
    }

    return {
      unrestricted: false,
      organizationId: session.organizationId || null,
      hospitalIds: null,
      departmentIds: null,
    };
  }

  const departmentIds = scopes
    .map((s) => s.departmentId)
    .filter((id): id is string => Boolean(id));

  return {
    unrestricted: false,
    organizationId: session.organizationId || null,
    hospitalIds: null,
    departmentIds,
  };
}

export function isDeviceInScope(
  device: { organizationId: string; hospitalId?: string; departmentId: string },
  scope: DeviceScopeContext
): boolean {
  if (scope.unrestricted) return true;
  if (scope.organizationId && device.organizationId !== scope.organizationId) return false;
  if (scope.hospitalIds !== null) {
    if (!device.hospitalId || !scope.hospitalIds.includes(device.hospitalId)) return false;
  }
  if (scope.departmentIds !== null && !scope.departmentIds.includes(device.departmentId)) return false;
  return true;
}
