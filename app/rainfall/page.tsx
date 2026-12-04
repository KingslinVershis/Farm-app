'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { DatePicker, Table, Pagination, App, Modal } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { motion } from 'motion/react';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { useTheme } from '@/components/providers/ThemeProvider';
import { ShinyText } from '@/components/reactbits/ShinyText';
import { AnimatedCounter } from '@/components/reactbits/AnimatedCounter';
import ReflectiveCard from '@/components/reactbits/ReflectiveCard';
import PlanSummaryReflectiveCard from '@/components/reactbits/PlanSummaryReflectiveCard';
import AnimatedContent from '@/components/reactbits/AnimatedContent';
import GooeyTabNav from '@/components/reactbits/GooeyTabNav';
import {
  CloudRain,
  Droplets,
  MapPin,
  AlertTriangle,
  Search,
  Calendar,
  ArrowLeft,
  ArrowRight,
  FileText,
  LayoutGrid,
  TableList,
  Compass,
  X,
  Eye,
} from '@/components/icons/FlaticonIcons';
import type {
  RainfallApiResponse,
  RainfallDistrictRecord,
  RainfallStationRecord,
} from '@/app/api/rainfall/route';
import { resolveRegion } from '@/lib/tnDistricts';

interface TalukAggregateRow {
  key: string;
  taluk: string;
  districtName: string;
  districtId: string;
  region: string;
  stationsCount: number;
  avgMm: number;
  maxMm: number;
  maxStation: string;
}

const REGION_LABELS: Record<string, { en: string; ta: string }> = {
  'Southern Region': { en: 'Southern Region', ta: 'தென் மண்டலம்' },
  'Northern Region': { en: 'Northern Region', ta: 'வட மண்டலம்' },
  'Western Region': { en: 'Western Region', ta: 'மேற்கு மண்டலம்' },
  'Cauvery Delta': { en: 'Cauvery Delta', ta: 'காவிரி டெல்டா' },
  'Central Region': { en: 'Central Region', ta: 'மத்திய மண்டலம்' },
};

const CARDS_PAGE_SIZE = 24;

function getRainIntensity(mm: number) {
  if (mm >= 115.6) {
    return {
      label: 'Very Heavy',
      dot: '#f43f5e',
      badge: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/35',
      bar: 'from-rose-500 to-orange-500',
      valueText: 'text-rose-600 dark:text-rose-400',
    };
  }
  if (mm >= 64.5) {
    return {
      label: 'Heavy',
      dot: '#f59e0b',
      badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35',
      bar: 'from-amber-500 to-orange-400',
      valueText: 'text-amber-600 dark:text-amber-400',
    };
  }
  if (mm >= 20) {
    return {
      label: 'Moderate',
      dot: '#06b6d4',
      badge: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/35',
      bar: 'from-cyan-500 to-sky-400',
      valueText: 'text-cyan-600 dark:text-cyan-400',
    };
  }
  return {
    label: 'Light',
    dot: '#10b981',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
    bar: 'from-emerald-500 to-teal-400',
    valueText: 'text-emerald-600 dark:text-emerald-400',
  };
}

