import { after, NextRequest, NextResponse } from 'next/server';
import * as cheerio from 'cheerio';
import { getServerAuthenticatedUser, clearAuthCookies } from '@/lib/serverAuth';
import { fetchLiveWithRetry, loadLiveGovSnapshot, saveLiveGovSnapshot } from '@/lib/liveGovCache';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 30;

export interface OfficialCard {
  id: string;
  name: string;
  initials: string;
  designation: string;
  email?: string;
  phone?: string;
  photoUrl?: string;
}

export interface HeadquarterContact {
  slNo: string;
  headquarters: string;
  designation: string;
  name: string;
  email: string;
}

export interface DistrictBlockContact {
  District_Name: string;
  head: string;
  Block_Name: string | null;
  design: string;
  name: string;
  email: string;
}

export interface ContactDataResponse {
  success: boolean;
  officials: OfficialCard[];
  headquarters: HeadquarterContact[];
  error?: string;
}

export interface DistrictContactsApiResponse {
  success: boolean;
  draw: number;
  recordsTotal: number;
  recordsFiltered: number;
  data: DistrictBlockContact[];
  error?: string;
}

const CONTACT_PAGE_URL = 'https://www.tnagrisnet.tn.gov.in/home/contact/en';
const CONTACT_LIST_URL = 'https://www.tnagrisnet.tn.gov.in/home/contact_list';
const UPSTREAM_TIMEOUT_MS = 15000;
const CONTACTS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour RAM cache
const DISTRICT_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours DB full-directory refresh

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

interface CachedContactsPage {
  officials: OfficialCard[];
  headquarters: HeadquarterContact[];
  timestamp: number;
}

let contactsPageCache: CachedContactsPage | null = null;
let lastDistrictSyncAttemptMs = 0;

