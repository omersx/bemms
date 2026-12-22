'use server';

import { db } from '@/lib/db';
import { users, userRoleAssignments, userAccessScopes, serviceTickets, engineerProfiles, roles, hospitals, departments } from '@/lib/db/schema';
import {
  AuthorizationError,
  getScopedHospitalIds,
  isOrgLevelAdmin,
  requireAuth,
  requireRole,
  requireScope,
  RESTRICTED_ADMIN_ROLES,
} from '@/lib/auth/rbac';
import type { SessionUser } from '@/lib/auth/types';
import { createAuditLog } from '@/lib/audit';
import { hashPassword } from '@/lib/auth/password';
import { inviteUserSchema, updateUserProfileSchema, assignRoleSchema, assignScopeSchema } from '@/lib/validators/users';
import { eq, and, sql, not, inArray, isNull } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

const RESTRICTED_ROLE_CODES = new Set<string>(RESTRICTED_ADMIN_ROLES);

async function assertHospitalAdminCanManageUser(
  session: SessionUser,
  targetUserId: string,
  txDb: any = db
): Promise<void> {
  if (isOrgLevelAdmin(session.roles || [])) {
    return;
  }

  const targetUser = await txDb.query.users.findFirst({
    where: eq(users.id, targetUserId),
  });
  if (!targetUser) {
    throw new AuthorizationError('User not found', 404);
  }

  if (session.organizationId && targetUser.organizationId !== session.organizationId) {
    throw new AuthorizationError('Unauthorized: organization scope mismatch');
  }

  const targetRoles = await txDb
    .select({ roleCode: roles.code })
    .from(userRoleAssignments)
    .innerJoin(roles, eq(userRoleAssignments.roleId, roles.id))
    .where(and(
      eq(userRoleAssignments.userId, targetUserId),
      eq(userRoleAssignments.status, 'active')
    ));

  if (targetRoles.some((r: { roleCode: string }) => RESTRICTED_ROLE_CODES.has(r.roleCode))) {
    throw new AuthorizationError('Hospital administrators cannot modify organization or system administrator accounts');
  }

  const allowedHospitalIds = await getScopedHospitalIds(session);
  if (allowedHospitalIds === null) {
    return;
  }
  if (allowedHospitalIds.length === 0) {
    throw new AuthorizationError('Insufficient access scope: no hospital assigned');
  }

  const targetScopes = await txDb.query.userAccessScopes.findMany({
    where: eq(userAccessScopes.userId, targetUserId),
  });

  if (targetScopes.some((s: any) => s.scopeType === 'organization' || (!s.hospitalId && !s.departmentId))) {
    throw new AuthorizationError('Hospital administrators cannot modify organization-scoped users');
  }

  const inAllowedHospital = targetScopes.some(
    (s: any) => s.hospitalId && allowedHospitalIds.includes(s.hospitalId)
  );
  if (!inAllowedHospital) {
    throw new AuthorizationError('Unauthorized: user is outside your hospital scope');
  }
}

