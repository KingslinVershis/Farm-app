import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import * as cheerio from 'cheerio';
import { pool } from '@/lib/db';
import { fetchLiveWithRetry, loadLiveGovSnapshot, saveLiveGovSnapshot } from '@/lib/liveGovCache';
import { getServerAuthenticatedUser, clearAuthCookies } from '@/lib/serverAuth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 30;

export interface CropHealthRecord {
  id: string;
  slNo: string;
  crop: string;
  nameEn: string;
  nameTa: string;
  controlMessage: string;
  controlMessageEn?: string;
}

export interface CropHealthApiResponse {
  success: boolean;
  type: 'disease' | 'pest';
  crops: string[];
  records: CropHealthRecord[];
  total: number;
  error?: string;
}

const UPSTREAM_URLS: Record<'disease' | 'pest', string> = {
  disease: 'https://www.tnagrisnet.tn.gov.in/home/disDetails/en',
  pest: 'https://www.tnagrisnet.tn.gov.in/home/pestDetails/en',
};

const UPSTREAM_TIMEOUT_MS = 15000;
const CROP_CACHE_TTL_MS = 2 * 60 * 1000; // 2 min live cache

function isMostlyTamil(str?: string): boolean {
  if (!str) return false;
  const tamilCount = (str.match(/[\u0B80-\u0BFF]/g) || []).length;
  return tamilCount > 10;
}

