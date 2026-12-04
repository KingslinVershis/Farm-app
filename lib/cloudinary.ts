import crypto from 'crypto';

interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export const USER_AVATAR_FOLDER = 'farm-app/avatars';

/**
 * Parses Cloudinary credentials from CLOUDINARY_URL or split CLOUDINARY_* env vars.
 */
export function getCloudinaryConfig(): CloudinaryConfig | null {
  const cloudinaryUrl = process.env.CLOUDINARY_URL?.trim();
  if (cloudinaryUrl) {
    try {
      const parsed = new URL(cloudinaryUrl);
      const cloudName = parsed.hostname;
      const apiKey = decodeURIComponent(parsed.username);
      const apiSecret = decodeURIComponent(parsed.password);
      if (cloudName && apiKey && apiSecret) {
        return { cloudName, apiKey, apiSecret };
      }
    } catch {
      // Fall through to split env vars
    }
  }

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();

  if (cloudName && apiKey && apiSecret) {
    return { cloudName, apiKey, apiSecret };
  }

  return null;
}

function signCloudinaryParams(params: Record<string, string | number>, apiSecret: string): string {
  const sortedQuery = Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== null && params[key] !== '')
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');

  return crypto
    .createHash('sha1')
    .update(`${sortedQuery}${apiSecret}`)
    .digest('hex');
}

/**
 * Extracts a Cloudinary public_id from a res.cloudinary.com URL (for this cloud or any matching upload URL).
 */
export function extractCloudinaryPublicId(imageUrl?: string | null): string | null {
  if (!imageUrl || typeof imageUrl !== 'string') return null;
  try {
    const parsed = new URL(imageUrl.trim());
    if (!parsed.hostname.endsWith('res.cloudinary.com')) return null;

    const marker = '/image/upload/';
    const idx = parsed.pathname.indexOf(marker);
    if (idx === -1) return null;

    let remainder = parsed.pathname.slice(idx + marker.length);
    const segments = remainder.split('/').filter(Boolean);
    if (segments.length === 0) return null;

    // Strip optional transformation segments and version prefix (e.g., v1795773768)
    while (segments.length > 1 && !/^v\d+$/.test(segments[0]) && segments[0].includes(',')) {
      segments.shift();
    }
    if (segments.length > 0 && /^v\d+$/.test(segments[0])) {
      segments.shift();
    }
    if (segments.length === 0) return null;

    const joined = segments.join('/');
    return joined.replace(/\.[a-zA-Z0-9]+$/, '');
  } catch {
    return null;
  }
}

/**
 * Verifies a Cloudinary publicId belongs to the authenticated user's avatar prefix.
 */
export function isOwnedUserAvatarPublicId(publicId: string, userId: string): boolean {
  const cleanId = publicId.trim();
  return cleanId.startsWith(`${USER_AVATAR_FOLDER}/avatar-${userId}-`);
}

/**
 * Uploads an image Buffer to Cloudinary via signed upload REST API.
 */
export async function uploadImageToCloudinary(
  buffer: Buffer,
  mimeType: string,
  options: { folder?: string; publicId: string }
): Promise<{ url: string; publicId: string }> {
  const config = getCloudinaryConfig();
  if (!config) {
    throw new Error('Cloudinary is not configured. Please set CLOUDINARY_URL.');
  }

  const folder = options.folder || USER_AVATAR_FOLDER;
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams(
    {
      folder,
      public_id: options.publicId,
      timestamp,
    },
    config.apiSecret
  );

  const formData = new FormData();
  const ext = mimeType.split('/')[1]?.replace(/[^a-zA-Z0-9]/g, '') || 'jpg';
  const uint8 = new Uint8Array(buffer);
  formData.append('file', new Blob([uint8], { type: mimeType }), `${options.publicId}.${ext}`);
  formData.append('folder', folder);
  formData.append('public_id', options.publicId);
  formData.append('timestamp', String(timestamp));
  formData.append('api_key', config.apiKey);
  formData.append('signature', signature);

  const uploadEndpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/upload`;
  const res = await fetch(uploadEndpoint, {
    method: 'POST',
    body: formData,
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.secure_url || !data?.public_id) {
    const errMsg = data?.error?.message || `Cloudinary upload failed (HTTP ${res.status})`;
    throw new Error(errMsg);
  }

  return {
    url: String(data.secure_url),
    publicId: String(data.public_id),
  };
}

/**
 * Deletes an image from Cloudinary by publicId or res.cloudinary.com URL.
 */
export async function deleteImageFromCloudinary(publicIdOrUrl: string): Promise<boolean> {
  const config = getCloudinaryConfig();
  if (!config || !publicIdOrUrl) return false;

  const publicId = publicIdOrUrl.startsWith('http')
    ? extractCloudinaryPublicId(publicIdOrUrl)
    : publicIdOrUrl.trim();

  if (!publicId) return false;

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams(
    {
      public_id: publicId,
      timestamp,
    },
    config.apiSecret
  );

  const body = new URLSearchParams({
    public_id: publicId,
    timestamp: String(timestamp),
    api_key: config.apiKey,
    signature,
  });

  const destroyEndpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/destroy`;
  const res = await fetch(destroyEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = await res.json().catch(() => null);
  return Boolean(res.ok && (data?.result === 'ok' || data?.result === 'not found'));
}