export async function getUsers(filters?: { organizationId?: string }) {
  const session = await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  try {
    const isSysAdmin = session.roles.includes('SYS_ADMIN');
    const scopedOrgId = isSysAdmin ? filters?.organizationId : session.organizationId;
    const scopedHospitalIds = await getScopedHospitalIds(session);

    if (scopedHospitalIds !== null && scopedHospitalIds.length === 0) {
      return { success: true, data: [] };
    }

    const whereClause = scopedOrgId ? eq(users.organizationId, scopedOrgId) : undefined;
    const usersList = await db.query.users.findMany({
      where: whereClause,
      orderBy: [users.createdAt],
    });

    // Query active role assignments for all users
    const assignments = await db
      .select({
        userId: userRoleAssignments.userId,
        roleId: roles.id,
        roleCode: roles.code,
        roleName: roles.name,
      })
      .from(userRoleAssignments)
      .innerJoin(roles, eq(userRoleAssignments.roleId, roles.id))
      .where(eq(userRoleAssignments.status, 'active'));

    const rolesByUserId = new Map<string, { id: string; code: string; name: string }[]>();
    for (const a of assignments) {
      const existing = rolesByUserId.get(a.userId) || [];
      if (!existing.some((r) => r.id === a.roleId)) {
        existing.push({ id: a.roleId, code: a.roleCode, name: a.roleName });
      }
      rolesByUserId.set(a.userId, existing);
    }

    // Query access scopes for all users with hospital and department info
    const scopes = await db
      .select({
        userId: userAccessScopes.userId,
        scopeType: userAccessScopes.scopeType,
        hospitalId: userAccessScopes.hospitalId,
        hospitalName: hospitals.name,
        departmentId: userAccessScopes.departmentId,
        departmentName: departments.name,
      })
      .from(userAccessScopes)
      .leftJoin(hospitals, eq(userAccessScopes.hospitalId, hospitals.id))
      .leftJoin(departments, eq(userAccessScopes.departmentId, departments.id));

    const scopesByUserId = new Map<string, typeof scopes>();
    for (const s of scopes) {
      const existing = scopesByUserId.get(s.userId) || [];
      existing.push(s);
      scopesByUserId.set(s.userId, existing);
    }

    const visibleUsers = scopedHospitalIds === null
      ? usersList
      : usersList.filter((u) => {
          const userScopes = scopesByUserId.get(u.id) || [];
          return userScopes.some((s) => s.hospitalId && scopedHospitalIds.includes(s.hospitalId));
        });

    const data = visibleUsers.map((u) => {
      const userRoles = rolesByUserId.get(u.id) || [];
      const userScopes = scopesByUserId.get(u.id) || [];
      const primaryScope = userScopes.find((s) => s.departmentName) || userScopes[0] || null;

      const roleCodes = userRoles.map((r) => r.code);
      const isEngineer = roleCodes.some((code) =>
        ['BIOMED_ENG', 'BIOMED_TECH', 'BIOMED_MGR'].includes(code)
      );
      const isStaff = roleCodes.some((code) =>
        ['STAFF', 'DEPT_MGR'].includes(code)
      );
      const isAdmin = roleCodes.some((code) =>
        ['SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN'].includes(code)
      );

      let userType: 'engineer' | 'department' | 'admin' | 'other' = 'other';
      if (isEngineer) userType = 'engineer';
      else if (isStaff) userType = 'department';
      else if (isAdmin) userType = 'admin';

      return {
        ...u,
        roles: userRoles,
        scopes: userScopes,
        departmentName: primaryScope?.departmentName || null,
        hospitalName: primaryScope?.hospitalName || null,
        userType,
      };
    });

    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function getAssignableEngineers() {
  const session = await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG', 'BIOMED_TECH');
  try {
    const orgId = session.organizationId;
    const whereClause = orgId ? eq(users.organizationId, orgId) : undefined;
    const usersList = await db.query.users.findMany({
      where: whereClause,
      columns: {
        id: true,
        fullName: true,
        accountStatus: true,
      },
      orderBy: [users.fullName],
    });

    const assignments = await db
      .select({
        userId: userRoleAssignments.userId,
        roleId: roles.id,
        roleCode: roles.code,
        roleName: roles.name,
      })
      .from(userRoleAssignments)
      .innerJoin(roles, eq(userRoleAssignments.roleId, roles.id))
      .where(eq(userRoleAssignments.status, 'active'));

    const rolesByUserId = new Map<string, { id: string; code: string; name: string }[]>();
    for (const a of assignments) {
      const existing = rolesByUserId.get(a.userId) || [];
      existing.push({ id: a.roleId, code: a.roleCode, name: a.roleName });
      rolesByUserId.set(a.userId, existing);
    }

    const data = usersList
      .filter((u) => u.accountStatus === 'active')
      .map((u) => {
        const userRoles = rolesByUserId.get(u.id) || [];
        const roleCodes = userRoles.map((r) => r.code);
        const isEngineer = roleCodes.some((code) =>
          ['BIOMED_ENG', 'BIOMED_TECH', 'BIOMED_MGR'].includes(code)
        );
        return {
          id: u.id,
          fullName: u.fullName,
          roles: userRoles,
          userType: isEngineer ? ('engineer' as const) : ('other' as const),
        };
      })
      .filter((u) => u.userType === 'engineer');

    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function getUserById(id: string) {
  const session = await requireAuth();
  if (session.id !== id) {
    await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  }
  try {
    const data = await db.query.users.findFirst({
      where: eq(users.id, id),
      with: {
        organization: true,
      },
    });
    if (!data) return { success: false, error: "User not found" };
    if (
      session.id !== id &&
      !session.roles.includes('SYS_ADMIN') &&
      session.organizationId &&
      data.organizationId !== session.organizationId
    ) {
      return { success: false, error: "Unauthorized: organization scope mismatch" };
    }

    if (session.id !== id && !isOrgLevelAdmin(session.roles || [])) {
      const allowedHospitalIds = await getScopedHospitalIds(session);
      if (allowedHospitalIds !== null) {
        const targetScopes = await db.query.userAccessScopes.findMany({
          where: eq(userAccessScopes.userId, id),
        });
        const inAllowedHospital =
          allowedHospitalIds.length > 0 &&
          targetScopes.some((s) => s.hospitalId && allowedHospitalIds.includes(s.hospitalId));
        if (!inAllowedHospital) {
          return { success: false, error: "Unauthorized: hospital scope mismatch" };
        }
      }
    }

    const roleAssignments = await db.query.userRoleAssignments.findMany({
      where: eq(userRoleAssignments.userId, id),
      with: {
        role: true,
      },
    });

    const accessScopes = await db.query.userAccessScopes.findMany({
      where: eq(userAccessScopes.userId, id),
      with: {
        hospital: true,
        department: true,
        location: true,
      },
    });

    const engineerProfile = await db.query.engineerProfiles.findFirst({
      where: eq(engineerProfiles.userId, id),
    });

    return {
      success: true,
      data: {
        ...data,
        roleAssignments,
        roles: roleAssignments.map((ra) => ({
          ...ra.role,
          assignmentId: ra.id,
          effectiveFrom: ra.effectiveFrom,
          effectiveTo: ra.effectiveTo,
        })),
        accessScopes,
        engineerProfile: engineerProfile || null,
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function inviteUser(input: unknown) {
  const session = await requireAuth();
  const validated = inviteUserSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.message };

  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  const isOrgAdminOrSys = isOrgLevelAdmin(session.roles || []);

  if (!isOrgAdminOrSys) {
    if (!validated.data.hospitalId) {
      return { success: false, error: 'Hospital administrators must assign new users to a specific hospital.' };
    }
    await requireScope({
      organizationId: validated.data.organizationId,
      hospitalId: validated.data.hospitalId,
      departmentId: validated.data.departmentId || undefined,
    });
  } else {
    await requireScope({ organizationId: validated.data.organizationId });
  }

  try {
    return await db.transaction(async (tx) => {
      // Check requested roles exist and enforce privilege-escalation guard for HOSP_ADMIN
      const requestedRoles = validated.data.roleIds.length > 0
        ? await tx.query.roles.findMany({
            where: inArray(roles.id, validated.data.roleIds),
          })
        : [];
      if (!isOrgAdminOrSys) {
        const hasRestrictedRole = requestedRoles.some((r) => RESTRICTED_ROLE_CODES.has(r.code));
        if (hasRestrictedRole) {
          return {
            success: false,
            error: 'Hospital administrators cannot assign System Administrator or Organization Administrator roles.',
          };
        }
      }

      if (validated.data.hospitalId) {
        const hospital = await tx.query.hospitals.findFirst({
          where: eq(hospitals.id, validated.data.hospitalId),
        });
        if (!hospital || hospital.organizationId !== validated.data.organizationId) {
          return { success: false, error: 'Selected hospital does not belong to the specified organization.' };
        }
      }

      if (validated.data.departmentId) {
        const dept = await tx.query.departments.findFirst({
          where: eq(departments.id, validated.data.departmentId),
        });
        if (!dept || (validated.data.hospitalId && dept.hospitalId !== validated.data.hospitalId)) {
          return { success: false, error: 'Selected department does not belong to the specified hospital.' };
        }
      }

      // Check if email already exists
      const normalizedEmail = validated.data.email.toLowerCase().trim();
      const existingEmail = await tx.query.users.findFirst({
        where: eq(users.email, normalizedEmail),
      });
      if (existingEmail) {
        return { success: false, error: `A user with email "${validated.data.email}" already exists.` };
      }

      // Check if username already exists if provided
      const finalUsername = (validated.data.username || validated.data.employeeIdentifier)?.trim() || null;
      if (finalUsername) {
        const existingUsername = await tx.query.users.findFirst({
          where: eq(users.employeeIdentifier, finalUsername),
        });
        if (existingUsername) {
          return { success: false, error: `Username "${finalUsername}" is already in use.` };
        }
      }

      const passwordHash = validated.data.password
        ? await hashPassword(validated.data.password)
        : null;
      const accountStatus = passwordHash ? 'active' : 'invited';

      const [newUser] = await tx.insert(users).values({
        email: normalizedEmail,
        fullName: validated.data.fullName.trim(),
        organizationId: validated.data.organizationId,
        jobTitle: validated.data.jobTitle?.trim() || null,
        employeeIdentifier: finalUsername,
        phone: validated.data.phone?.trim() || null,
        passwordHash,
        accountStatus,
      }).returning();

      for (const roleId of validated.data.roleIds) {
        await tx.insert(userRoleAssignments).values({
          userId: newUser.id,
          roleId,
          assignedByUserId: session.id,
        });
      }

      // 1. Assign Hospital and Department Access Scopes if provided
      if (validated.data.hospitalId || validated.data.departmentId) {
        await tx.insert(userAccessScopes).values({
          userId: newUser.id,
          organizationId: validated.data.organizationId,
          scopeType: validated.data.departmentId ? 'department' : 'hospital',
          hospitalId: validated.data.hospitalId || null,
          departmentId: validated.data.departmentId || null,
          createdByUserId: session.id,
        });
      }

      // 2. Automatically create Engineer Profile if an engineering role is assigned
      const assignedRoles = await tx.query.roles.findMany({
        where: inArray(roles.id, validated.data.roleIds),
      });
      const roleCodes = assignedRoles.map((r) => r.code);
      const isEngineer = roleCodes.some((code) =>
        ['BIOMED_ENG', 'BIOMED_TECH', 'BIOMED_MGR'].includes(code)
      );

      if (isEngineer) {
        await tx.insert(engineerProfiles).values({
          userId: newUser.id,
          organizationId: validated.data.organizationId,
          hospitalId: validated.data.hospitalId || null,
          jobTitle: validated.data.jobTitle || 'Biomedical Engineer',
          specialization: validated.data.specialization || 'General Biomedical Engineering',
          extension: validated.data.employeeIdentifier || null,
          mobileNumber: validated.data.phone || null,
          dutyStatus: validated.data.dutyStatus || 'on_duty',
          coveredDepartmentIds: validated.data.departmentId ? [validated.data.departmentId] : [],
        });
      }

      // 3. Link Department Manager if DEPT_MGR role and departmentId provided
      if (roleCodes.includes('DEPT_MGR') && validated.data.departmentId) {
        await tx
          .update(departments)
          .set({ managerUserId: newUser.id, updatedAt: new Date() })
          .where(eq(departments.id, validated.data.departmentId));
      }

      await createAuditLog(tx, {
        action: 'INVITE',
        entityType: 'user',
        entityId: newUser.id,
        actorId: session.id,
        details: validated.data,
      });

      revalidatePath('/admin/users');
      revalidatePath('/team');
      revalidatePath('/departments');
      if (validated.data.departmentId) {
        revalidatePath(`/departments/${validated.data.departmentId}`);
      }
      return { success: true, data: newUser };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export const addUser = inviteUser;

export async function updateUserProfile(id: string, input: unknown) {
  const session = await requireAuth();
  const validated = updateUserProfileSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.message };

  if (session.id !== id) {
    await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
    await assertHospitalAdminCanManageUser(session, id);
  }

  try {
    return await db.transaction(async (tx) => {
      const [updated] = await tx.update(users).set(validated.data).where(eq(users.id, id)).returning();
      await createAuditLog(tx, {
        action: 'UPDATE',
        entityType: 'user',
        entityId: id,
        actorId: session.id,
        details: validated.data,
      });
      return { success: true, data: updated };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function assignUserRole(input: unknown) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  const validated = assignRoleSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.message };

  try {
    const result = await db.transaction(async (tx) => {
      const roleRecord = await tx.query.roles.findFirst({
        where: eq(roles.id, validated.data.roleId),
      });
      if (!roleRecord) {
        throw new Error('Role not found');
      }

      if (!isOrgLevelAdmin(session.roles || [])) {
        if (RESTRICTED_ROLE_CODES.has(roleRecord.code)) {
          throw new AuthorizationError('Hospital administrators cannot assign System Administrator or Organization Administrator roles.');
        }
        await assertHospitalAdminCanManageUser(session, validated.data.userId, tx);
      }

      // Check if assignment already exists
      const existing = await tx.query.userRoleAssignments.findFirst({
        where: and(
          eq(userRoleAssignments.userId, validated.data.userId),
          eq(userRoleAssignments.roleId, validated.data.roleId),
        ),
      });

      let assigned;
      if (existing) {
        if (existing.status !== 'active') {
          const [updated] = await tx
            .update(userRoleAssignments)
            .set({
              status: 'active',
              effectiveFrom: validated.data.effectiveFrom || new Date(),
              effectiveTo: validated.data.effectiveTo,
            })
            .where(eq(userRoleAssignments.id, existing.id))
            .returning();
          assigned = updated;
        } else {
          assigned = existing;
        }
      } else {
        const [inserted] = await tx.insert(userRoleAssignments).values({
          userId: validated.data.userId,
          roleId: validated.data.roleId,
          assignedByUserId: session.id,
          effectiveFrom: validated.data.effectiveFrom,
          effectiveTo: validated.data.effectiveTo,
          status: 'active',
        }).returning();
        assigned = inserted;
      }

      // If this role is an engineering role, ensure an engineer profile exists
      if (['BIOMED_ENG', 'BIOMED_TECH', 'BIOMED_MGR'].includes(roleRecord.code)) {
        const existingProfile = await tx.query.engineerProfiles.findFirst({
          where: eq(engineerProfiles.userId, validated.data.userId),
        });

        if (!existingProfile) {
          const userRecord = await tx.query.users.findFirst({
            where: eq(users.id, validated.data.userId),
          });

          await tx.insert(engineerProfiles).values({
            userId: validated.data.userId,
            organizationId: userRecord?.organizationId || null,
            jobTitle: userRecord?.jobTitle || roleRecord.name || 'Biomedical Engineer',
            specialization: 'General Biomedical Engineering',
            extension: userRecord?.employeeIdentifier || null,
            mobileNumber: userRecord?.phone || null,
            dutyStatus: 'on_duty',
            coveredDepartmentIds: [],
          });
        }
      }
      
      // If assigning DEPT_MGR, link user as manager for any scoped department that currently has no manager
      let linkedDeptIds: string[] = [];
      if (roleRecord.code === 'DEPT_MGR') {
        const userScopes = await tx.query.userAccessScopes.findMany({
          where: eq(userAccessScopes.userId, validated.data.userId),
        });
        const scopedDeptIds = Array.from(
          new Set(
            userScopes
              .map((s) => s.departmentId)
              .filter((id): id is string => Boolean(id))
          )
        );
        if (scopedDeptIds.length > 0) {
          const updatedDepts = await tx
            .update(departments)
            .set({ managerUserId: validated.data.userId, updatedAt: new Date() })
            .where(and(inArray(departments.id, scopedDeptIds), isNull(departments.managerUserId)))
            .returning({ id: departments.id });
          linkedDeptIds = updatedDepts.map((d) => d.id);
        }
      }
      
      await createAuditLog(tx, {
        action: 'ASSIGN_ROLE',
        entityType: 'user',
        entityId: validated.data.userId,
        actorId: session.id,
        details: validated.data,
      });

      return { success: true, data: assigned, linkedDeptIds };
    });

    revalidatePath('/admin/users');
    revalidatePath(`/admin/users/${validated.data.userId}`);
    revalidatePath('/team');
    revalidatePath('/engineering-team');
    if (result.linkedDeptIds && result.linkedDeptIds.length > 0) {
      revalidatePath('/departments');
      for (const deptId of result.linkedDeptIds) {
        revalidatePath(`/departments/${deptId}`);
      }
    }

    return result;
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function revokeUserRole(assignmentId: string) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');

  try {
    const result = await db.transaction(async (tx) => {
      const assignment = await tx.query.userRoleAssignments.findFirst({ where: eq(userRoleAssignments.id, assignmentId) });
      if (!assignment) throw new Error("Assignment not found");

      if (!isOrgLevelAdmin(session.roles || [])) {
        const roleRecord = await tx.query.roles.findFirst({
          where: eq(roles.id, assignment.roleId),
        });
        if (roleRecord && RESTRICTED_ROLE_CODES.has(roleRecord.code)) {
          throw new AuthorizationError('Hospital administrators cannot revoke System Administrator or Organization Administrator roles.');
        }
        await assertHospitalAdminCanManageUser(session, assignment.userId, tx);
      }

      await tx.delete(userRoleAssignments).where(eq(userRoleAssignments.id, assignmentId));
      
      await createAuditLog(tx, {
        action: 'REVOKE_ROLE',
        entityType: 'user',
        entityId: assignment.userId,
        actorId: session.id,
        details: { assignmentId },
      });

      return { success: true, userId: assignment.userId };
    });

    if (result.userId) {
      revalidatePath('/admin/users');
      revalidatePath(`/admin/users/${result.userId}`);
      revalidatePath('/team');
      revalidatePath('/engineering-team');
    }

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function assignUserScope(input: unknown) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  const validated = assignScopeSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.message };

  try {
    if (!isOrgLevelAdmin(session.roles || [])) {
      if (validated.data.scopeType === 'organization' || !validated.data.hospitalId) {
        return {
          success: false,
          error: 'Hospital administrators can only assign scopes within their assigned hospital.',
        };
      }
      await requireScope({
        organizationId: validated.data.organizationId,
        hospitalId: validated.data.hospitalId,
        departmentId: validated.data.departmentId,
      });
    }

    return await db.transaction(async (tx) => {
      if (!isOrgLevelAdmin(session.roles || [])) {
        await assertHospitalAdminCanManageUser(session, validated.data.userId, tx);
      }

      const [assigned] = await tx.insert(userAccessScopes).values({
        userId: validated.data.userId,
        organizationId: validated.data.organizationId,
        scopeType: validated.data.scopeType,
        hospitalId: validated.data.hospitalId,
        departmentId: validated.data.departmentId,
        locationId: validated.data.locationId,
        createdByUserId: session.id,
      }).returning();

      // If user already holds DEPT_MGR and this department has no manager yet, link them
      if (validated.data.departmentId) {
        const deptMgrAssignments = await tx
          .select({ roleCode: roles.code })
          .from(userRoleAssignments)
          .innerJoin(roles, eq(userRoleAssignments.roleId, roles.id))
          .where(and(
            eq(userRoleAssignments.userId, validated.data.userId),
            eq(userRoleAssignments.status, 'active'),
            eq(roles.code, 'DEPT_MGR')
          ))
          .limit(1);

        if (deptMgrAssignments.length > 0) {
          await tx
            .update(departments)
            .set({ managerUserId: validated.data.userId, updatedAt: new Date() })
            .where(and(eq(departments.id, validated.data.departmentId), isNull(departments.managerUserId)));
        }
      }
      
      await createAuditLog(tx, {
        action: 'ASSIGN_SCOPE',
        entityType: 'user',
        entityId: validated.data.userId,
        actorId: session.id,
        details: validated.data,
      });

      return { success: true, data: assigned };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function revokeUserScope(scopeId: string) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');

  try {
    return await db.transaction(async (tx) => {
      const scope = await tx.query.userAccessScopes.findFirst({ where: eq(userAccessScopes.id, scopeId) });
      if (!scope) throw new Error("Scope not found");

      if (!isOrgLevelAdmin(session.roles || [])) {
        if (scope.scopeType === 'organization' || !scope.hospitalId) {
          throw new AuthorizationError('Hospital administrators cannot revoke organization-level scopes.');
        }
        await requireScope({
          organizationId: scope.organizationId,
          hospitalId: scope.hospitalId,
          departmentId: scope.departmentId || undefined,
        });
        await assertHospitalAdminCanManageUser(session, scope.userId, tx);
      }

      await tx.delete(userAccessScopes).where(eq(userAccessScopes.id, scopeId));
      
      await createAuditLog(tx, {
        action: 'REVOKE_SCOPE',
        entityType: 'user',
        entityId: scope.userId,
        actorId: session.id,
        details: { scopeId },
      });

      return { success: true };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function deactivateUser(id: string, reason?: string) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  try {
    if (!isOrgLevelAdmin(session.roles || []) && session.id === id) {
      return { success: false, error: 'You cannot deactivate your own account.' };
    }
    return await db.transaction(async (tx) => {
      await assertHospitalAdminCanManageUser(session, id, tx);
      const [updated] = await tx.update(users).set({ accountStatus: 'deactivated' }).where(eq(users.id, id)).returning();
      await createAuditLog(tx, {
        action: 'DEACTIVATE',
        entityType: 'user',
        entityId: id,
        actorId: session.id,
        changeReason: reason || 'Administrative deactivation',
        details: { reason },
      });
      return { success: true, data: updated };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function reactivateUser(id: string, reason?: string) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  try {
    return await db.transaction(async (tx) => {
      await assertHospitalAdminCanManageUser(session, id, tx);
      const [updated] = await tx.update(users).set({ accountStatus: 'active' }).where(eq(users.id, id)).returning();
      await createAuditLog(tx, {
        action: 'REACTIVATE',
        entityType: 'user',
        entityId: id,
        actorId: session.id,
        changeReason: reason || 'Administrative reactivation',
        details: { reason },
      });
      return { success: true, data: updated };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function archiveUser(id: string) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  try {
    if (!isOrgLevelAdmin(session.roles || []) && session.id === id) {
      return { success: false, error: 'You cannot archive your own account.' };
    }
    return await db.transaction(async (tx) => {
      await assertHospitalAdminCanManageUser(session, id, tx);
      const [updated] = await tx.update(users).set({ accountStatus: 'archived' }).where(eq(users.id, id)).returning();
      await createAuditLog(tx, { action: 'ARCHIVE', entityType: 'user', entityId: id, actorId: session.id, details: {} });
      return { success: true, data: updated };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ── Department Staff Profile Actions ──────────────────────────────────────────

export interface DepartmentStaffProfile {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  jobTitle: string | null;
  employeeIdentifier: string | null;
  avatarUrl: string | null;
  hospitalName: string | null;
  departmentName: string | null;
  departmentId: string | null;
  hospitalId: string | null;
  roles: string[];
  activeTicketsCount: number;
  engineerProfile?: {
    id: string;
    jobTitle: string;
    specialization: string | null;
    extension: string | null;
    mobileNumber: string | null;
    dutyStatus: string;
    shiftHours: string | null;
    workingDays: string[];
    onCallDays: string[];
    coveredDepartmentIds: string[];
    notes: string | null;
  } | null;
}

export async function getCurrentUserProfile(): Promise<{
  success: boolean;
  data?: DepartmentStaffProfile;
  error?: string;
}> {
  const session = await requireAuth();
  try {
    const user = await db.query.users.findFirst({
      where: eq(users.id, session.id),
    });
    if (!user) return { success: false, error: 'User not found' };

    const scopes = await db.query.userAccessScopes.findMany({
      where: eq(userAccessScopes.userId, session.id),
      with: {
        hospital: true,
        department: true,
      },
    });

    const roleAssignments = await db.query.userRoleAssignments.findMany({
      where: eq(userRoleAssignments.userId, session.id),
      with: { role: true },
    });

    const primaryScope = scopes.find((s) => s.departmentId) || scopes[0] || null;

    const engineerProfile = await db.query.engineerProfiles.findFirst({
      where: eq(engineerProfiles.userId, session.id),
    });

    const [ticketCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(serviceTickets)
      .where(
        and(
          eq(serviceTickets.reportedByUserId, session.id),
          not(inArray(serviceTickets.statusCode, ['resolved', 'closed', 'cancelled']))
        )
      );

    return {
      success: true,
      data: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        jobTitle: user.jobTitle,
        employeeIdentifier: user.employeeIdentifier,
        avatarUrl: user.avatarUrl,
        hospitalName: (primaryScope as any)?.hospital?.name || null,
        departmentName: (primaryScope as any)?.department?.name || null,
        departmentId: primaryScope?.departmentId || null,
        hospitalId: primaryScope?.hospitalId || null,
        roles: roleAssignments.map((ra) => ra.role.code),
        activeTicketsCount: ticketCount?.count || 0,
        engineerProfile: engineerProfile
          ? {
              id: engineerProfile.id,
              jobTitle: engineerProfile.jobTitle,
              specialization: engineerProfile.specialization,
              extension: engineerProfile.extension,
              mobileNumber: engineerProfile.mobileNumber,
              dutyStatus: engineerProfile.dutyStatus,
              shiftHours: engineerProfile.shiftHours,
              workingDays: (engineerProfile.workingDays as string[]) || [],
              onCallDays: (engineerProfile.onCallDays as string[]) || [],
              coveredDepartmentIds: (engineerProfile.coveredDepartmentIds as string[]) || [],
              notes: engineerProfile.notes,
            }
          : null,
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function updateCurrentUserProfile(input: {
  fullName?: string;
  phone?: string;
  jobTitle?: string;
  employeeIdentifier?: string;
}): Promise<{
  success: boolean;
  data?: any;
  error?: string;
}> {
  const session = await requireAuth();
  const validated = updateUserProfileSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.message };

  try {
    const [updated] = await db
      .update(users)
      .set({
        ...validated.data,
        updatedAt: new Date(),
      })
      .where(eq(users.id, session.id))
      .returning();

    revalidatePath('/profile');
    revalidatePath('/dashboard');
    return { success: true, data: updated };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function getDepartmentStaffProfile(userId: string): Promise<{
  success: boolean;
  data?: DepartmentStaffProfile;
  error?: string;
}> {
  await requireAuth();
  try {
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });
    if (!user) return { success: false, error: 'User not found' };

    const scopes = await db.query.userAccessScopes.findMany({
      where: eq(userAccessScopes.userId, userId),
      with: {
        hospital: true,
        department: true,
      },
    });

    const roleAssignments = await db.query.userRoleAssignments.findMany({
      where: eq(userRoleAssignments.userId, userId),
      with: { role: true },
    });

    const primaryScope = scopes.find((s) => s.departmentId) || scopes[0] || null;

    const [ticketCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(serviceTickets)
      .where(
        and(
          eq(serviceTickets.reportedByUserId, userId),
          not(inArray(serviceTickets.statusCode, ['resolved', 'closed', 'cancelled']))
        )
      );

    return {
      success: true,
      data: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        jobTitle: user.jobTitle,
        employeeIdentifier: user.employeeIdentifier,
        avatarUrl: user.avatarUrl,
        hospitalName: (primaryScope as any)?.hospital?.name || null,
        departmentName: (primaryScope as any)?.department?.name || null,
        departmentId: primaryScope?.departmentId || null,
        hospitalId: primaryScope?.hospitalId || null,
        roles: roleAssignments.map((ra) => ra.role.code),
        activeTicketsCount: ticketCount?.count || 0,
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

