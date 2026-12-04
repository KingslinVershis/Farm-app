import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthenticatedUser, clearAuthCookies } from '@/lib/serverAuth';
import { fetchLiveWithRetry, loadLiveGovSnapshot, saveLiveGovSnapshot } from '@/lib/liveGovCache';
import { resolveRegion } from '@/lib/tnDistricts';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 30;

export interface RainfallDistrictRecord {
  district_id: number;
  name_en: string;
  name_ta: string;
  region: string;
  stations: number;
  max: number;
  max_station: string;
  taluks: number;
  avg: number;
}

export interface RainfallStationRecord {
  region: string;
  sl_no: string;
  station: string;
  taluk: string;
  district: string;
  district_id: string;
  mm: string;
  district_en: string;
  district_ta: string;
}

export interface RainfallApiResponse {
  success: boolean;
  status?: string;
  requested?: string;
  report_date: string;
  days_old?: number;
  pdf?: string;
  dates?: string[];
  districts: RainfallDistrictRecord[];
  stations: RainfallStationRecord[];
  error?: string;
}

const RAINFALL_DATA_URL = 'https://www.tnagrisnet.tn.gov.in/home/rainfall_pdf_data';
const RAINFALL_PDF_BASE = 'https://www.tnagrisnet.tn.gov.in/assets/uploads/rainfall';

const REQUEST_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
};

const rainfallCache = new Map<string, { data: any; timestamp: number }>();
const RAINFALL_CACHE_TTL_MS = 2 * 60 * 1000; // 2 min TTL for live reports

export async function GET(request: NextRequest) {
  const authUser = await getServerAuthenticatedUser(request);
  if (!authUser?.id) {
    const res = NextResponse.json(
      { success: false, error: 'Session invalidated or expired', code: 'SESSION_INVALIDATED' },
      { status: 401 }
    );
    clearAuthCookies(res);
    return res;
  }

  const { searchParams } = new URL(request.url);
  const dateParam = searchParams.get('date')?.trim();
  const downloadPdf = searchParams.get('downloadPdf') === '1';

  // Compute Indian Standard Time (IST: UTC+5:30) today's date
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const todayIst = istNow.toISOString().split('T')[0];
  const requestedDate =
    dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : todayIst;

  // Fast In-Memory Cache Check for JSON data (< 2ms)
  if (!downloadPdf) {
    const cacheKey = requestedDate;
    const cached = rainfallCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < RAINFALL_CACHE_TTL_MS) {
      return NextResponse.json(cached.data, {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'X-Cache': 'HIT',
        },
      });
    }
  }

  // Stream/download PDF report for selected date
  if (downloadPdf) {
    const cleanDate = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : requestedDate;
    if (!cleanDate) {
      return NextResponse.json(
        { success: false, error: 'Valid YYYY-MM-DD date is required for PDF download.' },
        { status: 400 }
      );
    }

    const pdfUrl = `${RAINFALL_PDF_BASE}/${cleanDate}.pdf`;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const pdfRes = await fetch(pdfUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': REQUEST_HEADERS['User-Agent'],
          Accept: 'application/pdf,*/*',
        },
        cache: 'no-store',
      });
      clearTimeout(timeout);

      if (!pdfRes.ok) {
        return NextResponse.json(
          { success: false, error: `Rainfall PDF is not available for ${cleanDate}.` },
          { status: 404 }
        );
      }

      const arrayBuffer = await pdfRes.arrayBuffer();
      return new NextResponse(arrayBuffer, {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="tn-rainfall-report-${cleanDate}.pdf"`,
          'Cache-Control': 'public, max-age=3600',
        },
      });
    } catch (err: any) {
      console.error('[API /api/rainfall PDF error]:', err);
      return NextResponse.json(
        { success: false, error: err?.message || 'Failed to download rainfall PDF.' },
        { status: 500 }
      );
    }
  }

  // Fetch daily rainfall JSON data with explicit date parameter (e.g. ?date=YYYY-MM-DD)
  const targetUrl = `${RAINFALL_DATA_URL}?date=${encodeURIComponent(requestedDate)}`;

  try {
    const res = await fetchLiveWithRetry(targetUrl, { headers: REQUEST_HEADERS }, 15000, 1);

    if (!res.ok) {
      throw new Error(`TNAGRISNET rainfall API responded with status ${res.status}`);
    }

    const json = await res.json();
    const districts: RainfallDistrictRecord[] = (
      Array.isArray(json?.districts) ? json.districts : []
    ).map((d: any) => ({
      ...d,
      region: resolveRegion(d.name_en || d.name_ta, d.region),
    }));
    const stations: RainfallStationRecord[] = (
      Array.isArray(json?.stations) ? json.stations : []
    ).map((s: any) => ({
      ...s,
      region: resolveRegion(s.district_en || s.district, s.region),
    }));
    const reportDate = String(json?.report_date || requestedDate);
    const dates: string[] =
      Array.isArray(json?.dates) && json.dates.length > 0 ? json.dates : [reportDate];

    let daysOld = typeof json?.days_old === 'number' ? json.days_old : 0;
    if (requestedDate && reportDate && requestedDate !== reportDate) {
      const diffMs = new Date(requestedDate).getTime() - new Date(reportDate).getTime();
      daysOld = Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
    }

    const payload: RainfallApiResponse = {
      success: true,
      status: json?.status || 'ok',
      requested: requestedDate,
      report_date: reportDate,
      days_old: daysOld,
      pdf: json?.pdf || (reportDate ? `${RAINFALL_PDF_BASE}/${reportDate}.pdf` : undefined),
      dates,
      districts,
      stations,
    };

    rainfallCache.set(requestedDate, { data: payload, timestamp: Date.now() });
    await saveLiveGovSnapshot(`rainfall:${reportDate}`, payload, reportDate);

    return NextResponse.json(payload, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'X-Cache': 'MISS',
      },
    });
  } catch (error: any) {
    console.error('[API /api/rainfall error]: Live upstream failed:', error?.message);

    // Only serve a live-stored Postgres snapshot if it matches the exact requested date
    const storedForDate = await loadLiveGovSnapshot<RainfallApiResponse>(`rainfall:${requestedDate}`);
    if (storedForDate?.payload?.success) {
      return NextResponse.json(storedForDate.payload, {
        status: 200,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'X-Cache': 'DB-LIVE',
        },
      });
    }

    return NextResponse.json<RainfallApiResponse>(
      {
        success: false,
        requested: requestedDate,
        report_date: requestedDate,
        districts: [],
        stations: [],
        error: 'Live TNAGRISNET rainfall service is temporarily unavailable. Please try again.',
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

