import { pool } from '@/lib/db';

export interface LiveGovSnapshotRecord<T> {
  payload: T;
  reportDate: string | null;
  updatedAt: Date;
}

let snapshotTableReady = false;

async function ensureLiveSnapshotsTable(): Promise<void> {
  if (snapshotTableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS live_gov_snapshots (
      cache_key TEXT PRIMARY KEY,
      payload JSONB NOT NULL,
      report_date TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  snapshotTableReady = true;
}

/**
 * Persists a freshly fetched live government API payload into Postgres
 * (Neon Postgres in production, local Postgres in dev) so stored data is always
 * populated from live fetches rather than static build-time files.
 */
export async function saveLiveGovSnapshot<T>(
  cacheKey: string,
  payload: T,
  reportDate?: string | null
): Promise<void> {
  try {
    await ensureLiveSnapshotsTable();
    await pool.query(
      `INSERT INTO live_gov_snapshots (cache_key, payload, report_date, updated_at)
       VALUES ($1, $2::jsonb, $3, NOW())
       ON CONFLICT (cache_key) DO UPDATE
       SET payload = EXCLUDED.payload,
           report_date = EXCLUDED.report_date,
           updated_at = NOW()`,
      [cacheKey, JSON.stringify(payload), reportDate ?? null]
    );
  } catch (err) {
    console.warn(`[liveGovCache] Failed to persist snapshot (${cacheKey}):`, err);
  }
}

/**
 * Loads the latest live-stored snapshot for a given cache key from Postgres.
 */
export async function loadLiveGovSnapshot<T>(
  cacheKey: string
): Promise<LiveGovSnapshotRecord<T> | null> {
  try {
    await ensureLiveSnapshotsTable();
    const res = await pool.query<{
      payload: T;
      report_date: string | null;
      updated_at: Date;
    }>(
      'SELECT payload, report_date, updated_at FROM live_gov_snapshots WHERE cache_key = $1 LIMIT 1',
      [cacheKey]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      payload: row.payload,
      reportDate: row.report_date,
      updatedAt: new Date(row.updated_at),
    };
  } catch (err) {
    console.warn(`[liveGovCache] Failed to load snapshot (${cacheKey}):`, err);
    return null;
  }
}

/**
 * Fetches an external endpoint without Next/CDN caching, applying a per-attempt
 * timeout and retrying transient network or 5xx failures.
 */
export async function fetchLiveWithRetry(
  url: string,
  init: RequestInit = {},
  timeoutMs = 15000,
  retries = 1
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...init,
        cache: 'no-store',
        signal: controller.signal,
      });
      if (res.status >= 500 && attempt < retries) {
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Live upstream request failed');
}