export default function RainfallPage() {
  const { message } = App.useApp();
  const { messages, locale } = useLanguage();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const r = (messages as any).rainfallPage;

  const [isMobileScreen, setIsMobileScreen] = useState<boolean>(false);
  const [selectedMobileDistrict, setSelectedMobileDistrict] = useState<RainfallDistrictRecord | null>(null);
  const [selectedMobileTaluk, setSelectedMobileTaluk] = useState<TalukAggregateRow | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => {
      setIsMobileScreen(mq.matches);
      if (!mq.matches) {
        setSelectedMobileDistrict(null);
        setSelectedMobileTaluk(null);
      }
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const [selectedDate, setSelectedDate] = useState<string>(() => dayjs().format('YYYY-MM-DD'));
  const [data, setData] = useState<RainfallApiResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [downloadingPdf, setDownloadingPdf] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedRegion, setSelectedRegion] = useState<string>('all');
  const [selectedDistrictFilter, setSelectedDistrictFilter] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [viewTab, setViewTab] = useState<'districts' | 'taluks' | 'stations'>('districts');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [cardPage, setCardPage] = useState<number>(1);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const fetchRainfall = useCallback(async (dateToFetch?: string) => {
    setLoading(true);
    setError(null);
    try {
      const url = dateToFetch ? `/api/rainfall?date=${encodeURIComponent(dateToFetch)}` : '/api/rainfall';
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Failed to fetch rainfall report (${res.status})`);
      const json: RainfallApiResponse = await res.json();
      if (!json.success) throw new Error(json.error || 'No rainfall data found.');
      setData(json);
      // On initial load without an explicit date parameter, sync selectedDate to latest available report_date
      if (!dateToFetch) {
        const initialDate = json.report_date || json.requested;
        if (initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate)) {
          setSelectedDate(initialDate);
        }
      }
    } catch (err: any) {
      console.error('[RainfallPage] fetch error:', err);
      setError(err?.message || 'Unable to load rainfall report.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRainfall();
  }, [fetchRainfall]);

  // Reset card pagination whenever filters or tab change
  useEffect(() => {
    setCardPage(1);
  }, [viewTab, selectedRegion, selectedDistrictFilter, searchQuery, data?.report_date]);

  const handleDateSelect = (newDate: string) => {
    setSelectedDate(newDate);
    setSelectedDistrictFilter(null);
    fetchRainfall(newDate);
  };

  const handleDownloadPdf = async () => {
    const targetDate = data?.report_date || selectedDate;
    if (!targetDate) return;
    setDownloadingPdf(true);
    try {
      const res = await fetch(
        `/api/rainfall?downloadPdf=1&date=${encodeURIComponent(targetDate)}`
      );
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error || `PDF not available for ${targetDate}`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `tn-rainfall-report-${targetDate}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (err: any) {
      message.error(err?.message || 'Unable to download rainfall PDF for this date.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const districts = useMemo(() => {
    return (data?.districts || []).map((d) => ({
      ...d,
      region: resolveRegion(d.name_en || d.name_ta, d.region),
    }));
  }, [data]);

  const stations = useMemo(() => {
    return (data?.stations || []).map((s) => ({
      ...s,
      region: resolveRegion(s.district_en || s.district, s.region),
    }));
  }, [data]);
  const availableDates = useMemo(() => data?.dates || [], [data]);

  const formatDisplayDate = useCallback((dateStr: string) => {
    if (!dateStr) return '';
    const d = dayjs(dateStr);
    if (!d.isValid()) return dateStr;
    if (locale === 'ta') {
      const monthMap: Record<number, string> = {
        0: 'ஜன', 1: 'பிப்', 2: 'மார்ச்', 3: 'ஏப்',
        4: 'மே', 5: 'ஜூன்', 6: 'ஜூலை', 7: 'ஆக',
        8: 'செப்', 9: 'அக்', 10: 'நவ', 11: 'டிச'
      };
      return `${d.date()} ${monthMap[d.month()] || d.format('MMM')} ${d.year()}`;
    }
    return d.format('DD MMM YYYY');
  }, [locale]);

  const requestedDate = data?.requested || selectedDate;
  const reportDate = data?.report_date;
  const hasMismatch = Boolean(reportDate && requestedDate && reportDate !== requestedDate);

  const daysDiff = useMemo(() => {
    if (typeof data?.days_old === 'number' && data.days_old > 0) {
      return data.days_old;
    }
    if (requestedDate && reportDate) {
      const diff = dayjs(requestedDate).startOf('day').diff(dayjs(reportDate).startOf('day'), 'day');
      return Math.max(0, diff);
    }
    return 0;
  }, [data, requestedDate, reportDate]);

  // Check if requested date was very recent (within 2 days of today)
  const isRecentRequest = useMemo(() => {
    return Math.abs(dayjs().startOf('day').diff(dayjs(requestedDate).startOf('day'), 'day')) <= 2;
  }, [requestedDate]);

  const isStaleWarning = Boolean(hasMismatch && isRecentRequest && daysDiff > 1);
  const showDateWarning = Boolean(!loading && !error && hasMismatch);

  const regionCounts = useMemo(() => {
    const map = new Map<string, number>();
    districts.forEach((d) => {
      const reg = d.region || 'Other';
      map.set(reg, (map.get(reg) || 0) + 1);
    });
    return Array.from(map.entries()).map(([region, count]) => ({ region, count }));
  }, [districts]);

  const filteredStations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stations.filter((s) => {
      const regMatch = selectedRegion === 'all' || s.region === selectedRegion;
      const distMatch =
        !selectedDistrictFilter || String(s.district_id) === String(selectedDistrictFilter.id);
      const qMatch =
        !q ||
        s.station.toLowerCase().includes(q) ||
        s.taluk.toLowerCase().includes(q) ||
        s.district.toLowerCase().includes(q) ||
        s.district_en.toLowerCase().includes(q) ||
        s.district_ta.toLowerCase().includes(q);
      return regMatch && distMatch && qMatch;
    });
  }, [stations, selectedRegion, selectedDistrictFilter, searchQuery]);

  const filteredDistricts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return districts.filter((d) => {
      const regMatch = selectedRegion === 'all' || d.region === selectedRegion;
      const qMatch =
        !q ||
        d.name_en.toLowerCase().includes(q) ||
        d.name_ta.toLowerCase().includes(q) ||
        d.max_station.toLowerCase().includes(q) ||
        d.region.toLowerCase().includes(q);
      return regMatch && qMatch;
    });
  }, [districts, selectedRegion, searchQuery]);

  const filteredTaluks = useMemo<TalukAggregateRow[]>(() => {
    const map = new Map<
      string,
      {
        taluk: string;
        districtName: string;
        districtId: string;
        region: string;
        sum: number;
        count: number;
        max: number;
        maxStation: string;
      }
    >();

    filteredStations.forEach((s) => {
      const distName = locale === 'ta' && s.district_ta ? s.district_ta : s.district_en || s.district;
      const key = `${s.district_id}-${s.taluk}`;
      const mm = parseFloat(s.mm) || 0;
      const cur = map.get(key);
      if (!cur) {
        map.set(key, {
          taluk: s.taluk,
          districtName: distName,
          districtId: s.district_id,
          region: s.region,
          sum: mm,
          count: 1,
          max: mm,
          maxStation: s.station,
        });
      } else {
        cur.sum += mm;
        cur.count += 1;
        if (mm > cur.max) {
          cur.max = mm;
          cur.maxStation = s.station;
        }
      }
    });

    return Array.from(map.entries())
      .map(([key, v]) => ({
        key,
        taluk: v.taluk,
        districtName: v.districtName,
        districtId: v.districtId,
        region: v.region,
        stationsCount: v.count,
        avgMm: Math.round((v.sum / v.count) * 10) / 10,
        maxMm: Math.round(v.max * 10) / 10,
        maxStation: v.maxStation,
      }))
      .sort((a, b) => b.avgMm - a.avgMm);
  }, [filteredStations, locale]);

  const kpiStats = useMemo(() => {
    let highestMm = 0;
    let highestLabel = '-';
    let heavyCount = 0;
    let veryHeavyCount = 0;

    filteredStations.forEach((s) => {
      const mm = parseFloat(s.mm) || 0;
      if (mm > highestMm) {
        highestMm = mm;
        const distName = locale === 'ta' && s.district_ta ? s.district_ta : s.district_en || s.district;
        highestLabel = `${s.station}, ${distName}`;
      }
      if (mm >= 64.5) heavyCount += 1;
      if (mm >= 115.6) veryHeavyCount += 1;
    });

    if (highestMm === 0 && filteredDistricts.length > 0) {
      filteredDistricts.forEach((d) => {
        const m = Number(d.max) || 0;
        if (m > highestMm) {
          highestMm = m;
          const distName = locale === 'ta' && d.name_ta ? d.name_ta : d.name_en;
          highestLabel = `${d.max_station || distName}, ${distName}`;
        }
      });
    }

    const totalStationsInDistricts = filteredDistricts.reduce(
      (sum, d) => sum + (Number(d.stations) || 0),
      0
    );

    return {
      totalStations: filteredStations.length || totalStationsInDistricts,
      highestMm: Math.round(highestMm * 10) / 10,
      highestLabel: highestLabel !== '-' ? highestLabel : 'No rainfall recorded',
      totalDistricts: filteredDistricts.length,
      heavyCount,
      veryHeavyCount,
    };
  }, [filteredStations, filteredDistricts, locale]);

  const maxDistrictAvg = useMemo(
    () => Math.max(1, ...filteredDistricts.map((d) => Number(d.avg) || 0)),
    [filteredDistricts]
  );
  const maxTalukAvg = useMemo(
    () => Math.max(1, ...filteredTaluks.map((t) => t.avgMm || 0)),
    [filteredTaluks]
  );
  const maxStationMm = useMemo(
    () => Math.max(1, ...filteredStations.map((s) => parseFloat(s.mm) || 0)),
    [filteredStations]
  );

  // Paginated card slices
  const activeCardTotal =
    viewTab === 'districts'
      ? filteredDistricts.length
      : viewTab === 'taluks'
        ? filteredTaluks.length
        : filteredStations.length;

  const pagedDistricts = useMemo(() => {
    const start = (cardPage - 1) * CARDS_PAGE_SIZE;
    return filteredDistricts.slice(start, start + CARDS_PAGE_SIZE);
  }, [filteredDistricts, cardPage]);

  const pagedTaluks = useMemo(() => {
    const start = (cardPage - 1) * CARDS_PAGE_SIZE;
    return filteredTaluks.slice(start, start + CARDS_PAGE_SIZE);
  }, [filteredTaluks, cardPage]);

  const pagedStations = useMemo(() => {
    const start = (cardPage - 1) * CARDS_PAGE_SIZE;
    return filteredStations.slice(start, start + CARDS_PAGE_SIZE);
  }, [filteredStations, cardPage]);

  // Table Columns
  const districtColumns: ColumnsType<RainfallDistrictRecord> = useMemo(() => {
    if (isMobileScreen) {
      return [
        {
          title: r.colDistrict,
          key: 'district',
          render: (_, rec) => (
            <div className="min-w-0">
              <span className="font-extrabold text-xs text-text-main block leading-snug truncate">
                {locale === 'ta' && rec.name_ta ? rec.name_ta : rec.name_en}
              </span>
              <span className="text-[11px] text-text-muted truncate block">{rec.region}</span>
            </div>
          ),
        },
        {
          title: r.colStations,
          dataIndex: 'stations',
          key: 'stations',
          align: 'right',
          width: 78,
          render: (val: number) => (
            <span className="font-mono text-xs font-bold text-text-main whitespace-nowrap">{val}</span>
          ),
        },
        {
          title: '',
          key: 'view',
          align: 'center',
          width: 48,
          render: (_, rec) => (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedMobileDistrict(rec);
              }}
              aria-label={`View ${rec.name_en} details`}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-600 dark:text-cyan-300 transition-colors cursor-pointer"
            >
              <Eye size={15} />
            </button>
          ),
        },
      ];
    }

    return [
      {
        title: r.colDistrict,
        key: 'district',
        width: '28%',
        render: (_, rec) => (
          <div>
            <span className="font-extrabold text-xs sm:text-sm text-text-main block">
              {locale === 'ta' && rec.name_ta ? rec.name_ta : rec.name_en}
            </span>
            <span className="text-[11px] text-text-muted">{rec.region}</span>
          </div>
        ),
      },
      {
        title: r.colStations,
        dataIndex: 'stations',
        key: 'stations',
        align: 'right',
        width: '12%',
        render: (val: number) => <span className="font-mono text-xs font-bold text-text-main">{val}</span>,
      },
      {
        title: r.colTaluks,
        dataIndex: 'taluks',
        key: 'taluks',
        align: 'right',
        width: '12%',
        render: (val: number) => <span className="font-mono text-xs text-text-secondary">{val}</span>,
      },
      {
        title: r.colAverage,
        dataIndex: 'avg',
        key: 'avg',
        width: '28%',
        sorter: (a, b) => a.avg - b.avg,
        render: (val: number) => {
          const pct = Math.min(100, Math.round((val / maxDistrictAvg) * 100));
          return (
            <div className="flex items-center gap-2.5">
              <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="font-mono text-xs font-black text-cyan-600 dark:text-cyan-400 w-14 text-right">
                {Number(val).toFixed(1)} mm
              </span>
            </div>
          );
        },
      },
      {
        title: r.colHighest,
        key: 'max',
        align: 'right',
        width: '20%',
        sorter: (a, b) => a.max - b.max,
        render: (_, rec) => (
          <div>
            <span className="font-mono text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-400 block">
              {Number(rec.max).toFixed(1)} mm
            </span>
            <span className="text-[11px] text-text-muted">{rec.max_station}</span>
          </div>
        ),
      },
    ];
  }, [r, locale, maxDistrictAvg, isMobileScreen]);

  const talukColumns: ColumnsType<TalukAggregateRow> = useMemo(() => {
    if (isMobileScreen) {
      return [
        {
          title: r.colTaluk,
          dataIndex: 'taluk',
          key: 'taluk',
          render: (val: string, rec) => (
            <div className="min-w-0">
              <span className="font-extrabold text-xs text-text-main block leading-snug truncate">{val}</span>
              <span className="text-[11px] text-text-muted truncate block">{rec.districtName}</span>
            </div>
          ),
        },
        {
          title: r.colRegion,
          dataIndex: 'region',
          key: 'region',
          width: '36%',
          render: (val: string) => (
            <span className="text-[11px] font-semibold text-text-secondary leading-snug block truncate">
              {val}
            </span>
          ),
        },
        {
          title: '',
          key: 'view',
          align: 'center',
          width: 48,
          render: (_, rec) => (
            <button
              type="button"
              onClick={() => setSelectedMobileTaluk(rec)}
              aria-label={`View ${rec.taluk} details`}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-600 dark:text-cyan-300 transition-colors cursor-pointer"
            >
              <Eye size={15} />
            </button>
          ),
        },
      ];
    }

    return [
      {
        title: r.colTaluk,
        dataIndex: 'taluk',
        key: 'taluk',
        render: (val: string, rec) => (
          <div>
            <span className="font-extrabold text-xs sm:text-sm text-text-main block">{val}</span>
            <span className="text-[11px] text-text-muted">{rec.districtName}</span>
          </div>
        ),
      },
      {
        title: r.colRegion,
        dataIndex: 'region',
        key: 'region',
        render: (val: string) => <span className="text-xs text-text-secondary">{val}</span>,
      },
      {
        title: r.colStations,
        dataIndex: 'stationsCount',
        key: 'stationsCount',
        align: 'right',
        render: (val: number) => <span className="font-mono text-xs font-bold">{val}</span>,
      },
      {
        title: r.colAverage,
        dataIndex: 'avgMm',
        key: 'avgMm',
        align: 'right',
        sorter: (a, b) => a.avgMm - b.avgMm,
        render: (val: number) => (
          <span className="font-mono text-xs font-black text-cyan-600 dark:text-cyan-400">
            {val.toFixed(1)} mm
          </span>
        ),
      },
      {
        title: r.colHighest,
        key: 'maxMm',
        align: 'right',
        sorter: (a, b) => a.maxMm - b.maxMm,
        render: (_, rec) => (
          <div>
            <span className="font-mono text-xs font-black text-emerald-600 dark:text-emerald-400 block">
              {rec.maxMm.toFixed(1)} mm
            </span>
            <span className="text-[11px] text-text-muted">{rec.maxStation}</span>
          </div>
        ),
      },
    ];
  }, [r, isMobileScreen]);

  const stationColumns: ColumnsType<RainfallStationRecord> = useMemo(
    () => [
      {
        title: '#',
        dataIndex: 'sl_no',
        key: 'sl_no',
        width: '8%',
        align: 'center',
        render: (val: string) => <span className="font-mono text-xs text-text-muted">{val}</span>,
      },
      {
        title: r.colStation,
        dataIndex: 'station',
        key: 'station',
        render: (val: string, rec) => (
          <div>
            <span className="font-extrabold text-xs sm:text-sm text-text-main block">{val}</span>
            <span className="text-[11px] text-text-muted">{rec.taluk}</span>
          </div>
        ),
      },
      {
        title: r.colDistrict,
        key: 'district',
        render: (_, rec) => (
          <div>
            <span className="text-xs font-bold text-text-main block">
              {locale === 'ta' && rec.district_ta ? rec.district_ta : rec.district_en || rec.district}
            </span>
            <span className="text-[11px] text-text-muted">{rec.region}</span>
          </div>
        ),
      },
      {
        title: r.colRainfall,
        dataIndex: 'mm',
        key: 'mm',
        align: 'right',
        sorter: (a, b) => (parseFloat(a.mm) || 0) - (parseFloat(b.mm) || 0),
        render: (val: string) => {
          const mm = parseFloat(val) || 0;
          const intensity = getRainIntensity(mm);
          return (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-xs font-black ${intensity.badge}`}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: intensity.dot }} />
              {mm.toFixed(1)} mm
            </span>
          );
        },
      },
    ],
    [r, locale]
  );

  const shiftDate = (deltaDays: number) => {
    const next = dayjs(selectedDate).add(deltaDays, 'day');
    if (next.isAfter(dayjs(), 'day')) return;
    if (availableDates.length > 0) {
      const earliest = dayjs(availableDates[availableDates.length - 1]).startOf('day');
      if (next.isBefore(earliest)) return;
    }
    handleDateSelect(next.format('YYYY-MM-DD'));
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden">
      {/* Background Photography Layer with Soft Vignette & Frosted Overlay */}
      <div
        className="fixed inset-0 pointer-events-none z-0 bg-cover bg-center bg-no-repeat transition-all duration-700 ease-in-out scale-105"
        style={{
          backgroundImage: `url('https://res.cloudinary.com/chk0va7a/image/upload/v1795763637/city.jpg')`,
        }}
      />
      <div className="fixed inset-0 pointer-events-none z-0 gpu-accelerate" />

      {/* Subtle Atmospheric Ambient Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="absolute -top-32 left-1/4 w-[520px] h-[520px] rounded-full bg-cyan-500/10 blur-[130px]" />
        <div className="absolute top-1/3 -right-24 w-[420px] h-[420px] rounded-full bg-emerald-500/10 blur-[120px]" />
      </div>

      <div className="relative z-10 fade-in flex flex-col gap-5 p-4 sm:p-6 lg:p-8 max-w-[1720px] w-full mx-auto pb-20">
        {/* Modern Atmospheric Hero Header */}
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="relative overflow-hidden rounded-3xl glass-panel p-6 sm:p-8 shadow-xl border border-border-light"
        >
          <div className="absolute -right-12 -top-12 w-64 h-64 rounded-full bg-gradient-to-br from-cyan-500/15 to-emerald-500/10 blur-3xl pointer-events-none" />

          <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/35 bg-cyan-500/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-300">
                  <CloudRain size={13} />
                  {r.bannerTag}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  {r.liveBadge}
                </span>
                {data?.report_date && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-text-secondary bg-surface/70 px-3 py-1 rounded-full border border-border-subtle">
                    <Calendar size={12} />
                    {dayjs(data.report_date).format('DD MMM YYYY')}
                  </span>
                )}
              </div>

              <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-text-main">
                <ShinyText text={r.pageTitle} speed={6} />
              </h1>
              <p className="text-xs sm:text-sm text-text-secondary leading-relaxed max-w-2xl">
                {r.pageSubtitle}
              </p>
            </div>

            {/* Integrated Hero Actions */}
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {availableDates[0] && (
                <button
                  type="button"
                  onClick={() => handleDateSelect(availableDates[0])}
                  className="h-11 px-4 rounded-xl glass-surface border border-border-light hover:border-emerald-500/50 text-xs font-bold text-text-main inline-flex items-center gap-2 transition-all cursor-pointer"
                >
                  <Compass size={14} className="text-emerald-500" />
                  <span>{r.todayBtn}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={downloadingPdf || loading}
                className="h-11 px-5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 font-extrabold text-xs shadow-lg shadow-cyan-500/20 inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
              >
                <FileText size={14} />
                <span>
                  {downloadingPdf
                    ? r.downloadingPdf
                    : `${r.downloadPdf} (${dayjs(data?.report_date || selectedDate).format('DD MMM')})`}
                </span>
              </button>
            </div>
          </div>
        </motion.div>

        {/* Sleek Control Dock: Date Selector + Recent Dates + Search */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.05, ease: 'easeOut' }}
          className="glass-panel p-4 rounded-2xl border border-border-light shadow-lg space-y-3"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Date Stepper */}
            <div className="flex items-center gap-2 flex-nowrap shrink-0">
              <DatePicker
                value={selectedDate ? dayjs(selectedDate) : null}
                disabledDate={(cur) => {
                  if (!cur) return false;
                  if (cur.isAfter(dayjs().endOf('day'))) return true;
                  if (availableDates.length > 0) {
                    const earliest = dayjs(availableDates[availableDates.length - 1]).startOf('day');
                    if (cur.isBefore(earliest)) return true;
                  }
                  return false;
                }}
                cellRender={(current, info) => {
                  if (info.type !== 'date') return info.originNode;
                  const dObj = dayjs(current);
                  const dateStr = dObj.format('YYYY-MM-DD');
                  const hasReport = availableDates.includes(dateStr);
                  const isSelected = dateStr === selectedDate;
                  return (
                    <div className="ant-picker-cell-inner relative flex flex-col items-center justify-center">
                      <span>{dObj.date()}</span>
                      {hasReport && (
                        <span
                          className={`w-1 h-1 rounded-full absolute bottom-0.5 ${
                            isSelected ? 'bg-white' : 'bg-cyan-500'
                          }`}
                        />
                      )}
                    </div>
                  );
                }}
                format="DD MMM YYYY"
                allowClear={false}
                onChange={(d) => {
                  if (d) handleDateSelect(d.format('YYYY-MM-DD'));
                }}
                className="h-10 text-xs font-semibold rounded-xl custom-antd-picker w-44"
              />
              <button
                type="button"
                onClick={() => shiftDate(-1)}
                disabled={
                  availableDates.length > 0 &&
                  dayjs(selectedDate).isSame(
                    dayjs(availableDates[availableDates.length - 1]),
                    'day'
                  )
                }
                className="h-10 w-10 rounded-xl glass-surface border border-border-light flex items-center justify-center text-text-main hover:border-cyan-500/50 transition-colors cursor-pointer disabled:opacity-40"
                aria-label="Previous day"
              >
                <ArrowLeft size={14} />
              </button>
              <button
                type="button"
                onClick={() => shiftDate(1)}
                disabled={dayjs(selectedDate).isSame(dayjs(), 'day')}
                className="h-10 w-10 rounded-xl glass-surface border border-border-light flex items-center justify-center text-text-main hover:border-cyan-500/50 transition-colors cursor-pointer disabled:opacity-40"
                aria-label="Next day"
              >
                <ArrowRight size={14} />
              </button>
            </div>

            {/* Search Input */}
            <div className="relative w-full lg:max-w-md">
              <Search
                size={14}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={r.searchPlaceholder}
                className="w-full h-10 pl-9 pr-9 rounded-xl glass-surface border border-border-light text-xs font-semibold text-text-main placeholder:text-text-muted focus:outline-none focus:border-cyan-500/70 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-main p-1 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {/* Compact Recent Report Date Pills */}
          {availableDates.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-thin pt-2 border-t border-border-subtle">
              <span className="text-[11px] font-bold text-text-muted mr-1 shrink-0">
                {r.recentReports}
              </span>
              {availableDates.slice(0, 10).map((d) => {
                const isActive = d === (data?.report_date || selectedDate);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleDateSelect(d)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer border shrink-0 ${isActive
                      ? 'bg-cyan-500 text-slate-950 border-cyan-400 shadow-sm font-extrabold'
                      : 'glass-surface border-border-subtle text-text-secondary hover:text-text-main hover:border-cyan-500/40'
                      }`}
                  >
                    {dayjs(d).format('D MMM')}
                  </button>
                );
              })}
            </div>
          )}
        </motion.div>

        {/* Warning Banner: When requested date differs from report date */}
        {showDateWarning && reportDate && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className={`rounded-2xl border p-3.5 sm:px-4 sm:py-3 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs shadow-sm backdrop-blur-md ${
              isStaleWarning
                ? 'border-rose-300/80 dark:border-rose-500/25 bg-rose-50/95 dark:bg-rose-950/40 text-rose-950 dark:text-rose-100'
                : 'border-amber-300/80 dark:border-amber-500/25 bg-amber-50/95 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${
                  isStaleWarning
                    ? 'bg-rose-500/15 border-rose-500/25 text-rose-600 dark:text-rose-400'
                    : 'bg-amber-500/15 border-amber-500/25 text-amber-600 dark:text-amber-400'
                }`}
              >
                <AlertTriangle size={17} />
              </div>
              <div className="leading-snug">
                {isStaleWarning ? (
                  <>
                    <strong className="font-extrabold">
                      {locale === 'ta'
                        ? `${r.dataNotUpdatedPrefix} ${formatDisplayDate(reportDate)} (${daysDiff} ${r.daysAgoSuffix}).`
                        : `${r.dataNotUpdatedPrefix} ${formatDisplayDate(reportDate)} (${daysDiff} ${daysDiff === 1 ? r.dayAgoSuffix : r.daysAgoSuffix}).`}{' '}
                    </strong>
                    <span className="opacity-90 font-medium">
                      {r.lastAvailableReportNote}
                    </span>
                  </>
                ) : (
                  <>
                    <strong className="font-extrabold">
                      {locale === 'ta'
                        ? `${formatDisplayDate(requestedDate)} ${r.noReportForDate}`
                        : `${r.noReportForDate} ${formatDisplayDate(requestedDate)}.`}{' '}
                    </strong>
                    <span className="opacity-90 font-medium">
                      {`${r.showingNearestReport} ${formatDisplayDate(reportDate)}.`}
                    </span>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleDateSelect(reportDate)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer shadow-sm active:scale-95 border ${
                isStaleWarning
                  ? 'text-rose-950 dark:text-rose-100 bg-rose-500/15 hover:bg-rose-500/25 border-rose-400/30'
                  : 'text-amber-950 dark:text-amber-100 bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/30'
              }`}
            >
              {locale === 'ta'
                ? `${formatDisplayDate(reportDate)} ${r.viewDateBtn}`
                : `${r.viewDateBtn} ${formatDisplayDate(reportDate)}`}
            </button>
          </motion.div>
        )}

        {/* KPI Bento Grid */}
        {!loading && !error && (
          <AnimatedContent
            distance={25}
            direction="vertical"
            duration={0.6}
            ease="back.out(1.2)"
            stagger={0.05}
            trigger="mount"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          >
            <PlanSummaryReflectiveCard
              theme="dark"
              tint="#06b6d4"
              metalness={0.9}
              roughness={0.3}
              blurStrength={6}
              shine={1}
              glare={0.5}
              warp={0.5}
              bevel={3}
              radius={20}
              enableTilt
              height="100%"
              className="min-h-[175px] shadow-xl"
              bodyClassName="border border-white/10 hover:border-cyan-400/50 transition-colors"
            >
              <div className="h-full flex flex-col justify-between text-left select-none p-1">
                <div className="flex items-center justify-between gap-1">
                  <div className="leading-tight text-left">
                    <div className="text-[11px] font-bold text-white uppercase tracking-wider">
                      {r.stationsWithRain}
                    </div>
                    <div className="text-[9px] font-mono text-cyan-300 mt-0.5">
                      {r.stationsReporting}
                    </div>
                  </div>
                  <span className="plan-reflective-card__tile !w-11 !h-11 flex items-center justify-center p-1 overflow-hidden rounded-2xl bg-slate-900/40 border border-white/10 shadow-inner text-cyan-400 shrink-0">
                    <CloudRain size={18} />
                  </span>
                </div>

                <div className="my-auto py-2 text-left">
                  <div className="text-2xl sm:text-3xl font-black text-cyan-400 tracking-tight leading-none font-mono">
                    <AnimatedCounter value={kpiStats.totalStations} />
                  </div>
                  <div className="text-[11px] text-slate-300 mt-1 font-medium">
                    {r.stationsReporting}
                  </div>
                </div>
              </div>
            </PlanSummaryReflectiveCard>

            <PlanSummaryReflectiveCard
              theme="dark"
              tint="#0ea5e9"
              metalness={0.9}
              roughness={0.3}
              blurStrength={6}
              shine={1}
              glare={0.5}
              warp={0.5}
              bevel={3}
              radius={20}
              enableTilt
              height="100%"
              className="min-h-[175px] shadow-xl"
              bodyClassName="border border-white/10 hover:border-sky-400/50 transition-colors"
            >
              <div className="h-full flex flex-col justify-between text-left select-none p-1">
                <div className="flex items-center justify-between gap-1">
                  <div className="leading-tight text-left">
                    <div className="text-[11px] font-bold text-white uppercase tracking-wider">
                      {r.highestRainfall}
                    </div>
                    <div className="text-[9px] font-mono text-sky-300 mt-0.5 truncate max-w-[130px]">
                      {kpiStats.highestLabel}
                    </div>
                  </div>
                  <span className="plan-reflective-card__tile !w-11 !h-11 flex items-center justify-center p-1 overflow-hidden rounded-2xl bg-slate-900/40 border border-white/10 shadow-inner text-sky-400 shrink-0">
                    <Droplets size={18} />
                  </span>
                </div>

                <div className="my-auto py-2 text-left">
                  <div className="text-2xl sm:text-3xl font-black text-sky-400 tracking-tight leading-none font-mono">
                    <AnimatedCounter value={kpiStats.highestMm} decimals={1} /> <span className="text-lg text-slate-300 font-sans">mm</span>
                  </div>
                  <div className="text-[11px] text-slate-300 mt-1 font-medium truncate">
                    {kpiStats.highestLabel}
                  </div>
                </div>
              </div>
            </PlanSummaryReflectiveCard>

            <PlanSummaryReflectiveCard
              theme="dark"
              tint="#10b981"
              metalness={0.9}
              roughness={0.3}
              blurStrength={6}
              shine={1}
              glare={0.5}
              warp={0.5}
              bevel={3}
              radius={20}
              enableTilt
              height="100%"
              className="min-h-[175px] shadow-xl"
              bodyClassName="border border-white/10 hover:border-emerald-400/50 transition-colors"
            >
              <div className="h-full flex flex-col justify-between text-left select-none p-1">
                <div className="flex items-center justify-between gap-1">
                  <div className="leading-tight text-left">
                    <div className="text-[11px] font-bold text-white uppercase tracking-wider">
                      {r.districtsWithRain}
                    </div>
                    <div className="text-[9px] font-mono text-emerald-300 mt-0.5 truncate max-w-[130px]">
                      {selectedRegion === 'all'
                        ? r.tamilNadu
                        : (locale === 'ta' && REGION_LABELS[selectedRegion]?.ta
                            ? REGION_LABELS[selectedRegion].ta
                            : (REGION_LABELS[selectedRegion]?.en || selectedRegion))}
                    </div>
                  </div>
                  <span className="plan-reflective-card__tile !w-11 !h-11 flex items-center justify-center p-1 overflow-hidden rounded-2xl bg-slate-900/40 border border-white/10 shadow-inner text-emerald-400 shrink-0">
                    <MapPin size={18} />
                  </span>
                </div>

                <div className="my-auto py-2 text-left">
                  <div className="text-2xl sm:text-3xl font-black text-emerald-400 tracking-tight leading-none font-mono">
                    <AnimatedCounter value={kpiStats.totalDistricts} />
                  </div>
                  <div className="text-[11px] text-slate-300 mt-1 font-medium truncate">
                    {selectedRegion === 'all'
                      ? r.tamilNadu
                      : (locale === 'ta' && REGION_LABELS[selectedRegion]?.ta
                          ? REGION_LABELS[selectedRegion].ta
                          : (REGION_LABELS[selectedRegion]?.en || selectedRegion))}
                  </div>
                </div>
              </div>
            </PlanSummaryReflectiveCard>

            <PlanSummaryReflectiveCard
              theme="dark"
              tint="#f59e0b"
              metalness={0.9}
              roughness={0.3}
              blurStrength={6}
              shine={1}
              glare={0.5}
              warp={0.5}
              bevel={3}
              radius={20}
              enableTilt
              height="100%"
              className="min-h-[175px] shadow-xl"
              bodyClassName="border border-white/10 hover:border-amber-400/50 transition-colors"
            >
              <div className="h-full flex flex-col justify-between text-left select-none p-1">
                <div className="flex items-center justify-between gap-1">
                  <div className="leading-tight text-left">
                    <div className="text-[11px] font-bold text-white uppercase tracking-wider">
                      {r.heavyRainStations}
                    </div>
                    <div className="text-[9px] font-mono text-amber-300 mt-0.5">
                      
                      ≥ 64.5 mm
                    </div>
                  </div>
                  <span className="plan-reflective-card__tile !w-11 !h-11 flex items-center justify-center p-1 overflow-hidden rounded-2xl bg-slate-900/40 border border-white/10 shadow-inner text-amber-400 shrink-0">
                    <AlertTriangle size={18} />
                  </span>
                </div>

                <div className="my-auto py-2 text-left">
                  <div className="text-2xl sm:text-3xl font-black text-amber-400 tracking-tight leading-none font-mono">
                    <AnimatedCounter value={kpiStats.heavyCount} />
                  </div>
                  <div className="text-[11px] text-slate-300 mt-1 font-medium truncate">
                    {r.heavyRainNote} • {kpiStats.veryHeavyCount} {r.veryHeavyNote}
                  </div>
                </div>
              </div>
            </PlanSummaryReflectiveCard>
          </AnimatedContent>
        )}

        {/* Filter Pills + View Level Tabs + Cards/Table Switch */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <GooeyTabNav
              items={[
                { key: 'all', label: `${r.allRegions} (${districts.length})` },
                ...regionCounts.map((rc) => {
                  const labelObj = REGION_LABELS[rc.region];
                  const displayName = locale === 'ta' && labelObj?.ta ? labelObj.ta : (labelObj?.en || rc.region);
                  return { key: rc.region, label: `${displayName} (${rc.count})` };
                }),
              ]}
              activeIndex={
                selectedRegion === 'all'
                  ? 0
                  : Math.max(
                      0,
                      regionCounts.findIndex((rc) => rc.region === selectedRegion) + 1
                    )
              }
              onChange={(idx, item) => {
                setSelectedRegion(idx === 0 ? 'all' : String(item.key || 'all'));
                setSelectedDistrictFilter(null);
                setViewTab('stations');
              }}
              sticky={false}
              size="sm"
            />

            {selectedDistrictFilter && (
              <button
                type="button"
                onClick={() => setSelectedDistrictFilter(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 cursor-pointer hover:bg-emerald-500/30 transition-colors"
                title={r.clearDistrictFilter}
              >
                <span>{selectedDistrictFilter.name}</span>
                <X size={12} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start xl:self-auto">
            {/* Level Switcher: Districts | Taluks | Stations */}
            <GooeyTabNav
              items={[
                { label: r.tabDistricts },
                { label: r.tabTaluks },
                { label: r.tabStations },
              ]}
              activeIndex={viewTab === 'districts' ? 0 : viewTab === 'taluks' ? 1 : 2}
              onChange={(idx) => setViewTab(idx === 0 ? 'districts' : idx === 1 ? 'taluks' : 'stations')}
              sticky={false}
              size="sm"
            />

            {/* Display Mode Switcher: Cards | Table */}
            <GooeyTabNav
              items={[
                { label: 'Cards', icon: <LayoutGrid size={13} /> },
                { label: 'Table', icon: <TableList size={13} /> },
              ]}
              activeIndex={viewMode === 'cards' ? 0 : 1}
              onChange={(idx) => setViewMode(idx === 0 ? 'cards' : 'table')}
              sticky={false}
              size="sm"
            />
          </div>
        </div>

        {/* Main Full-Width Data Section (Cards or Table) */}
        {loading ? (
          <div className="glass-panel rounded-2xl border border-border-light p-6 space-y-4 animate-pulse">
            <div className="flex items-center gap-2 text-xs font-semibold text-text-muted">
              <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
              <span>{r.loadingText}</span>
            </div>
            {viewMode === 'cards' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5 pt-2">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((card) => (
                  <div key={card} className="skeleton-box h-52 rounded-3xl" />
                ))}
              </div>
            ) : (
              [1, 2, 3, 4, 5, 6].map((row) => (
                <div key={row} className="skeleton-box h-10 rounded-xl" />
              ))
            )}
          </div>
        ) : error ? (
          <div className="glass-panel rounded-2xl border border-border-light p-12 text-center space-y-3">
            <span className="text-4xl inline-block">⚠️</span>
            <p className="text-xs text-rose-500 font-semibold">{error}</p>
          </div>
        ) : viewMode === 'cards' ? (
          <div className="space-y-5">
            {activeCardTotal === 0 ? (
              <div className="glass-panel rounded-2xl border border-border-light p-12 text-center space-y-2">
                <CloudRain size={28} className="mx-auto text-text-muted" />
                <p className="text-sm font-bold text-text-main">{r.noDataText}</p>
              </div>
            ) : (
              <>
                {/* Districts Cards */}
                {viewTab === 'districts' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5">
                    {pagedDistricts.map((rec) => {
                      const intensity = getRainIntensity(Number(rec.max) || 0);
                      const pct = Math.min(
                        100,
                        Math.round(((Number(rec.avg) || 0) / maxDistrictAvg) * 100)
                      );
                      const distLabel = locale === 'ta' && rec.name_ta ? rec.name_ta : rec.name_en;
                      const isSelected = selectedDistrictFilter?.id === String(rec.district_id);
                      return (
                        <ReflectiveCard
                          key={rec.district_id}
                          onClick={() => {
                            setSelectedDistrictFilter({ id: String(rec.district_id), name: distLabel });
                            setViewTab('stations');
                          }}
                          tiltStrength={9}
                          radius={24}
                          intro
                          className={`cursor-pointer transition-all ${isSelected
                            ? 'ring-2 ring-cyan-400 border-cyan-400 shadow-lg shadow-cyan-500/20'
                            : ''
                            }`}
                        >
                          <div className="flex flex-col h-full justify-between gap-4">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${intensity.badge}`}
                              >
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: intensity.dot }}
                                />
                                <span>{intensity.label}</span>
                              </span>
                              {isSelected && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-cyan-500 text-slate-950 shadow-sm animate-pulse">
                                  ✓ Selected
                                </span>
                              )}
                            </div>

                            <div>
                              <h3 className="text-lg font-extrabold text-text-main leading-tight truncate">
                                {distLabel}
                              </h3>
                              <p className="text-xs text-text-muted mt-0.5">
                                {rec.stations} {r.colStations} • {rec.taluks} {r.colTaluks}
                              </p>
                            </div>

                            <div className="space-y-1.5">
                              <div className="flex items-baseline justify-between text-xs">
                                <span className="text-text-muted font-semibold">{r.colAverage}</span>
                                <span className="font-mono font-black text-cyan-600 dark:text-cyan-400">
                                  {Number(rec.avg).toFixed(1)} mm
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden">
                                <div
                                  className={`h-full rounded-full bg-gradient-to-r ${intensity.bar}`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>

                            <div className="flex items-center justify-between pt-2.5 border-t border-border-subtle text-xs">
                              <div className="min-w-0 pr-2">
                                <span className="text-[10px] uppercase tracking-wider text-text-muted block">
                                  {r.colHighest}
                                </span>
                                <span className="font-semibold text-text-secondary truncate block">
                                  {rec.max_station}
                                </span>
                              </div>
                              <span className={`font-mono text-sm font-black shrink-0 ${intensity.valueText}`}>
                                {Number(rec.max).toFixed(1)} mm
                              </span>
                            </div>
                          </div>
                        </ReflectiveCard>
                      );
                    })}
                  </div>
                )}

                {/* Taluks Cards */}
                {viewTab === 'taluks' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5">
                    {pagedTaluks.map((rec) => {
                      const intensity = getRainIntensity(rec.maxMm);
                      const pct = Math.min(100, Math.round((rec.avgMm / maxTalukAvg) * 100));
                      return (
                        <ReflectiveCard key={rec.key} tiltStrength={9} radius={24} intro>
                          <div className="flex flex-col h-full justify-between gap-4">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${intensity.badge}`}
                              >
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: intensity.dot }}
                                />
                                <span>{intensity.label}</span>
                              </span>
                              <span className="font-mono text-[11px] font-bold text-text-muted">
                                {rec.stationsCount} {r.colStations}
                              </span>
                            </div>

                            <div>
                              <h3 className="text-lg font-extrabold text-text-main leading-tight truncate">
                                {rec.taluk}
                              </h3>
                              <p className="text-xs text-text-muted mt-0.5 truncate">
                                {rec.districtName} • {rec.region.replace(' Region', '')}
                              </p>
                            </div>

                            <div className="space-y-1.5">
                              <div className="flex items-baseline justify-between text-xs">
                                <span className="text-text-muted font-semibold">{r.colAverage}</span>
                                <span className="font-mono font-black text-cyan-600 dark:text-cyan-400">
                                  {rec.avgMm.toFixed(1)} mm
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden">
                                <div
                                  className={`h-full rounded-full bg-gradient-to-r ${intensity.bar}`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>

                            <div className="flex items-center justify-between pt-2.5 border-t border-border-subtle text-xs">
                              <div className="min-w-0 pr-2">
                                <span className="text-[10px] uppercase tracking-wider text-text-muted block">
                                  {r.colHighest}
                                </span>
                                <span className="font-semibold text-text-secondary truncate block">
                                  {rec.maxStation}
                                </span>
                              </div>
                              <span className={`font-mono text-sm font-black shrink-0 ${intensity.valueText}`}>
                                {rec.maxMm.toFixed(1)} mm
                              </span>
                            </div>
                          </div>
                        </ReflectiveCard>
                      );
                    })}
                  </div>
                )}

                {/* Stations Cards */}
                {viewTab === 'stations' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5">
                    {pagedStations.map((st, idx) => {
                      const mm = parseFloat(st.mm) || 0;
                      const intensity = getRainIntensity(mm);
                      const pct = Math.min(100, Math.round((mm / maxStationMm) * 100));
                      const distName =
                        locale === 'ta' && st.district_ta ? st.district_ta : st.district_en || st.district;
                      return (
                        <ReflectiveCard
                          key={`${st.district_id}-${st.sl_no}-${st.station}-${idx}`}
                          tiltStrength={9}
                          radius={24}
                          intro
                        >
                          <div className="flex flex-col h-full justify-between gap-4">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${intensity.badge}`}
                              >
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: intensity.dot }}
                                />
                                <span>{intensity.label}</span>
                              </span>
                              <span className="font-mono text-[11px] font-bold text-text-muted">
                                #{st.sl_no}
                              </span>
                            </div>

                            <div>
                              <h3 className="text-lg font-extrabold text-text-main leading-tight truncate">
                                {st.station}
                              </h3>
                              <p className="text-xs text-text-muted mt-0.5 truncate">
                                {st.taluk} • {distName}
                              </p>
                            </div>

                            <div className="space-y-2">
                              <div className="flex items-baseline justify-between">
                                <span className="text-xs text-text-muted font-semibold">
                                  {r.colRainfall}
                                </span>
                                <span className={`font-mono text-2xl font-black ${intensity.valueText}`}>
                                  {mm.toFixed(1)}{' '}
                                  <span className="text-xs font-bold text-text-muted">mm</span>
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden">
                                <div
                                  className={`h-full rounded-full bg-gradient-to-r ${intensity.bar}`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>

                            <div className="pt-2 border-t border-border-subtle text-[11px] text-text-muted truncate">
                              {st.region}
                            </div>
                          </div>
                        </ReflectiveCard>
                      );
                    })}
                  </div>
                )}

                {activeCardTotal > CARDS_PAGE_SIZE && (
                  <div className="flex justify-center pt-2">
                    <Pagination
                      current={cardPage}
                      pageSize={CARDS_PAGE_SIZE}
                      total={activeCardTotal}
                      showSizeChanger={false}
                      onChange={(page) => setCardPage(page)}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl glass-panel border border-border-light shadow-xl">
            <div className="w-full overflow-x-auto scrollbar-thin">
              {viewTab === 'districts' && (
                <Table<RainfallDistrictRecord>
                  columns={districtColumns}
                  dataSource={filteredDistricts}
                  rowKey="district_id"
                  tableLayout={isMobileScreen ? 'fixed' : undefined}
                  size={isMobileScreen ? 'small' : 'middle'}
                  pagination={{ pageSize: 15, showSizeChanger: false }}
                  className="reservoirs-table"
                  locale={{ emptyText: r.noDataText }}
                  onRow={(rec) => {
                    const distLabel = locale === 'ta' && rec.name_ta ? rec.name_ta : rec.name_en;
                    const isSelected = selectedDistrictFilter?.id === String(rec.district_id);
                    return {
                      onClick: () => {
                        setSelectedDistrictFilter((prev) =>
                          prev?.id === String(rec.district_id)
                            ? null
                            : { id: String(rec.district_id), name: distLabel }
                        );
                      },
                      className: `transition-colors cursor-pointer ${isSelected
                        ? 'bg-cyan-500/15 font-bold border-l-4 border-l-cyan-400'
                        : 'hover:bg-surface/50'
                        }`,
                    };
                  }}
                />
              )}

              {viewTab === 'taluks' && (
                <Table<TalukAggregateRow>
                  columns={talukColumns}
                  dataSource={filteredTaluks}
                  rowKey="key"
                  tableLayout={isMobileScreen ? 'fixed' : undefined}
                  size={isMobileScreen ? 'small' : 'middle'}
                  pagination={{ pageSize: 15, showSizeChanger: false }}
                  className="reservoirs-table"
                  locale={{ emptyText: r.noDataText }}
                />
              )}

              {viewTab === 'stations' && (
                <Table<RainfallStationRecord>
                  columns={stationColumns}
                  dataSource={filteredStations}
                  rowKey={(rec) => `${rec.district_id}-${rec.sl_no}-${rec.station}`}
                  pagination={{ pageSize: 15, showSizeChanger: false }}
                  className="reservoirs-table"
                  locale={{ emptyText: r.noDataText }}
                />
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-5 py-3.5 border-t border-border-light bg-surface/40 text-xs text-text-muted">
              <span className="inline-flex items-center gap-1.5">
                <CloudRain size={13} className="text-cyan-500" />
                {r.sourceNote}
              </span>
              {data?.report_date && (
                <span className="font-semibold text-text-secondary">
                  {r.reportDateLabel} {data.report_date}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Mobile District Rainfall Detail Modal */}
        <Modal
          open={Boolean(selectedMobileDistrict)}
          onCancel={() => setSelectedMobileDistrict(null)}
          footer={null}
          centered
          width={460}
          destroyOnHidden
          styles={{
            mask: {
              backdropFilter: 'blur(4px) saturate(160%)',
              WebkitBackdropFilter: 'blur(4px) saturate(160%)',
              backgroundColor: isDark ? 'rgba(2, 6, 23, 0.72)' : 'rgba(15, 23, 42, 0.45)',
            },
            container: {
              backgroundColor: isDark ? 'rgba(11, 18, 32, 0.96)' : 'rgba(255, 255, 255, 0.98)',
              backdropFilter: 'blur(14px) saturate(170%)',
              WebkitBackdropFilter: 'blur(14px) saturate(170%)',
              borderRadius: '1.25rem',
              padding: 0,
              overflow: 'hidden',
              border: isDark ? '1px solid rgba(255, 255, 255, 0.12)' : '1px solid rgba(226, 232, 240, 0.85)',
              boxShadow: isDark
                ? '0 25px 60px -15px rgba(0, 0, 0, 0.75)'
                : '0 25px 50px -12px rgba(15, 23, 42, 0.2)',
            },
            body: {
              padding: '20px',
              backgroundColor: 'transparent',
              color: isDark ? '#f1f5f9' : '#0f172a',
            },
          }}
        >
          {selectedMobileDistrict && (
            <div className="space-y-4 pt-1">
              <div className="border-b border-border-subtle pb-3 pr-8">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border border-cyan-500/30 mb-2">
                  <Compass size={11} />
                  <span>{selectedMobileDistrict.region}</span>
                </span>
                <h3 className="font-display text-lg font-black text-text-main leading-snug m-0">
                  {locale === 'ta' && selectedMobileDistrict.name_ta
                    ? selectedMobileDistrict.name_ta
                    : selectedMobileDistrict.name_en}
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-surface/80 border border-border-subtle p-3">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-text-muted mb-1">
                    {r.colStations}
                  </span>
                  <span className="font-mono text-base font-black text-text-main">
                    {selectedMobileDistrict.stations}
                  </span>
                </div>
                <div className="rounded-xl bg-surface/80 border border-border-subtle p-3">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-text-muted mb-1">
                    {r.colTaluks}
                  </span>
                  <span className="font-mono text-base font-black text-text-main">
                    {selectedMobileDistrict.taluks}
                  </span>
                </div>
                <div className="rounded-xl bg-surface/80 border border-border-subtle p-3">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-text-muted mb-1">
                    {r.colAverage}
                  </span>
                  <span className="font-mono text-base font-black text-cyan-600 dark:text-cyan-400">
                    {Number(selectedMobileDistrict.avg).toFixed(1)} mm
                  </span>
                </div>
                <div className="rounded-xl bg-surface/80 border border-border-subtle p-3">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-text-muted mb-1">
                    {r.colHighest}
                  </span>
                  <span className="font-mono text-base font-black text-emerald-600 dark:text-emerald-400">
                    {Number(selectedMobileDistrict.max).toFixed(1)} mm
                  </span>
                </div>
              </div>

              {selectedMobileDistrict.max_station && (
                <div className="rounded-xl bg-surface/80 border border-border-subtle p-3 flex items-center justify-between gap-2 text-xs">
                  <span className="text-text-muted font-semibold inline-flex items-center gap-1.5">
                    <MapPin size={13} className="text-emerald-500" />
                    <span>{r.colStation}</span>
                  </span>
                  <span className="font-bold text-text-main text-right">
                    {selectedMobileDistrict.max_station}
                  </span>
                </div>
              )}
            </div>
          )}
        </Modal>

        {/* Mobile Taluk Rainfall Detail Modal */}
        <Modal
          open={Boolean(selectedMobileTaluk)}
          onCancel={() => setSelectedMobileTaluk(null)}
          footer={null}
          centered
          width={460}
          destroyOnHidden
          styles={{
            mask: {
              backdropFilter: 'blur(4px) saturate(160%)',
              WebkitBackdropFilter: 'blur(4px) saturate(160%)',
              backgroundColor: isDark ? 'rgba(2, 6, 23, 0.72)' : 'rgba(15, 23, 42, 0.45)',
            },
            container: {
              backgroundColor: isDark ? 'rgba(11, 18, 32, 0.96)' : 'rgba(255, 255, 255, 0.98)',
              backdropFilter: 'blur(14px) saturate(170%)',
              WebkitBackdropFilter: 'blur(14px) saturate(170%)',
              borderRadius: '1.25rem',
              padding: 0,
              overflow: 'hidden',
              border: isDark ? '1px solid rgba(255, 255, 255, 0.12)' : '1px solid rgba(226, 232, 240, 0.85)',
              boxShadow: isDark
                ? '0 25px 60px -15px rgba(0, 0, 0, 0.75)'
                : '0 25px 50px -12px rgba(15, 23, 42, 0.2)',
            },
            body: {
              padding: '20px',
              backgroundColor: 'transparent',
              color: isDark ? '#f1f5f9' : '#0f172a',
            },
          }}
        >
          {selectedMobileTaluk && (
            <div className="space-y-4 pt-1">
              <div className="border-b border-border-subtle pb-3 pr-8">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border border-cyan-500/30 mb-2">
                  <Compass size={11} />
                  <span>{selectedMobileTaluk.region}</span>
                </span>
                <h3 className="font-display text-lg font-black text-text-main leading-snug m-0">
                  {selectedMobileTaluk.taluk}
                </h3>
                <p className="text-xs text-text-muted mt-0.5 m-0">
                  {selectedMobileTaluk.districtName}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl bg-surface/80 border border-border-subtle p-3">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-text-muted mb-1">
                    {r.colStations}
                  </span>
                  <span className="font-mono text-base font-black text-text-main">
                    {selectedMobileTaluk.stationsCount}
                  </span>
                </div>
                <div className="rounded-xl bg-surface/80 border border-border-subtle p-3">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-text-muted mb-1">
                    {r.colAverage}
                  </span>
                  <span className="font-mono text-sm font-black text-cyan-600 dark:text-cyan-400">
                    {selectedMobileTaluk.avgMm.toFixed(1)} mm
                  </span>
                </div>
                <div className="rounded-xl bg-surface/80 border border-border-subtle p-3">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-text-muted mb-1">
                    {r.colHighest}
                  </span>
                  <span className="font-mono text-sm font-black text-emerald-600 dark:text-emerald-400">
                    {selectedMobileTaluk.maxMm.toFixed(1)} mm
                  </span>
                </div>
              </div>

              {selectedMobileTaluk.maxStation && (
                <div className="rounded-xl bg-surface/80 border border-border-subtle p-3 flex items-center justify-between gap-2 text-xs">
                  <span className="text-text-muted font-semibold inline-flex items-center gap-1.5">
                    <MapPin size={13} className="text-emerald-500" />
                    <span>{r.colStation}</span>
                  </span>
                  <span className="font-bold text-text-main text-right">
                    {selectedMobileTaluk.maxStation}
                  </span>
                </div>
              )}
            </div>
          )}
        </Modal>
      </div>
    </div>
  );
}
