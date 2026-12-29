'use server';

import { db } from '@/lib/db';
import { locations, departments, devices } from '@/lib/db/schema';
import { getScopedHospitalIds, requireAuth, requireRole, requireScope } from '@/lib/auth/rbac';
import { createAuditLog } from '@/lib/audit';
import { createLocationSchema, createLocationsBatchSchema, updateLocationSchema } from '@/lib/validators/locations';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

// User-approved rule: ONLY Admins + Biomedical Manager may create/edit/archive Rooms & Beds.
const LOCATION_MANAGER_ROLES = ['SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN', 'BIOMED_MGR'] as const;

async function getEffectiveHospitalFilter(session: Parameters<typeof getScopedHospitalIds>[0]): Promise<string[] | null> {
  const scopedIds = await getScopedHospitalIds(session);
  if (scopedIds === null) return null;
  if (session.roles.includes('HOSP_ADMIN') || scopedIds.length > 0) {
    return scopedIds;
  }
  return null;
}

export async function getLocations(filters?: { hospitalId?: string; departmentId?: string; includeArchived?: boolean }) {
  const session = await requireAuth();
  try {
    const allowedHospitalIds = await getEffectiveHospitalFilter(session);
    if (allowedHospitalIds !== null && allowedHospitalIds.length === 0) {
      return { success: true, data: [] };
    }

    const conditions = [];
    if (filters?.departmentId) {
      conditions.push(eq(locations.departmentId, filters.departmentId));
    }
    if (filters?.hospitalId) {
      if (allowedHospitalIds !== null && !allowedHospitalIds.includes(filters.hospitalId)) {
        return { success: true, data: [] };
      }
      conditions.push(eq(locations.hospitalId, filters.hospitalId));
    } else if (allowedHospitalIds !== null) {
      conditions.push(inArray(locations.hospitalId, allowedHospitalIds));
    }
    if (!filters?.includeArchived) {
      conditions.push(sql`${locations.status} IS DISTINCT FROM 'archived'`);
    }

    const data = await db.query.locations.findMany({
      where: conditions.length > 0 ? and(...conditions) : undefined,
      orderBy: [asc(locations.name)],
    });
    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function getLocationTree(hospitalId: string) {
  const session = await requireAuth();
  try {
    const allowedHospitalIds = await getEffectiveHospitalFilter(session);
    if (allowedHospitalIds !== null && !allowedHospitalIds.includes(hospitalId)) {
      return { success: false, error: 'Unauthorized: hospital is outside your scope' };
    }
    const data = await db.query.locations.findMany({
      where: and(
        eq(locations.hospitalId, hospitalId),
        sql`${locations.status} IS DISTINCT FROM 'archived'`,
      ),
      orderBy: [asc(locations.name)],
    });
    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function createLocation(input: unknown) {
  const session = await requireAuth();
  await requireRole(...LOCATION_MANAGER_ROLES);
  const validated = createLocationSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.issues[0]?.message || validated.error.message };

  await requireScope({
    organizationId: validated.data.organizationId,
    hospitalId: validated.data.hospitalId,
    departmentId: validated.data.departmentId,
  });

  try {
    const dept = await db.query.departments.findFirst({
      where: eq(departments.id, validated.data.departmentId),
      columns: { id: true, hospitalId: true, organizationId: true },
    });
    if (!dept || dept.hospitalId !== validated.data.hospitalId || dept.organizationId !== validated.data.organizationId) {
      return { success: false, error: 'Selected department does not belong to the specified hospital.' };
    }

    const existing = await db.query.locations.findFirst({
      where: and(
        eq(locations.departmentId, validated.data.departmentId),
        sql`lower(trim(${locations.name})) = ${validated.data.name.toLowerCase()}`,
        sql`${locations.status} IS DISTINCT FROM 'archived'`,
      ),
      columns: { id: true, name: true },
    });
    if (existing) {
      return { success: false, error: `"${validated.data.name}" already exists in this department.` };
    }

    const res = await db.transaction(async (tx) => {
      const [newLoc] = await tx.insert(locations).values({
        ...validated.data,
        parentLocationId: validated.data.parentLocationId || null,
        code: validated.data.code || null,
        createdByUserId: session.id,
        updatedByUserId: session.id,
      }).returning();
      await createAuditLog(tx, {
        action: 'CREATE',
        entityType: 'location',
        entityId: newLoc.id,
        actorId: session.id,
        organizationId: validated.data.organizationId,
        hospitalId: validated.data.hospitalId,
        details: validated.data,
      });
      return newLoc;
    });

    revalidatePath(`/departments/${validated.data.departmentId}`);
    return { success: true, data: res };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function createLocationsBatch(input: unknown) {
  const session = await requireAuth();
  await requireRole(...LOCATION_MANAGER_ROLES);
  const validated = createLocationsBatchSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.issues[0]?.message || validated.error.message };

  const { organizationId, hospitalId, departmentId, parentLocationId, locationType, prefix, codePrefix, startNumber, count, padding } = validated.data;

  await requireScope({ organizationId, hospitalId, departmentId });

  try {
    const dept = await db.query.departments.findFirst({
      where: eq(departments.id, departmentId),
      columns: { id: true, hospitalId: true, organizationId: true },
    });
    if (!dept || dept.hospitalId !== hospitalId || dept.organizationId !== organizationId) {
      return { success: false, error: 'Selected department does not belong to the specified hospital.' };
    }

    const existing = await db.query.locations.findMany({
      where: and(
        eq(locations.departmentId, departmentId),
        sql`${locations.status} IS DISTINCT FROM 'archived'`,
      ),
      columns: { name: true },
    });
    const existingNames = new Set(existing.map((l) => l.name.trim().toLowerCase()));

    const created: any[] = [];
    const skipped: string[] = [];

    await db.transaction(async (tx) => {
      for (let i = 0; i < count; i++) {
        const num = String(startNumber + i).padStart(padding, '0');
        const name = `${prefix.trim()} ${num}`;
        if (existingNames.has(name.toLowerCase())) {
          skipped.push(name);
          continue;
        }
        const code = codePrefix ? `${codePrefix.trim()}-${num}` : null;
        const [row] = await tx.insert(locations).values({
          organizationId,
          hospitalId,
          departmentId,
          parentLocationId: parentLocationId || null,
          locationType,
          name,
          code,
          status: 'active',
          createdByUserId: session.id,
          updatedByUserId: session.id,
        }).returning();
        existingNames.add(name.toLowerCase());
        created.push(row);
      }

      if (created.length > 0) {
        await createAuditLog(tx, {
          action: 'CREATE',
          entityType: 'location',
          entityId: departmentId,
          actorId: session.id,
          organizationId,
          hospitalId,
          details: { batchCount: created.length, skipped, locationType, prefix },
        });
      }
    });

    revalidatePath(`/departments/${departmentId}`);
    return { success: true, data: { created, skipped } };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function updateLocation(id: string, input: unknown) {
  const session = await requireAuth();
  await requireRole(...LOCATION_MANAGER_ROLES);
  const validated = updateLocationSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.issues[0]?.message || validated.error.message };

  try {
    const loc = await db.query.locations.findFirst({ where: eq(locations.id, id) });
    if (!loc) return { success: false, error: 'Location not found' };
    await requireScope({
      organizationId: loc.organizationId,
      hospitalId: loc.hospitalId,
      departmentId: loc.departmentId,
      locationId: id,
    });

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(locations).set({
        ...validated.data,
        updatedByUserId: session.id,
        updatedAt: new Date(),
      }).where(eq(locations.id, id)).returning();
      await createAuditLog(tx, {
        action: 'UPDATE',
        entityType: 'location',
        entityId: id,
        actorId: session.id,
        organizationId: loc.organizationId,
        hospitalId: loc.hospitalId,
        details: validated.data,
      });
      return row;
    });

    revalidatePath(`/departments/${loc.departmentId}`);
    return { success: true, data: updated };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function archiveLocation(id: string) {
  const session = await requireAuth();
  await requireRole(...LOCATION_MANAGER_ROLES);

  try {
    const loc = await db.query.locations.findFirst({ where: eq(locations.id, id) });
    if (!loc) return { success: false, error: 'Location not found' };
    await requireScope({
      organizationId: loc.organizationId,
      hospitalId: loc.hospitalId,
      departmentId: loc.departmentId,
      locationId: id,
    });

    // Block archiving a room/bed while active devices remain assigned to it
    const activeAssigned = await db.query.devices.findMany({
      where: and(
        eq(devices.locationId, id),
        ne(devices.lifecycleStatus, 'archived'),
        ne(devices.lifecycleStatus, 'decommissioned'),
      ),
      columns: { id: true, assetNumber: true },
    });
    if (activeAssigned.length > 0) {
      return {
        success: false,
        error: `Cannot archive "${loc.name}" while ${activeAssigned.length} active device(s) are still assigned to it. Move them first.`,
      };
    }

    const archived = await db.transaction(async (tx) => {
      const [row] = await tx.update(locations).set({
        status: 'archived',
        updatedByUserId: session.id,
        updatedAt: new Date(),
      }).where(eq(locations.id, id)).returning();
      await createAuditLog(tx, {
        action: 'ARCHIVE',
        entityType: 'location',
        entityId: id,
        actorId: session.id,
        organizationId: loc.organizationId,
        hospitalId: loc.hospitalId,
        details: { status: 'archived', name: loc.name },
      });
      return row;
    });

    revalidatePath(`/departments/${loc.departmentId}`);
    return { success: true, data: archived };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}
