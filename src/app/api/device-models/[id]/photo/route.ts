import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { deviceModels } from '@/lib/db/schema';
import { getHttpStatusForError, requireAuth, requireRole } from '@/lib/auth/rbac';
import { createAuditLog } from '@/lib/audit';
import { readDevicePhoto, saveDevicePhoto } from '@/lib/storage/device-photos';

export const dynamic = 'force-dynamic';

const PHOTO_EDITOR_ROLES = ['SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG'] as const;

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireAuth();
    const { id: modelId } = await params;

    const model = await db.query.deviceModels.findFirst({
      where: eq(deviceModels.id, modelId),
      columns: { id: true, organizationId: true, imageStorageKey: true },
    });
    if (!model || !model.imageStorageKey) {
      return NextResponse.json({ error: 'Model photo not found' }, { status: 404 });
    }

    if (
      !session.roles.includes('SYS_ADMIN') &&
      session.organizationId &&
      model.organizationId !== session.organizationId
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const photo = await readDevicePhoto(model.imageStorageKey);
    if (!photo) {
      return NextResponse.json({ error: 'Model photo file missing' }, { status: 404 });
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
    return NextResponse.json({ error: error.message || 'Failed to read model photo' }, { status });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireAuth();
    await requireRole(...PHOTO_EDITOR_ROLES);
    const { id: modelId } = await params;

    const model = await db.query.deviceModels.findFirst({
      where: eq(deviceModels.id, modelId),
    });
    if (!model) {
      return NextResponse.json({ error: 'Model not found' }, { status: 404 });
    }
    if (
      !session.roles.includes('SYS_ADMIN') &&
      session.organizationId &&
      model.organizationId !== session.organizationId
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    if (!file) {
      return NextResponse.json({ error: 'No image file provided' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    let saved: { storageKey: string; mimeType: string; fileSize: number };
    try {
      saved = await saveDevicePhoto('model', buffer);
    } catch (validationErr: any) {
      return NextResponse.json({ error: validationErr.message || 'Invalid image' }, { status: 400 });
    }

    await db.transaction(async (tx) => {
      await tx
        .update(deviceModels)
        .set({ imageStorageKey: saved.storageKey })
        .where(eq(deviceModels.id, modelId));

      await createAuditLog(tx, {
        action: 'UPDATE',
        entityType: 'device_model',
        entityId: modelId,
        actorId: session.id,
        organizationId: model.organizationId,
        details: { imageUpdated: true, fileName: file.name },
      });
    });

    return NextResponse.json({
      success: true,
      url: `/api/device-models/${modelId}/photo?v=${encodeURIComponent(saved.storageKey)}`,
      storageKey: saved.storageKey,
    });
  } catch (error: any) {
    const status = getHttpStatusForError(error);
    return NextResponse.json({ error: error.message || 'Model photo upload failed' }, { status });
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireAuth();
    await requireRole(...PHOTO_EDITOR_ROLES);
    const { id: modelId } = await params;

    const model = await db.query.deviceModels.findFirst({
      where: eq(deviceModels.id, modelId),
    });
    if (!model) {
      return NextResponse.json({ error: 'Model not found' }, { status: 404 });
    }
    if (
      !session.roles.includes('SYS_ADMIN') &&
      session.organizationId &&
      model.organizationId !== session.organizationId
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await db.transaction(async (tx) => {
      await tx
        .update(deviceModels)
        .set({ imageStorageKey: null })
        .where(eq(deviceModels.id, modelId));

      await createAuditLog(tx, {
        action: 'ARCHIVE',
        entityType: 'device_model',
        entityId: modelId,
        actorId: session.id,
        organizationId: model.organizationId,
        details: { imageRemoved: true },
      });
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    const status = getHttpStatusForError(error);
    return NextResponse.json({ error: error.message || 'Failed to remove model photo' }, { status });
  }
}
