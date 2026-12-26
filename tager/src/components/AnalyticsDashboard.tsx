import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  DollarSign,
  ShoppingBag,
  TrendingUp,
  TrendingDown,
  Award,
  Clock,
  Star,
  BarChart3,
  Package,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Receipt,
} from 'lucide-react';
import { api, normalizeMediaUrl } from '../api/client';
import { useAuthStore } from '../store/authStore';
import { formatEGP } from '../utils/format';
import type { MerchantAnalyticsResponse } from '../types';

type AnalyticsRange = 'today' | 'week' | 'month';

const RANGE_OPTIONS: Array<{ id: AnalyticsRange; label: string }> = [
  { id: 'today', label: 'اليوم' },
  { id: 'week', label: 'آخر 7 أيام' },
  { id: 'month', label: 'آخر 30 يوم' },
];

const formatHourAr = (hour: number): string => {
  const normalized = ((hour % 24) + 24) % 24;
  const period = normalized >= 12 ? 'م' : 'ص';
  const h12 = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${h12}:00 ${period}`;
};

const ItemThumb: React.FC<{ src?: string | null; alt: string }> = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);
  const url = normalizeMediaUrl(src);
  if (!url || failed) {
    return (
      <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
        <Package size={18} />
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className="w-10 h-10 rounded-xl object-cover border border-slate-200 shrink-0 bg-slate-100"
    />
  );
};

export const AnalyticsDashboard: React.FC = () => {
  const restaurant = useAuthStore((s) => s.restaurant);
  const [range, setRange] = useState<AnalyticsRange>('week');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const { data, isLoading, isFetching, error, refetch } = useQuery<MerchantAnalyticsResponse>({
    queryKey: ['merchant-analytics', range],
    queryFn: async () => {
      const res = await api.getMerchantAnalytics(range);
      if (res.error || !res.data) {
        throw new Error(res.error || 'تعذر تحميل تقارير المبيعات');
      }
      return res.data;
    },
  });

  const summary = data?.summary;
  const series = data?.series ?? [];
  const topItems = (data?.top_items ?? []).slice(0, 5);
  const peakHours = data?.peak_hours ?? [];

  const maxRevenue = useMemo(() => {
    const vals = series.map((p) => Number(p.revenue) || 0);
    return Math.max(1, ...vals);
  }, [series]);

  const maxPeakOrders = useMemo(() => {
    const vals = peakHours.map((p) => Number(p.orders) || 0);
    return Math.max(1, ...vals);
  }, [peakHours]);

  // SVG Chart geometry (responsive viewBox)
  const chartW = 720;
  const chartH = 240;
  const padTop = 20;
  const padBottom = 34;
  const padLeft = 16;
  const padRight = 16;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;

  const points = useMemo(() => {
    if (series.length === 0) return [];
    const slotW = plotW / Math.max(1, series.length);
    return series.map((pt, idx) => {
      const rev = Number(pt.revenue) || 0;
      const ratio = rev / maxRevenue;
      const x = padLeft + idx * slotW + slotW / 2;
      const y = padTop + plotH - ratio * plotH;
      const barW = Math.min(34, Math.max(10, slotW * 0.48));
      const barH = Math.max(2, ratio * plotH);
      return {
        ...pt,
        revenue: rev,
        orders: Number(pt.orders) || 0,
        x,
        y,
        barX: x - barW / 2,
        barY: padTop + plotH - barH,
        barW,
        barH,
      };
    });
  }, [series, maxRevenue, plotW, plotH]);

  const areaPath = useMemo(() => {
    if (points.length < 2) return '';
    const lineCoords = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L ');
    const baselineY = (padTop + plotH).toFixed(1);
    return `M ${points[0].x.toFixed(1)},${baselineY} L ${lineCoords} L ${points[points.length - 1].x.toFixed(1)},${baselineY} Z`;
  }, [points, plotH]);

  const linePath = useMemo(() => {
    if (points.length < 2) return '';
    return `M ${points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L ')}`;
  }, [points]);

  const ratingValue = summary?.rating ?? restaurant?.rating ?? 0;
  const ratingCount = summary?.rating_count ?? restaurant?.rating_count ?? 0;
  const growthPct = summary?.revenue_growth_pct ?? null;

  return (
    <div className="flex-1 p-4 md:p-6 overflow-y-auto max-w-7xl mx-auto w-full space-y-6">
      {/* Header & Range Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-800 flex items-center gap-2">
            <BarChart3 size={22} className="text-primary" />
            <span>لوحة تقارير المبيعات والأداء</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            تحليلات حقيقية للإيرادات، الأصناف الأكثر مبيعاً، وأوقات الذروة لمتجرك.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-1 shadow-sm">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setHoveredIdx(null);
                  setRange(opt.id);
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition-all ${
                  range === opt.id
                    ? 'bg-primary text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition-colors shadow-sm disabled:opacity-50"
            title="تحديث التقارير"
          >
            <RefreshCw size={16} className={isFetching ? 'animate-spin text-primary' : ''} />
          </button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error instanceof Error ? error.message : 'تعذر تحميل بيانات التحليلات'}</span>
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white hover:bg-rose-700 text-xs font-bold shrink-0"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="bg-white rounded-2xl border border-slate-200 p-5 h-32 animate-pulse space-y-3">
                <div className="h-4 w-28 bg-slate-200 rounded" />
                <div className="h-7 w-36 bg-slate-200 rounded" />
                <div className="h-3 w-24 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-5 h-72 animate-pulse" />
        </div>
      ) : (
        <>
          {/* KPI Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Total Completed Revenue */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500">إجمالي المبيعات المكتملة</span>
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center">
                  <DollarSign size={20} />
                </div>
              </div>
              <div>
                <span className="text-2xl font-black text-slate-900">
                  {formatEGP(summary?.total_revenue ?? 0)}
                </span>
                <div className="mt-1.5 flex items-center gap-1 text-xs font-bold">
                  {growthPct !== null && Number.isFinite(growthPct) ? (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md ${
                        growthPct >= 0
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {growthPct >= 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                      <span>
                        {growthPct >= 0 ? '+' : ''}
                        {growthPct.toFixed(1)}% عن الفترة السابقة
                      </span>
                    </span>
                  ) : (
                    <span className="text-slate-400 font-medium">لا توجد فترة سابقة للمقارنة</span>
                  )}
                </div>
              </div>
            </div>

            {/* Completed Orders */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500">الطلبات المكتملة</span>
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 border border-blue-200 flex items-center justify-center">
                  <ShoppingBag size={20} />
                </div>
              </div>
              <div>
                <span className="text-2xl font-black text-slate-900">
                  {summary?.completed_orders ?? 0}
                </span>
                <p className="text-xs text-slate-400 font-medium mt-1">
                  من إجمالي {summary?.total_orders ?? 0} طلب ({summary?.cancelled_orders ?? 0} ملغي)
                </p>
              </div>
            </div>

            {/* Average Order Value */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500">متوسط قيمة الطلب</span>
                <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center">
                  <Receipt size={20} />
                </div>
              </div>
              <div>
                <span className="text-2xl font-black text-slate-900">
                  {formatEGP(summary?.avg_order_value ?? 0)}
                </span>
                <p className="text-xs text-slate-400 font-medium mt-1">
                  متوسط الفاتورة للطلبات المكتملة
                </p>
              </div>
            </div>

            {/* Completion Rate & Store Rating */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500">معدل الإتمام والتقييم</span>
                <div className="w-10 h-10 rounded-xl bg-pink-50 text-primary border border-pink-200 flex items-center justify-center">
                  <CheckCircle2 size={20} />
                </div>
              </div>
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-black text-slate-900">
                    {Number(summary?.completion_rate ?? 0).toFixed(1)}%
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-black text-amber-600 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg">
                    <Star size={12} className="fill-amber-500 text-amber-500" />
                    <span>{Number(ratingValue).toFixed(1)}</span>
                  </span>
                </div>
                <p className="text-xs text-slate-400 font-medium mt-1">
                  {ratingCount > 0 ? `بناءً على ${ratingCount} تقييم من العملاء` : 'لا توجد تقييمات مسجلة بعد'}
                </p>
              </div>
            </div>
          </div>

          {/* Responsive SVG Revenue & Orders Chart */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                  <TrendingUp size={17} className="text-primary" />
                  <span>منحنى المبيعات المكتملة</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  مرر المؤشر فوق أي نقطة لعرض تفاصيل المبيعات وعدد الطلبات
                </p>
              </div>
              {hoveredIdx !== null && points[hoveredIdx] && (
                <div className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-3">
                  <span className="text-slate-300">{points[hoveredIdx].label}</span>
                  <span className="text-pink-300 font-black">
                    {formatEGP(points[hoveredIdx].revenue)}
                  </span>
                  <span className="text-emerald-300">{points[hoveredIdx].orders} طلب</span>
                </div>
              )}
            </div>

            {points.length === 0 ? (
              <div className="h-52 flex flex-col items-center justify-center text-slate-400 text-xs font-bold">
                <BarChart3 size={34} className="text-slate-300 mb-2" />
                <span>لا توجد مبيعات مسجلة خلال هذه الفترة</span>
              </div>
            ) : (
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  className="w-full min-w-[480px] h-56 select-none"
                  role="img"
                  aria-label="رسم بياني لمبيعات المتجر"
                >
                  <defs>
                    <linearGradient id="nawlnyAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#D70F64" stopOpacity="0.22" />
                      <stop offset="100%" stopColor="#D70F64" stopOpacity="0.01" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal grid lines */}
                  {[0, 0.25, 0.5, 0.75, 1].map((step) => {
                    const y = padTop + plotH * (1 - step);
                    return (
                      <line
                        key={step}
                        x1={padLeft}
                        x2={chartW - padRight}
                        y1={y}
                        y2={y}
                        stroke="#e2e8f0"
                        strokeDasharray={step === 0 ? undefined : '4 4'}
                        strokeWidth={1}
                      />
                    );
                  })}

                  {/* Area fill */}
                  {areaPath && <path d={areaPath} fill="url(#nawlnyAreaGrad)" />}

                  {/* Bars */}
                  {points.map((p, idx) => {
                    const isHovered = hoveredIdx === idx;
                    return (
                      <g
                        key={`${p.label}-${idx}`}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={p.barX}
                          y={p.barY}
                          width={p.barW}
                          height={p.barH}
                          rx={6}
                          fill={isHovered ? '#B00C52' : '#D70F64'}
                          fillOpacity={isHovered ? 0.95 : 0.75}
                        />
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={isHovered ? 5 : 3}
                          fill="#ffffff"
                          stroke="#D70F64"
                          strokeWidth={2}
                        />
                        {(points.length <= 12 || idx % Math.ceil(points.length / 10) === 0) && (
                          <text
                            x={p.x}
                            y={chartH - 10}
                            textAnchor="middle"
                            fontSize="10"
                            fill="#64748b"
                            fontWeight="700"
                          >
                            {p.label}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Smooth line connecting top centers */}
                  {linePath && (
                    <path
                      d={linePath}
                      fill="none"
                      stroke="#D70F64"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      pointerEvents="none"
                    />
                  )}
                </svg>
              </div>
            )}
          </div>

          {/* Bottom Split: Top 5 Selling Items + Real Peak Hours */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Top 5 Selling Items */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                  <Award size={18} className="text-primary" />
                  <span>الأصناف الأكثر مبيعاً</span>
                </h3>
                <span className="text-[11px] font-bold text-slate-400">أعلى 5 أصناف</span>
              </div>

              {topItems.length === 0 ? (
                <div className="py-10 text-center text-slate-400 text-xs font-bold">
                  لا توجد أصناف مباعة خلال هذه الفترة
                </div>
              ) : (
                <div className="space-y-3">
                  {topItems.map((item, idx) => (
                    <div
                      key={item.id || `${item.name}-${idx}`}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50/70 border border-slate-100"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-6 h-6 rounded-lg bg-pink-50 text-primary border border-pink-100 text-xs font-black flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <ItemThumb src={item.image} alt={item.name} />
                        <div className="min-w-0">
                          <p className="font-extrabold text-xs text-slate-800 truncate">{item.name}</p>
                          <p className="text-[11px] text-slate-500 font-semibold">
                            {item.quantity} وحدة مباعة
                          </p>
                        </div>
                      </div>
                      <span className="font-black text-xs text-primary shrink-0">
                        {formatEGP(item.revenue)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Real Peak Hours Breakdown */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                  <Clock size={18} className="text-primary" />
                  <span>توزيع ساعات الذروة</span>
                </h3>
                <span className="text-[11px] font-bold text-slate-400">حسب عدد الطلبات</span>
              </div>

              {peakHours.length === 0 ? (
                <div className="py-10 text-center text-slate-400 text-xs font-bold">
                  لا تتوفر بيانات كافية لحساب ساعات الذروة خلال هذه الفترة
                </div>
              ) : (
                <div className="space-y-3">
                  {peakHours.slice(0, 6).map((slot) => {
                    const widthPct = Math.max(8, Math.round(((Number(slot.orders) || 0) / maxPeakOrders) * 100));
                    return (
                      <div key={slot.hour} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-extrabold text-slate-700">
                            {slot.label || formatHourAr(slot.hour)}
                          </span>
                          <span className="font-bold text-slate-500">
                            {slot.orders} طلب
                            {slot.revenue != null ? ` • ${formatEGP(slot.revenue, 0)}` : ''}
                          </span>
                        </div>
                        <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary rounded-full transition-all"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
