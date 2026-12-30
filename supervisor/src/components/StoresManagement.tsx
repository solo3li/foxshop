import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ProgressiveImage } from './ProgressiveImage';
import {
  Store,
  BarChart3,
  Search,
  RefreshCw,
  Star,
  Phone,
  MapPin,
  Clock,
  Flame,
  Power,
  AlertTriangle,
  Receipt,
  Package,
  Headphones,
  Eye,
  X,
  TrendingUp,
  Award,
  DollarSign,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Truck,
  Building2,
  SlidersHorizontal,
  ChevronRight,
  ChevronLeft,
  Loader2,
  Landmark,
} from 'lucide-react';
import { api, normalizeMediaUrl } from '../api/client';
import type {
  SupervisorStoreDetailResponse,
  SupervisorStoreItem,
  SupervisorStoresAnalyticsResponse,
  SupervisorStoresListResponse,
} from '../types';
import { formatDateEG, formatEGP, formatPaymentMethodAr } from '../utils/format';
import { PaymentSettingsModal } from './PaymentSettingsModal';

interface StoresManagementProps {
  isOpsManager: boolean;
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void;
  onOpenStoreInvoices: (restaurantId: string) => void;
  onOpenStoreOrders: (restaurantName: string) => void;
  onOpenStoreSupport: (ownerQuery: string) => void;
}

type SubTab = 'directory' | 'analytics';

const PERIOD_OPTIONS = [
  { id: '1', label: 'اليوم' },
  { id: '7', label: 'آخر 7 أيام' },
  { id: '30', label: 'آخر 30 يوم' },
  { id: 'all', label: 'الكل' },
];

const SORT_OPTIONS = [
  { id: 'gmv', label: 'الأعلى مبيعاً' },
  { id: 'orders', label: 'الأكثر طلباً' },
  { id: 'cancel_rate', label: 'الأعلى إلغاءً' },
  { id: 'rating', label: 'الأعلى تقييماً' },
  { id: 'unbilled', label: 'أعلى رصيد غير مفوتر' },
  { id: 'name', label: 'الاسم أبجدياً' },
];

