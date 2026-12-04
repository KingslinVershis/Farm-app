import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { pool, ensureUserImageColumn } from '@/lib/db';
import { getServerAuthenticatedUser } from '@/lib/serverAuth';
import {
  USER_AVATAR_FOLDER,
  deleteImageFromCloudinary,
  extractCloudinaryPublicId,
  uploadImageToCloudinary,
} from '@/lib/cloudinary';

export const dynamic = 'force-dynamic';

/**
 * POST /api/user/avatar
 * Uploads image to Cloudinary (when binary/base64 provided) or persists user_image,
 * updates users_table.user_image, and deletes any replaced Cloudinary avatar.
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
    let avatarUrl = '';

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;

      if (!file) {
        return NextResponse.json(
          { success: false, error: 'No image file uploaded' },
          { status: 400 }
        );
      }

      // Validate file type
      if (!file.type.startsWith('image/')) {
        return NextResponse.json(
          { success: false, error: 'Only image files (JPEG, PNG, WEBP, GIF) are allowed' },
          { status: 400 }
        );
      }

      // Limit file size to 5MB
      if (file.size > 5 * 1024 * 1024) {
        return NextResponse.json(
          { success: false, error: 'File size must not exceed 5MB' },
          { status: 400 }
        );
      }

      const bytes = await file.arrayBuffer();
      const buffer = Buffer.from(bytes);
      const uploaded = await uploadImageToCloudinary(buffer, file.type, {
        folder: USER_AVATAR_FOLDER,
        publicId: `avatar-${userId}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      });
      avatarUrl = uploaded.url;
    } else {
      // JSON body
      const body = await req.json().catch(() => ({}));
      if (body.user_image) {
        avatarUrl = String(body.user_image).trim();
      } else if (body.imageBase64) {
        const matches = String(body.imageBase64).match(/^data:(image\/[a-zA-Z0-9]+);base64,(.+)$/);
        if (matches) {
          const buffer = Buffer.from(matches[2], 'base64');
          const uploaded = await uploadImageToCloudinary(buffer, matches[1], {
            folder: USER_AVATAR_FOLDER,
            publicId: `avatar-${userId}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
          });
          avatarUrl = uploaded.url;
        } else {
          avatarUrl = String(body.imageBase64);
        }
      } else {
        return NextResponse.json(
          { success: false, error: 'No avatar image or data provided' },
          { status: 400 }
        );
      }
    }

    await ensureUserImageColumn();
    const existingRes = await pool
      .query('SELECT user_image FROM users_table WHERE id::text = $1 LIMIT 1', [userId])
      .catch(() => null);
    const previousAvatarUrl: string | null = existingRes?.rows?.[0]?.user_image || null;

    // Update users_table in PostgreSQL
    const updateResult = await pool.query(
      `UPDATE users_table
       SET user_image = $1, updated_at = NOW()
       WHERE id::text = $2
       RETURNING id, username, email, role, user_image`,
      [avatarUrl, userId]
    );

    if (previousAvatarUrl && previousAvatarUrl !== avatarUrl) {
      const oldPublicId = extractCloudinaryPublicId(previousAvatarUrl);
      if (oldPublicId && oldPublicId.startsWith(`${USER_AVATAR_FOLDER}/`)) {
        await deleteImageFromCloudinary(oldPublicId).catch(() => {});
      }
    }

    return NextResponse.json({
      success: true,
      user_image: avatarUrl,
      user: updateResult.rows[0],
    });
  } catch (err: any) {
    console.error('[API /api/user/avatar] Error uploading avatar:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to upload user avatar' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/user/avatar
 * Removes the user's avatar from users_table.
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
    await ensureUserImageColumn();
    const existingRes = await pool
      .query('SELECT user_image FROM users_table WHERE id::text = $1 LIMIT 1', [userId])
      .catch(() => null);
    const previousAvatarUrl: string | null = existingRes?.rows?.[0]?.user_image || null;

    await pool.query(
      `UPDATE users_table
       SET user_image = NULL, updated_at = NOW()
       WHERE id::text = $1`,
      [userId]
    );

    if (previousAvatarUrl) {
      const oldPublicId = extractCloudinaryPublicId(previousAvatarUrl);
      if (oldPublicId && oldPublicId.startsWith(`${USER_AVATAR_FOLDER}/`)) {
        await deleteImageFromCloudinary(oldPublicId).catch(() => {});
      }
    }

    return NextResponse.json({
      success: true,
      user_image: null,
    });
  } catch (err: any) {
    console.error('[API DELETE /api/user/avatar] Error removing avatar:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to remove avatar' },
      { status: 500 }
    );
  }
}