function getInitials(name: string): string {
  // Strip salutations: Thiru, Dr, Tmt, Selvi, IAS, etc.
  const cleaned = name
    .replace(/\b(Thiru|Dr|Tmt|Selvi|IAS|Hon'ble|Honourable)\b\.?/gi, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TN';
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function resolvePhotoUrl(src: string): string | undefined {
  if (!src) return undefined;
  if (/^https?:\/\//i.test(src)) return src;
  return `https://www.tnagrisnet.tn.gov.in/${src.replace(/^\/+/, '')}`;
}

function parseContactPage(html: string): {
  officials: OfficialCard[];
  headquarters: HeadquarterContact[];
} {
  const $ = cheerio.load(html);
  const officials: OfficialCard[] = [];
  const headquarters: HeadquarterContact[] = [];

  // 1. Extract Government of Tamil Nadu officials cards
  $('section.am-officials article.am-off').each((idx, el) => {
    const $el = $(el);
    const photoSrc = $el.find('img.am-photo').attr('src') || '';
    const name = $el.find('h4').text().trim();
    const designation = $el.find('p.am-desig').text().trim();

    let email = '';
    let phone = '';

    $el.find('a.am-contact').each((_, a) => {
      const href = $(a).attr('href') || '';
      const text = $(a).text().trim();
      if (href.startsWith('mailto:')) {
        email = text || href.replace('mailto:', '').trim();
      } else if (href.startsWith('tel:')) {
        phone = text || href.replace('tel:', '').trim();
      }
    });

    if (name || designation) {
      officials.push({
        id: `official-${idx + 1}`,
        name,
        initials: getInitials(name),
        designation,
        email: email || undefined,
        phone: phone || undefined,
        photoUrl: resolvePhotoUrl(photoSrc),
      });
    }
  });

  // 2. Extract Head Quarters table (first table after headings)
  $('table.table').first().find('tbody tr').each((idx, row) => {
    const tds = $(row).find('td');
    if (tds.length < 5) return;

    const slNo = tds.eq(0).text().trim() || String(idx + 1);
    const hq = tds.eq(1).text().trim();
    const desig = tds.eq(2).text().trim();
    const name = tds.eq(3).text().trim();
    const email = tds.eq(4).text().trim();

    if (name || desig || hq) {
      headquarters.push({
        slNo,
        headquarters: hq,
        designation: desig,
        name,
        email,
      });
    }
  });

  return { officials, headquarters };
}

function queryStoredDistrictContacts(
  allRows: DistrictBlockContact[],
  params: {
    start: number;
    length: number;
    searchValue: string;
    draw: number;
  }
): DistrictContactsApiResponse {
  const q = params.searchValue.trim().toLowerCase();

  const filtered = q
    ? allRows.filter((row) =>
        [
          row.District_Name,
          row.head,
          row.Block_Name,
          row.design,
          row.name,
          row.email,
        ].some((field) => (field || '').toLowerCase().includes(q))
      )
    : allRows;

  const startIdx = Math.max(0, params.start);
  const pageSize = Math.max(1, params.length);

  return {
    success: true,
    draw: params.draw,
    recordsTotal: allRows.length,
    recordsFiltered: filtered.length,
    data: filtered.slice(startIdx, startIdx + pageSize),
  };
}

async function fetchUpstreamDistrictContacts(params: {
  start: number;
  length: number;
  searchValue: string;
  draw: number;
}): Promise<{ draw: number; recordsTotal: number; recordsFiltered: number; data: DistrictBlockContact[] }> {
  const formData = new URLSearchParams();
  formData.append('draw', String(params.draw));
  formData.append('start', String(params.start));
  formData.append('length', String(params.length));
  formData.append('search[value]', params.searchValue);
  formData.append('search[regex]', 'false');
  formData.append('ci_csrf_token', '');

  const res = await fetchLiveWithRetry(
    CONTACT_LIST_URL,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'User-Agent': BROWSER_USER_AGENT,
      },
      body: formData.toString(),
    },
    UPSTREAM_TIMEOUT_MS,
    1
  );

  if (!res.ok) {
    throw new Error(`Upstream contact_list returned ${res.status}`);
  }

  const json = await res.json();
  const rows = Array.isArray(json.data) ? (json.data as DistrictBlockContact[]) : [];
  return {
    draw: Number(json.draw || params.draw),
    recordsTotal: Number(json.recordsTotal || rows.length),
    recordsFiltered: Number(json.recordsFiltered || rows.length),
    data: rows,
  };
}

async function syncAllDistrictContactsToDb(): Promise<void> {
  try {
    const existing = await loadLiveGovSnapshot<DistrictBlockContact[]>('contacts:district_all');
    if (existing && Date.now() - existing.updatedAt.getTime() < DISTRICT_SYNC_INTERVAL_MS) {
      return;
    }
    const full = await fetchUpstreamDistrictContacts({
      start: 0,
      length: 15000,
      searchValue: '',
      draw: 1,
    });
    if (full.data.length > 0) {
      await saveLiveGovSnapshot('contacts:district_all', full.data);
    }
  } catch (err) {
    console.warn('[API /api/contacts] Background district directory DB sync skipped:', err);
  }
}

// GET: returns live officials cards + headquarters table and stores latest snapshot in Postgres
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

  if (contactsPageCache && Date.now() - contactsPageCache.timestamp < CONTACTS_CACHE_TTL_MS) {
    return NextResponse.json<ContactDataResponse>(
      {
        success: true,
        officials: contactsPageCache.officials,
        headquarters: contactsPageCache.headquarters,
      },
      {
        headers: {
          'X-Cache': 'HIT',
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        },
      }
    );
  }

  try {
    const res = await fetchLiveWithRetry(
      CONTACT_PAGE_URL,
      {
        headers: {
          Accept: 'text/html,application/xhtml+xml,*/*',
          'User-Agent': BROWSER_USER_AGENT,
        },
      },
      UPSTREAM_TIMEOUT_MS,
      1
    );

    if (!res.ok) {
      throw new Error(`Upstream contact page returned ${res.status}`);
    }

    const html = await res.text();
    const { officials, headquarters } = parseContactPage(html);

    if (officials.length === 0 && headquarters.length === 0) {
      throw new Error('Parsed 0 officials and 0 headquarters from upstream HTML');
    }

    contactsPageCache = {
      officials,
      headquarters,
      timestamp: Date.now(),
    };
    await saveLiveGovSnapshot('contacts:overview', { officials, headquarters });

    return NextResponse.json<ContactDataResponse>(
      {
        success: true,
        officials,
        headquarters,
      },
      {
        headers: {
          'X-Cache': 'MISS',
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        },
      }
    );
  } catch (err: any) {
    console.warn('[API /api/contacts] GET upstream failed, checking live DB snapshot:', err?.message || err);

    const stored = await loadLiveGovSnapshot<{
      officials: OfficialCard[];
      headquarters: HeadquarterContact[];
    }>('contacts:overview');
    if (stored?.payload && (stored.payload.officials?.length > 0 || stored.payload.headquarters?.length > 0)) {
      return NextResponse.json<ContactDataResponse>(
        {
          success: true,
          officials: stored.payload.officials || [],
          headquarters: stored.payload.headquarters || [],
        },
        {
          status: 200,
          headers: {
            'X-Cache': 'DB-LIVE',
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          },
        }
      );
    }

    return NextResponse.json<ContactDataResponse>(
      {
        success: false,
        officials: [],
        headquarters: [],
        error: 'Live TNAGRISNET contacts directory is temporarily unavailable. Please retry.',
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

// POST: proxies paginated / filtered search to live TNAGRISNET contact_list and persists live data in Postgres
export async function POST(req: NextRequest) {
  const authUser = await getServerAuthenticatedUser(req);
  if (!authUser?.id) {
    const res = NextResponse.json(
      { success: false, error: 'Session invalidated or expired', code: 'SESSION_INVALIDATED' },
      { status: 401 }
    );
    clearAuthCookies(res);
    return res;
  }

  const body = await req.json().catch(() => ({}));
  const start = Number.isFinite(Number(body.start)) ? Number(body.start) : 0;
  const length = Number.isFinite(Number(body.length)) ? Number(body.length) : 10;
  const searchValue = String(body.search ?? body['search[value]'] ?? '');
  const draw = Number.isFinite(Number(body.draw)) ? Number(body.draw) : 1;

  try {
    const live = await fetchUpstreamDistrictContacts({
      start,
      length,
      searchValue,
      draw,
    });

    const responsePayload: DistrictContactsApiResponse = {
      success: true,
      draw: live.draw,
      recordsTotal: live.recordsTotal,
      recordsFiltered: live.recordsFiltered,
      data: live.data,
    };

    if (!searchValue.trim()) {
      await saveLiveGovSnapshot(`contacts:district_page:${start}:${length}`, responsePayload);
    }

    if (Date.now() - lastDistrictSyncAttemptMs > 60 * 60 * 1000) {
      lastDistrictSyncAttemptMs = Date.now();
      after(async () => {
        await syncAllDistrictContactsToDb();
      });
    }

    return NextResponse.json<DistrictContactsApiResponse>(responsePayload, {
      headers: {
        'X-Cache': 'MISS',
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      },
    });
  } catch (err: any) {
    console.warn('[API /api/contacts] POST upstream failed, checking live DB snapshot:', err?.message || err);

    const storedAll = await loadLiveGovSnapshot<DistrictBlockContact[]>('contacts:district_all');
    if (storedAll?.payload && Array.isArray(storedAll.payload) && storedAll.payload.length > 0) {
      const dbRes = queryStoredDistrictContacts(storedAll.payload, {
        start,
        length,
        searchValue,
        draw,
      });
      return NextResponse.json<DistrictContactsApiResponse>(dbRes, {
        status: 200,
        headers: {
          'X-Cache': 'DB-LIVE',
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        },
      });
    }

    if (!searchValue.trim()) {
      const storedPage = await loadLiveGovSnapshot<DistrictContactsApiResponse>(
        `contacts:district_page:${start}:${length}`
      );
      if (storedPage?.payload?.success) {
        return NextResponse.json<DistrictContactsApiResponse>(
          { ...storedPage.payload, draw },
          {
            status: 200,
            headers: {
              'X-Cache': 'DB-LIVE',
              'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            },
          }
        );
      }
    }

    return NextResponse.json<DistrictContactsApiResponse>(
      {
        success: false,
        draw,
        recordsTotal: 0,
        recordsFiltered: 0,
        data: [],
        error: 'Live TNAGRISNET district contacts service is temporarily unavailable. Please retry.',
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
