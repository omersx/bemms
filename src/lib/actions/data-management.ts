'use server';

import { db } from '@/lib/db';
import {
  devices,
  deviceQrLabels,
  deviceStatusHistory,
  deviceLocationHistory,
  locations,
  deviceCategories,
  manufacturers,
  departments,
  hospitals,
  organizations,
  users,
  serviceTickets,
  maintenanceTasks,
  maintenanceScheduleOccurrences,
  maintenancePlans,
  maintenanceRecords,
  maintenanceParts,
  maintenanceCosts,
  auditLogs,
  engineerRounds,
  roundDepartmentVisits,
  roundVisitNotes,
} from '@/lib/db/schema';
import { nanoid } from 'nanoid';
import { requireAuth, requireRole } from '@/lib/auth/rbac';
import { createAuditLog } from '@/lib/audit';
import { verifyPassword } from '@/lib/auth/password';
import { parseCSV } from '@/lib/utils/csv-parser';
import {
  deviceImportRowSchema,
  type DeviceImportValidationResult,
  departmentImportRowSchema,
  type DepartmentImportValidationResult,
  type PurgeDataPayload,
  purgeDataSchema,
} from '@/lib/validators/data-management';
import { eq, sql, inArray } from 'drizzle-orm';

/**
 * Validates a batch of device records from raw CSV content.
 */
