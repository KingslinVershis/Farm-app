'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { Select, Table, Pagination, Modal } from 'antd';
import type { ColumnsType } from 'antd/es/table';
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
  ShieldCheck,
  Sprout,
  Search,
  X,
  LayoutGrid,
  TableList,
  RefreshCw,
  AlertTriangle,
  FileText,
  Eye,
} from '@/components/icons/FlaticonIcons';
import type {
  CropHealthApiResponse,
  CropHealthRecord,
} from '@/app/api/crop-health/route';

const CARDS_PAGE_SIZE = 24;

export default function CropHealthPage() {
  const { messages, locale } = useLanguage();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const c = (messages as any).cropHealthPage;

  const [activeTab, setActiveTab] = useState<'disease' | 'pest'>('disease');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [isMobileScreen, setIsMobileScreen] = useState<boolean>(false);
  const [selectedMobileRecord, setSelectedMobileRecord] = useState<CropHealthRecord | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => {
      setIsMobileScreen(mq.matches);
      if (!mq.matches) setSelectedMobileRecord(null);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const [selectedCrop, setSelectedCrop] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [cardPage, setCardPage] = useState<number>(1);
  const [flippedCards, setFlippedCards] = useState<Record<string, boolean>>({});

  const toggleFlip = useCallback((id: string) => {
    setFlippedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const [dataMap, setDataMap] = useState<Partial<Record<'disease' | 'pest', CropHealthApiResponse>>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const getControlMessage = useCallback(
    (rec: CropHealthRecord): string => {
      if (locale === 'ta') return rec.controlMessage;
      return rec.controlMessageEn || rec.controlMessage;
    },
    [locale]
  );

  const fetchTab = useCallback(async (type: 'disease' | 'pest') => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/crop-health?type=${type}&_t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Failed to load ${type} advisories (${res.status})`);
      const json: CropHealthApiResponse = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to parse crop health data.');
      setDataMap((prev) => ({ ...prev, [type]: json }));
    } catch (err: any) {
      console.error('[CropHealthPage] fetch error:', err);
      setError(err?.message || 'Unable to load crop health advisories.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!dataMap[activeTab]) {
      fetchTab(activeTab);
    } else {
      setLoading(false);
      setError(null);
    }
  }, [activeTab, dataMap, fetchTab]);

  useEffect(() => {
    setCardPage(1);
    setFlippedCards({});
  }, [activeTab, selectedCrop, searchQuery]);

  useEffect(() => {
    setFlippedCards({});
  }, [cardPage]);

  const currentData = dataMap[activeTab];
  const records = useMemo(() => currentData?.records || [], [currentData]);
  const crops = useMemo(() => currentData?.crops || [], [currentData]);

  // Reset selectedCrop if it doesn't exist in the newly switched tab
  useEffect(() => {
    if (selectedCrop !== 'all' && crops.length > 0 && !crops.includes(selectedCrop)) {
      setSelectedCrop('all');
    }
  }, [crops, selectedCrop]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      const cropMatch = selectedCrop === 'all' || rec.crop === selectedCrop;
      const ctrlMsg = getControlMessage(rec).toLowerCase();
      const qMatch =
        !q ||
        rec.crop.toLowerCase().includes(q) ||
        rec.nameEn.toLowerCase().includes(q) ||
        rec.nameTa.toLowerCase().includes(q) ||
        rec.controlMessage.toLowerCase().includes(q) ||
        ctrlMsg.includes(q);
      return cropMatch && qMatch;
    });
  }, [records, selectedCrop, searchQuery, getControlMessage]);

  const pagedRecords = useMemo(() => {
    const start = (cardPage - 1) * CARDS_PAGE_SIZE;
    return filteredRecords.slice(start, start + CARDS_PAGE_SIZE);
  }, [filteredRecords, cardPage]);

  const cropOptions = useMemo(
    () => [
      { value: 'all', label: `${c.allCrops} (${records.length})` },
      ...crops.map((crop) => ({
        value: crop,
        label: `${crop} (${records.filter((r) => r.crop === crop).length})`,
      })),
    ],
    [crops, records, c.allCrops]
  );

  const columns: ColumnsType<CropHealthRecord> = useMemo(() => {
    if (isMobileScreen) {
      return [
        {
          title: c.colSlNo,
          dataIndex: 'slNo',
          key: 'slNo',
          width: 42,
          align: 'center',
          render: (val: string) => <span className="font-mono text-xs text-text-muted">{val}</span>,
        },
        {
          title: c.colCrop,
          dataIndex: 'crop',
          key: 'crop',
          width: '32%',
          render: (val: string) => (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 max-w-full truncate">
              <Sprout size={11} className="shrink-0" />
              <span className="truncate">{val}</span>
            </span>
          ),
        },
        {
          title: activeTab === 'disease' ? c.colDiseaseName : c.colPestName,
          key: 'name',
          render: (_, rec) => (
            <span className="font-extrabold text-xs text-text-main block leading-snug line-clamp-2 break-words">
              {locale === 'ta' && rec.nameTa ? rec.nameTa : rec.nameEn || rec.nameTa}
            </span>
          ),
        },
        {
          title: '',
          key: 'view',
          width: 48,
          align: 'center',
          render: (_, rec) => (
            <button
              type="button"
              onClick={() => setSelectedMobileRecord(rec)}
              aria-label={`View advisory for ${rec.nameEn || rec.nameTa}`}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-600 dark:text-emerald-300 transition-colors cursor-pointer"
            >
              <Eye size={15} />
            </button>
          ),
        },
      ];
    }

    return [
      {
        title: c.colSlNo,
        dataIndex: 'slNo',
        key: 'slNo',
        width: '7%',
        align: 'center',
        render: (val: string) => <span className="font-mono text-xs text-text-muted">{val}</span>,
      },
      {
        title: c.colCrop,
        dataIndex: 'crop',
        key: 'crop',
        width: '16%',
        render: (val: string) => (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
            <Sprout size={12} />
            {val}
          </span>
        ),
      },
      {
        title: activeTab === 'disease' ? c.colDiseaseName : c.colPestName,
        key: 'name',
        width: '27%',
        render: (_, rec) => (
          <span className="font-extrabold text-xs sm:text-sm text-text-main block">
            {locale === 'ta' && rec.nameTa ? rec.nameTa : rec.nameEn || rec.nameTa}
          </span>
        ),
      },
      {
        title: c.colControlMessage,
        dataIndex: 'controlMessage',
        key: 'controlMessage',
        width: '50%',
        render: (_: any, rec: CropHealthRecord) => (
          <p className="text-xs text-text-secondary whitespace-pre-line leading-relaxed m-0">
            {getControlMessage(rec)}
          </p>
        ),
      },
    ];
  }, [c, activeTab, locale, getControlMessage, isMobileScreen]);

  const isDisease = activeTab === 'disease';

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden">
      {/* Background Photography Layer with Soft Vignette & Frosted Overlay */}
      <div
        className="fixed inset-0 pointer-events-none z-0 bg-cover bg-center bg-no-repeat transition-all duration-700 ease-in-out scale-105"
        style={{
          backgroundImage: `url('https://res.cloudinary.com/chk0va7a/image/upload/v1795773768/crop_img.jpg')`,
        }}
      />
      <div className="fixed inset-0 pointer-events-none z-0 gpu-accelerate" />

      {/* Subtle Atmospheric Glow */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className="absolute -top-28 left-1/4 w-[500px] h-[500px] rounded-full bg-emerald-500/10 blur-[130px]" />
        <div className="absolute top-1/3 -right-20 w-[420px] h-[420px] rounded-full bg-amber-500/10 blur-[120px]" />
      </div>

      <div className="relative z-10 fade-in flex flex-col gap-5 p-4 sm:p-6 lg:p-8 max-w-[1720px] w-full mx-auto pb-20">
        {/* Hero Header + Primary Tab Switch */}
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="relative overflow-hidden rounded-3xl glass-panel p-6 sm:p-8 shadow-xl border border-border-light"
        >
          <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-300">
                  <ShieldCheck size={13} />
                  {c.bannerTag}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-600 dark:text-cyan-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  {c.liveBadge}
                </span>
              </div>

              <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-text-main">
                <ShinyText text={c.pageTitle} speed={6} />
              </h1>
              <p className="text-xs sm:text-sm text-text-secondary leading-relaxed max-w-2xl">
                {c.pageSubtitle}
              </p>
            </div>

            {/* Two Tabs: Crop Disease Control | Pest Control */}
            <GooeyTabNav
              items={[
                { label: c.tabDisease, icon: <ShieldCheck size={15} /> },
                { label: c.tabPest, icon: <AlertTriangle size={15} /> },
              ]}
              activeIndex={activeTab === 'disease' ? 0 : 1}
              onChange={(idx) => setActiveTab(idx === 0 ? 'disease' : 'pest')}
              sticky={false}
              containerClassName="self-start lg:self-center shrink-0"
            />
          </div>
        </motion.div>

        {/* KPI Cards */}
        {!loading && !error && (
          <AnimatedContent
            distance={25}
            direction="vertical"
            duration={0.6}
            ease="back.out(1.2)"
            stagger={0.08}
            trigger="mount"
            className="grid grid-cols-1 sm:grid-cols-3 gap-4"
          >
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
                      {c.totalAdvisories}
                    </div>
                    <div className="text-[9px] font-mono text-emerald-300 mt-0.5">
                      {isDisease ? c.tabDisease : c.tabPest}
                    </div>
                  </div>
                  <span className="plan-reflective-card__tile !w-11 !h-11 flex items-center justify-center p-1 overflow-hidden rounded-2xl bg-slate-900/40 border border-white/10 shadow-inner text-emerald-400 shrink-0">
                    <FileText size={17} />
                  </span>
                </div>

                <div className="my-auto py-2 text-left">
                  <div className="text-2xl sm:text-3xl font-black text-white tracking-tight leading-none font-mono">
                    <AnimatedCounter value={records.length} />
                  </div>
                  <div className="text-[11px] text-slate-300 mt-1 font-medium">
                    {isDisease ? c.tabDisease : c.tabPest}
                  </div>
                </div>
              </div>
            </PlanSummaryReflectiveCard>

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
                      {c.cropsCovered}
                    </div>
                    <div className="text-[9px] font-mono text-cyan-300 mt-0.5">
                      {c.cropsCoverage}
                    </div>
                  </div>
                  <span className="plan-reflective-card__tile !w-11 !h-11 flex items-center justify-center p-1 overflow-hidden rounded-2xl bg-slate-900/40 border border-white/10 shadow-inner text-cyan-400 shrink-0">
                    <Sprout size={17} />
                  </span>
                </div>

                <div className="my-auto py-2 text-left">
                  <div className="text-2xl sm:text-3xl font-black text-cyan-400 tracking-tight leading-none font-mono">
                    <AnimatedCounter value={crops.length} />
                  </div>
                  <div className="text-[11px] text-slate-300 mt-1 font-medium">
                    Tamil Nadu Crops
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
                      {c.matchingRecords}
                    </div>
                    <div className="text-[9px] font-mono text-sky-300 mt-0.5">
                      {selectedCrop === 'all' ? c.allCrops : selectedCrop}
                    </div>
                  </div>
                  <span className="plan-reflective-card__tile !w-11 !h-11 flex items-center justify-center p-1 overflow-hidden rounded-2xl bg-slate-900/40 border border-white/10 shadow-inner text-sky-400 shrink-0">
                    <ShieldCheck size={17} />
                  </span>
                </div>

                <div className="my-auto py-2 text-left">
                  <div className="text-2xl sm:text-3xl font-black text-white tracking-tight leading-none font-mono">
                    <AnimatedCounter value={filteredRecords.length} />
                  </div>
                  <div className="text-[11px] text-slate-300 mt-1 font-medium truncate">
                    {selectedCrop === 'all' ? c.allCrops : selectedCrop}
                  </div>
                </div>
              </div>
            </PlanSummaryReflectiveCard>
          </AnimatedContent>
        )}

        {/* Filter Bar: Crop Select + Search + Cards/Table Switch */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.05 }}
          className="glass-panel p-4 rounded-2xl border border-border-light shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        >
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
            <Select
              value={selectedCrop}
              onChange={(val) => setSelectedCrop(val)}
              options={cropOptions}
              showSearch
              optionFilterProp="label"
              className="w-full sm:w-64 h-10"
              size="large"
            />

            <div className="relative flex-1 lg:max-w-md">
              <Search
                size={14}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={c.searchPlaceholder}
                className="w-full h-10 pl-9 pr-9 rounded-xl glass-surface border border-border-light text-xs font-semibold text-text-main placeholder:text-text-muted focus:outline-none focus:border-emerald-500/70 transition-colors"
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

          <GooeyTabNav
            items={[
              { label: 'Cards', icon: <LayoutGrid size={13} /> },
              { label: 'Table', icon: <TableList size={13} /> },
            ]}
            activeIndex={viewMode === 'cards' ? 0 : 1}
            onChange={(idx) => setViewMode(idx === 0 ? 'cards' : 'table')}
            sticky={false}
            size="sm"
            containerClassName="self-start lg:self-auto"
          />
        </motion.div>

        {/* Main Data Section */}
        {loading ? (
          <div className="glass-panel rounded-2xl border border-border-light p-6 space-y-4 animate-pulse">
            <div className="flex items-center gap-2 text-xs font-semibold text-text-muted">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <span>{c.loadingText}</span>
            </div>
            {viewMode === 'cards' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5 pt-2">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((card) => (
                  <div key={card} className="skeleton-box h-56 rounded-3xl" />
                ))}
              </div>
            ) : (
              [1, 2, 3, 4, 5, 6].map((row) => (
                <div key={row} className="skeleton-box h-12 rounded-xl" />
              ))
            )}
          </div>
        ) : error ? (
          <div className="glass-panel rounded-2xl border border-border-light p-12 text-center space-y-3">
            <span className="text-4xl inline-block">⚠️</span>
            <p className="text-xs text-rose-500 font-semibold">{error}</p>
            <button
              type="button"
              onClick={() => fetchTab(activeTab)}
              className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="glass-panel rounded-2xl border border-border-light p-12 text-center space-y-2">
            <Sprout size={28} className="mx-auto text-text-muted" />
            <p className="text-sm font-bold text-text-main">{c.noDataText}</p>
          </div>
        ) : viewMode === 'cards' ? (
          <div className="space-y-5">
            <AnimatedContent
              key={`crop-health-grid-${activeTab}-${selectedCrop}-${searchQuery}-${cardPage}`}
              distance={35}
              direction="vertical"
              duration={0.7}
              ease="back.out(1.2)"
              stagger={0.05}
              trigger="mount"
              className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5"
            >
              {pagedRecords.map((rec) => {
                const isFlipped = Boolean(flippedCards[rec.id]);
                return (
                  <div
                    key={rec.id}
                    className="relative w-full h-[270px] [perspective:1200px] select-none"
                  >
                    <div
                      onClick={() => toggleFlip(rec.id)}
                      className={`relative w-full h-full transition-transform duration-500 ease-out [transform-style:preserve-3d] cursor-pointer ${isFlipped ? '[transform:rotateY(180deg)]' : ''
                        }`}
                    >
                      {/* FRONT FACE: Shows Crop Name and Disease/Pest Name */}
                      <div
                        className={`absolute inset-0 w-full h-full [backface-visibility:hidden] [-webkit-backface-visibility:hidden] transition-opacity duration-300 ${
                          isFlipped ? 'pointer-events-none invisible opacity-0 z-0' : 'pointer-events-auto visible opacity-100 z-10'
                        }`}
                      >
                        <ReflectiveCard
                          height="100%"
                          width="100%"
                          radius={24}
                          enableTilt={!isFlipped}
                          tiltStrength={7}
                          intro={false}
                          className="h-full"
                        >
                          <div className="flex flex-col h-full justify-between items-center text-center">
                            {/* Top row */}
                            <div className="w-full flex items-center justify-between">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${isDisease
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                                  }`}
                              >
                                <Sprout size={12} />
                                <span>{rec.crop}</span>
                              </span>
                              <span className="font-mono text-[11px] font-bold text-text-muted">
                                #{rec.slNo}
                              </span>
                            </div>

                            {/* Center Disease / Pest Title */}
                            <div className="flex flex-col items-center justify-center my-auto px-2 py-1">
                              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400 mb-2.5 shadow-inner">
                                <Sprout size={24} />
                              </div>
                              <h3 className="text-base sm:text-lg font-extrabold text-text-main leading-snug line-clamp-2">
                                {locale === 'ta' && rec.nameTa ? rec.nameTa : rec.nameEn || rec.nameTa}
                              </h3>
                              <span className="text-[11px] font-semibold text-text-muted mt-1">
                                {isDisease ? c.tabDisease : c.tabPest}
                              </span>
                            </div>

                            {/* Bottom Flip Prompt */}
                            <div className="w-full pt-2.5 border-t border-border-subtle flex items-center justify-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                              <RefreshCw size={12} />
                              <span>{c.clickForControl}</span>
                            </div>
                          </div>
                        </ReflectiveCard>
                      </div>

                      {/* BACK FACE: Shows Control Advisory Measures & Details */}
                      <div
                        className={`absolute inset-0 w-full h-full [backface-visibility:hidden] [-webkit-backface-visibility:hidden] [transform:rotateY(180deg)] transition-opacity duration-300 ${
                          isFlipped ? 'pointer-events-auto visible opacity-100 z-10' : 'pointer-events-none invisible opacity-0 z-0'
                        }`}
                      >
                        <ReflectiveCard
                          height="100%"
                          width="100%"
                          radius={24}
                          enableTilt={isFlipped}
                          tiltStrength={7}
                          intro={false}
                          className="h-full"
                          onClick={() => toggleFlip(rec.id)}
                        >
                          <div className="flex flex-col h-full justify-between gap-2.5 text-left">
                            {/* Top row */}
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-text-main truncate max-w-[170px]">
                                {locale === 'ta' && rec.nameTa ? rec.nameTa : rec.nameEn || rec.nameTa}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleFlip(rec.id);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0 cursor-pointer transition-all shadow-sm active:scale-95"
                              >
                                <RefreshCw size={11} />
                                <span>{c.flipBack}</span>
                              </button>
                            </div>

                            {/* Advisory Control Heading & Details */}
                            <div className="flex-1 min-h-0 flex flex-col gap-1.5 my-1 overflow-hidden">
                              <div className="text-[10px] font-extrabold uppercase tracking-wider text-text-muted shrink-0">
                                {c.colControlMessage}
                              </div>
                              <div
                                onClick={(e) => {
                                  // If user has highlighted text for copying, don't flip; otherwise flip back
                                  const sel = window.getSelection()?.toString();
                                  if (sel && sel.trim().length > 0) {
                                    e.stopPropagation();
                                    return;
                                  }
                                  toggleFlip(rec.id);
                                }}
                                onWheel={(e) => e.stopPropagation()}
                                className="flex-1 overflow-y-auto pr-1.5 mini-scrollbar max-h-[140px] cursor-pointer"
                              >
                                <p className="text-xs text-text-secondary leading-relaxed whitespace-pre-line m-0 select-text">
                                  {getControlMessage(rec)}
                                </p>
                              </div>
                            </div>

                            {/* Bottom row: Clickable flip-back footer */}
                            <div
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleFlip(rec.id);
                              }}
                              className="flex items-center justify-between pt-2 border-t border-border-subtle text-[11px] text-text-muted cursor-pointer hover:text-emerald-500 transition-colors"
                            >
                              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                {rec.crop}
                              </span>
                              <span className="inline-flex items-center gap-1 font-bold text-emerald-600 dark:text-emerald-400">
                                <RefreshCw size={11} />
                                <span>{c.flipBack}</span>
                              </span>
                            </div>
                          </div>
                        </ReflectiveCard>
                      </div>
                    </div>
                  </div>
                );
              })}
            </AnimatedContent>

            {filteredRecords.length > CARDS_PAGE_SIZE && (
              <div className="flex justify-center pt-2">
                <Pagination
                  current={cardPage}
                  pageSize={CARDS_PAGE_SIZE}
                  total={filteredRecords.length}
                  showSizeChanger={false}
                  onChange={(page) => setCardPage(page)}
                />
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl glass-panel border border-border-light shadow-xl">
            <div className="w-full overflow-x-auto scrollbar-thin">
              <Table<CropHealthRecord>
                columns={columns}
                dataSource={filteredRecords}
                rowKey="id"
                tableLayout={isMobileScreen ? 'fixed' : undefined}
                size={isMobileScreen ? 'small' : 'middle'}
                pagination={{ pageSize: 15, showSizeChanger: false }}
                className="reservoirs-table"
                locale={{ emptyText: c.noDataText }}
              />
            </div>

            <div className="flex items-center justify-between px-5 py-3.5 border-t border-border-light bg-surface/40 text-xs text-text-muted">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck size={13} className="text-emerald-500" />
                {c.sourceNote}
              </span>
            </div>
          </div>
        )}

        {/* Mobile Advisory Detail Popup Modal */}
        <Modal
          open={Boolean(selectedMobileRecord)}
          onCancel={() => setSelectedMobileRecord(null)}
          footer={null}
          centered
          width={480}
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
          {selectedMobileRecord && (
            <div className="space-y-4 pt-1">
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-3 pr-8">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                  <Sprout size={12} />
                  <span>{selectedMobileRecord.crop}</span>
                </span>
                <span className="font-mono text-xs font-bold text-text-secondary bg-surface/80 px-2.5 py-1 rounded-lg border border-border-subtle">
                  #{selectedMobileRecord.slNo}
                </span>
              </div>

              <div>
                <h3 className="font-display text-lg font-black text-text-main leading-snug m-0">
                  {locale === 'ta' && selectedMobileRecord.nameTa
                    ? selectedMobileRecord.nameTa
                    : selectedMobileRecord.nameEn || selectedMobileRecord.nameTa}
                </h3>
                {locale === 'ta' && selectedMobileRecord.nameEn && selectedMobileRecord.nameTa && selectedMobileRecord.nameEn !== selectedMobileRecord.nameTa && (
                  <p className="text-xs text-text-muted mt-1 m-0">{selectedMobileRecord.nameEn}</p>
                )}
              </div>

              <div className="rounded-xl bg-surface/80 border border-border-subtle p-4 space-y-2">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  {c.colControlMessage}
                </div>
                <p className="text-xs sm:text-sm text-text-secondary whitespace-pre-line leading-relaxed m-0 max-h-64 overflow-y-auto pr-1">
                  {getControlMessage(selectedMobileRecord)}
                </p>
              </div>
            </div>
          )}
        </Modal>
      </div>
    </div>
  );
}

