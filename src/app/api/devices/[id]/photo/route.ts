import { NextRequest, NextResponse } from 'next/server';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/lib/db';
import { devices, deviceAttachments, deviceModels } from '@/lib/db/schema';
import { getHttpStatusForError, requireAuth, requireRole } from '@/lib/auth/rbac';
import { getDeviceScopeContext, isDeviceInScope } from '@/lib/auth/device-scope';
import { createAuditLog } from '@/lib/audit';
import { saveDevicePhoto } from '@/lib/storage/device-photos';

export const dynamic = 'force-dynamic';

const PHOTO_EDITOR_ROLES = ['SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG'] as const;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireAuth();
    await requireRole(...PHOTO_EDITOR_ROLES);

    const { id: deviceId } = await params;
    const device = await db.query.devices.findFirst({
      where: eq(devices.id, deviceId),
      columns: {
        id: true,
        organizationId: true,
        hospitalId: true,
        departmentId: true,
        deviceModelId: true,
        name: true,
        assetNumber: true,
      },
    });
    if (!device) {
      return NextResponse.json({ error: 'Device not found' }, { status: 404 });
    }

    const scope = await getDeviceScopeContext(session);
    if (!isDeviceInScope(device, scope)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const saveAsModelPhoto = formData.get('saveAsModelPhoto') === 'true';

    if (!file) {
      return NextResponse.json({ error: 'No image file provided' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const targetKind = saveAsModelPhoto && device.deviceModelId ? 'model' : 'device';

    let saved: { storageKey: string; mimeType: string; fileSize: number };
    try {
      saved = await saveDevicePhoto(targetKind, buffer);
    } catch (validationErr: any) {
      return NextResponse.json({ error: validationErr.message || 'Invalid image' }, { status: 400 });
    }

    if (targetKind === 'model' && device.deviceModelId) {
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(deviceModels)
          .set({ imageStorageKey: saved.storageKey })
          .where(
            and(
              eq(deviceModels.id, device.deviceModelId!),
              eq(deviceModels.organizationId, device.organizationId),
            ),
          )
          .returning();

        await createAuditLog(tx, {
          action: 'UPDATE',
          entityType: 'device_model',
          entityId: device.deviceModelId!,
          actorId: session.id,
          organizationId: device.organizationId,
          hospitalId: device.hospitalId,
          details: { imageUpdated: true, fileName: file.name, fromDeviceId: device.id },
        });
        return row;
      });

      return NextResponse.json({
        success: true,
        source: 'model',
        url: `/api/device-models/${updated.id}/photo?v=${encodeURIComponent(saved.storageKey)}`,
        storageKey: saved.storageKey,
      });
    }

    // Unit-specific photo stored in existing `device_attachments` table
    const attachment = await db.transaction(async (tx) => {
      // Soft-archive previous active unit photo(s) to preserve audit traceability
      await tx
        .update(deviceAttachments)
        .set({ archivedAt: new Date() })
        .where(
          and(
            eq(deviceAttachments.deviceId, device.id),
            eq(deviceAttachments.documentCategory, 'photo'),
            isNull(deviceAttachments.archivedAt),
          ),
        );

      const [created] = await tx
        .insert(deviceAttachments)
        .values({
          organizationId: device.organizationId,
          deviceId: device.id,
          documentCategory: 'photo',
          fileName: (file.name || `${device.assetNumber}.jpg`).slice(0, 180),
          fileSize: saved.fileSize,
          mimeType: saved.mimeType,
          storageKey: saved.storageKey,
          visibility: 'public_department',
          uploadedByUserId: session.id,
        })
        .returning();

      await createAuditLog(tx, {
        action: 'CREATE',
        entityType: 'device_photo',
        entityId: created.id,
        actorId: session.id,
        organizationId: device.organizationId,
        hospitalId: device.hospitalId,
        details: { deviceId: device.id, assetNumber: device.assetNumber, fileName: created.fileName },
      });

      return created;
    });

    return NextResponse.json({
      success: true,
      source: 'unit',
      attachmentId: attachment.id,
      url: `/api/devices/${device.id}/photo/${attachment.id}?v=${encodeURIComponent(attachment.storageKey)}`,
      fileName: attachment.fileName,
    });
  } catch (error: any) {
    const status = getHttpStatusForError(error);
    return NextResponse.json({ error: error.message || 'Upload failed' }, { status });
  }
}
