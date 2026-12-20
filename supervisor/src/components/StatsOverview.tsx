import React from 'react';
import { Users, Navigation, AlertTriangle, CheckCircle2, DollarSign, Bike, Clock, ChevronLeft } from 'lucide-react';
import type { FleetStats } from '../types';
import { formatEGP } from '../utils/format';

interface StatsOverviewProps {
  stats: FleetStats | null;
  isLoading?: boolean;
  onNavigateTab: (tab: string) => void;
}

export const StatsOverview: React.FC<StatsOverviewProps> = ({ stats, isLoading = false, onNavigateTab }) => {
  if (!stats || isLoading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 lg:gap-4 mb-6">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm animate-pulse space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="h-3 w-24 max-w-full bg-slate-200 rounded-md" />
              <div className="w-8 h-8 rounded-xl bg-slate-100 shrink-0" />
            </div>
            <div className="h-7 w-28 max-w-full bg-slate-200 rounded-lg" />
            <div className="h-3 w-36 max-w-full bg-slate-100 rounded-md" />
          </div>
        ))}
      </div>
    );
  }

  const { fleet, orders, cash } = stats;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 lg:gap-4 mb-6">
      {/* 1. Fleet Status */}
      <button
        type="button"
        onClick={() => onNavigateTab('radar')}
        className="text-right bg-white hover:bg-slate-50/50 border border-slate-200 rounded-2xl p-4 cursor-pointer transition shadow-sm hover:shadow-md hover:border-primary-300 group min-w-0"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="text-xs font-semibold text-slate-500">أسطول الكباتن</span>
          <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-105 transition border border-emerald-100 shrink-0">
            <Bike className="w-4 h-4" />
          </div>
        </div>
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="text-xl sm:text-2xl font-extrabold text-slate-900">{fleet.online_drivers}</span>
          <span className="text-xs text-slate-500">متصل الآن / {fleet.total_drivers}</span>
        </div>
        <div className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-600 font-medium flex-wrap">
          <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
          <span>{fleet.busy_drivers} في رحلة</span>
          <span className="text-slate-300">•</span>
          <span className="inline-block w-2 h-2 rounded-full bg-slate-400" />
          <span>{fleet.offline_drivers} غير متصل</span>
        </div>
      </button>

      {/* 2. Live Orders & Dispatch */}
      <button
        type="button"
        onClick={() => onNavigateTab('dispatch')}
        className="text-right bg-white hover:bg-slate-50/50 border border-slate-200 rounded-2xl p-4 cursor-pointer transition shadow-sm hover:shadow-md hover:border-primary-300 group"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="text-xs font-semibold text-slate-500">الطلبات الجارية</span>
          <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center group-hover:scale-105 transition border border-blue-100 shrink-0">
            <Navigation className="w-4 h-4" />
          </div>
        </div>
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="text-xl sm:text-2xl font-extrabold text-slate-900">{orders.live_orders}</span>
          {orders.unassigned_orders > 0 ? (
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-bold">
              {orders.unassigned_orders} بانتظار تعيين
            </span>
          ) : (
            <span className="text-xs text-emerald-700 font-semibold flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> تم التعيين
            </span>
          )}
        </div>
        <div className="mt-2.5 text-[11px] text-slate-600 font-medium flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-slate-400" />
          <span>{orders.delivered_today} طلب تم تسليمه اليوم</span>
        </div>
      </button>

      {/* 3. Cash in Market */}
      <button
        type="button"
        onClick={() => onNavigateTab('cash')}
        className="text-right bg-white hover:bg-slate-50/50 border border-slate-200 rounded-2xl p-4 cursor-pointer transition shadow-sm hover:shadow-md hover:border-primary-300 group"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="text-xs font-semibold text-slate-500">كاش السوق المتراكم</span>
          <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-105 transition border border-amber-100 shrink-0">
            <DollarSign className="w-4 h-4" />
          </div>
        </div>
        <div className="flex items-baseline gap-1.5 flex-wrap">
          <span className="text-xl sm:text-2xl font-extrabold text-amber-600">
            {formatEGP(cash.total_cash_in_market, { showCurrency: false })}
          </span>
          <span className="text-xs font-bold text-slate-500">ج.م</span>
        </div>
        <div className="mt-2.5 text-[11px] font-medium">
          {cash.drivers_over_ceiling > 0 ? (
            <span className="text-rose-700 font-semibold flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span>
                {cash.drivers_over_ceiling} كابتن تجاوزوا السقف ({formatEGP(cash.cod_max_ceiling)})
              </span>
            </span>
          ) : (
            <span className="text-slate-500">
              سقف المديونية للكابتن: {formatEGP(cash.cod_max_ceiling)}
            </span>
          )}
        </div>
      </button>

      {/* 4. Pending Approval & Roster */}
      <button
        type="button"
        onClick={() => onNavigateTab('driver_applications')}
        className="text-right bg-white hover:bg-slate-50/50 border border-slate-200 rounded-2xl p-4 cursor-pointer transition shadow-sm hover:shadow-md hover:border-primary-300 group"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="text-xs font-semibold text-slate-500">طلبات الاعتماد</span>
          <div className="w-8 h-8 rounded-xl bg-primary-50 text-primary flex items-center justify-center group-hover:scale-105 transition border border-primary-100 shrink-0">
            <Users className="w-4 h-4" />
          </div>
        </div>
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="text-xl sm:text-2xl font-extrabold text-slate-900">
            {fleet.pending_approval + (stats.stores?.pending_approval || 0)}
          </span>
          <span className="text-xs text-slate-500">طلب جديد بانتظار المراجعة</span>
        </div>
        <div className="mt-2.5 text-[11px] font-semibold flex items-center gap-2 flex-wrap">
          {fleet.pending_approval > 0 && (
            <span className="text-amber-700">
              {fleet.pending_approval} كابتن
            </span>
          )}
          {(stats.stores?.pending_approval || 0) > 0 && (
            <span
              role="link"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onNavigateTab('store_applications');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.stopPropagation();
                  onNavigateTab('store_applications');
                }
              }}
              className="text-violet-700 underline underline-offset-2"
            >
              {stats.stores?.pending_approval} متجر/مشروع
            </span>
          )}
          {fleet.pending_approval === 0 && (stats.stores?.pending_approval || 0) === 0 ? (
            <span className="text-slate-500 font-normal">جميع الطلبات معتمدة ومحدثة</span>
          ) : (
            <ChevronLeft className="w-3 h-3 text-primary" />
          )}
        </div>
      </button>
    </div>
  );
};