export async function validateDeviceImport(csvContent: string): Promise<{
  success: boolean;
  totalRows: number;
  validCount: number;
  warningCount: number;
  errorCount: number;
  rows: DeviceImportValidationResult[];
  error?: string;
}> {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG');

  try {
    const rawRecords = parseCSV(csvContent);
    if (rawRecords.length === 0) {
      return {
        success: false,
        totalRows: 0,
        validCount: 0,
        warningCount: 0,
        errorCount: 0,
        rows: [],
        error: 'No valid data rows found in CSV. Please ensure the file includes column headers.',
      };
    }

    // Resolve target organization and hospital
    let org = await db.query.organizations.findFirst();
    if (session.organizationId) {
      const foundOrg = await db.query.organizations.findFirst({
        where: eq(organizations.id, session.organizationId),
      });
      if (foundOrg) org = foundOrg;
    }

    if (!org) {
      return {
        success: false,
        totalRows: 0,
        validCount: 0,
        warningCount: 0,
        errorCount: 0,
        rows: [],
        error: 'Organization not found. Please configure an organization first.',
      };
    }

    // Load existing database entities for validation
    const [existingDevices, existingCategories, existingManufacturers, existingDepartments] =
      await Promise.all([
        db.query.devices.findMany({
          where: eq(devices.organizationId, org.id),
          columns: { assetNumber: true, internalCode: true },
        }),
        db.query.deviceCategories.findMany({
          where: eq(deviceCategories.organizationId, org.id),
        }),
        db.query.manufacturers.findMany({
          where: eq(manufacturers.organizationId, org.id),
        }),
        db.query.departments.findMany(),
      ]);

    const existingAssetNumbers = new Set(existingDevices.map((d) => d.assetNumber.toLowerCase().trim()));
    const existingCodes = new Set(existingDevices.map((d) => d.internalCode.toLowerCase().trim()));

    const categoryMap = new Map(existingCategories.map((c) => [c.name.toLowerCase().trim(), c]));
    const manufacturerMap = new Map(existingManufacturers.map((m) => [m.name.toLowerCase().trim(), m]));
    const departmentMap = new Map<string, any>();
    existingDepartments.forEach((d) => {
      departmentMap.set(d.name.toLowerCase().trim(), d);
      if (d.code) departmentMap.set(d.code.toLowerCase().trim(), d);
    });

    const results: DeviceImportValidationResult[] = [];
    let validCount = 0;
    let warningCount = 0;
    let errorCount = 0;

    const currentBatchAssetNumbers = new Set<string>();

    for (let i = 0; i < rawRecords.length; i++) {
      const row = rawRecords[i];
      const rowNumber = i + 2; // Account for 1-based index and header line

      // Map potential CSV header variants
      const mappedRow = {
        assetNumber: row.asset_number || row.assetnumber || row.asset_id || row.tag || '',
        name: row.name || row.device_name || row.equipment_name || row.title || '',
        model: row.model || row.device_model || row.model_name || '',
        serialNumber: row.serial_number || row.serialnumber || row.serial || '',
        categoryName: row.category || row.category_name || row.device_category || '',
        manufacturerName: row.manufacturer || row.manufacturer_name || row.vendor || row.make || '',
        departmentName: row.department || row.department_name || row.dept || '',
        locationDescription: row.location || row.location_description || row.room || '',
        riskClassification: (row.risk_classification || row.risk || 'class_i') as any,
        criticalityLevel: (row.criticality || row.criticality_level || 'medium') as any,
        purchaseDate: row.purchase_date || row.purchasedate || '',
        purchaseCost: row.purchase_cost || row.cost || row.price || '',
        installationDate: row.installation_date || row.install_date || '',
        warrantyStartDate: row.warranty_start_date || row.warranty_start || '',
        warrantyEndDate: row.warranty_end_date || row.warranty_end || '',
        imageFile: row.image_file || row.imagefile || row.photo || row.photo_file || '',
      };

      const parseResult = deviceImportRowSchema.safeParse(mappedRow);
      const messages: string[] = [];
      let status: 'valid' | 'warning' | 'error' = 'valid';

      if (!parseResult.success) {
        status = 'error';
        parseResult.error.errors.forEach((err) => messages.push(err.message));
      }

      const validData = parseResult.success ? parseResult.data : mappedRow;
      const cleanAsset = validData.assetNumber.toLowerCase().trim();

      // Duplicate asset number checks
      if (cleanAsset) {
        if (existingAssetNumbers.has(cleanAsset)) {
          status = 'error';
          messages.push(`Asset number "${validData.assetNumber}" already exists in the database.`);
        } else if (currentBatchAssetNumbers.has(cleanAsset)) {
          status = 'error';
          messages.push(`Duplicate asset number "${validData.assetNumber}" within this CSV file.`);
        } else {
          currentBatchAssetNumbers.add(cleanAsset);
        }
      }

      // Department resolution
      let resolvedDepartmentId: string | undefined;
      const cleanDept = validData.departmentName.toLowerCase().trim();
      const matchedDept = departmentMap.get(cleanDept);
      if (matchedDept) {
        resolvedDepartmentId = matchedDept.id;
      } else if (existingDepartments.length > 0) {
        // Fallback to first department with a warning if unspecified
        resolvedDepartmentId = existingDepartments[0].id;
        if (status !== 'error') {
          status = 'warning';
          messages.push(`Department "${validData.departmentName}" not found; defaulted to "${existingDepartments[0].name}".`);
        }
      } else {
        status = 'error';
        messages.push('No departments exist. Please register a department first.');
      }

      // Category resolution
      let resolvedCategoryId: string | undefined;
      let willCreateCategory = false;
      const cleanCat = validData.categoryName.toLowerCase().trim();
      const matchedCat = categoryMap.get(cleanCat);
      if (matchedCat) {
        resolvedCategoryId = matchedCat.id;
      } else {
        willCreateCategory = true;
        if (status !== 'error') {
          status = 'warning';
          messages.push(`Category "${validData.categoryName}" will be auto-created.`);
        }
      }

      // Manufacturer resolution
      let resolvedManufacturerId: string | undefined;
      let willCreateManufacturer = false;
      const cleanMfr = validData.manufacturerName.toLowerCase().trim();
      const matchedMfr = manufacturerMap.get(cleanMfr);
      if (matchedMfr) {
        resolvedManufacturerId = matchedMfr.id;
      } else if (validData.manufacturerName) {
        willCreateManufacturer = true;
        if (status !== 'error') {
          status = 'warning';
          messages.push(`Manufacturer "${validData.manufacturerName}" will be auto-created.`);
        }
      }

      if (status === 'error') {
        errorCount++;
      } else if (status === 'warning') {
        warningCount++;
      } else {
        validCount++;
      }

      results.push({
        rowNumber,
        data: validData as any,
        status,
        messages,
        resolvedCategoryId,
        resolvedManufacturerId,
        resolvedDepartmentId,
        willCreateCategory,
        willCreateManufacturer,
      });
    }

    return {
      success: true,
      totalRows: rawRecords.length,
      validCount,
      warningCount,
      errorCount,
      rows: results,
    };
  } catch (error: any) {
    return {
      success: false,
      totalRows: 0,
      validCount: 0,
      warningCount: 0,
      errorCount: 0,
      rows: [],
      error: error.message || 'Failed to parse and validate CSV file.',
    };
  }
}