export const StoresManagement: React.FC<StoresManagementProps> = ({
  isOpsManager,
  onNotify,
  onOpenStoreInvoices,
  onOpenStoreOrders,
  onOpenStoreSupport,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const cleanStoreSeg = location.pathname.replace(/^\/stores\/?/, '').replace(/\/+$/, '');
  const routeSubTab: SubTab = cleanStoreSeg === 'analytics' ? 'analytics' : 'directory';
  const routeStoreId = cleanStoreSeg && cleanStoreSeg !== 'analytics' ? cleanStoreSeg : null;

  const subTab: SubTab = routeSubTab;
  const setSubTab = useCallback(
    (next: SubTab) => {
      navigate(next === 'analytics' ? '/stores/analytics' : '/stores');
    },
    [navigate]
  );
  const [days, setDays] = useState<string>('30');

  // Directory State
  const [listData, setListData] = useState<SupervisorStoresListResponse | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [sectorFilter, setSectorFilter] = useState('ALL');
  const [zoneFilter, setZoneFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('all');
  const [deliveryModeFilter, setDeliveryModeFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('gmv');
  const [page, setPage] = useState(1);

  // Analytics State
  const [analyticsData, setAnalyticsData] = useState<SupervisorStoresAnalyticsResponse | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);

  // Store Detail Modal State
  const [detailStoreId, setDetailStoreId] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<SupervisorStoreDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Commercial Edit State (Ops Manager / Admin only)
  const [editCommRate, setEditCommRate] = useState('');
  const [editDeliveryMode, setEditDeliveryMode] = useState('PLATFORM_MANAGED');
  const [editReason, setEditReason] = useState('');
  const [savingCommercial, setSavingCommercial] = useState(false);

  // Busy / Active Action Modal State
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [toggleActiveTarget, setToggleActiveTarget] = useState<SupervisorStoreItem | null>(null);
  const [toggleActiveReason, setToggleActiveReason] = useState('');
  const [showPaymentSettingsModal, setShowPaymentSettingsModal] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadDirectory = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    const res = await api.getStores({
      days,
      q: debouncedQ || undefined,
      sector: sectorFilter,
      zone_id: zoneFilter,
      status: statusFilter,
      delivery_mode: deliveryModeFilter,
      sort_by: sortBy,
      page,
      page_size: 20,
    });
    if (res.data) {
      setListData(res.data);
    } else {
      const msg = res.error || 'تعذر تحميل بيانات المتاجر';
      setListError(msg);
      onNotify(msg, 'error');
    }
    setLoadingList(false);
  }, [days, debouncedQ, sectorFilter, zoneFilter, statusFilter, deliveryModeFilter, sortBy, page, onNotify]);

  const loadAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    setAnalyticsError(null);
    const res = await api.getStoresAnalytics(days);
    if (res.data) {
      setAnalyticsData(res.data);
    } else {
      const msg = res.error || 'تعذر تحميل إحصائيات المتاجر';
      setAnalyticsError(msg);
      onNotify(msg, 'error');
    }
    setLoadingAnalytics(false);
  }, [days, onNotify]);

  useEffect(() => {
    if (subTab === 'directory') {
      loadDirectory();
    } else {
      loadAnalytics();
    }
  }, [subTab, loadDirectory, loadAnalytics]);

  const openStoreDetail = useCallback(
    async (storeId: string, syncUrl = true) => {
      if (syncUrl && routeStoreId !== storeId) {
        navigate(`/stores/${storeId}`);
      }
      setDetailStoreId(storeId);
      setDetailData(null);
      setLoadingDetail(true);
      const res = await api.getStoreDetail(storeId, days);
      if (res.data) {
        setDetailData(res.data);
        setEditCommRate(
          res.data.store.commission_rate !== null && res.data.store.commission_rate !== undefined
            ? String(res.data.store.commission_rate)
            : ''
        );
        setEditDeliveryMode(res.data.store.delivery_mode || 'PLATFORM_MANAGED');
        setEditReason('');
      } else {
        onNotify(res.error || 'تعذر تحميل تفاصيل المتجر', 'error');
        setDetailStoreId(null);
      }
      setLoadingDetail(false);
    },
    [days, navigate, onNotify, routeStoreId]
  );

  useEffect(() => {
    if (routeStoreId && routeStoreId !== detailStoreId) {
      void openStoreDetail(routeStoreId, false);
    } else if (!routeStoreId && detailStoreId) {
      setDetailStoreId(null);
      setDetailData(null);
    }
  }, [routeStoreId]);

  const refreshAfterMutation = async (storeId?: string) => {
    if (subTab === 'directory') await loadDirectory();
    else await loadAnalytics();
    if (storeId && detailStoreId === storeId) {
      const res = await api.getStoreDetail(storeId, days);
      if (res.data) setDetailData(res.data);
    }
  };

  const handleToggleBusy = async (store: SupervisorStoreItem) => {
    setActionBusyId(store.id);
    const res = await api.storeAction(store.id, {
      action: 'toggle_busy',
      is_busy: !store.is_busy,
    });
    setActionBusyId(null);
    if (res.data) {
      onNotify(res.data.message || 'تم تحديث وضع المتجر', 'success');
      await refreshAfterMutation(store.id);
    } else {
      onNotify(res.error || 'فشل تغيير وضع الانشغال', 'error');
    }
  };

  const handleConfirmToggleActive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!toggleActiveTarget) return;
    const nextActive = !toggleActiveTarget.is_active;
    if (!nextActive && !toggleActiveReason.trim()) {
      onNotify('يرجى إدخال سبب تعطيل المتجر', 'error');
      return;
    }
    setActionBusyId(toggleActiveTarget.id);
    const res = await api.storeAction(toggleActiveTarget.id, {
      action: 'toggle_active',
      is_active: nextActive,
      reason: toggleActiveReason.trim(),
    });
    setActionBusyId(null);
    if (res.data) {
      onNotify(res.data.message || 'تم تحديث حالة المتجر', 'success');
      const targetId = toggleActiveTarget.id;
      setToggleActiveTarget(null);
      setToggleActiveReason('');
      await refreshAfterMutation(targetId);
    } else {
      onNotify(res.error || 'تعذر تحديث حالة المتجر', 'error');
    }
  };

  const handleSaveCommercial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailData) return;
    setSavingCommercial(true);
    const res = await api.storeAction(detailData.store.id, {
      action: 'update_commercial',
      commission_rate: editCommRate.trim() === '' ? null : editCommRate.trim(),
      delivery_mode: editDeliveryMode,
      reason: editReason.trim(),
    });
    setSavingCommercial(false);
    if (res.data) {
      onNotify(res.data.message || 'تم تحديث الإعدادات التجارية للمتجر', 'success');
      await refreshAfterMutation(detailData.store.id);
    } else {
      onNotify(res.error || 'تعذر حفظ الإعدادات التجارية', 'error');
    }
  };

  const stores = listData?.stores || [];
  const counts = listData?.global_counts;
  const sectors = listData?.sectors || [];
  const zones = listData?.zones || [];

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header + Sub-tabs + Period Selector */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-primary flex items-center justify-center text-white shadow-md shadow-primary/20 shrink-0">
            <Store className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900">المتاجر والإحصائيات</h1>
            <p className="text-xs sm:text-sm text-slate-500">
              متابعة تشغيل المتاجر والشركاء لحظياً، تحليل المبيعات والعمولات، وضبط الجودة والمخاطر
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 max-w-full">
          {/* Sub-tabs */}
          <div className="flex flex-wrap sm:inline-flex max-w-full bg-slate-100 p-1 rounded-xl border border-slate-200 gap-1 sm:gap-0">
            <button
              type="button"
              onClick={() => setSubTab('directory')}
              className={`flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                subTab === 'directory'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Store className="w-4 h-4 text-primary shrink-0" />
              <span>دليل ومراقبة المتاجر</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('analytics')}
              className={`flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                subTab === 'analytics'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-4 h-4 text-primary shrink-0" />
              <span>إحصائيات وتصنيف المتاجر</span>
            </button>
          </div>

          {/* Period Pills */}
          <div className="inline-flex max-w-full overflow-x-auto bg-slate-100 p-1 rounded-xl border border-slate-200">
            {PERIOD_OPTIONS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setDays(p.id);
                  setPage(1);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition shrink-0 whitespace-nowrap ${
                  days === p.id
                    ? 'bg-primary text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {isOpsManager && (
            <button
              type="button"
              onClick={() => setShowPaymentSettingsModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition"
            >
              <Landmark className="w-4 h-4" />
              <span>بيانات InstaPay والتحويل</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => (subTab === 'directory' ? loadDirectory() : loadAnalytics())}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition"
          >
            <RefreshCw className={`w-4 h-4 ${loadingList || loadingAnalytics ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: DIRECTORY */}
      {subTab === 'directory' && (
        <>
          {/* Quick Status Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setPage(1);
              }}
              className={`text-right bg-white rounded-2xl border p-4 shadow-sm transition hover:border-primary/40 ${
                statusFilter === 'all' ? 'border-primary ring-2 ring-primary/10' : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-500">إجمالي المتاجر</span>
                <Building2 className="w-4 h-4 text-slate-400" />
              </div>
              <div className="text-2xl font-black text-slate-900">{counts?.total_stores ?? 0}</div>
              <div className="text-[11px] text-slate-400 mt-1">
                العمولة الافتراضية {counts?.default_commission_rate ?? 15}%
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusFilter('active');
                setPage(1);
              }}
              className={`text-right bg-white rounded-2xl border p-4 shadow-sm transition hover:border-emerald-300 ${
                statusFilter === 'active' ? 'border-emerald-500 ring-2 ring-emerald-500/10' : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-500">متاجر مفعّلة ونشطة</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="text-2xl font-black text-emerald-600">{counts?.active_stores ?? 0}</div>
              <div className="text-[11px] text-slate-400 mt-1">تستقبل الطلبات حالياً</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusFilter('busy');
                setPage(1);
              }}
              className={`text-right bg-white rounded-2xl border p-4 shadow-sm transition hover:border-amber-300 ${
                statusFilter === 'busy' ? 'border-amber-500 ring-2 ring-amber-500/10' : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-500">في وضع المشغول</span>
                <Flame className="w-4 h-4 text-amber-500" />
              </div>
              <div className="text-2xl font-black text-amber-600">{counts?.busy_stores ?? 0}</div>
              <div className="text-[11px] text-slate-400 mt-1">موقوفة مؤقتاً للضغط</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusFilter('inactive');
                setPage(1);
              }}
              className={`text-right bg-white rounded-2xl border p-4 shadow-sm transition hover:border-rose-300 ${
                statusFilter === 'inactive' ? 'border-rose-500 ring-2 ring-rose-500/10' : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-500">متاجر معطلة</span>
                <XCircle className="w-4 h-4 text-rose-500" />
              </div>
              <div className="text-2xl font-black text-rose-600">{counts?.inactive_stores ?? 0}</div>
              <div className="text-[11px] text-slate-400 mt-1">موقوفة إدارياً</div>
            </button>
          </div>

          {/* Search & Filters Bar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3">
              <div className="relative lg:col-span-2">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="ابحث باسم المتجر، المالك، الهاتف أو العنوان..."
                  className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:border-primary"
                />
              </div>

              <select
                value={sectorFilter}
                onChange={(e) => {
                  setSectorFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white focus:outline-none focus:border-primary"
              >
                <option value="ALL">كل القطاعات</option>
                {sectors.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name}
                  </option>
                ))}
              </select>

              <select
                value={zoneFilter}
                onChange={(e) => {
                  setZoneFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white focus:outline-none focus:border-primary"
              >
                <option value="ALL">كل الزونات</option>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>

              <select
                value={deliveryModeFilter}
                onChange={(e) => {
                  setDeliveryModeFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white focus:outline-none focus:border-primary"
              >
                <option value="ALL">كل أنظمة التوصيل</option>
                <option value="PLATFORM_MANAGED">أسطول المنصة</option>
                <option value="STORE_OWN_FLEET">أسطول المتجر الخاص</option>
              </select>

              <select
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white focus:outline-none focus:border-primary"
              >
                {SORT_OPTIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    ترتيب: {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Stores Table */}
          {loadingList && !listData ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-16 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-primary mx-auto mb-2" />
              <p className="text-xs text-slate-500">جاري تحميل بيانات المتاجر...</p>
            </div>
          ) : listError && !listData ? (
            <div className="bg-white rounded-2xl border border-rose-200 p-10 text-center space-y-2">
              <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
              <p className="text-sm font-bold text-rose-700">{listError}</p>
            </div>
          ) : stores.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-14 text-center space-y-2">
              <Store className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-700">لا توجد متاجر مطابقة للفلاتر الحالية</p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1040px] text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold whitespace-nowrap">
                    <tr>
                      <th className="py-3.5 px-4">المتجر والقطاع</th>
                      <th className="py-3.5 px-3">المالك والمنطقة</th>
                      <th className="py-3.5 px-3">الحالة والتوصيل</th>
                      <th className="py-3.5 px-3">الطلبات والجودة</th>
                      <th className="py-3.5 px-3">المبيعات (GMV)</th>
                      <th className="py-3.5 px-3">المالية والعمولة</th>
                      <th className="py-3.5 px-4">إجراءات واختصارات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stores.map((st) => {
                      const logo = normalizeMediaUrl(st.logo_url);
                      const isMutating = actionBusyId === st.id;
                      return (
                        <tr key={st.id} className="hover:bg-slate-50/70 transition align-top">
                          {/* Store + Sector */}
                          <td className="py-3.5 px-4">
                            <div className="flex items-start gap-3">
                              <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                                {logo ? (
                                  <ProgressiveImage src={logo} alt={st.name} className="w-full h-full object-cover" />
                                ) : (
                                  <Store className="w-5 h-5 text-slate-400" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => openStoreDetail(st.id)}
                                  className="font-extrabold text-sm text-slate-900 hover:text-primary text-right transition"
                                >
                                  {st.name}
                                </button>
                                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                                    {st.sector_name}
                                  </span>
                                  <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-amber-600">
                                    <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                                    {st.rating.toFixed(1)}
                                    <span className="text-slate-400 font-normal">({st.rating_count})</span>
                                  </span>
                                  {st.live_orders > 0 && (
                                    <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-extrabold">
                                      {st.live_orders} جاري الآن
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Owner + Zones */}
                          <td className="py-3.5 px-3 max-w-[200px]">
                            <div className="font-bold text-slate-800">{st.owner_name || st.owner_username || '—'}</div>
                            {st.owner_phone && (
                              <a
                                href={`tel:${st.owner_phone}`}
                                className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline mt-0.5"
                                dir="ltr"
                              >
                                <Phone className="w-3 h-3" />
                                {st.owner_phone}
                              </a>
                            )}
                            <div className="flex flex-wrap gap-1 mt-1">
                              {st.zones.length > 0 ? (
                                st.zones.map((z) => (
                                  <span
                                    key={z.id}
                                    className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold"
                                  >
                                    {z.name}
                                  </span>
                                ))
                              ) : (
                                <span className="text-[10px] text-slate-400">نطاق {st.address_text}</span>
                              )}
                            </div>
                          </td>

                          {/* Status + Delivery Mode */}
                          <td className="py-3.5 px-3">
                            <div className="flex flex-wrap gap-1">
                              {!st.is_active ? (
                                <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                                  معطل
                                </span>
                              ) : st.is_busy ? (
                                <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                  مشغول مؤقتاً
                                </span>
                              ) : st.is_open_now ? (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                  متاح ومفتوح
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold">
                                  مغلق حسب المواعيد
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-600 mt-1.5 flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold text-[10px] border ${
                                  st.delivery_mode === 'STORE_OWN_FLEET'
                                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                    : 'bg-slate-50 text-slate-600 border-slate-200'
                                }`}
                              >
                                <Truck className="w-3 h-3" />
                                <span>
                                  {st.delivery_mode === 'STORE_OWN_FLEET'
                                    ? `أسطول خاص (${st.own_fleet_captains_count ?? 0} كابتن)`
                                    : st.delivery_mode_display}
                                </span>
                              </span>
                              {(st.assigned_agencies || []).map((ag) => (
                                <span
                                  key={ag.id}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[10px]"
                                >
                                  مكتب خارجي: {ag.name}
                                </span>
                              ))}
                              {st.pending_delivery_mode && (
                                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-extrabold text-[10px]">
                                  <span>
                                    طلب تحويل إلى: {st.pending_delivery_mode === 'STORE_OWN_FLEET' ? 'أسطول خاص' : 'أسطول المنصة'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      const r = await api.decideStoreDeliveryMode(st.id, { action: 'approve' });
                                      if (r.error) onNotify(r.error, 'error');
                                      else {
                                        onNotify(r.data?.message || 'تمت الموافقة على تبديل الأسطول', 'success');
                                        void refreshAfterMutation(st.id);
                                      }
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                                  >
                                    موافقة
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      const reason = window.prompt('سبب الرفض (اختياري):');
                                      if (reason === null) return;
                                      const r = await api.decideStoreDeliveryMode(st.id, { action: 'reject', reason });
                                      if (r.error) onNotify(r.error, 'error');
                                      else {
                                        onNotify(r.data?.message || 'تم رفض الطلب', 'success');
                                        void refreshAfterMutation(st.id);
                                      }
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                                  >
                                    رفض
                                  </button>
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              تحضير {st.estimated_prep_time_minutes} د • {st.available_items_count}/{st.menu_items_count} صنف
                            </div>
                          </td>

                          {/* Orders & Quality */}
                          <td className="py-3.5 px-3">
                            <div className="font-extrabold text-slate-900">
                              {st.delivered_orders} <span className="text-slate-400 font-medium">/ {st.period_orders} طلب</span>
                            </div>
                            <div
                              className={`text-[11px] font-bold mt-1 ${
                                st.cancellation_rate >= 15 ? 'text-rose-600' : 'text-slate-500'
                              }`}
                            >
                              إلغاء: {st.cancellation_rate}% ({st.cancelled_orders})
                            </div>
                            {st.returns_count > 0 && (
                              <div className="text-[11px] font-bold text-amber-700 mt-0.5">
                                مرتجعات: {st.returns_count} ({formatEGP(st.returns_amount)})
                              </div>
                            )}
                          </td>

                          {/* GMV */}
                          <td className="py-3.5 px-3">
                            <div className="font-black text-slate-900">{formatEGP(st.gmv_total)}</div>
                            <div className="text-[10px] text-slate-500 mt-1">
                              كاش: {formatEGP(st.gmv_cod)}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              أونلاين: {formatEGP(st.gmv_online)}
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              متوسط الطلب: {formatEGP(st.aov)}
                            </div>
                          </td>

                          {/* Finance & Invoices */}
                          <td className="py-3.5 px-3">
                            <div className="text-[11px] font-bold text-slate-800">
                              عمولة ({st.effective_commission_rate}%): {formatEGP(st.estimated_commission)}
                            </div>
                            <div className="text-[10px] text-slate-500 mt-1">
                              غير مفوتر: {st.unbilled_orders_count} ({formatEGP(st.unbilled_sales_total)})
                            </div>
                            {st.due_from_vendor_total > 0 && (
                              <div className="text-[10px] font-bold text-rose-600 mt-0.5">
                                مستحق للمنصة: {formatEGP(st.due_from_vendor_total)}
                              </div>
                            )}
                            {st.payable_to_vendor_total > 0 && (
                              <div className="text-[10px] font-bold text-emerald-700 mt-0.5">
                                مستحق للمتجر: {formatEGP(st.payable_to_vendor_total)}
                              </div>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="py-3.5 px-4">
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => openStoreDetail(st.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold hover:bg-slate-800 transition"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                التفاصيل
                              </button>
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => handleToggleBusy(st)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                                  st.is_busy
                                    ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <Flame className="w-3.5 h-3.5" />
                                {st.is_busy ? 'إلغاء مشغول' : 'مشغول'}
                              </button>
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => {
                                  setToggleActiveTarget(st);
                                  setToggleActiveReason('');
                                }}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                                  st.is_active
                                    ? 'bg-white border-rose-200 text-rose-700 hover:bg-rose-50'
                                    : 'bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100'
                                }`}
                              >
                                <Power className="w-3.5 h-3.5" />
                                {st.is_active ? 'تعطيل' : 'تفعيل'}
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1.5 mt-1.5">
                              <button
                                type="button"
                                onClick={() => onOpenStoreInvoices(st.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold transition"
                              >
                                <Receipt className="w-3 h-3" />
                                الفواتير
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenStoreOrders(st.name)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold transition"
                              >
                                <Package className="w-3 h-3" />
                                الطلبات
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenStoreSupport(st.owner_name || st.owner_username || st.name)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold transition"
                              >
                                <Headphones className="w-3 h-3" />
                                الدعم
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-100 bg-slate-50/60 text-xs">
                <span className="text-slate-500 font-semibold">
                  عرض {stores.length} من أصل {listData?.total_count ?? 0} متجر
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold disabled:opacity-40"
                  >
                    <ChevronRight className="w-4 h-4" />
                    السابق
                  </button>
                  <span className="font-bold text-slate-700">صفحة {page}</span>
                  <button
                    type="button"
                    disabled={!listData?.has_next}
                    onClick={() => setPage((p) => p + 1)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold disabled:opacity-40"
                  >
                    التالي
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* SUB-TAB 2: ANALYTICS & LEADERBOARDS */}
      {subTab === 'analytics' && (
        <>
          {loadingAnalytics && !analyticsData ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-16 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-primary mx-auto mb-2" />
              <p className="text-xs text-slate-500">جاري تحليل مبيعات وأداء المتاجر...</p>
            </div>
          ) : analyticsError || !analyticsData ? (
            <div className="bg-white rounded-2xl border border-rose-200 p-10 text-center space-y-2">
              <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
              <p className="text-sm font-bold text-rose-700">{analyticsError || 'تعذر تحميل الإحصائيات'}</p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Executive Financial & Volume KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-500">إجمالي مبيعات المتاجر (GMV)</span>
                    <TrendingUp className="w-4 h-4 text-primary" />
                  </div>
                  <div className="text-2xl font-black text-slate-900">
                    {formatEGP(analyticsData.summary.gmv_total)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1.5 flex items-center justify-between">
                    <span>كاش: {formatEGP(analyticsData.summary.gmv_cod)}</span>
                    <span>أونلاين: {formatEGP(analyticsData.summary.gmv_online)}</span>
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-500">عمولة المنصة المقدرة</span>
                    <DollarSign className="w-4 h-4 text-emerald-600" />
                  </div>
                  <div className="text-2xl font-black text-emerald-700">
                    {formatEGP(analyticsData.summary.total_estimated_commission)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1.5">
                    متوسط قيمة الطلب (AOV): {formatEGP(analyticsData.summary.aov)}
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-500">الطلبات ونسبة الإلغاء</span>
                    <Package className="w-4 h-4 text-blue-600" />
                  </div>
                  <div className="text-2xl font-black text-slate-900">
                    {analyticsData.summary.delivered_orders}{' '}
                    <span className="text-xs font-semibold text-slate-400">
                      مكتمل / {analyticsData.summary.period_orders}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1.5">
                    إلغاء: {analyticsData.summary.overall_cancellation_rate}% • مرتجعات:{' '}
                    {analyticsData.summary.total_returns_count}
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-500">غير المفوتر والفواتير المفتوحة</span>
                    <Receipt className="w-4 h-4 text-amber-600" />
                  </div>
                  <div className="text-xl font-black text-slate-900">
                    {formatEGP(analyticsData.summary.total_unbilled_sales)}
                    <span className="text-xs font-semibold text-slate-400 mr-1">
                      ({analyticsData.summary.total_unbilled_orders} طلب)
                    </span>
                  </div>
                  <div className="text-[11px] mt-1.5 flex items-center justify-between">
                    <span className="text-rose-600 font-bold">
                      على التجار: {formatEGP(analyticsData.summary.total_open_due_from_vendors)}
                    </span>
                    <span className="text-emerald-700 font-bold">
                      للتجار: {formatEGP(analyticsData.summary.total_open_payable_to_vendors)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Unit Economics & Delivery Subsidy Breakdown */}
              {analyticsData.unit_economics && (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h2 className="text-sm font-extrabold text-slate-900">
                        اقتصاديات التوصيل ودعم الطلبات (Unit Economics)
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        مقارنة أجور الكباتن المستقلة مقابل رسوم التوصيل المحصلة من العملاء والدعم الممول ذاتياً من العمولة
                      </p>
                    </div>
                    <span
                      className={`text-xs font-extrabold px-3 py-1 rounded-full border self-start sm:self-auto ${
                        analyticsData.unit_economics.net_platform_margin >= 0
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      صافي الهامش: {formatEGP(analyticsData.unit_economics.net_platform_margin)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                      <span className="text-[11px] text-slate-500 block mb-1">رسوم توصيل العملاء</span>
                      <span className="text-sm font-black text-slate-900">
                        {formatEGP(analyticsData.unit_economics.total_customer_delivery_fees)}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                      <span className="text-[11px] text-slate-500 block mb-1">أجور الكباتن المستقلة</span>
                      <span className="text-sm font-black text-blue-700">
                        {formatEGP(analyticsData.unit_economics.total_driver_payouts)}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/70">
                      <span className="text-[11px] text-amber-800 block mb-1">دعم التوصيل الممول</span>
                      <span className="text-sm font-black text-amber-700">
                        {formatEGP(analyticsData.unit_economics.total_delivery_subsidy)}
                      </span>
                      <span className="text-[10px] text-amber-700/80 block">
                        {analyticsData.unit_economics.subsidy_to_commission_ratio}% من العمولة
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                      <span className="text-[11px] text-slate-500 block mb-1">رسوم الخدمة</span>
                      <span className="text-sm font-black text-slate-900">
                        {formatEGP(analyticsData.unit_economics.total_service_fees)}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200/70">
                      <span className="text-[11px] text-indigo-800 block mb-1">رسوم الأوردرات الكبيرة</span>
                      <span className="text-sm font-black text-indigo-700">
                        {formatEGP(analyticsData.unit_economics.total_heavy_order_fees ?? 0)}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200/60">
                      <span className="text-[11px] text-blue-800 block mb-1">أجور المساعدين</span>
                      <span className="text-sm font-black text-blue-700">
                        {formatEGP(analyticsData.unit_economics.total_assistant_payouts ?? 0)}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-orange-50/70 border border-orange-200/70 col-span-2 lg:col-span-2">
                      <span className="text-[11px] text-orange-800 block mb-1">لوجستيات المرتجعات (على المنصة / محملة للتجار)</span>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-black">
                        <span className="text-rose-700">
                          على المنصة: {formatEGP(analyticsData.unit_economics.platform_borne_return_logistics ?? 0)}
                        </span>
                        <span className="text-emerald-700">
                          على التجار: {formatEGP(analyticsData.unit_economics.merchant_billed_return_logistics ?? 0)}
                        </span>
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-rose-50/60 border border-rose-200/60">
                      <span className="text-[11px] text-rose-700 block mb-1">كوبونات المنصة</span>
                      <span className="text-sm font-black text-rose-700">
                        {formatEGP(analyticsData.unit_economics.total_platform_coupons)}
                      </span>
                    </div>
                    <div
                      className={`p-3 rounded-xl border ${
                        analyticsData.unit_economics.net_platform_margin >= 0
                          ? 'bg-emerald-50/70 border-emerald-200'
                          : 'bg-rose-50 border-rose-200'
                      }`}
                    >
                      <span className="text-[11px] text-slate-600 block mb-1">صافي هامش المنصة</span>
                      <span
                        className={`text-sm font-black ${
                          analyticsData.unit_economics.net_platform_margin >= 0
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {formatEGP(analyticsData.unit_economics.net_platform_margin)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Sector Breakdown + Delivery Mode Breakdown */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <h2 className="text-sm font-extrabold text-slate-900 mb-4">توزيع المبيعات والطلبات حسب القطاع</h2>
                  {analyticsData.by_sector.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">لا توجد بيانات قطاعات</p>
                  ) : (
                    <div className="space-y-3.5">
                      {analyticsData.by_sector.map((sec) => (
                        <div key={sec.sector_code} className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="font-bold text-slate-900">{sec.sector_name}</span>
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                                {sec.stores_count} متجر
                              </span>
                              <span className="text-slate-400">{sec.delivered_orders} طلب مكتمل</span>
                            </div>
                            <div className="font-extrabold text-slate-900">
                              {formatEGP(sec.gmv_total)}{' '}
                              <span className="text-primary text-[11px]">({sec.share_percent}%)</span>
                            </div>
                          </div>
                          <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-primary rounded-full transition-all"
                              style={{ width: `${Math.min(100, Math.max(sec.share_percent, sec.gmv_total > 0 ? 4 : 0))}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
                  <h2 className="text-sm font-extrabold text-slate-900">أنظمة التوصيل والتشغيل</h2>
                  <div className="space-y-3">
                    {analyticsData.by_delivery_mode.map((dm) => (
                      <div key={dm.delivery_mode} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                          <span>{dm.label}</span>
                          <span className="text-primary">{dm.share_percent}%</span>
                        </div>
                        <div className="text-lg font-black text-slate-900 mt-1">{formatEGP(dm.gmv_total)}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {dm.stores_count} متجر • {dm.delivered_orders} طلب مكتمل
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
                    <span>مفتوح الآن حسب المواعيد:</span>
                    <span className="font-extrabold text-emerald-700">
                      {analyticsData.summary.open_now_stores} / {analyticsData.summary.total_stores} متجر
                    </span>
                  </div>
                </div>
              </div>

              {/* Leaderboards */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Top by GMV */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <div className="flex items-center gap-2 mb-4">
                    <Award className="w-5 h-5 text-amber-500" />
                    <h2 className="text-sm font-extrabold text-slate-900">أعلى المتاجر مبيعاً (GMV)</h2>
                  </div>
                  <div className="space-y-2.5">
                    {analyticsData.top_by_gmv.map((st, idx) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => openStoreDetail(st.id)}
                        className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 border border-slate-100 transition text-right"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-6 h-6 rounded-full bg-slate-900 text-white text-[11px] font-black flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-slate-900 truncate">{st.name}</div>
                            <div className="text-[10px] text-slate-400">
                              {st.sector_name} • {st.delivered_orders} طلب
                            </div>
                          </div>
                        </div>
                        <div className="text-xs font-black text-primary shrink-0">{formatEGP(st.gmv_total)}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Top by Orders */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <div className="flex items-center gap-2 mb-4">
                    <Package className="w-5 h-5 text-blue-600" />
                    <h2 className="text-sm font-extrabold text-slate-900">الأكثر طلباً وإنجازاً</h2>
                  </div>
                  <div className="space-y-2.5">
                    {analyticsData.top_by_orders.map((st, idx) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => openStoreDetail(st.id)}
                        className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 border border-slate-100 transition text-right"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-[11px] font-black flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-slate-900 truncate">{st.name}</div>
                            <div className="text-[10px] text-slate-400">
                              إلغاء {st.cancellation_rate}% • متوسط {formatEGP(st.aov)}
                            </div>
                          </div>
                        </div>
                        <div className="text-xs font-black text-slate-900 shrink-0">{st.delivered_orders} طلب</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Top Rated */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <div className="flex items-center gap-2 mb-4">
                    <Star className="w-5 h-5 text-amber-500 fill-amber-400" />
                    <h2 className="text-sm font-extrabold text-slate-900">الأعلى تقييماً</h2>
                  </div>
                  <div className="space-y-2.5">
                    {analyticsData.top_rated.map((st, idx) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => openStoreDetail(st.id)}
                        className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 border border-slate-100 transition text-right"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-6 h-6 rounded-full bg-amber-500 text-white text-[11px] font-black flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-slate-900 truncate">{st.name}</div>
                            <div className="text-[10px] text-slate-400">
                              {st.rating_count} تقييم • {st.delivered_orders} طلب
                            </div>
                          </div>
                        </div>
                        <div className="inline-flex items-center gap-1 text-xs font-black text-amber-600 shrink-0">
                          <Star className="w-3.5 h-3.5 fill-amber-400" />
                          {st.rating.toFixed(1)}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Quality & Risk Watchlist */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0" />
                    <h2 className="text-sm font-extrabold text-slate-900">
                      قائمة مراقبة الجودة والمخاطر ({analyticsData.watchlist.length})
                    </h2>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    تشمل المتاجر المعطلة، المشغولة، مرتفعة الإلغاء أو المرتجعات، ومنخفضة التقييم
                  </span>
                </div>
                {analyticsData.watchlist.length === 0 ? (
                  <div className="py-8 text-center text-xs text-emerald-700 font-bold bg-emerald-50/60 rounded-xl border border-emerald-200">
                    لا توجد متاجر مسجلة عليها تنبيهات جودة أو مخاطر في هذه الفترة.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] text-right text-xs">
                      <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200 whitespace-nowrap">
                        <tr>
                          <th className="py-2.5 px-3">المتجر</th>
                          <th className="py-2.5 px-3">تنبيهات الجودة والمخاطر</th>
                          <th className="py-2.5 px-3">الإلغاء / المرتجعات</th>
                          <th className="py-2.5 px-3">المبيعات</th>
                          <th className="py-2.5 px-3">إجراء</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {analyticsData.watchlist.map((w) => (
                          <tr key={w.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 font-bold text-slate-900">{w.name}</td>
                            <td className="py-2.5 px-3">
                              <div className="flex flex-wrap gap-1">
                                {(w.watch_reasons || []).map((reason, idx) => (
                                  <span
                                    key={idx}
                                    className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold"
                                  >
                                    {reason}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-slate-700">
                              إلغاء {w.cancellation_rate}% • مرتجعات {w.returns_count}
                            </td>
                            <td className="py-2.5 px-3 font-bold text-slate-900">{formatEGP(w.gmv_total)}</td>
                            <td className="py-2.5 px-3">
                              <button
                                type="button"
                                onClick={() => openStoreDetail(w.id)}
                                className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold hover:bg-slate-800"
                              >
                                فحص التفاصيل
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* STORE DETAIL MODAL */}
      {detailStoreId && (
        <div className="fixed inset-0 z-[130] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-3 min-w-0">
                <Store className="w-5 h-5 text-primary shrink-0" />
                <h2 className="font-extrabold text-base text-slate-900 truncate">
                  {detailData?.store.name || 'تفاصيل المتجر'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDetailStoreId(null);
                  navigate('/stores');
                }}
                className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {loadingDetail || !detailData ? (
              <div className="p-16 text-center">
                <Loader2 className="w-7 h-7 animate-spin text-primary mx-auto mb-2" />
                <p className="text-xs text-slate-500">جاري تحميل ملف المتجر وإحصائياته...</p>
              </div>
            ) : (
              <div className="p-5 overflow-y-auto space-y-6 text-xs">
                {/* Identity & Contact */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50 rounded-2xl p-4 border border-slate-200">
                  <div className="space-y-1">
                    <div className="text-slate-400 font-semibold">المالك والتواصل</div>
                    <div className="font-bold text-slate-900 text-sm">
                      {detailData.store.owner_name || detailData.store.owner_username}
                    </div>
                    {detailData.store.owner_phone && (
                      <a href={`tel:${detailData.store.owner_phone}`} className="text-primary font-bold hover:underline block" dir="ltr">
                        {detailData.store.owner_phone}
                      </a>
                    )}
                    <div className="text-slate-500 flex items-center gap-1 pt-1">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>{detailData.store.address_text}</span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-slate-400 font-semibold">البيانات التجارية والمنيو</div>
                    <div>القطاع: <span className="font-bold text-slate-800">{detailData.store.sector_name}</span></div>
                    <div>نظام التوصيل: <span className="font-bold text-slate-800">{detailData.store.delivery_mode_display}</span></div>
                    <div>الأصناف المتاحة: <span className="font-bold text-slate-800">{detailData.store.available_items_count} / {detailData.store.menu_items_count}</span></div>
                    {detailData.store.tax_number && <div>الرقم الضريبي: <span className="font-bold">{detailData.store.tax_number}</span></div>}
                    {detailData.store.commercial_register && <div>السجل التجاري: <span className="font-bold">{detailData.store.commercial_register}</span></div>}
                  </div>

                  <div className="space-y-1">
                    <div className="text-slate-400 font-semibold">ملخص الفترة ({PERIOD_OPTIONS.find((p) => p.id === detailData.days)?.label})</div>
                    <div>المبيعات: <span className="font-black text-slate-900">{formatEGP(detailData.store.gmv_total)}</span></div>
                    <div>كاش: <span className="font-bold">{formatEGP(detailData.store.gmv_cod)}</span> • أونلاين: <span className="font-bold">{formatEGP(detailData.store.gmv_online)}</span></div>
                    <div>العمولة ({detailData.store.effective_commission_rate}%): <span className="font-bold text-emerald-700">{formatEGP(detailData.store.estimated_commission)}</span></div>
                    <div>غير مفوتر: <span className="font-bold">{detailData.store.unbilled_orders_count} ({formatEGP(detailData.store.unbilled_sales_total)})</span></div>
                  </div>
                </div>

                {/* Commercial Settings (Ops Manager / Admin Only) */}
                {isOpsManager && (
                  <form
                    onSubmit={handleSaveCommercial}
                    className="bg-amber-50/60 border border-amber-200 rounded-2xl p-4 space-y-3"
                  >
                    <div className="flex items-center gap-2 font-extrabold text-slate-900">
                      <SlidersHorizontal className="w-4 h-4 text-amber-600" />
                      <span>تعديل الإعدادات التجارية للمتجر (صلاحية مدير العمليات / الأدمن)</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">نسبة العمولة الخاصة %</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max="60"
                          value={editCommRate}
                          onChange={(e) => setEditCommRate(e.target.value)}
                          placeholder="فارغ = الافتراضي"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">نظام التوصيل</label>
                        <select
                          value={editDeliveryMode}
                          onChange={(e) => setEditDeliveryMode(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                        >
                          <option value="PLATFORM_MANAGED">أسطول المنصة</option>
                          <option value="STORE_OWN_FLEET">أسطول المتجر الخاص</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">ملاحظة / سبب التعديل</label>
                        <input
                          type="text"
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                          placeholder="اختياري لسجل التدقيق"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="submit"
                          disabled={savingCommercial}
                          className="w-full py-2 px-4 rounded-xl bg-slate-900 text-white font-bold hover:bg-slate-800 disabled:opacity-50"
                        >
                          {savingCommercial ? 'جاري الحفظ...' : 'حفظ التغييرات'}
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {/* Top Selling Items & Operating Hours */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="border border-slate-200 rounded-2xl p-4">
                    <h3 className="font-extrabold text-slate-900 mb-3">أكثر الأصناف مبيعاً</h3>
                    {detailData.top_items.length === 0 ? (
                      <p className="text-slate-400 py-4 text-center">لا توجد مبيعات أصناف في هذه الفترة</p>
                    ) : (
                      <div className="space-y-2">
                        {detailData.top_items.map((it, idx) => (
                          <div key={idx} className="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0">
                            <div>
                              <span className="font-bold text-slate-800">{it.item_name}</span>
                              <span className="text-slate-400 mr-2">({it.orders_count} طلب)</span>
                            </div>
                            <div className="font-bold text-slate-900">
                              {it.total_qty} قطعة • <span className="text-primary">{formatEGP(it.total_revenue)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="border border-slate-200 rounded-2xl p-4">
                    <h3 className="font-extrabold text-slate-900 mb-3">مواعيد العمل المسجلة</h3>
                    {detailData.store.operating_hours.length === 0 ? (
                      <p className="text-slate-400 py-4 text-center">مفتوح افتراضياً (لم تُحدد مواعيد مخصصة)</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {detailData.store.operating_hours.map((oh) => (
                          <div
                            key={oh.day}
                            className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100"
                          >
                            <span className="font-bold text-slate-700">{oh.day_display}</span>
                            <span className={oh.is_closed ? 'text-rose-600 font-bold' : 'text-slate-600'}>
                              {oh.is_closed ? 'مغلق' : `${oh.opening_time} - ${oh.closing_time}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Recent Orders + Recent Invoices */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="border border-slate-200 rounded-2xl p-4">
                    <h3 className="font-extrabold text-slate-900 mb-3">آخر الطلبات</h3>
                    {detailData.recent_orders.length === 0 ? (
                      <p className="text-slate-400 py-4 text-center">لا توجد طلبات مسجلة</p>
                    ) : (
                      <div className="space-y-2 max-h-60 overflow-y-auto">
                        {detailData.recent_orders.map((ord) => (
                          <div key={ord.id} className="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-100">
                            <div>
                              <div className="font-bold text-slate-900">{ord.order_number}</div>
                              <div className="text-[10px] text-slate-400">
                                {ord.customer_name} • {formatPaymentMethodAr(ord.payment_method)}
                              </div>
                            </div>
                            <div className="text-left">
                              <div className="font-extrabold text-slate-900">{formatEGP(ord.total_amount)}</div>
                              <div className="text-[10px] text-slate-500">{ord.status_display}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="border border-slate-200 rounded-2xl p-4">
                    <h3 className="font-extrabold text-slate-900 mb-3">آخر الفواتير الدورية</h3>
                    {detailData.recent_invoices.length === 0 ? (
                      <p className="text-slate-400 py-4 text-center">لا توجد فواتير صادرة لهذا المتجر</p>
                    ) : (
                      <div className="space-y-2 max-h-60 overflow-y-auto">
                        {detailData.recent_invoices.map((inv) => (
                          <div key={inv.id} className="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-100">
                            <div>
                              <div className="font-bold text-slate-900">{inv.invoice_number}</div>
                              <div className="text-[10px] text-slate-400">
                                {inv.start_date} ← {inv.end_date} • {inv.status_display}
                              </div>
                            </div>
                            <div className="text-left">
                              <div className={`font-extrabold ${inv.net_amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                {formatEGP(Math.abs(inv.net_amount))}
                              </div>
                              <div className="text-[10px] text-slate-500">{inv.direction_display}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Recent Returns */}
                {detailData.recent_returns.length > 0 && (
                  <div className="border border-rose-200 bg-rose-50/30 rounded-2xl p-4">
                    <div className="flex items-center gap-2 font-extrabold text-slate-900 mb-2">
                      <RotateCcw className="w-4 h-4 text-rose-500" />
                      <span>آخر المرتجعات على المتجر</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {detailData.recent_returns.map((ret) => (
                        <div key={ret.id} className="p-2.5 rounded-xl bg-white border border-rose-100 flex items-center justify-between">
                          <div>
                            <div className="font-bold text-slate-900">{ret.order_number}</div>
                            <div className="text-[10px] text-slate-500">
                              {ret.return_type_display} • {ret.liability_display} • {ret.status_display}
                            </div>
                          </div>
                          <div className="font-extrabold text-rose-600">{formatEGP(ret.refund_amount)}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {detailData && (
              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const id = detailData.store.id;
                      setDetailStoreId(null);
                      onOpenStoreInvoices(id);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-dark"
                  >
                    <Receipt className="w-4 h-4" />
                    فتح فواتير المتجر
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const name = detailData.store.name;
                      setDetailStoreId(null);
                      onOpenStoreOrders(name);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-bold hover:bg-slate-100"
                  >
                    <Package className="w-4 h-4" />
                    عرض طلبات المتجر
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const q = detailData.store.owner_name || detailData.store.owner_username || detailData.store.name;
                      setDetailStoreId(null);
                      onOpenStoreSupport(q);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-bold hover:bg-slate-100"
                  >
                    <Headphones className="w-4 h-4" />
                    تذاكر دعم التاجر
                  </button>
                </div>
                <span className="text-[11px] text-slate-400">
                  انضم في {detailData.store.created_at ? formatDateEG(detailData.store.created_at) : '—'}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CONFIRM / REASON MODAL FOR TOGGLE ACTIVE */}
      {toggleActiveTarget && (
        <div className="fixed inset-0 z-[140] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmToggleActive}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base text-slate-900">
                {toggleActiveTarget.is_active ? 'تعطيل حساب المتجر' : 'إعادة تفعيل حساب المتجر'}
              </h3>
              <button
                type="button"
                onClick={() => setToggleActiveTarget(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {toggleActiveTarget.is_active
                ? `هل أنت متأكد من إيقاف متجر (${toggleActiveTarget.name})؟ لن يظهر للعملاء ولن يستقبل طلبات جديدة حتى إعادة تفعيله. سيتم تسجيل الإجراء في سجل الرقابة.`
                : `هل تريد إعادة تفعيل متجر (${toggleActiveTarget.name}) ليعود للظهور واستقبال الطلبات؟`}
            </p>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {toggleActiveTarget.is_active ? 'سبب التعطيل (إلزامي)' : 'ملاحظة التفعيل (اختياري)'}
              </label>
              <textarea
                rows={3}
                required={toggleActiveTarget.is_active}
                value={toggleActiveReason}
                onChange={(e) => setToggleActiveReason(e.target.value)}
                placeholder={
                  toggleActiveTarget.is_active
                    ? 'مثال: إغلاق المتجر دون تحديث التطبيق / مراجعة شكاوى...'
                    : 'مثال: تم حل المشكلة وعاد المتجر للعمل'
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-primary"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setToggleActiveTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={actionBusyId === toggleActiveTarget.id}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-50 ${
                  toggleActiveTarget.is_active ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {toggleActiveTarget.is_active ? 'تأكيد التعطيل' : 'تأكيد التفعيل'}
              </button>
            </div>
          </form>
        </div>
      )}

      <PaymentSettingsModal
        isOpen={showPaymentSettingsModal}
        onClose={() => setShowPaymentSettingsModal(false)}
        onSaved={(_updated, msg) => onNotify(msg, 'success')}
        onError={(err) => onNotify(err, 'error')}
      />
    </div>
  );
};
