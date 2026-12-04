/**
 * Shared Client-Side User & Plan Data Service
 *
 * Provides:
 * 1. In-flight request deduplication: Multiple components mounting concurrently
 *    (e.g., Topbar, useFertilizerPlanner, AppShell) share a single HTTP request to /api/user.
 * 2. In-memory caching: Prevents redundant fetches on re-renders, route changes, or StrictMode mounts.
 * 3. Cache invalidation: Called on profile update, plan save/deletion, or logout.
 */

export interface UserProfile {
  id: string;
  username: string;
  email: string;
  role: string;
  isactive?: boolean;
  theme?: string;
  language?: string;
  state?: string;
  district?: string;
  city?: string;
  address?: string;
  user_image?: string;
  phone_nun?: string;
  phone_number?: string;
  createdAt?: string;
}

export interface UserApiResponse {
  success: boolean;
  user?: UserProfile;
  plans?: any[];
  error?: string;
}

let inFlightPromise: Promise<UserApiResponse | null> | null = null;
let cachedData: UserApiResponse | null = null;
let lastFetchTimestamp = 0;
const CACHE_TTL_MS = 60000; // 1 minute fresh cache

export async function fetchUserData(options?: { force?: boolean }): Promise<UserApiResponse | null> {
  if (typeof window === 'undefined') return null;

  const now = Date.now();
  if (!options?.force && cachedData && now - lastFetchTimestamp < CACHE_TTL_MS) {
    return cachedData;
  }

  if (!options?.force && inFlightPromise) {
    return inFlightPromise;
  }

  let requestPromise!: Promise<UserApiResponse | null>;
  requestPromise = (async () => {
    try {
      const res = await fetch('/api/user', {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        if (res.status === 401) {
          cachedData = null;
          lastFetchTimestamp = 0;
        }
        return null;
      }
      const data: UserApiResponse = await res.json();
      if (data && data.success) {
        cachedData = data;
        lastFetchTimestamp = Date.now();
        if (data.user) {
          try {
            localStorage.setItem('farmhub_user', JSON.stringify(data.user));
          } catch {}
        }
      }
      return data;
    } catch (err) {
      console.warn('[UserDataService] Failed to fetch /api/user:', err);
      return null;
    } finally {
      if (inFlightPromise === requestPromise) {
        inFlightPromise = null;
      }
    }
  })();

  inFlightPromise = requestPromise;
  return requestPromise;
}

export function invalidateUserDataCache(): void {
  cachedData = null;
  lastFetchTimestamp = 0;
  inFlightPromise = null;
}

export function updateCachedUserData(updater: (prev: UserApiResponse | null) => UserApiResponse | null): void {
  cachedData = updater(cachedData);
  lastFetchTimestamp = Date.now();
}

function getCookieValue(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const prefix = `${name}=`;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      const value = trimmed.slice(prefix.length).trim();
      if (value && value !== 'null' && value !== 'undefined') {
        return value;
      }
    }
  }
  return null;
}

/**
 * Clears client-side auth cookies, cached user profile, and in-memory state
 * when a session expires or fails server verification.
 */
export function clearStaleClientAuth(): void {
  if (typeof window === 'undefined') return;
  (window as any).__farmhubUserSynced = false;
  invalidateUserDataCache();
  document.cookie = 'farmhub_token=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT;';
  document.cookie = 'agripulse_token=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT;';
  try {
    localStorage.removeItem('farmhub_user');
    localStorage.removeItem('agripulse_user');
  } catch {}
}

/**
 * Checks synchronously whether the client currently holds a non-empty auth token cookie.
 * Never treats localStorage alone as authenticated (prevents /signin <-> / redirect loops after cookie expiry).
 */
export function isUserLoggedInClientSide(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const hasCookie =
      Boolean(getCookieValue('farmhub_token')) ||
      Boolean(getCookieValue('agripulse_token'));
    if (!hasCookie) {
      // Remove orphaned user metadata when no session cookie exists
      if (localStorage.getItem('farmhub_user') || localStorage.getItem('agripulse_user')) {
        clearStaleClientAuth();
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Verifies with the server before redirecting away from a public auth page,
 * preventing infinite redirect loops when a cookie is expired or DB-revoked.
 */
export async function verifyAuthenticatedRedirect(
  onVerified: () => void,
  signal?: AbortSignal
): Promise<void> {
  if (!isUserLoggedInClientSide()) return;
  try {
    const res = await fetch('/api/user', { cache: 'no-store', signal });
    if (signal?.aborted) return;
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data?.success) {
        onVerified();
        return;
      }
    }
    clearStaleClientAuth();
  } catch {
    // Ignore abort/network glitches; stay on auth page without triggering a reload loop
  }
}
