'use server';

import { db } from '@/lib/db';
import {
  devices, deviceQrLabels, deviceStatusHistory,
  deviceLocationHistory, maintenanceTasks, maintenanceRecords,
  electronicSignatures, signatureEvents, deviceAttachments,
  deviceCategories, serviceTickets,
} from '@/lib/db/schema';
import { requireAuth, requireRole, requireScope } from '@/lib/auth/rbac';
import { getDeviceScopeContext, isDeviceInScope } from '@/lib/auth/device-scope';
import { createAuditLog } from '@/lib/audit';
import {
  createDeviceSchema, createDevicesBatchSchema, updateDeviceSchema, transferDeviceSchema,
  changeDeviceStatusSchema, decommissionDeviceSchema,
} from '@/lib/validators/devices';
import { eq, desc, and, or, ilike, sql, inArray, ne, isNull } from 'drizzle-orm';
import { nanoid } from 'nanoid';

function generateOpaqueReference(): string {
  return `dv_${nanoid(10)}`;
}

function generateInternalCode(): string {
  const year = new Date().getFullYear();
  const seq = nanoid(6).toUpperCase();
  return `DEV-${year}-${seq}`;
}

// ── List / Search ───────────────────────────────────────────────────────────────

const VALID_DEVICE_STATUSES = new Set([
  'operational',
  'operational_with_limitations',
  'under_maintenance',
  'under_repair',
  'waiting_for_parts',
  'awaiting_release',
  'out_of_service',
  'standby',
  'decommissioned',
]);

