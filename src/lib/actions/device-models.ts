'use server';

import { db } from '@/lib/db';
import { deviceModels, manufacturers, devices } from '@/lib/db/schema';
import { requireAuth, requireRole } from '@/lib/auth/rbac';
import { createAuditLog } from '@/lib/audit';
import { createDeviceModelSchema, updateDeviceModelSchema } from '@/lib/validators/devices';
import { and, asc, eq, ne, sql } from 'drizzle-orm';

export async function getDeviceModels(filters?: {
  organizationId?: string;
  manufacturerId?: string;
  includeArchived?: boolean;
}) {
  const session = await requireAuth();
  try {
    const orgId = filters?.organizationId || session.organizationId;
    const conditions = [];
    if (orgId) conditions.push(eq(deviceModels.organizationId, orgId));
    if (filters?.manufacturerId) conditions.push(eq(deviceModels.manufacturerId, filters.manufacturerId));
    if (!filters?.includeArchived) {
      conditions.push(sql`${deviceModels.status} IS DISTINCT FROM 'archived'`);
    }

    const data = await db.query.deviceModels.findMany({
      where: conditions.length > 0 ? and(...conditions) : undefined,
      with: {
        manufacturer: true,
        deviceCategory: true,
      },
      orderBy: [asc(deviceModels.modelName)],
    });

    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function createDeviceModel(input: unknown) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG');

  const raw = typeof input === 'object' && input !== null ? (input as Record<string, any>) : {};
  let orgId = raw.organizationId || session.organizationId;
  if (!orgId) {
    const firstOrg = await db.query.organizations.findFirst();
    orgId = firstOrg?.id;
  }

  const payload = {
    ...raw,
    organizationId: orgId,
    deviceCategoryId: raw.deviceCategoryId || null,
    modelNumber: raw.modelNumber || null,
    defaultCriticalityLevel: raw.defaultCriticalityLevel || null,
    defaultRiskClassification: raw.defaultRiskClassification || null,
    defaultPmIntervalDays: raw.defaultPmIntervalDays ? Number(raw.defaultPmIntervalDays) : null,
    specifications: raw.specifications || null,
  };

  const validated = createDeviceModelSchema.safeParse(payload);
  if (!validated.success) {
    return { success: false, error: validated.error.issues[0]?.message || validated.error.message };
  }

  try {
    const mfr = await db.query.manufacturers.findFirst({
      where: eq(manufacturers.id, validated.data.manufacturerId),
      columns: { id: true, organizationId: true },
    });
    if (!mfr || mfr.organizationId !== validated.data.organizationId) {
      return { success: false, error: 'Selected manufacturer does not belong to this organization.' };
    }

    const duplicate = await db.query.deviceModels.findFirst({
      where: and(
        eq(deviceModels.manufacturerId, validated.data.manufacturerId),
        sql`lower(trim(${deviceModels.modelName})) = ${validated.data.modelName.toLowerCase()}`,
        sql`${deviceModels.status} IS DISTINCT FROM 'archived'`,
      ),
      columns: { id: true, modelName: true },
    });
    if (duplicate) {
      return { success: false, error: `Model "${validated.data.modelName}" already exists for this manufacturer.` };
    }

    return await db.transaction(async (tx) => {
      const [created] = await tx.insert(deviceModels).values({
        organizationId: validated.data.organizationId,
        manufacturerId: validated.data.manufacturerId,
        deviceCategoryId: validated.data.deviceCategoryId || null,
        modelName: validated.data.modelName,
        modelNumber: validated.data.modelNumber || null,
        defaultCriticalityLevel: validated.data.defaultCriticalityLevel || null,
        defaultRiskClassification: validated.data.defaultRiskClassification || null,
        defaultPmIntervalDays: validated.data.defaultPmIntervalDays || null,
        specifications: validated.data.specifications || null,
        status: 'active',
      }).returning();

      const full = await tx.query.deviceModels.findFirst({
        where: eq(deviceModels.id, created.id),
        with: { manufacturer: true, deviceCategory: true },
      });

      await createAuditLog(tx, {
        action: 'CREATE',
        entityType: 'device_model',
        entityId: created.id,
        actorId: session.id,
        organizationId: validated.data.organizationId,
        details: validated.data,
      });

      return { success: true, data: full || created };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function updateDeviceModel(id: string, input: unknown) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG');

  const validated = updateDeviceModelSchema.safeParse(input);
  if (!validated.success) {
    return { success: false, error: validated.error.issues[0]?.message || validated.error.message };
  }

  try {
    const existing = await db.query.deviceModels.findFirst({ where: eq(deviceModels.id, id) });
    if (!existing) return { success: false, error: 'Model not found' };
    if (session.organizationId && existing.organizationId !== session.organizationId && !session.roles.includes('SYS_ADMIN')) {
      return { success: false, error: 'Unauthorized: model is outside your organization' };
    }

    return await db.transaction(async (tx) => {
      const [updated] = await tx.update(deviceModels)
        .set({
          ...validated.data,
          deviceCategoryId: validated.data.deviceCategoryId === '' ? null : validated.data.deviceCategoryId,
        })
        .where(eq(deviceModels.id, id))
        .returning();

      await createAuditLog(tx, {
        action: 'UPDATE',
        entityType: 'device_model',
        entityId: id,
        actorId: session.id,
        organizationId: existing.organizationId,
        details: validated.data,
      });

      return { success: true, data: updated };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function archiveDeviceModel(id: string) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR');

  try {
    const existing = await db.query.deviceModels.findFirst({ where: eq(deviceModels.id, id) });
    if (!existing) return { success: false, error: 'Model not found' };

    const activeUnits = await db.query.devices.findMany({
      where: and(
        eq(devices.deviceModelId, id),
        ne(devices.lifecycleStatus, 'archived'),
        ne(devices.lifecycleStatus, 'decommissioned'),
      ),
      columns: { id: true },
    });
    if (activeUnits.length > 0) {
      return {
        success: false,
        error: `Cannot archive model while ${activeUnits.length} active unit(s) still reference it.`,
      };
    }

    return await db.transaction(async (tx) => {
      const [archived] = await tx.update(deviceModels)
        .set({ status: 'archived' })
        .where(eq(deviceModels.id, id))
        .returning();

      await createAuditLog(tx, {
        action: 'ARCHIVE',
        entityType: 'device_model',
        entityId: id,
        actorId: session.id,
        organizationId: existing.organizationId,
        details: { status: 'archived', modelName: existing.modelName },
      });

      return { success: true, data: archived };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}
