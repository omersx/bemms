import { NextRequest, NextResponse } from 'next/server';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { db } from '@/lib/db';
import { devices, deviceAttachments, deviceModels } from '@/lib/db/schema';
import { getHttpStatusForError, requireAuth, requireRole } from '@/lib/auth/rbac';
import { getDeviceScopeContext, isDeviceInScope } from '@/lib/auth/device-scope';
import { createAuditLog } from '@/lib/audit';
import {
  matchPhotoFilename,
  saveDevicePhoto,
  type BulkPhotoDeviceCandidate,
  type BulkPhotoModelCandidate,
} from '@/lib/storage/device-photos';

export const dynamic = 'force-dynamic';

const PHOTO_EDITOR_ROLES = ['SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG'] as const;
const MAX_BATCH_FILES = 50;

export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth();
    await requireRole(...PHOTO_EDITOR_ROLES);

    const formData = await req.formData();
    const dryRun = formData.get('dryRun') === 'true';
    const files = formData
      .getAll('files')
      .filter((entry): entry is File => typeof entry === 'object' && entry !== null && 'arrayBuffer' in entry);

    if (files.length === 0) {
      return NextResponse.json({ error: 'No image files provided.' }, { status: 400 });
    }
    if (files.length > MAX_BATCH_FILES) {
      return NextResponse.json({ error: `Please upload at most ${MAX_BATCH_FILES} images at a time.` }, { status: 400 });
    }

    const scope = await getDeviceScopeContext(session);
    const allDevices = await db.query.devices.findMany({
      where: and(
        ...(scope.organizationId ? [eq(devices.organizationId, scope.organizationId)] : []),
        ne(devices.lifecycleStatus, 'archived'),
      ),
      columns: {
        id: true,
        organizationId: true,
        hospitalId: true,
        departmentId: true,
        assetNumber: true,
        name: true,
        deviceModelId: true,
        technicalSpecifications: true,
      },
    });
    const scopedDevices = allDevices.filter((d) => isDeviceInScope(d, scope));

    const deviceCandidates: BulkPhotoDeviceCandidate[] = scopedDevices.map((d) => {
      const specs = d.technicalSpecifications as Record<string, unknown> | null;
      return {
        id: d.id,
        assetNumber: d.assetNumber,
        name: d.name,
        deviceModelId: d.deviceModelId,
        expectedImageFile: typeof specs?.expectedImageFile === 'string' ? specs.expectedImageFile : null,
      };
    });

    const allModels = await db.query.deviceModels.findMany({
      where: and(
        ...(scope.organizationId ? [eq(deviceModels.organizationId, scope.organizationId)] : []),
        ne(deviceModels.status, 'archived'),
      ),
      with: { manufacturer: { columns: { name: true } } },
    });
    const modelCandidates: BulkPhotoModelCandidate[] = allModels.map((m) => ({
      id: m.id,
      modelName: m.modelName,
      modelNumber: m.modelNumber,
      manufacturerName: (m as any).manufacturer?.name ?? null,
    }));

    const deviceById = new Map(scopedDevices.map((d) => [d.id, d]));
    const modelById = new Map(allModels.map((m) => [m.id, m]));

    const results: Array<{
      fileName: string;
      status: 'matched' | 'saved' | 'unmatched' | 'error';
      targetKind?: 'device' | 'model';
      matchedBy?: string;
      targetLabel?: string;
      secondaryLabel?: string;
      error?: string;
    }> = [];

    for (const file of files) {
      const match = matchPhotoFilename(file.name, deviceCandidates, modelCandidates);
      if (match.kind === 'unmatched') {
        results.push({ fileName: file.name, status: 'unmatched', error: match.reason });
        continue;
      }

      if (dryRun) {
        results.push({
          fileName: file.name,
          status: 'matched',
          targetKind: match.kind,
          matchedBy: match.matchedBy,
          targetLabel: match.targetLabel,
          secondaryLabel: match.secondaryLabel,
        });
        continue;
      }

      try {
        const buffer = Buffer.from(await file.arrayBuffer());
        const saved = await saveDevicePhoto(match.kind, buffer);

        if (match.kind === 'device') {
          const dev = deviceById.get(match.targetId)!;
          await db.transaction(async (tx) => {
            await tx
              .update(deviceAttachments)
              .set({ archivedAt: new Date() })
              .where(
                and(
                  eq(deviceAttachments.deviceId, dev.id),
                  eq(deviceAttachments.documentCategory, 'photo'),
                  isNull(deviceAttachments.archivedAt),
                ),
              );
            await tx.insert(deviceAttachments).values({
              organizationId: dev.organizationId,
              deviceId: dev.id,
              documentCategory: 'photo',
              fileName: file.name.slice(0, 180),
              fileSize: saved.fileSize,
              mimeType: saved.mimeType,
              storageKey: saved.storageKey,
              visibility: 'public_department',
              uploadedByUserId: session.id,
            });
          });
        } else {
          const mod = modelById.get(match.targetId)!;
          await db
            .update(deviceModels)
            .set({ imageStorageKey: saved.storageKey })
            .where(eq(deviceModels.id, mod.id));
        }

        results.push({
          fileName: file.name,
          status: 'saved',
          targetKind: match.kind,
          matchedBy: match.matchedBy,
          targetLabel: match.targetLabel,
          secondaryLabel: match.secondaryLabel,
        });
      } catch (err: any) {
        results.push({
          fileName: file.name,
          status: 'error',
          targetKind: match.kind,
          targetLabel: match.targetLabel,
          error: err?.message || 'Failed to save image',
        });
      }
    }

    if (!dryRun) {
      const savedCount = results.filter((r) => r.status === 'saved').length;
      if (savedCount > 0) {
        await createAuditLog({
          action: 'CREATE',
          entityType: 'device_photos_bulk',
          entityId: scope.organizationId || session.id,
          actorId: session.id,
          organizationId: scope.organizationId || null,
          details: {
            totalFiles: files.length,
            savedCount,
            unmatchedCount: results.filter((r) => r.status === 'unmatched').length,
          },
        });
      }
    }

    return NextResponse.json({
      success: true,
      dryRun,
      total: results.length,
      matchedOrSaved: results.filter((r) => r.status === 'matched' || r.status === 'saved').length,
      unmatched: results.filter((r) => r.status === 'unmatched').length,
      errors: results.filter((r) => r.status === 'error').length,
      results,
    });
  } catch (error: any) {
    const status = getHttpStatusForError(error);
    return NextResponse.json({ error: error.message || 'Bulk photo upload failed' }, { status });
  }
}