export async function getDevices(filters?: {
  search?: string;
  organizationId?: string;
  hospitalId?: string;
  departmentId?: string;
  categoryId?: string;
  manufacturerId?: string;
  status?: string;
  criticality?: string;
  includeDecommissioned?: boolean;
  page?: number;
  pageSize?: number;
}) {
  const session = await requireAuth();
  try {
    const scope = await getDeviceScopeContext(session);
    if (scope.hospitalIds !== null && scope.hospitalIds.length === 0) {
      return { success: true, data: [] };
    }
    if (scope.departmentIds !== null && scope.departmentIds.length === 0) {
      return { success: true, data: [] };
    }

    const conditions: any[] = [];
    if (scope.organizationId) conditions.push(eq(devices.organizationId, scope.organizationId));
    else if (filters?.organizationId) conditions.push(eq(devices.organizationId, filters.organizationId));

    if (scope.hospitalIds !== null) {
      conditions.push(inArray(devices.hospitalId, scope.hospitalIds));
    }
    if (scope.departmentIds !== null) {
      conditions.push(inArray(devices.departmentId, scope.departmentIds));
    }
    if (filters?.hospitalId) conditions.push(eq(devices.hospitalId, filters.hospitalId));
    if (filters?.departmentId) conditions.push(eq(devices.departmentId, filters.departmentId));
    if (filters?.categoryId) conditions.push(eq(devices.deviceCategoryId, filters.categoryId));
    if (filters?.manufacturerId) conditions.push(eq(devices.manufacturerId, filters.manufacturerId));
    if (filters?.status && VALID_DEVICE_STATUSES.has(filters.status)) {
      conditions.push(eq(devices.currentStatusCode, filters.status as any));
    } else if (!filters?.includeDecommissioned) {
      conditions.push(ne(devices.lifecycleStatus, 'decommissioned'));
      conditions.push(ne(devices.lifecycleStatus, 'archived'));
    }
    if (filters?.criticality) conditions.push(eq(devices.criticalityLevel, filters.criticality as any));
    if (filters?.search) {
      conditions.push(
        or(
          ilike(devices.name, `%${filters.search}%`),
          ilike(devices.assetNumber, `%${filters.search}%`),
          ilike(devices.serialNumber, `%${filters.search}%`),
          ilike(devices.internalCode, `%${filters.search}%`),
          ilike(devices.modelNameFree, `%${filters.search}%`),
          ilike(devices.exactLocationDescription, `%${filters.search}%`),
        )
      );
    }

    const page = filters?.page || 1;
    const pageSize = filters?.pageSize || 25;
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const data = await db.query.devices.findMany({
      where: whereClause,
      with: {
        deviceCategory: true,
        manufacturer: true,
        deviceModel: true,
        hospital: true,
        department: true,
        location: true,
        assignedEngineer: true,
      },
      orderBy: [desc(devices.createdAt)],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });

    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function getDeviceById(id: string) {
  const session = await requireAuth();
  try {
    const data = await db.query.devices.findFirst({
      where: eq(devices.id, id),
      with: {
        organization: true,
        hospital: true,
        department: true,
        location: true,
        deviceCategory: true,
        manufacturer: true,
        deviceModel: true,
        assignedEngineer: true,
      },
    });
    if (!data) return { success: false, error: 'Device not found' };

    const scope = await getDeviceScopeContext(session);
    if (!isDeviceInScope(data, scope)) {
      return { success: false, error: 'Access denied: device is outside your department scope', code: 'FORBIDDEN' as const };
    }

    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ── Create ──────────────────────────────────────────────────────────────────────

export async function createDevice(input: unknown) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG');
  const validated = createDeviceSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.message };

  await requireScope({
    organizationId: validated.data.organizationId,
    hospitalId: validated.data.hospitalId,
    departmentId: validated.data.departmentId,
  });

  try {
    const normalizedAsset = validated.data.assetNumber.trim();
    const normalizedSerial = validated.data.serialNumber?.trim() || undefined;

    return await db.transaction(async (tx) => {
      // Enforce unique assetNumber per organization (case-insensitive)
      const duplicateAsset = await tx.query.devices.findFirst({
        where: and(
          eq(devices.organizationId, validated.data.organizationId),
          sql`lower(trim(${devices.assetNumber})) = ${normalizedAsset.toLowerCase()}`,
          ne(devices.lifecycleStatus, 'archived'),
        ),
        columns: { id: true, name: true, internalCode: true, assetNumber: true },
      });
      if (duplicateAsset) {
        return {
          success: false,
          field: 'assetNumber',
          error: `Asset number "${normalizedAsset}" is already used by ${duplicateAsset.name} (${duplicateAsset.internalCode}).`,
        };
      }

      if (normalizedSerial) {
        const duplicateSerial = await tx.query.devices.findFirst({
          where: and(
            eq(devices.organizationId, validated.data.organizationId),
            sql`lower(trim(${devices.serialNumber})) = ${normalizedSerial.toLowerCase()}`,
            ne(devices.lifecycleStatus, 'archived'),
          ),
          columns: { id: true, name: true, internalCode: true, serialNumber: true },
        });
        if (duplicateSerial) {
          return {
            success: false,
            field: 'serialNumber',
            error: `Serial number "${normalizedSerial}" is already used by ${duplicateSerial.name} (${duplicateSerial.internalCode}).`,
          };
        }
      }

      const internalCode = generateInternalCode();
      const opaqueReference = generateOpaqueReference();

      // Resolve category if not specified or empty
      let categoryId = validated.data.deviceCategoryId || undefined;
      let resolvedCriticality = validated.data.criticalityLevel;
      let resolvedRisk = validated.data.riskClassification;

      if (!categoryId) {
        const allCats = await tx.query.deviceCategories.findMany({
          where: eq(deviceCategories.organizationId, validated.data.organizationId),
        });
        const lowerName = validated.data.name.toLowerCase();
        const matched = allCats.find((c) =>
          lowerName.includes(c.name.toLowerCase()) ||
          lowerName.includes(c.code.toLowerCase()) ||
          c.name.toLowerCase().includes(lowerName)
        );
        if (matched) {
          categoryId = matched.id;
          resolvedCriticality = resolvedCriticality || matched.criticalityLevel || 'medium';
          resolvedRisk = resolvedRisk || matched.riskClassification || 'class_i';
        } else {
          const generalCat = allCats.find((c) => c.code === 'GENERAL');
          if (generalCat) {
            categoryId = generalCat.id;
            resolvedCriticality = resolvedCriticality || generalCat.criticalityLevel || 'medium';
            resolvedRisk = resolvedRisk || generalCat.riskClassification || 'class_i';
          } else if (allCats.length > 0) {
            categoryId = allCats[0].id;
            resolvedCriticality = resolvedCriticality || allCats[0].criticalityLevel || 'medium';
            resolvedRisk = resolvedRisk || allCats[0].riskClassification || 'class_i';
          } else {
            const [newCat] = await tx.insert(deviceCategories).values({
              organizationId: validated.data.organizationId,
              name: 'General Medical Equipment',
              code: 'GENERAL',
              riskClassification: 'class_i',
              criticalityLevel: 'medium',
              defaultPmIntervalDays: 365,
              createdByUserId: session.id,
            }).returning();
            categoryId = newCat.id;
            resolvedCriticality = resolvedCriticality || 'medium';
            resolvedRisk = resolvedRisk || 'class_i';
          }
        }
      }

      const [newDevice] = await tx.insert(devices).values({
        ...validated.data,
        locationId: validated.data.locationId || null,
        manufacturerId: validated.data.manufacturerId || null,
        deviceModelId: validated.data.deviceModelId || null,
        assetNumber: normalizedAsset,
        serialNumber: normalizedSerial,
        deviceCategoryId: categoryId,
        criticalityLevel: resolvedCriticality,
        riskClassification: resolvedRisk,
        internalCode,
        currentStatusCode: 'operational',
        lifecycleStatus: 'active',
        statusChangedAt: new Date(),
        statusChangedByUserId: session.id,
        createdByUserId: session.id,
        updatedByUserId: session.id,
      }).returning();

      // Create active QR label
      await tx.insert(deviceQrLabels).values({
        organizationId: validated.data.organizationId,
        deviceId: newDevice.id,
        opaqueReference,
        labelStatus: 'active',
        createdByUserId: session.id,
      });

      // Initial status history
      await tx.insert(deviceStatusHistory).values({
        organizationId: validated.data.organizationId,
        deviceId: newDevice.id,
        previousStatusCode: null,
        newStatusCode: 'operational',
        reason: 'Device registered',
        changedByUserId: session.id,
      });

      // Initial location history
      await tx.insert(deviceLocationHistory).values({
        organizationId: validated.data.organizationId,
        deviceId: newDevice.id,
        newHospitalId: validated.data.hospitalId,
        newDepartmentId: validated.data.departmentId,
        newLocationId: validated.data.locationId || null,
        transferReason: 'relocation',
        notes: 'Initial device registration',
        changedByUserId: session.id,
      });

      await createAuditLog(tx, {
        action: 'CREATE', entityType: 'device', entityId: newDevice.id,
        actorId: session.id, details: { ...validated.data, internalCode, opaqueReference },
      });

      return { success: true, data: newDevice };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ── Batch Create (Fleet Registration) ───────────────────────────────────────────

export async function createDevicesBatch(input: unknown) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG');
  const validated = createDevicesBatchSchema.safeParse(input);
  if (!validated.success) {
    return { success: false, error: validated.error.issues[0]?.message || validated.error.message };
  }

  await requireScope({
    organizationId: validated.data.organizationId,
    hospitalId: validated.data.hospitalId,
    departmentId: validated.data.departmentId,
  });

  const { units, ...shared } = validated.data;

  // Validate duplicates within the submitted batch first
  const seenAssets = new Set<string>();
  const seenSerials = new Set<string>();
  for (let i = 0; i < units.length; i++) {
    const a = units[i].assetNumber.trim().toLowerCase();
    if (seenAssets.has(a)) {
      return { success: false, field: 'assetNumber', rowIndex: i, error: `Duplicate asset number "${units[i].assetNumber}" in batch.` };
    }
    seenAssets.add(a);

    const s = units[i].serialNumber?.trim().toLowerCase();
    if (s) {
      if (seenSerials.has(s)) {
        return { success: false, field: 'serialNumber', rowIndex: i, error: `Duplicate serial number "${units[i].serialNumber}" in batch.` };
      }
      seenSerials.add(s);
    }
  }

  try {
    return await db.transaction(async (tx) => {
      // Check against existing DB records
      for (let i = 0; i < units.length; i++) {
        const normalizedAsset = units[i].assetNumber.trim();
        const duplicateAsset = await tx.query.devices.findFirst({
          where: and(
            eq(devices.organizationId, shared.organizationId),
            sql`lower(trim(${devices.assetNumber})) = ${normalizedAsset.toLowerCase()}`,
            ne(devices.lifecycleStatus, 'archived'),
          ),
          columns: { id: true, name: true, internalCode: true },
        });
        if (duplicateAsset) {
          return {
            success: false,
            field: 'assetNumber',
            rowIndex: i,
            error: `Asset number "${normalizedAsset}" is already used by ${duplicateAsset.name} (${duplicateAsset.internalCode}).`,
          };
        }

        const normalizedSerial = units[i].serialNumber?.trim();
        if (normalizedSerial) {
          const duplicateSerial = await tx.query.devices.findFirst({
            where: and(
              eq(devices.organizationId, shared.organizationId),
              sql`lower(trim(${devices.serialNumber})) = ${normalizedSerial.toLowerCase()}`,
              ne(devices.lifecycleStatus, 'archived'),
            ),
            columns: { id: true, name: true, internalCode: true },
          });
          if (duplicateSerial) {
            return {
              success: false,
              field: 'serialNumber',
              rowIndex: i,
              error: `Serial number "${normalizedSerial}" is already used by ${duplicateSerial.name} (${duplicateSerial.internalCode}).`,
            };
          }
        }
      }

      // Resolve category once for the entire batch
      let categoryId = shared.deviceCategoryId || undefined;
      let resolvedCriticality = shared.criticalityLevel;
      let resolvedRisk = shared.riskClassification;

      if (!categoryId) {
        const allCats = await tx.query.deviceCategories.findMany({
          where: eq(deviceCategories.organizationId, shared.organizationId),
        });
        const lowerName = shared.name.toLowerCase();
        const matched = allCats.find((c) =>
          lowerName.includes(c.name.toLowerCase()) ||
          lowerName.includes(c.code.toLowerCase()) ||
          c.name.toLowerCase().includes(lowerName)
        );
        const fallback = matched || allCats.find((c) => c.code === 'GENERAL') || allCats[0];
        if (fallback) {
          categoryId = fallback.id;
          resolvedCriticality = resolvedCriticality || fallback.criticalityLevel || 'medium';
          resolvedRisk = resolvedRisk || fallback.riskClassification || 'class_i';
        } else {
          const [newCat] = await tx.insert(deviceCategories).values({
            organizationId: shared.organizationId,
            name: 'General Medical Equipment',
            code: 'GENERAL',
            riskClassification: 'class_i',
            criticalityLevel: 'medium',
            defaultPmIntervalDays: 365,
            createdByUserId: session.id,
          }).returning();
          categoryId = newCat.id;
          resolvedCriticality = resolvedCriticality || 'medium';
          resolvedRisk = resolvedRisk || 'class_i';
        }
      }

      const createdDevices: any[] = [];
      for (const unit of units) {
        const internalCode = generateInternalCode();
        const opaqueReference = generateOpaqueReference();
        const normalizedAsset = unit.assetNumber.trim();
        const normalizedSerial = unit.serialNumber?.trim() || null;
        const resolvedLocationId = unit.locationId || null;
        const resolvedExactLoc = unit.exactLocationDescription?.trim() || null;

        const [newDevice] = await tx.insert(devices).values({
          organizationId: shared.organizationId,
          hospitalId: shared.hospitalId,
          departmentId: shared.departmentId,
          locationId: resolvedLocationId,
          exactLocationDescription: resolvedExactLoc,
          name: shared.name,
          assetNumber: normalizedAsset,
          serialNumber: normalizedSerial,
          internalCode,
          deviceCategoryId: categoryId,
          manufacturerId: shared.manufacturerId || null,
          deviceModelId: shared.deviceModelId || null,
          modelNameFree: shared.modelNameFree || null,
          criticalityLevel: resolvedCriticality,
          riskClassification: resolvedRisk,
          purchaseDate: shared.purchaseDate || null,
          purchaseCost: shared.purchaseCost || null,
          currency: shared.currency || 'USD',
          installationDate: shared.installationDate || null,
          commissioningDate: shared.commissioningDate || null,
          warrantyStartDate: shared.warrantyStartDate || null,
          warrantyEndDate: shared.warrantyEndDate || null,
          technicalSpecifications: shared.technicalSpecifications,
          assignedEngineerUserId: shared.assignedEngineerUserId || null,
          currentStatusCode: 'operational',
          lifecycleStatus: 'active',
          statusChangedAt: new Date(),
          statusChangedByUserId: session.id,
          createdByUserId: session.id,
          updatedByUserId: session.id,
        }).returning();

        await tx.insert(deviceQrLabels).values({
          organizationId: shared.organizationId,
          deviceId: newDevice.id,
          opaqueReference,
          labelStatus: 'active',
          createdByUserId: session.id,
        });

        await tx.insert(deviceStatusHistory).values({
          organizationId: shared.organizationId,
          deviceId: newDevice.id,
          previousStatusCode: null,
          newStatusCode: 'operational',
          reason: `Batch fleet registration (${units.length} units)`,
          changedByUserId: session.id,
        });

        await tx.insert(deviceLocationHistory).values({
          organizationId: shared.organizationId,
          deviceId: newDevice.id,
          newHospitalId: shared.hospitalId,
          newDepartmentId: shared.departmentId,
          newLocationId: resolvedLocationId,
          transferReason: 'relocation',
          notes: resolvedExactLoc
            ? `Initial batch registration (${resolvedExactLoc})`
            : 'Initial batch registration',
          changedByUserId: session.id,
        });

        createdDevices.push({ ...newDevice, opaqueReference });
      }

      await createAuditLog(tx, {
        action: 'CREATE',
        entityType: 'devices_batch',
        entityId: createdDevices[0]?.id || shared.departmentId,
        actorId: session.id,
        organizationId: shared.organizationId,
        hospitalId: shared.hospitalId,
        details: {
          count: createdDevices.length,
          name: shared.name,
          deviceModelId: shared.deviceModelId || null,
          assetNumbers: createdDevices.map((d) => d.assetNumber),
        },
      });

      return { success: true, data: createdDevices };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ── Sibling Units & Batch QR Lookup ─────────────────────────────────────────────

export async function getSameModelSiblings(deviceId: string) {
  const session = await requireAuth();
  try {
    const current = await db.query.devices.findFirst({
      where: eq(devices.id, deviceId),
      columns: {
        id: true,
        organizationId: true,
        hospitalId: true,
        departmentId: true,
        deviceModelId: true,
        manufacturerId: true,
        modelNameFree: true,
        name: true,
      },
    });
    if (!current) return { success: true, data: [] };

    const scope = await getDeviceScopeContext(session);
    const conditions: any[] = [
      eq(devices.organizationId, current.organizationId),
      ne(devices.lifecycleStatus, 'archived'),
      ne(devices.lifecycleStatus, 'decommissioned'),
    ];
    if (scope.hospitalIds !== null) {
      if (scope.hospitalIds.length === 0) return { success: true, data: [] };
      conditions.push(inArray(devices.hospitalId, scope.hospitalIds));
    }
    if (scope.departmentIds !== null) {
      if (scope.departmentIds.length === 0) return { success: true, data: [] };
      conditions.push(inArray(devices.departmentId, scope.departmentIds));
    }

    if (current.deviceModelId) {
      conditions.push(eq(devices.deviceModelId, current.deviceModelId));
    } else if (current.manufacturerId && current.modelNameFree?.trim()) {
      conditions.push(eq(devices.manufacturerId, current.manufacturerId));
      conditions.push(sql`lower(trim(${devices.modelNameFree})) = ${current.modelNameFree.trim().toLowerCase()}`);
    } else {
      return { success: true, data: [] };
    }

    const siblings = await db.query.devices.findMany({
      where: and(...conditions),
      with: {
        department: true,
        location: true,
        deviceModel: true,
      },
      orderBy: [devices.assetNumber],
      limit: 50,
    });

    return { success: true, data: siblings };
  } catch (error: any) {
    return { success: false, error: error.message, data: [] };
  }
}

export async function getDevicesForBatchQr(ids: string[]) {
  const session = await requireAuth();
  const cleanIds = Array.from(new Set(ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))).slice(0, 50);
  if (cleanIds.length === 0) return { success: true, data: [] };

  try {
    const scope = await getDeviceScopeContext(session);
    const rows = await db.query.devices.findMany({
      where: inArray(devices.id, cleanIds),
      with: {
        hospital: true,
        department: true,
        location: true,
        manufacturer: true,
        deviceModel: true,
      },
    });
    const allowed = rows.filter((d) => isDeviceInScope(d, scope));
    if (allowed.length === 0) return { success: true, data: [] };

    const labels = await db.query.deviceQrLabels.findMany({
      where: and(
        inArray(deviceQrLabels.deviceId, allowed.map((d) => d.id)),
        eq(deviceQrLabels.labelStatus, 'active'),
      ),
    });
    const labelMap = new Map(labels.map((l) => [l.deviceId, l]));

    return {
      success: true,
      data: allowed.map((d) => ({
        ...d,
        qrLabel: labelMap.get(d.id) || null,
      })),
    };
  } catch (error: any) {
    return { success: false, error: error.message, data: [] };
  }
}

// ── Update ──────────────────────────────────────────────────────────────────────

export async function updateDevice(id: string, input: unknown) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG');
  const validated = updateDeviceSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.message };

  try {
    const device = await db.query.devices.findFirst({ where: eq(devices.id, id) });
    if (!device) return { success: false, error: 'Device not found' };

    await requireScope({
      organizationId: device.organizationId,
      hospitalId: device.hospitalId,
      departmentId: device.departmentId,
    });

    return await db.transaction(async (tx) => {
      if (validated.data.assetNumber) {
        const normalizedAsset = validated.data.assetNumber.trim();
        const duplicateAsset = await tx.query.devices.findFirst({
          where: and(
            eq(devices.organizationId, device.organizationId),
            sql`lower(trim(${devices.assetNumber})) = ${normalizedAsset.toLowerCase()}`,
            ne(devices.id, id),
            ne(devices.lifecycleStatus, 'archived'),
          ),
          columns: { id: true, name: true, internalCode: true },
        });
        if (duplicateAsset) {
          return {
            success: false,
            field: 'assetNumber',
            error: `Asset number "${normalizedAsset}" is already used by ${duplicateAsset.name} (${duplicateAsset.internalCode}).`,
          };
        }
      }

      if (validated.data.serialNumber) {
        const normalizedSerial = validated.data.serialNumber.trim();
        const duplicateSerial = await tx.query.devices.findFirst({
          where: and(
            eq(devices.organizationId, device.organizationId),
            sql`lower(trim(${devices.serialNumber})) = ${normalizedSerial.toLowerCase()}`,
            ne(devices.id, id),
            ne(devices.lifecycleStatus, 'archived'),
          ),
          columns: { id: true, name: true, internalCode: true },
        });
        if (duplicateSerial) {
          return {
            success: false,
            field: 'serialNumber',
            error: `Serial number "${normalizedSerial}" is already used by ${duplicateSerial.name} (${duplicateSerial.internalCode}).`,
          };
        }
      }

      const [updated] = await tx.update(devices)
        .set({
          ...validated.data,
          ...(validated.data.locationId !== undefined ? { locationId: validated.data.locationId || null } : {}),
          ...(validated.data.manufacturerId !== undefined ? { manufacturerId: validated.data.manufacturerId || null } : {}),
          ...(validated.data.deviceModelId !== undefined ? { deviceModelId: validated.data.deviceModelId || null } : {}),
          updatedByUserId: session.id,
          updatedAt: new Date(),
        })
        .where(eq(devices.id, id))
        .returning();
      await createAuditLog(tx, {
        action: 'UPDATE', entityType: 'device', entityId: id,
        actorId: session.id, details: validated.data,
      });
      return { success: true, data: updated };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ── Transfer Location ───────────────────────────────────────────────────────────

export async function transferDeviceLocation(id: string, input: unknown) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG');
  const validated = transferDeviceSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.message };

  try {
    const device = await db.query.devices.findFirst({ where: eq(devices.id, id) });
    if (!device) return { success: false, error: 'Device not found' };

    await requireScope({
      organizationId: device.organizationId,
      hospitalId: device.hospitalId,
      departmentId: device.departmentId,
    });
    await requireScope({
      organizationId: device.organizationId,
      hospitalId: validated.data.destinationHospitalId,
      departmentId: validated.data.destinationDepartmentId,
    });

    const newExactLocation =
      validated.data.exactLocationDescription !== undefined
        ? validated.data.exactLocationDescription.trim() || null
        : undefined;
    const historyNoteParts: string[] = [];
    if (newExactLocation) {
      historyNoteParts.push(`Location: ${newExactLocation}`);
    }
    if (validated.data.notes?.trim()) {
      historyNoteParts.push(validated.data.notes.trim());
    }
    const combinedHistoryNotes = historyNoteParts.length > 0 ? historyNoteParts.join(' — ') : null;

    return await db.transaction(async (tx) => {
      // Record location history
      await tx.insert(deviceLocationHistory).values({
        organizationId: device.organizationId,
        deviceId: id,
        previousHospitalId: device.hospitalId,
        previousDepartmentId: device.departmentId,
        previousLocationId: device.locationId,
        newHospitalId: validated.data.destinationHospitalId,
        newDepartmentId: validated.data.destinationDepartmentId,
        newLocationId: validated.data.destinationLocationId || null,
        transferReason: validated.data.transferReason,
        notes: combinedHistoryNotes,
        changedByUserId: session.id,
      });

      // Update device location
      const [updated] = await tx.update(devices).set({
        hospitalId: validated.data.destinationHospitalId,
        departmentId: validated.data.destinationDepartmentId,
        locationId: validated.data.destinationLocationId || null,
        ...(newExactLocation !== undefined ? { exactLocationDescription: newExactLocation } : {}),
        updatedByUserId: session.id,
        updatedAt: new Date(),
      }).where(eq(devices.id, id)).returning();

      await createAuditLog(tx, {
        action: 'TRANSFER', entityType: 'device', entityId: id,
        actorId: session.id,
        details: {
          from: {
            hospitalId: device.hospitalId,
            departmentId: device.departmentId,
            locationId: device.locationId,
            exactLocationDescription: device.exactLocationDescription,
          },
          to: validated.data,
        },
      });

      return { success: true, data: updated };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ── Change Status ───────────────────────────────────────────────────────────────

export async function changeDeviceStatus(id: string, input: unknown) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG', 'BIOMED_TECH');
  const validated = changeDeviceStatusSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.message };

  try {
    const device = await db.query.devices.findFirst({ where: eq(devices.id, id) });
    if (!device) return { success: false, error: 'Device not found' };

    await requireScope({
      organizationId: device.organizationId,
      hospitalId: device.hospitalId,
      departmentId: device.departmentId,
    });

    return await db.transaction(async (tx) => {
      // Record status history
      await tx.insert(deviceStatusHistory).values({
        organizationId: device.organizationId,
        deviceId: id,
        previousStatusCode: device.currentStatusCode,
        newStatusCode: validated.data.newStatusCode,
        reason: validated.data.reason,
        notes: validated.data.notes,
        changedByUserId: session.id,
        relatedTicketId: validated.data.ticketId,
        relatedMaintenanceRecordId: validated.data.maintenanceRecordId,
      });

      // Update device
      const statusUpdate: any = {
        currentStatusCode: validated.data.newStatusCode as any,
        statusChangedAt: new Date(),
        statusChangedByUserId: session.id,
        updatedByUserId: session.id,
        updatedAt: new Date(),
      };
      if (validated.data.limitationsNote) {
        statusUpdate.statusLimitationsNote = validated.data.limitationsNote;
      }
      if (validated.data.newStatusCode === 'operational') {
        statusUpdate.statusLimitationsNote = null;
      }

      const [updated] = await tx.update(devices)
        .set(statusUpdate)
        .where(eq(devices.id, id))
        .returning();

      await createAuditLog(tx, {
        action: 'UPDATE', entityType: 'device', entityId: id,
        actorId: session.id,
        details: { previousStatus: device.currentStatusCode, ...validated.data },
      });

      return { success: true, data: updated };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ── Decommission ────────────────────────────────────────────────────────────────

export async function decommissionDevice(id: string, input: unknown) {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR');
  const validated = decommissionDeviceSchema.safeParse(input);
  if (!validated.success) return { success: false, error: validated.error.message };

  try {
    const device = await db.query.devices.findFirst({ where: eq(devices.id, id) });
    if (!device) return { success: false, error: 'Device not found' };
    await requireScope({
      organizationId: device.organizationId,
      hospitalId: device.hospitalId,
      departmentId: device.departmentId,
    });
    if (device.lifecycleStatus === 'decommissioned' || device.lifecycleStatus === 'archived') {
      return { success: false, error: 'Device is already decommissioned or archived' };
    }

    return await db.transaction(async (tx) => {
      await tx.insert(deviceStatusHistory).values({
        organizationId: device.organizationId,
        deviceId: id,
        previousStatusCode: device.currentStatusCode,
        newStatusCode: 'decommissioned',
        reason: validated.data.reason,
        changedByUserId: session.id,
      });

      const [updated] = await tx.update(devices).set({
        currentStatusCode: 'decommissioned',
        lifecycleStatus: 'decommissioned',
        decommissionedAt: new Date(),
        decommissionedByUserId: session.id,
        decommissionReason: validated.data.reason,
        statusChangedAt: new Date(),
        statusChangedByUserId: session.id,
        updatedByUserId: session.id,
        updatedAt: new Date(),
      }).where(eq(devices.id, id)).returning();

      await createAuditLog(tx, {
        action: 'DEACTIVATE', entityType: 'device', entityId: id,
        actorId: session.id, details: validated.data,
      });

      return { success: true, data: updated };
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ── Status & Location History ───────────────────────────────────────────────────

export async function getDeviceStatusHistory(deviceId: string) {
  await requireAuth();
  try {
    const data = await db.query.deviceStatusHistory.findMany({
      where: eq(deviceStatusHistory.deviceId, deviceId),
      with: { changedByUser: true },
      orderBy: [desc(deviceStatusHistory.effectiveAt)],
    });
    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function getDeviceLocationHistory(deviceId: string) {
  await requireAuth();
  try {
    const data = await db.query.deviceLocationHistory.findMany({
      where: eq(deviceLocationHistory.deviceId, deviceId),
      with: { changedByUser: true, newHospital: true, newDepartment: true },
      orderBy: [desc(deviceLocationHistory.effectiveAt)],
    });
    return { success: true, data };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ── Maintenance History ────────────────────────────────────────────────────────

export async function getDeviceMaintenanceHistory(deviceId: string) {
  await requireAuth();
  try {
    const tasks = await db.query.maintenanceTasks.findMany({
      where: eq(maintenanceTasks.deviceId, deviceId),
      with: {
        assignedEngineer: true,
      },
      orderBy: [desc(maintenanceTasks.createdAt)],
    });

    const records = await db.query.maintenanceRecords.findMany({
      where: eq(maintenanceRecords.deviceId, deviceId),
      orderBy: [desc(maintenanceRecords.completedAt)],
    });

    return { success: true, data: { tasks, records } };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ── Device Signatures & Audit Events ───────────────────────────────────────────

export async function getDeviceSignatures(deviceId: string) {
  await requireAuth();
  try {
    // 1. Find all maintenance records for this device
    const records = await db.query.maintenanceRecords.findMany({
      where: eq(maintenanceRecords.deviceId, deviceId),
      columns: { id: true },
    });
    const recordIds = records.map((r) => r.id);

    // 2. Find all service tickets for this device (with number + title)
    const ticketRows = await db.query.serviceTickets.findMany({
      where: eq(serviceTickets.deviceId, deviceId),
      columns: { id: true, ticketNumber: true, title: true },
    });
    const ticketIds = ticketRows.map((t) => t.id);
    const ticketMap = new Map(ticketRows.map((t) => [t.id, { ticketNumber: t.ticketNumber, title: t.title }]));

    // 2b. Find all maintenance tasks for this device (with number + title + maintenanceType)
    const taskRows = await db.query.maintenanceTasks.findMany({
      where: eq(maintenanceTasks.deviceId, deviceId),
      columns: { id: true, taskNumber: true, title: true, maintenanceType: true },
    });
    const taskMap = new Map(taskRows.map((t) => [t.id, { taskNumber: t.taskNumber, title: t.title, maintenanceType: t.maintenanceType }]));

    // 2c. Build a map from maintenance record ID -> task info (including task ID for href)
    const recordTaskMap = new Map<string, { taskId: string; taskNumber: string; title: string; maintenanceType: string | null }>();
    if (recordIds.length > 0) {
      // Each maintenance record belongs to a task
      const recordsWithTask = await db.query.maintenanceRecords.findMany({
        where: inArray(maintenanceRecords.id, recordIds),
        columns: { id: true, maintenanceTaskId: true },
      });
      for (const rec of recordsWithTask) {
        if (rec.maintenanceTaskId) {
          const taskInfo = taskMap.get(rec.maintenanceTaskId);
          if (taskInfo) {
            recordTaskMap.set(rec.id, { taskId: rec.maintenanceTaskId, ...taskInfo });
          }
        }
      }
    }

    // 3. Fetch signatures for the device itself, its maintenance records, or its service tickets
    const conditions = [
      and(
        eq(electronicSignatures.entityType, 'device_status_change'),
        eq(electronicSignatures.entityId, deviceId),
      ),
    ];

    if (recordIds.length > 0) {
      conditions.push(
        and(
          eq(electronicSignatures.entityType, 'maintenance_record'),
          inArray(electronicSignatures.entityId, recordIds),
        ),
      );
    }

    if (ticketIds.length > 0) {
      conditions.push(
        and(
          eq(electronicSignatures.entityType, 'ticket_resolution'),
          inArray(electronicSignatures.entityId, ticketIds),
        ),
      );
    }

    const signatures = await db.query.electronicSignatures.findMany({
      where: or(...conditions),
      with: {
        signerUser: true,
      },
      orderBy: [desc(electronicSignatures.signedAt)],
    });

    // 4. Enrich each signature with source metadata
    const enrichedSignatures = signatures.map((sig) => {
      let sourceLabel = '';
      let sourceNumber = '';
      let sourceHref = '';
      let sourceType: string = sig.entityType || 'unknown';

      if (sig.entityType === 'ticket_resolution') {
        const ticket = ticketMap.get(sig.entityId);
        if (ticket) {
          sourceLabel = ticket.title || 'Service Ticket';
          sourceNumber = ticket.ticketNumber || '';
          sourceHref = `/tickets/${sig.entityId}`;
        } else {
          sourceLabel = 'Service Ticket';
          sourceHref = `/tickets/${sig.entityId}`;
        }
      } else if (sig.entityType === 'maintenance_record') {
        const task = recordTaskMap.get(sig.entityId);
        if (task) {
          sourceLabel = task.title || 'Maintenance Task';
          sourceNumber = task.taskNumber || '';
          sourceHref = `/maintenance/tasks/${task.taskId}`;
          if (task.maintenanceType === 'preventive_maintenance') {
            sourceType = 'preventive_maintenance';
          } else if (task.maintenanceType === 'calibration') {
            sourceType = 'calibration';
          } else {
            sourceType = 'corrective_maintenance';
          }
        } else {
          sourceLabel = 'Maintenance Record';
          sourceType = 'corrective_maintenance';
        }
      } else if (sig.entityType === 'device_status_change') {
        sourceLabel = 'Device Status Change';
        sourceType = 'device_status_change';
      } else if (sig.entityType === 'engineer_round') {
        sourceLabel = 'Daily Round / Inspection';
        sourceType = 'engineer_round';
      }

      return {
        ...sig,
        sourceType,
        sourceLabel,
        sourceNumber,
        sourceHref,
      };
    });

    // 5. Fetch associated signature events (hash chain audit)
    const sigIds = signatures.map((s) => s.id);
    let events: any[] = [];
    if (sigIds.length > 0) {
      events = await db.query.signatureEvents.findMany({
        where: inArray(signatureEvents.signatureId, sigIds),
        orderBy: [desc(signatureEvents.timestamp)],
      });
    }

    return { success: true, data: { signatures: enrichedSignatures, events } };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ── Device Documents & Attachments ─────────────────────────────────────────────

export async function getDeviceDocuments(deviceId: string) {
  await requireAuth();
  try {
    const documents = await db.query.deviceAttachments.findMany({
      where: eq(deviceAttachments.deviceId, deviceId),
      with: {
        uploadedByUser: true,
      },
      orderBy: [desc(deviceAttachments.uploadedAt)],
    });
    return { success: true, data: documents };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ── Role-Shaped Device Profile (Spec §5) ───────────────────────────────────────

export type DeviceProfileLevel = 'staff' | 'department_manager' | 'technician' | 'biomedical_engineer' | 'admin';

export interface ResolvedProfilePhoto {
  source: 'unit' | 'model';
  url: string;
  attachmentId?: string;
  fileName?: string;
}

export interface RoleShapedDeviceProfile {
  device: any;
  profileLevel: DeviceProfileLevel;
  visibleSections: string[];
  allowedActions: string[];
  photo: ResolvedProfilePhoto | null;
}

export async function getDeviceProfile(deviceId: string): Promise<{
  success: boolean;
  data?: RoleShapedDeviceProfile;
  error?: string;
  code?: 'FORBIDDEN' | 'NOT_FOUND';
}> {
  const session = await requireAuth();
  try {
    const device = await db.query.devices.findFirst({
      where: eq(devices.id, deviceId),
      with: {
        organization: true,
        hospital: true,
        department: true,
        location: true,
        deviceCategory: true,
        manufacturer: true,
        deviceModel: true,
        assignedEngineer: true,
      },
    });

    if (!device) return { success: false, error: 'Device not found', code: 'NOT_FOUND' };

    const scope = await getDeviceScopeContext(session);
    if (!isDeviceInScope(device, scope)) {
      return {
        success: false,
        error: 'Access denied: device is outside your department scope',
        code: 'FORBIDDEN',
      };
    }

    const roles = session.roles || [];
    const isSysAdmin = roles.includes('SYS_ADMIN');
    const isOrgAdmin = roles.includes('ORG_ADMIN');
    const isHospAdmin = roles.includes('HOSP_ADMIN');
    const isBiomedMgr = roles.includes('BIOMED_MGR');
    const isBiomedEng = roles.includes('BIOMED_ENG');
    const isBiomedTech = roles.includes('BIOMED_TECH');
    const isDeptMgr = roles.includes('DEPT_MGR') || roles.includes('CLINICAL_HEAD');

    let profileLevel: DeviceProfileLevel = 'staff';
    let visibleSections = ['overview', 'active-tickets', 'documents'];
    let allowedActions = ['report_problem', 'view_qr'];

    if (isSysAdmin || isOrgAdmin || isHospAdmin || isBiomedMgr || isBiomedEng) {
      profileLevel = (isSysAdmin || isOrgAdmin || isHospAdmin) && !isBiomedEng && !isBiomedMgr ? 'admin' : 'biomedical_engineer';
      visibleSections = [
        'overview',
        'technical',
        'maintenance',
        'signatures',
        'status-history',
        'location-history',
        'documents',
      ];
      allowedActions = [
        ...(device.lifecycleStatus === 'active' ? ['report_problem'] : []),
        'view_qr',
        'edit',
        ...(device.lifecycleStatus === 'active' ? ['transfer', 'change_status', 'create_maintenance'] : []),
        ...(device.lifecycleStatus === 'active' && (isSysAdmin || isOrgAdmin || isBiomedMgr)
          ? ['decommission']
          : []),
      ];
    } else if (isBiomedTech) {
      profileLevel = 'technician';
      visibleSections = [
        'overview',
        'technical',
        'maintenance',
        'status-history',
        'location-history',
        'documents',
      ];
      allowedActions = ['report_problem', 'view_qr', 'change_status', 'perform_work'];
    } else if (isDeptMgr) {
      profileLevel = 'department_manager';
      visibleSections = ['overview', 'active-tickets', 'maintenance-summary', 'documents'];
      allowedActions = ['report_problem', 'view_qr'];
    } else {
      // Staff / Doctor view: simple operational safety focus
      profileLevel = 'staff';
      visibleSections = ['overview', 'active-tickets', 'documents'];
      allowedActions = ['report_problem', 'view_qr'];
    }

    const sanitizedDevice =
      profileLevel === 'staff' || profileLevel === 'department_manager'
        ? {
            ...device,
            purchaseCost: null,
            purchaseDate: null,
            technicalSpecifications: null,
          }
        : device;

    // Resolve photo: unit-specific active photo first, fallback to shared catalog model photo
    let photo: ResolvedProfilePhoto | null = null;
    if (db.query.deviceAttachments?.findFirst) {
      const activePhoto = await db.query.deviceAttachments.findFirst({
        where: and(
          eq(deviceAttachments.deviceId, device.id),
          eq(deviceAttachments.documentCategory, 'photo'),
          isNull(deviceAttachments.archivedAt),
        ),
        orderBy: [desc(deviceAttachments.uploadedAt)],
      });
      if (activePhoto) {
        photo = {
          source: 'unit',
          url: `/api/devices/${device.id}/photo/${activePhoto.id}?v=${encodeURIComponent(activePhoto.storageKey)}`,
          attachmentId: activePhoto.id,
          fileName: activePhoto.fileName,
        };
      }
    }
    if (!photo && (device as any).deviceModel?.imageStorageKey) {
      const modelKey = (device as any).deviceModel.imageStorageKey as string;
      photo = {
        source: 'model',
        url: `/api/device-models/${device.deviceModelId}/photo?v=${encodeURIComponent(modelKey)}`,
        fileName: (device as any).deviceModel?.modelName || undefined,
      };
    }

    return {
      success: true,
      data: {
        device: sanitizedDevice,
        profileLevel,
        visibleSections,
        allowedActions,
        photo,
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}


