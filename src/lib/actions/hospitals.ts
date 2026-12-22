'use server';

import { db } from '@/lib/db';
import { hospitals, departments } from '@/lib/db/schema';
import { getScopedHospitalIds, requireAuth, requireRole, requireScope } from '@/lib/auth/rbac';
import { createAuditLog } from '@/lib/audit';
import { createHospitalSchema, updateHospitalSchema } from '@/lib/validators/hospitals';
import { DEFAULT_HOSPITAL_DEPARTMENTS } from '@/lib/constants/departments';
import { eq, and, inArray } from 'drizzle-orm';

async function getEffectiveHospitalFilter(session: Parameters<typeof getScopedHospitalIds>[0]): Promise<string[] | null> {
  const scopedIds = await getScopedHospitalIds(session);
  if (scopedIds === null) return null;
  if (session.roles.includes('HOSP_ADMIN') || scopedIds.length > 0) {
    return scopedIds;
  }
  return null;
}

export async function getHospitals(filters?: { organizationId?: string } | string) {
  const session = await requireAuth();
  try {
    const allowedHospitalIds = await getEffectiveHospitalFilter(session);
    if (allowedHospitalIds !== null && allowedHospitalIds.length === 0) {
      return { success: true, data: [] };
    }

    const orgId = typeof filters === 'string' ? filters : filters?.organizationId;
    const conditions = [];
    if (orgId) conditions.push(eq(hospitals.organizationId, orgId));
    if (allowedHospitalIds !== null) conditions.push(inArray(hospitals.id, allowedHospitalIds));

    const data = await db.query.hospitals.findMany({
      where: conditions.length > 0 ? and(...conditions) : undefined,
    });
    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function getHospitalById(id: string) {
  const session = await requireAuth();
  try {
    const allowedHospitalIds = await getEffectiveHospitalFilter(session);
    if (allowedHospitalIds !== null && !allowedHospitalIds.includes(id)) {
      return { success: false, error: 'Unauthorized: hospital is outside your scope' };
    }
    const data = await db.query.hospitals.findFirst({
      where: eq(hospitals.id, id),
    });
    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function createHospital(input: unknown) {
  const session = await requireAuth();
  const validated = createHospitalSchema.safeParse(input);
  if (!validated.success) {
    const msg = validated.error.issues?.[0]?.message || 'Validation failed';
    return { success: false, error: msg };
  }

  await requireRole('SYS_ADMIN', 'ORG_ADMIN');
  await requireScope({ organizationId: validated.data.organizationId });

  try {
    const payload = {
      ...validated.data,
      address: validated.data.address || null,
      city: validated.data.city || null,
      country: validated.data.country || null,
      phone: validated.data.phone || null,
      email: validated.data.email || null,
      timezone: validated.data.timezone || null,
    };

    return await db.transaction(async (tx) => {
      const [newHospital] = await tx.insert(hospitals).values(payload).returning();

      // Automatically seed default clinical departments for the new hospital
      for (const d of DEFAULT_HOSPITAL_DEPARTMENTS) {
        await tx.insert(departments).values({
          organizationId: newHospital.organizationId,
          hospitalId: newHospital.id,
          name: d.name,
          code: d.code,
          departmentType: d.departmentType,
          status: 'active',
          managerUserId: session.id,
          createdByUserId: session.id,
        }).onConflictDoNothing();
      }

      await createAuditLog(tx, {
        action: 'CREATE',
        entityType: 'hospital',
        entityId: newHospital.id,
        actorId: session.id,
        details: payload,
      });
      return { success: true, data: newHospital };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function updateHospital(id: string, input: unknown) {
  const session = await requireAuth();
  const validated = updateHospitalSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.message };

  await requireRole('SYS_ADMIN', 'ORG_ADMIN');

  try {
    const hospital = await db.query.hospitals.findFirst({ where: eq(hospitals.id, id) });
    if (!hospital) return { success: false, error: 'Hospital not found' };
    await requireScope({ organizationId: hospital.organizationId, hospitalId: id });

    const payload: any = { ...validated.data };
    if ('email' in payload) payload.email = payload.email || null;
    if ('phone' in payload) payload.phone = payload.phone || null;
    if ('address' in payload) payload.address = payload.address || null;
    if ('city' in payload) payload.city = payload.city || null;
    if ('country' in payload) payload.country = payload.country || null;
    if ('timezone' in payload) payload.timezone = payload.timezone || null;

    return await db.transaction(async (tx) => {
      const [updated] = await tx.update(hospitals).set(payload).where(eq(hospitals.id, id)).returning();
      await createAuditLog(tx, {
        action: 'UPDATE',
        entityType: 'hospital',
        entityId: id,
        actorId: session.id,
        details: payload,
      });
      return { success: true, data: updated };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function archiveHospital(id: string) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN');
  
  try {
    const hospital = await db.query.hospitals.findFirst({ where: eq(hospitals.id, id) });
    if (!hospital) return { success: false, error: 'Hospital not found' };
    await requireScope({ organizationId: hospital.organizationId, hospitalId: id });

    return await db.transaction(async (tx) => {
      const [archived] = await tx.update(hospitals).set({ status: 'archived' }).where(eq(hospitals.id, id)).returning();
      await createAuditLog(tx, {
        action: 'ARCHIVE',
        entityType: 'hospital',
        entityId: id,
        actorId: session.id,
        details: { status: 'archived' },
      });
      return { success: true, data: archived };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