function hashTranslationKey(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

function parseCropHealthHtml(html: string, type: 'disease' | 'pest'): CropHealthRecord[] {
  const $ = cheerio.load(html);
  const records: CropHealthRecord[] = [];

  $('table#example tbody tr').each((idx, row) => {
    const tds = $(row).find('td');
    if (tds.length < 4) return;

    const slNo = tds.eq(0).text().trim() || String(idx + 1);
    const crop = tds.eq(1).text().replace(/\s+/g, ' ').trim();

    const nameCell = tds.eq(2).clone();
    const nameTa = nameCell.find('span').text().replace(/\s+/g, ' ').trim();
    nameCell.find('span').remove();
    const nameEn = nameCell.text().replace(/\s+/g, ' ').trim();

    const rawMsgHtml = tds.eq(3).html() || '';
    const withNewlines = rawMsgHtml.replace(/<br\s*\/?>/gi, '\n');
    const controlMessage = cheerio
      .load(`<div>${withNewlines}</div>`)('div')
      .text()
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n');

    if (!crop && !nameEn && !controlMessage) return;

    records.push({
      id: `${type}-${slNo}-${idx}`,
      slNo,
      crop,
      nameEn,
      nameTa,
      controlMessage,
    });
  });

  return records;
}

let translationsTableReady = false;

async function ensureTranslationsTable(): Promise<void> {
  if (translationsTableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS crop_health_translations (
      source_hash TEXT PRIMARY KEY,
      translated_en TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  translationsTableReady = true;
}

const translationMemoryCache = new Map<string, string>();

async function loadDbTranslations(hashes: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (hashes.length === 0) return result;
  try {
    await ensureTranslationsTable();
    const res = await pool.query<{ source_hash: string; translated_en: string }>(
      'SELECT source_hash, translated_en FROM crop_health_translations WHERE source_hash = ANY($1)',
      [hashes]
    );
    for (const row of res.rows) {
      if (row.translated_en && !isMostlyTamil(row.translated_en)) {
        result.set(row.source_hash, row.translated_en);
      }
    }
  } catch (err) {
    console.warn('[crop-health] DB translation lookup skipped:', err);
  }
  return result;
}

async function saveDbTranslations(entries: Array<{ hash: string; translatedEn: string }>): Promise<void> {
  if (entries.length === 0) return;
  try {
    await ensureTranslationsTable();
    const hashes = entries.map((e) => e.hash);
    const translations = entries.map((e) => e.translatedEn);
    await pool.query(
      `INSERT INTO crop_health_translations (source_hash, translated_en, updated_at)
       SELECT UNNEST($1::text[]), UNNEST($2::text[]), NOW()
       ON CONFLICT (source_hash) DO UPDATE
       SET translated_en = EXCLUDED.translated_en, updated_at = NOW()`,
      [hashes, translations]
    );
  } catch (err) {
    console.warn('[crop-health] DB translation persist skipped:', err);
  }
}

async function translateChunkWithPost(slice: { index: number; text: string }[]): Promise<string[]> {
  const combined = slice.map((item) => item.text.replace(/\r?\n+/g, ' ')).join(' \n###\n ');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=ta&tl=en&dt=t', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: 'q=' + encodeURIComponent(combined),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const raw = (json?.[0] || []).map((x: any) => x?.[0] || '').join('');
    const split = raw.split(/\s*###\s*/);
    if (split.length === slice.length) {
      return split.map((s: string) => s.replace(/###/g, '').trim());
    }
    return slice.map((item, idx) => (split[idx] ? split[idx].replace(/###/g, '').trim() : item.text));
  } catch {
    clearTimeout(timeout);
    return slice.map((item) => item.text);
  }
}

async function batchTranslateTamilToEnglish(texts: string[]): Promise<string[]> {
  const results: string[] = new Array(texts.length);
  const toResolve: Array<{ index: number; text: string; hash: string }> = [];

  texts.forEach((text, i) => {
    const trimmed = (text || '').trim();
    if (!trimmed) {
      results[i] = '';
      return;
    }
    const hash = hashTranslationKey(trimmed);
    if (translationMemoryCache.has(hash)) {
      results[i] = translationMemoryCache.get(hash)!;
    } else {
      toResolve.push({ index: i, text: trimmed, hash });
    }
  });

  if (toResolve.length === 0) return results;

  // Check dynamically persisted DB translations first
  const uniqueHashes = Array.from(new Set(toResolve.map((item) => item.hash)));
  const dbMap = await loadDbTranslations(uniqueHashes);

  const missingFromDb: Array<{ index: number; text: string; hash: string }> = [];
  for (const item of toResolve) {
    const dbVal = dbMap.get(item.hash);
    if (dbVal) {
      translationMemoryCache.set(item.hash, dbVal);
      results[item.index] = dbVal;
    } else {
      missingFromDb.push(item);
    }
  }

  if (missingFromDb.length === 0) return results;

  // Dynamically translate remaining Tamil advisories via Google Translate
  const CHUNK_SIZE = 15;
  const chunks: Array<Array<{ index: number; text: string; hash: string }>> = [];
  for (let i = 0; i < missingFromDb.length; i += CHUNK_SIZE) {
    chunks.push(missingFromDb.slice(i, i + CHUNK_SIZE));
  }

  const newlyTranslated: Array<{ hash: string; translatedEn: string }> = [];
  const seenNewHashes = new Set<string>();
  const CONCURRENCY = 6;

  for (let i = 0; i < chunks.length; i += CONCURRENCY) {
    const batch = chunks.slice(i, i + CONCURRENCY);
    const batchResults = await Promise.all(batch.map((chunk) => translateChunkWithPost(chunk)));

    batch.forEach((chunk, bIdx) => {
      const translatedChunk = batchResults[bIdx];
      chunk.forEach((item, cIdx) => {
        const trans = (translatedChunk[cIdx] || '').trim();
        if (trans && !isMostlyTamil(trans)) {
          translationMemoryCache.set(item.hash, trans);
          results[item.index] = trans;
          if (!seenNewHashes.has(item.hash)) {
            seenNewHashes.add(item.hash);
            newlyTranslated.push({ hash: item.hash, translatedEn: trans });
          }
        } else {
          results[item.index] = '';
        }
      });
    });
  }

  await saveDbTranslations(newlyTranslated);
  return results;
}

async function fetchLiveHtml(url: string): Promise<string> {
  const res = await fetchLiveWithRetry(
    url,
    {
      headers: {
        Accept: 'text/html,application/xhtml+xml,*/*',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
    },
    UPSTREAM_TIMEOUT_MS,
    1
  );
  if (!res.ok) {
    throw new Error(`TNAGRISNET responded with HTTP ${res.status}`);
  }
  return await res.text();
}

const cropHealthCache = new Map<string, { data: CropHealthApiResponse; timestamp: number }>();

export async function GET(req: NextRequest) {
  const authUser = await getServerAuthenticatedUser(req);
  if (!authUser?.id) {
    const res = NextResponse.json(
      { success: false, error: 'Session invalidated or expired', code: 'SESSION_INVALIDATED' },
      { status: 401 }
    );
    clearAuthCookies(res);
    return res;
  }

  const rawType = req.nextUrl.searchParams.get('type');
  const type: 'disease' | 'pest' = rawType === 'pest' ? 'pest' : 'disease';

  try {
    const cached = cropHealthCache.get(type);
    const validTranslatedCount =
      cached?.data?.records?.filter((r) => r.controlMessageEn && !isMostlyTamil(r.controlMessageEn)).length || 0;
    const isCacheValid =
      cached &&
      cached.data?.records?.length > 0 &&
      validTranslatedCount >= Math.floor(cached.data.records.length * 0.8) &&
      Date.now() - cached.timestamp < CROP_CACHE_TTL_MS;

    if (isCacheValid) {
      return NextResponse.json(cached.data, {
        headers: {
          'X-Cache': 'HIT',
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
        },
      });
    }

    const html = await fetchLiveHtml(UPSTREAM_URLS[type]);
    const records = parseCropHealthHtml(html, type);
    if (records.length === 0) {
      throw new Error('Upstream TNAGRISNET crop health table returned 0 records.');
    }

    const crops = Array.from(new Set(records.map((r) => r.crop).filter(Boolean)));

    // Dynamically populate English translations (from Postgres live cache + Google Translate)
    const textsToTranslate = records.map((r) => r.controlMessage);
    const translatedList = await batchTranslateTamilToEnglish(textsToTranslate);
    records.forEach((r, idx) => {
      const trans = translatedList[idx];
      if (trans && !isMostlyTamil(trans)) {
        r.controlMessageEn = trans;
      }
    });

    const payload: CropHealthApiResponse = {
      success: true,
      type,
      crops,
      records,
      total: records.length,
    };

    cropHealthCache.set(type, { data: payload, timestamp: Date.now() });
    await saveLiveGovSnapshot(`crop_health:${type}`, payload);

    return NextResponse.json(payload, {
      headers: {
        'X-Cache': 'MISS',
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        Pragma: 'no-cache',
        Expires: '0',
      },
    });
  } catch (err: any) {
    console.error('[API /crop-health] Live upstream error:', err);

    const stored = await loadLiveGovSnapshot<CropHealthApiResponse>(`crop_health:${type}`);
    if (stored?.payload?.success && stored.payload.records?.length > 0) {
      cropHealthCache.set(type, { data: stored.payload, timestamp: Date.now() });
      return NextResponse.json(stored.payload, {
        headers: {
          'X-Cache': 'DB-LIVE',
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
        },
      });
    }

    return NextResponse.json<CropHealthApiResponse>(
      {
        success: false,
        type,
        crops: [],
        records: [],
        total: 0,
        error: 'Live TNAGRISNET crop health service is temporarily unavailable. Please retry.',
      },
      {
        status: 502,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        },
      }
    );
  }
}