/**
 * Commits pre-validated device records to the database.
 */
export async function executeDeviceImport(rows: DeviceImportValidationResult[]): Promise<{
  success: boolean;
  importedCount: number;
  error?: string;
}> {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG');

  // Filter out any error rows
  const importableRows = rows.filter((r) => r.status === 'valid' || r.status === 'warning');
  if (importableRows.length === 0) {
    return { success: false, importedCount: 0, error: 'No valid rows available to import.' };
  }

  // Resolve target organization and hospital
  let org = await db.query.organizations.findFirst();
  if (session.organizationId) {
    const foundOrg = await db.query.organizations.findFirst({
      where: eq(organizations.id, session.organizationId),
    });
    if (foundOrg) org = foundOrg;
  }

  const defaultHospital = await db.query.hospitals.findFirst();
  if (!org || !defaultHospital) {
    return { success: false, importedCount: 0, error: 'Organization or hospital facility not found.' };
  }

  try {
    return await db.transaction(async (tx) => {
      const createdCategories = new Map<string, string>();
      const createdManufacturers = new Map<string, string>();
      const existingLocations = await tx.query.locations.findMany({
        where: eq(locations.organizationId, org.id),
      });
      const locationMap = new Map<string, string>();
      for (const loc of existingLocations) {
        if (loc.status !== 'archived') {
          locationMap.set(`${loc.departmentId}::${loc.name.toLowerCase().trim()}`, loc.id);
          if (loc.code) {
            locationMap.set(`${loc.departmentId}::${loc.code.toLowerCase().trim()}`, loc.id);
          }
        }
      }

      let importedCount = 0;

      for (const rowItem of importableRows) {
        const { data } = rowItem;

        // 1. Resolve or create category
        let categoryId = rowItem.resolvedCategoryId;
        if (!categoryId || rowItem.willCreateCategory) {
          const catKey = data.categoryName.toLowerCase().trim();
          if (createdCategories.has(catKey)) {
            categoryId = createdCategories.get(catKey)!;
          } else {
            const [newCat] = await tx
              .insert(deviceCategories)
              .values({
                organizationId: org.id,
                name: data.categoryName,
                code: data.categoryName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'CAT',
                riskClassification: data.riskClassification as any,
                criticalityLevel: data.criticalityLevel as any,
              })
              .returning();
            categoryId = newCat.id;
            createdCategories.set(catKey, newCat.id);
          }
        }

        // 2. Resolve or create manufacturer
        let manufacturerId = rowItem.resolvedManufacturerId;
        if (data.manufacturerName && (!manufacturerId || rowItem.willCreateManufacturer)) {
          const mfrKey = data.manufacturerName.toLowerCase().trim();
          if (createdManufacturers.has(mfrKey)) {
            manufacturerId = createdManufacturers.get(mfrKey)!;
          } else {
            const [newMfr] = await tx
              .insert(manufacturers)
              .values({
                organizationId: org.id,
                name: data.manufacturerName,
                code: data.manufacturerName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'MFR',
              })
              .returning();
            manufacturerId = newMfr.id;
            createdManufacturers.set(mfrKey, newMfr.id);
          }
        }

        // 3. Resolve existing structured location/bed in the target department if present
        const locKey = data.locationDescription?.toLowerCase().trim();
        const resolvedLocationId = locKey && rowItem.resolvedDepartmentId
          ? locationMap.get(`${rowItem.resolvedDepartmentId}::${locKey}`) || null
          : null;

        // 4. Insert Device + QR label + initial status/location history
        const [newDevice] = await tx.insert(devices).values({
          organizationId: org.id,
          hospitalId: defaultHospital.id,
          departmentId: rowItem.resolvedDepartmentId!,
          locationId: resolvedLocationId,
          internalCode: data.assetNumber,
          assetNumber: data.assetNumber,
          name: data.name,
          serialNumber: data.serialNumber || null,
          modelNameFree: data.model || null,
          deviceCategoryId: categoryId!,
          manufacturerId: manufacturerId || null,
          exactLocationDescription: data.locationDescription || null,
          criticalityLevel: data.criticalityLevel as any,
          riskClassification: data.riskClassification as any,
          purchaseDate: data.purchaseDate || null,
          purchaseCost: data.purchaseCost ? String(data.purchaseCost) : null,
          installationDate: data.installationDate || null,
          warrantyStartDate: data.warrantyStartDate || null,
          warrantyEndDate: data.warrantyEndDate || null,
          ...(data.imageFile?.trim()
            ? { technicalSpecifications: { expectedImageFile: data.imageFile.trim() } }
            : {}),
          currentStatusCode: 'operational',
          lifecycleStatus: 'active',
          statusChangedAt: new Date(),
          statusChangedByUserId: session.id,
          createdByUserId: session.id,
          updatedByUserId: session.id,
        }).returning();

        await tx.insert(deviceQrLabels).values({
          organizationId: org.id,
          deviceId: newDevice.id,
          opaqueReference: `dv_${nanoid(10)}`,
          labelStatus: 'active',
          createdByUserId: session.id,
        });

        await tx.insert(deviceStatusHistory).values({
          organizationId: org.id,
          deviceId: newDevice.id,
          previousStatusCode: null,
          newStatusCode: 'operational',
          reason: 'Imported from CSV',
          changedByUserId: session.id,
        });

        await tx.insert(deviceLocationHistory).values({
          organizationId: org.id,
          deviceId: newDevice.id,
          newHospitalId: defaultHospital.id,
          newDepartmentId: rowItem.resolvedDepartmentId!,
          newLocationId: resolvedLocationId,
          transferReason: 'relocation',
          notes: data.locationDescription
            ? `Initial CSV import (${data.locationDescription})`
            : 'Initial CSV import',
          changedByUserId: session.id,
        });

        importedCount++;
      }

      // Log immutable audit trail entry
      await createAuditLog(tx, {
        action: 'CREATE',
        entityType: 'devices',
        entityId: org.id,
        actorUserId: session.id,
        organizationId: org.id,
        details: {
          importedCount,
          autoCreatedCategories: createdCategories.size,
          autoCreatedManufacturers: createdManufacturers.size,
        },
        changeReason: `Bulk imported ${importedCount} medical equipment records from CSV`,
      });

      return { success: true, importedCount };
    });
  } catch (error: any) {
    return { success: false, importedCount: 0, error: error.message };
  }
}

