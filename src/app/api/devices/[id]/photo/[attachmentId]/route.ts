import { NextRequest, NextResponse } from 'next/server';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/lib/db';
import { devices, deviceAttachments } from '@/lib/db/schema';
import { getHttpStatusForError, requireAuth, requireRole } from '@/lib/auth/rbac';
import { getDeviceScopeContext, isDeviceInScope } from '@/lib/auth/device-scope';
import { createAuditLog } from '@/lib/audit';
import { readDevicePhoto } from '@/lib/storage/device-photos';

export const dynamic = 'force-dynamic';

const PHOTO_EDITOR_ROLES = ['SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG'] as const;

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; attachmentId: string }> },
) {
  try {
    const session = await requireAuth();
    const { id: deviceId, attachmentId } = await params;

    const device = await db.query.devices.findFirst({
      where: eq(devices.id, deviceId),
      columns: { id: true, organizationId: true, hospitalId: true, departmentId: true },
    });
    if (!device) {
      return NextResponse.json({ error: 'Device not found' }, { status: 404 });
    }

    const scope = await getDeviceScopeContext(session);
    if (!isDeviceInScope(device, scope)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const attachment = await db.query.deviceAttachments.findFirst({
      where: and(
        eq(deviceAttachments.id, attachmentId),
        eq(deviceAttachments.deviceId, deviceId),
        eq(deviceAttachments.documentCategory, 'photo'),
        isNull(deviceAttachments.archivedAt),
      ),
    });
    if (!attachment) {
      return NextResponse.json({ error: 'Photo not found' }, { status: 404 });
    }

    const photo = await readDevicePhoto(attachment.storageKey);
    if (!photo) {
      return NextResponse.json({ error: 'Photo file missing' }, { status: 404 });
    }

    return new NextResponse(new Uint8Array(photo.buffer), {
      headers: {
        'Content-Type': photo.mimeType,
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error: any) {
    const status = getHttpStatusForError(error);
    return NextResponse.json({ error: error.message || 'Failed to read photo' }, { status });
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; attachmentId: string }> },
) {
  try {
    const session = await requireAuth();
    await requireRole(...PHOTO_EDITOR_ROLES);
    const { id: deviceId, attachmentId } = await params;

    const device = await db.query.devices.findFirst({
      where: eq(devices.id, deviceId),
      columns: { id: true, organizationId: true, hospitalId: true, departmentId: true },
    });
    if (!device) {
      return NextResponse.json({ error: 'Device not found' }, { status: 404 });
    }

    const scope = await getDeviceScopeContext(session);
    if (!isDeviceInScope(device, scope)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const [archived] = await db.transaction(async (tx) => {
      const updated = await tx
        .update(deviceAttachments)
        .set({ archivedAt: new Date() })
        .where(
          and(
            eq(deviceAttachments.id, attachmentId),
            eq(deviceAttachments.deviceId, deviceId),
            eq(deviceAttachments.documentCategory, 'photo'),
            isNull(deviceAttachments.archivedAt),
          ),
        )
        .returning();

      if (updated[0]) {
        await createAuditLog(tx, {
          action: 'ARCHIVE',
          entityType: 'device_photo',
          entityId: attachmentId,
          actorId: session.id,
          organizationId: device.organizationId,
          hospitalId: device.hospitalId,
          details: { deviceId, fileName: updated[0].fileName },
        });
      }
      return updated;
    });

    if (!archived) {
      return NextResponse.json({ error: 'Photo not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    const status = getHttpStatusForError(error);
    return NextResponse.json({ error: error.message || 'Failed to remove photo' }, { status });
  }
}
