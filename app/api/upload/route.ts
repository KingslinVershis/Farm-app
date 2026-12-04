import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { pool, ensureUserImageColumn } from '@/lib/db';
import { getServerAuthenticatedUser } from '@/lib/serverAuth';
import {
  USER_AVATAR_FOLDER,
  deleteImageFromCloudinary,
  extractCloudinaryPublicId,
  isOwnedUserAvatarPublicId,
  uploadImageToCloudinary,
} from '@/lib/cloudinary';

export const dynamic = 'force-dynamic';

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

async function authorizeAndDeleteAsset(userId: string, rawPublicId?: string | null, rawUrl?: string | null) {
  let targetPublicId = rawPublicId?.trim() || '';
  if (!targetPublicId && rawUrl) {
    targetPublicId = extractCloudinaryPublicId(rawUrl) || '';
  }
  if (!targetPublicId) {
    return NextResponse.json({ success: false, error: 'Missing image publicId or url' }, { status: 400 });
  }

  let isAuthorized = isOwnedUserAvatarPublicId(targetPublicId, userId);

  if (!isAuthorized) {
    await ensureUserImageColumn().catch(() => {});
    const dbRes = await pool
      .query('SELECT user_image FROM users_table WHERE id::text = $1 LIMIT 1', [userId])
      .catch(() => null);
    const savedAvatarUrl = dbRes?.rows?.[0]?.user_image;
    const savedPublicId = extractCloudinaryPublicId(savedAvatarUrl);
    if (savedPublicId && savedPublicId === targetPublicId) {
      isAuthorized = true;
    }
  }

  if (!isAuthorized) {
    return NextResponse.json({ success: false, error: 'Forbidden asset deletion' }, { status: 403 });
  }

  await deleteImageFromCloudinary(targetPublicId);
  return NextResponse.json({ success: true, deleted: targetPublicId });
}

/**
 * POST /api/upload
 * - multipart/form-data: uploads image buffer to Cloudinary and returns { success, url, publicId } without touching DB.
 * - JSON/Beacon ({ action: 'delete', publicId, url }): removes an unsaved or owned Cloudinary image cleanly.
 */
export async function POST(req: NextRequest) {
  try {
    const authUser = await getServerAuthenticatedUser(req);
    if (!authUser || !authUser.id) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Valid authentication required' },
        { status: 401 }
      );
    }

    const userId = String(authUser.id);
    const contentType = req.headers.get('content-type') || '';

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;

      if (!file) {
        return NextResponse.json({ success: false, error: 'No image file uploaded' }, { status: 400 });
      }

      if (!file.type.startsWith('image/')) {
        return NextResponse.json(
          { success: false, error: 'Only image files (JPEG, PNG, WEBP, GIF) are allowed' },
          { status: 400 }
        );
      }

      if (file.size > MAX_FILE_SIZE_BYTES) {
        return NextResponse.json(
          { success: false, error: 'File size must not exceed 5MB' },
          { status: 400 }
        );
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const uniquePublicId = `avatar-${userId}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

      const uploaded = await uploadImageToCloudinary(buffer, file.type, {
        folder: USER_AVATAR_FOLDER,
        publicId: uniquePublicId,
      });

      return NextResponse.json({
        success: true,
        url: uploaded.url,
        publicId: uploaded.publicId,
      });
    }

    // Handle navigator.sendBeacon / JSON delete requests on page refresh or cleanup
    const rawText = await req.text().catch(() => '');
    let body: Record<string, any> = {};
    try {
      body = rawText ? JSON.parse(rawText) : {};
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid upload request payload' }, { status: 400 });
    }

    if (body?.action === 'delete') {
      return await authorizeAndDeleteAsset(userId, body.publicId, body.url);
    }

    return NextResponse.json({ success: false, error: 'Unsupported upload action' }, { status: 400 });
  } catch (err: any) {
    console.error('[API /api/upload POST error]:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to upload image' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/upload?publicId=... or JSON body { publicId, url }
 * Deletes an uploaded Cloudinary avatar owned by the authenticated user.
 */
export async function DELETE(req: NextRequest) {
  try {
    const authUser = await getServerAuthenticatedUser(req);
    if (!authUser || !authUser.id) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Valid authentication required' },
        { status: 401 }
      );
    }

    const userId = String(authUser.id);
    const { searchParams } = new URL(req.url);
    let publicId = searchParams.get('publicId');
    let url = searchParams.get('url');

    if (!publicId && !url) {
      const body = await req.json().catch(() => null);
      publicId = body?.publicId || null;
      url = body?.url || null;
    }

    return await authorizeAndDeleteAsset(userId, publicId, url);
  } catch (err: any) {
    console.error('[API /api/upload DELETE error]:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to delete uploaded image' },
      { status: 500 }
    );
  }
}