/**
 * Returns entity counts for the export center.
 */
export async function getExportSummary() {
  await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG');

  try {
    const [devicesCount, departmentsCount, categoriesCount, manufacturersCount, ticketsCount, auditLogsCount, roundsCount] =
      await Promise.all([
        db.select({ count: sql<number>`count(*)` }).from(devices),
        db.select({ count: sql<number>`count(*)` }).from(departments),
        db.select({ count: sql<number>`count(*)` }).from(deviceCategories),
        db.select({ count: sql<number>`count(*)` }).from(manufacturers),
        db.select({ count: sql<number>`count(*)` }).from(serviceTickets),
        db.select({ count: sql<number>`count(*)` }).from(auditLogs),
        db.select({ count: sql<number>`count(*)` }).from(engineerRounds),
      ]);

    return {
      success: true,
      data: {
        devices: Number(devicesCount[0]?.count || 0),
        departments: Number(departmentsCount[0]?.count || 0),
        categories: Number(categoriesCount[0]?.count || 0),
        manufacturers: Number(manufacturersCount[0]?.count || 0),
        tickets: Number(ticketsCount[0]?.count || 0),
        auditLogs: Number(auditLogsCount[0]?.count || 0),
        rounds: Number(roundsCount[0]?.count || 0),
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * High-friction purge and reset tool with password verification and audit trace.
 */
export async function purgeData(payload: PurgeDataPayload): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  const session = await requireAuth();
  // Strictly restricted to SYS_ADMIN
  await requireRole('SYS_ADMIN');

  const validated = purgeDataSchema.safeParse(payload);
  if (!validated.success) {
    return { success: false, error: validated.error.errors[0]?.message || 'Invalid parameters' };
  }

  const { scope, confirmText, password, reason } = validated.data;

  // 1. Verify confirmation phrase (flexible: case-insensitive, accepts underscores or spaces)
  const normalizePhrase = (s: string) => s.trim().toUpperCase().replace(/[_-\s]+/g, ' ');
  const isMatch = scope === 'test_transactions'
    ? normalizePhrase(confirmText) === 'CLEAR TEST DATA' || normalizePhrase(confirmText) === 'PURGE TEST DATA'
    : normalizePhrase(confirmText) === 'RESET ALL DATA';

  if (!isMatch) {
    const expected = scope === 'test_transactions' ? 'CLEAR TEST DATA' : 'RESET ALL DATA';
    return {
      success: false,
      error: `Confirmation phrase must match "${expected}".`,
    };
  }

  // 2. Re-authenticate admin password (21 CFR Part 11 electronic signature standard)
  const adminUser = await db.query.users.findFirst({
    where: eq(users.id, session.id),
  });

  if (!adminUser || !adminUser.passwordHash) {
    return { success: false, error: 'User account verification failed.' };
  }

  const isPasswordValid = await verifyPassword(password, adminUser.passwordHash);
  if (!isPasswordValid) {
    return { success: false, error: 'Incorrect administrator password. Re-authentication rejected.' };
  }

  try {
    return await db.transaction(async (tx) => {
      // Delete in proper reverse foreign-key dependency order
      await tx.delete(maintenanceParts);
      await tx.delete(maintenanceCosts);
      await tx.delete(maintenanceRecords);
      await tx.delete(maintenanceTasks);
      await tx.delete(maintenanceScheduleOccurrences);

      if (scope === 'test_transactions') {
        await tx.delete(serviceTickets);
        await tx.delete(roundVisitNotes);
        await tx.delete(roundDepartmentVisits);
        await tx.delete(engineerRounds);

        await createAuditLog(tx, {
          action: 'PURGE',
          entityType: 'system',
          entityId: session.id,
          actorUserId: session.id,
          changeReason: reason || 'Purged transactional test tickets, maintenance logs, and engineer rounds prior to deployment',
          details: { scope: 'test_transactions', executedAt: new Date().toISOString() },
        });

        return {
          success: true,
          message: 'Transactional test data (tickets, work orders, maintenance logs, engineer rounds) purged successfully.',
        };
      } else {
        // Factory Reset: Purge plans, tickets, rounds, devices, and logs
        await tx.delete(maintenancePlans);
        await tx.delete(serviceTickets);
        await tx.delete(roundVisitNotes);
        await tx.delete(roundDepartmentVisits);
        await tx.delete(engineerRounds);
        await tx.delete(devices);
        await tx.delete(auditLogs);

        return {
          success: true,
          message: 'Factory reset completed. System restored to baseline state.',
        };
      }
    });
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * Validates a batch of department records from raw CSV content.
 */
export async function validateDepartmentImport(csvContent: string): Promise<{
  success: boolean;
  totalRows: number;
  validCount: number;
  warningCount: number;
  errorCount: number;
  rows: DepartmentImportValidationResult[];
  error?: string;
}> {
  await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR');

  try {
    const rawRecords = parseCSV(csvContent);
    if (rawRecords.length === 0) {
      return {
        success: false,
        totalRows: 0,
        validCount: 0,
        warningCount: 0,
        errorCount: 0,
        rows: [],
        error: 'No valid data rows found in CSV. Please ensure the file includes column headers.',
      };
    }

    const [existingDepartments, existingHospitals] = await Promise.all([
      db.query.departments.findMany({
        columns: { code: true },
      }),
      db.query.hospitals.findMany(),
    ]);

    const existingCodes = new Set(existingDepartments.map((d) => d.code.toLowerCase().trim()));
    const hospitalMap = new Map(existingHospitals.map((h) => [h.name.toLowerCase().trim(), h]));

    const results: DepartmentImportValidationResult[] = [];
    let validCount = 0;
    let warningCount = 0;
    let errorCount = 0;

    const currentBatchCodes = new Set<string>();

    for (let i = 0; i < rawRecords.length; i++) {
      const row = rawRecords[i];
      const rowNumber = i + 2;

      const mappedRow = {
        name: row.name || row.department_name || '',
        code: row.code || row.department_code || '',
        departmentType: row.department_type || row.type || '',
        hospitalName: row.hospital_name || row.hospital || '',
      };

      const parseResult = departmentImportRowSchema.safeParse(mappedRow);
      const messages: string[] = [];
      let status: 'valid' | 'warning' | 'error' = 'valid';

      if (!parseResult.success) {
        status = 'error';
        parseResult.error.errors.forEach((err) => messages.push(err.message));
      }

      const validData = parseResult.success ? parseResult.data : mappedRow;
      const cleanCode = validData.code.toLowerCase().trim();

      if (cleanCode) {
        if (existingCodes.has(cleanCode)) {
          status = 'error';
          messages.push(`Department code "${validData.code}" already exists in the database.`);
        } else if (currentBatchCodes.has(cleanCode)) {
          status = 'error';
          messages.push(`Duplicate department code "${validData.code}" within this CSV file.`);
        } else {
          currentBatchCodes.add(cleanCode);
        }
      }

      let resolvedHospitalId: string | undefined;
      const cleanHosp = validData.hospitalName.toLowerCase().trim();
      const matchedHosp = hospitalMap.get(cleanHosp);

      if (matchedHosp) {
        resolvedHospitalId = matchedHosp.id;
      } else {
        status = 'error';
        messages.push(`Hospital "${validData.hospitalName}" not found.`);
      }

      if (!validData.departmentType && status !== 'error') {
        status = 'warning';
        messages.push('Department type unspecified; defaulted to "general".');
      }

      if (status === 'error') {
        errorCount++;
      } else if (status === 'warning') {
        warningCount++;
      } else {
        validCount++;
      }

      results.push({
        rowNumber,
        data: validData as any,
        status,
        messages,
        resolvedHospitalId,
      });
    }

    return {
      success: true,
      totalRows: rawRecords.length,
      validCount,
      warningCount,
      errorCount,
      rows: results,
    };
  } catch (error: any) {
    return {
      success: false,
      totalRows: 0,
      validCount: 0,
      warningCount: 0,
      errorCount: 0,
      rows: [],
      error: error.message || 'Failed to parse and validate CSV file.',
    };
  }
}

/**
 * Commits pre-validated department records to the database.
 */
export async function executeDepartmentImport(rows: DepartmentImportValidationResult[]): Promise<{
  success: boolean;
  importedCount: number;
  error?: string;
}> {
  const session = await requireAuth();
  await requireRole('SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR');

  const importableRows = rows.filter((r) => r.status === 'valid' || r.status === 'warning');
  if (importableRows.length === 0) {
    return { success: false, importedCount: 0, error: 'No valid rows available to import.' };
  }

  let org = await db.query.organizations.findFirst();
  if (session.organizationId) {
    const foundOrg = await db.query.organizations.findFirst({
      where: eq(organizations.id, session.organizationId),
    });
    if (foundOrg) org = foundOrg;
  }

  if (!org) {
    return { success: false, importedCount: 0, error: 'Organization not found.' };
  }

  try {
    return await db.transaction(async (tx) => {
      let importedCount = 0;

      for (const rowItem of importableRows) {
        const { data } = rowItem;

        await tx.insert(departments).values({
          organizationId: org.id,
          hospitalId: rowItem.resolvedHospitalId!,
          name: data.name,
          code: data.code,
          departmentType: data.departmentType || 'general',
          status: 'active',
        });

        importedCount++;
      }

      await createAuditLog(tx, {
        action: 'CREATE',
        entityType: 'departments',
        entityId: org.id,
        actorUserId: session.id,
        organizationId: org.id,
        details: {
          importedCount,
        },
        changeReason: `Bulk imported ${importedCount} departments from CSV`,
      });

      return { success: true, importedCount };
    });
  } catch (error: any) {
    return { success: false, importedCount: 0, error: error.message };
  }
}

