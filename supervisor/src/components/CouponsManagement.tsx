import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  DollarSign,
  Edit3,
  Globe,
  Loader2,
  Percent,
  Plus,
  Power,
  RefreshCw,
  Search,
  Store,
  Tag,
  Ticket,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { SupervisorCouponItem, SupervisorCouponsResponse } from '../types';
import { formatDateEG, formatEGP } from '../utils/format';
import { OffersAndBannersPanel } from './OffersAndBannersPanel';

interface CouponsManagementProps {
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

type ScopeTab = 'platform' | 'stores' | 'all' | 'offers' | 'banners';
type StatusFilter = 'all' | 'active' | 'inactive' | 'expired';

export const CouponsManagement: React.FC<CouponsManagementProps> = ({ onNotify }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const scopeTab: ScopeTab =
    rawTab && ['platform', 'stores', 'all', 'offers', 'banners'].includes(rawTab)
      ? (rawTab as ScopeTab)
      : 'platform';
  const setScopeTab = useCallback(
    (next: ScopeTab) => {
      const nextParams = new URLSearchParams(searchParams);
      if (next === 'platform') nextParams.delete('tab');
      else nextParams.set('tab', next);
      setSearchParams(nextParams);
    },
    [searchParams, setSearchParams]
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [fundedFilter, setFundedFilter] = useState<'all' | 'PLATFORM' | 'MERCHANT'>('all');
  const [storeFilter, setStoreFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');

  const [data, setData] = useState<SupervisorCouponsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Create / Edit Modal State
  const [editingCoupon, setEditingCoupon] = useState<SupervisorCouponItem | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    code: '',
    scope: 'PLATFORM' as 'PLATFORM' | 'STORE',
    restaurant: '',
    funded_by: 'PLATFORM' as 'PLATFORM' | 'MERCHANT',
    discount_type: 'PERCENT' as 'PERCENT' | 'FLAT' | 'FREE_DELIVERY',
    discount_value: '20',
    max_discount_amount: '30',
    min_order_amount: '50',
    max_usage_per_user: '1',
    total_usage_limit: '',
    valid_days: '30',
    valid_to_date: '',
    first_order_only: false,
    exclude_discounted_items: false,
    is_active: true,
  });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 280);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const loadCoupons = useCallback(async () => {
    setLoading(true);
    const res = await api.getCoupons({
      scope: scopeTab === 'offers' || scopeTab === 'banners' ? 'all' : scopeTab,
      status: statusFilter,
      funded_by: fundedFilter,
      restaurant_id: scopeTab === 'platform' ? undefined : storeFilter || undefined,
      search: debouncedSearch || undefined,
    });
    setLoading(false);
    if (res.data) {
      setData(res.data);
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
  }, [scopeTab, statusFilter, fundedFilter, storeFilter, debouncedSearch, onNotify]);

  useEffect(() => {
    void loadCoupons();
  }, [loadCoupons]);

  const handleCopy = (code: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCode(code);
    setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 2000);
  };

  const handleToggle = async (coupon: SupervisorCouponItem) => {
    setBusyId(coupon.id);
    const res = await api.toggleCoupon(coupon.id);
    setBusyId(null);
    if (res.data) {
      onNotify(res.data.message || 'تم تحديث حالة الكوبون', 'success');
      await loadCoupons();
    } else {
      onNotify(res.error || 'تعذر تعديل حالة الكوبون', 'error');
    }
  };

  const openCreateModal = () => {
    setEditingCoupon(null);
    setFormError(null);
    const defaultScope = scopeTab === 'stores' ? 'STORE' : 'PLATFORM';
    const d = new Date();
    d.setDate(d.getDate() + 30);
    setForm({
      code: '',
      scope: defaultScope,
      restaurant: storeFilter || (data?.restaurants?.[0]?.id ?? ''),
      funded_by: 'PLATFORM',
      discount_type: 'PERCENT',
      discount_value: '20',
      max_discount_amount: '30',
      min_order_amount: '50',
      max_usage_per_user: '1',
      total_usage_limit: '',
      valid_days: '30',
      valid_to_date: d.toISOString().slice(0, 10),
      first_order_only: false,
      exclude_discounted_items: false,
      is_active: true,
    });
    setShowModal(true);
  };

  const openEditModal = (coupon: SupervisorCouponItem) => {
    setEditingCoupon(coupon);
    setFormError(null);
    const isoDate = coupon.valid_to ? coupon.valid_to.slice(0, 10) : new Date().toISOString().slice(0, 10);
    setForm({
      code: coupon.code,
      scope: coupon.restaurant ? 'STORE' : 'PLATFORM',
      restaurant: coupon.restaurant || '',
      funded_by: coupon.funded_by,
      discount_type: coupon.discount_type,
      discount_value: String(coupon.discount_value ?? 0),
      max_discount_amount: coupon.max_discount_amount !== null && coupon.max_discount_amount !== undefined ? String(coupon.max_discount_amount) : '',
      min_order_amount: String(coupon.min_order_amount ?? 0),
      max_usage_per_user: String(coupon.max_usage_per_user ?? 1),
      total_usage_limit: coupon.total_usage_limit !== null && coupon.total_usage_limit !== undefined ? String(coupon.total_usage_limit) : '',
      valid_days: '30',
      valid_to_date: isoDate,
      first_order_only: Boolean(coupon.first_order_only),
      exclude_discounted_items: Boolean(coupon.exclude_discounted_items),
      is_active: Boolean(coupon.is_active),
    });
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const code = form.code.trim().toUpperCase().replace(/\s+/g, '');
    if (!editingCoupon && !code) {
      setFormError('يرجى إدخال كود الكوبون.');
      return;
    }

    const discountVal = form.discount_type === 'FREE_DELIVERY' ? 0 : parseFloat(form.discount_value || '0');
    if (form.discount_type !== 'FREE_DELIVERY' && (isNaN(discountVal) || discountVal <= 0)) {
      setFormError('يرجى إدخال قيمة خصم صحيحة.');
      return;
    }

    if (form.scope === 'STORE' && !form.restaurant) {
      setFormError('يرجى اختيار المتجر عند ربط الكوبون بمتجر محدد.');
      return;
    }

    const totalLimit = form.total_usage_limit.trim() ? parseInt(form.total_usage_limit, 10) : null;
    if (totalLimit !== null && (isNaN(totalLimit) || totalLimit < 1)) {
      setFormError('السقف الإجمالي للكوبون يجب أن يكون 1 على الأقل.');
      return;
    }

    const maxPerUser = parseInt(form.max_usage_per_user, 10) || 1;
    const minOrder = parseFloat(form.min_order_amount) || 0;
    const maxDisc =
      form.discount_type === 'PERCENT' && form.max_discount_amount.trim()
        ? parseFloat(form.max_discount_amount)
        : null;

    let validToIso: string;
    if (form.valid_to_date) {
      validToIso = new Date(`${form.valid_to_date}T23:59:59Z`).toISOString();
    } else {
      const dt = new Date();
      dt.setDate(dt.getDate() + (parseInt(form.valid_days, 10) || 30));
      validToIso = dt.toISOString();
    }

    setSubmitting(true);
    if (editingCoupon) {
      const res = await api.updateCoupon(editingCoupon.id, {
        discount_type: form.discount_type,
        discount_value: discountVal,
        min_order_amount: minOrder,
        max_discount_amount: maxDisc,
        first_order_only: form.first_order_only,
        exclude_discounted_items: form.exclude_discounted_items,
        valid_to: validToIso,
        max_usage_per_user: maxPerUser,
        total_usage_limit: totalLimit,
        funded_by: form.scope === 'PLATFORM' ? 'PLATFORM' : form.funded_by,
        restaurant: form.scope === 'STORE' ? form.restaurant : null,
        is_active: form.is_active,
      });
      setSubmitting(false);
      if (res.data) {
        onNotify(res.data.message || 'تم تحديث الكوبون بنجاح', 'success');
        setShowModal(false);
        await loadCoupons();
      } else {
        setFormError(res.error || 'تعذر تحديث الكوبون');
      }
    } else {
      const res = await api.createCoupon({
        code,
        discount_type: form.discount_type,
        discount_value: discountVal,
        min_order_amount: minOrder,
        max_discount_amount: maxDisc,
        first_order_only: form.first_order_only,
        exclude_discounted_items: form.exclude_discounted_items,
        valid_to: validToIso,
        max_usage_per_user: maxPerUser,
        total_usage_limit: totalLimit,
        funded_by: form.scope === 'PLATFORM' ? 'PLATFORM' : form.funded_by,
        restaurant: form.scope === 'STORE' ? form.restaurant : null,
        is_active: form.is_active,
      });
      setSubmitting(false);
      if (res.data) {
        onNotify(res.data.message || 'تم إنشاء الكوبون بنجاح', 'success');
        setShowModal(false);
        await loadCoupons();
      } else {
        setFormError(res.error || 'تعذر إنشاء الكوبون');
      }
    }
  };

  const summary = data?.summary;
  const coupons = data?.coupons || [];
  const restaurants = data?.restaurants || [];

  return (
    <div className="space-y-5">
      {/* Header & Summary KPIs */}
      <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-pink-50 text-primary flex items-center justify-center shrink-0">
              <Ticket className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-slate-900">الكوبونات والعروض الترويجية</h2>
              <p className="text-xs text-slate-500">
                متابعة وإنشاء كوبونات المنصة ومراقبة والتحكم في كوبونات المتاجر وسقوف الاستخدام
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadCoupons()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-extrabold shadow-sm shadow-primary/25 transition"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة كوبون جديد</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4">
            <div className="text-[11px] font-bold text-slate-500">الكوبونات الفعالة حالياً</div>
            <div className="text-lg sm:text-2xl font-black text-emerald-600 mt-1">{summary?.active_effective ?? 0}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">من إجمالي {summary?.total ?? 0} كوبون</div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4">
            <div className="text-[11px] font-bold text-slate-500">كوبونات المنصة vs المتاجر</div>
            <div className="text-base sm:text-xl font-black text-slate-900 mt-1 break-words">
              {summary?.platform_count ?? 0} منصة • {summary?.stores_count ?? 0} متاجر
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              منتهي/مستنفد: {summary?.expired_or_exhausted ?? 0}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4">
            <div className="text-[11px] font-bold text-slate-500">إجمالي الاستخدامات</div>
            <div className="text-lg sm:text-2xl font-black text-slate-900 mt-1">{summary?.total_usages ?? 0}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">طلبات منفذة بكوبون</div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4">
            <div className="text-[11px] font-bold text-slate-500">إجمالي الخصومات المطبقة</div>
            <div className="text-lg sm:text-2xl font-black text-primary mt-1 break-words">
              {formatEGP(summary?.total_discount_given ?? 0, { decimals: 2 })}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">قيمة الخصم الفعلية</div>
          </div>
        </div>
      </div>

      {/* Unified Inner Tabs & Filters */}
      <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Inner Scope Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setScopeTab('platform');
                setStoreFilter('');
              }}
              className={`px-4 py-2 rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 ${
                scopeTab === 'platform'
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Globe className="w-4 h-4" />
              <span>كوبونات المنصة ({summary?.platform_count ?? 0})</span>
            </button>

            <button
              type="button"
              onClick={() => setScopeTab('stores')}
              className={`px-4 py-2 rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 ${
                scopeTab === 'stores'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Store className="w-4 h-4" />
              <span>كوبونات المتاجر ({summary?.stores_count ?? 0})</span>
            </button>

            <button
              type="button"
              onClick={() => setScopeTab('all')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
                scopeTab === 'all'
                  ? 'bg-slate-800 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              الكل ({summary?.total ?? 0})
            </button>

            <button
              type="button"
              onClick={() => setScopeTab('offers')}
              className={`px-4 py-2 rounded-xl text-xs font-extrabold transition ${
                scopeTab === 'offers'
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              عروض المتاجر والخصومات
            </button>

            <button
              type="button"
              onClick={() => setScopeTab('banners')}
              className={`px-4 py-2 rounded-xl text-xs font-extrabold transition ${
                scopeTab === 'banners'
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              البنرات الترويجية
            </button>
          </div>

          {/* Search + Dropdowns */}
          {(scopeTab !== 'offers' && scopeTab !== 'banners') && (
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto">
            <div className="relative w-full sm:w-52">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث بالكود أو اسم المتجر..."
                className="pr-9 pl-3 py-2 rounded-xl border border-slate-200 text-xs font-medium w-full focus:outline-none focus:border-primary"
              />
            </div>

            {scopeTab !== 'platform' && (
              <select
                value={storeFilter}
                onChange={(e) => setStoreFilter(e.target.value)}
                className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white text-slate-700"
              >
                <option value="">كل المتاجر</option>
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            )}

            <select
              value={fundedFilter}
              onChange={(e) => setFundedFilter(e.target.value as any)}
              className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white text-slate-700"
            >
              <option value="all">كل جهات التمويل</option>
              <option value="PLATFORM">تمويل المنصة</option>
              <option value="MERCHANT">تمويل التاجر</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white text-slate-700"
            >
              <option value="all">كل الحالات</option>
              <option value="active">نشط فعلياً</option>
              <option value="inactive">معطل</option>
              <option value="expired">منتهي / مستنفد</option>
            </select>
          </div>
          )}
        </div>

        {scopeTab === 'offers' || scopeTab === 'banners' ? (
          <OffersAndBannersPanel mode={scopeTab} onNotify={onNotify} />
        ) : loading && !data ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        ) : coupons.length === 0 ? (
          <div className="text-center py-14 border border-dashed border-slate-200 rounded-2xl">
            <Tag className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <div className="text-sm font-bold text-slate-700">لا توجد كوبونات مطابقة للفلاتر الحالية</div>
            <p className="text-xs text-slate-400 mt-1">جرّب تغيير الفلتر أو إنشاء كوبون جديد</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {coupons.map((c) => {
              const isRowBusy = busyId === c.id;
              return (
                <div
                  key={c.id}
                  className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition ${
                    c.is_effective_active
                      ? 'bg-white border-slate-200 hover:border-primary/40 shadow-xs'
                      : 'bg-slate-50/70 border-slate-200 opacity-90'
                  }`}
                >
                  <div className="space-y-3">
                    {/* Top: Code + Copy + Status Badge */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-black text-sm px-2.5 py-1 rounded-xl bg-slate-900 text-white tracking-wider">
                          {c.code}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(c.code)}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
                          title="نسخ الكود"
                        >
                          {copiedCode === c.code ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {c.is_effective_active ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            نشط وفعّال
                          </span>
                        ) : c.is_exhausted ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            مستنفد الحد
                          </span>
                        ) : c.is_expired ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            منتهي الصلاحية
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 text-slate-700">
                            معطّل
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Discount summary + Store/Funding Badges */}
                    <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-pink-50 text-primary flex items-center justify-center shrink-0">
                          {c.discount_type === 'PERCENT' ? (
                            <Percent className="w-4 h-4" />
                          ) : c.discount_type === 'FREE_DELIVERY' ? (
                            <Truck className="w-4 h-4" />
                          ) : (
                            <DollarSign className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-black text-slate-900 truncate">
                            {c.discount_type === 'PERCENT'
                              ? `خصم ${c.discount_value}%`
                              : c.discount_type === 'FREE_DELIVERY'
                              ? c.discount_value > 0
                                ? `توصيل مجاني (حتى ${c.discount_value} ج.م)`
                                : 'توصيل مجاني بالكامل'
                              : `خصم ${formatEGP(c.discount_value, { decimals: 0 })}`}
                          </div>
                          {c.discount_type === 'PERCENT' && c.max_discount_amount ? (
                            <div className="text-[11px] text-slate-500">
                              بحد أقصى {formatEGP(c.max_discount_amount, { decimals: 0 })}
                            </div>
                          ) : null}
                        </div>
                      </div>

                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${
                          c.funded_by === 'PLATFORM'
                            ? 'bg-pink-50 text-primary border-pink-200'
                            : 'bg-sky-50 text-sky-700 border-sky-200'
                        }`}
                      >
                        {c.funded_by === 'PLATFORM' ? 'تمويل المنصة' : 'تمويل المتجر'}
                      </span>
                    </div>

                    {/* Meta rows */}
                    <div className="space-y-1.5 text-xs text-slate-600">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">النطاق / المتجر:</span>
                        <span className="font-bold text-slate-800">
                          {c.restaurant_name ? c.restaurant_name : 'عام على المنصة كلها'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">الحد الأدنى للطلب:</span>
                        <span className="font-bold text-slate-800">{formatEGP(c.min_order_amount, { decimals: 0 })}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">حد الفرد / السقف الكلي:</span>
                        <span className="font-bold text-slate-800">
                          {c.max_usage_per_user} للفرد •{' '}
                          {c.total_usage_limit ? `${c.usage_count} / ${c.total_usage_limit}` : `${c.usage_count} (بلا سقف)`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">إجمالي الخصم المنصرف:</span>
                        <span className="font-bold text-primary">{formatEGP(c.total_discount_given, { decimals: 2 })}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">الصلاحية حتى:</span>
                        <span className="font-semibold text-slate-700 flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          {c.valid_to ? formatDateEG(c.valid_to, 'date') : '—'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Actions Footer */}
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {c.first_order_only && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                          أول طلب فقط
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(c)}
                        disabled={isRowBusy}
                        className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1 transition"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>تعديل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggle(c)}
                        disabled={isRowBusy}
                        className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1 transition ${
                          c.is_active
                            ? 'border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700'
                            : 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{c.is_active ? 'تعطيل' : 'تفعيل'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Coupon Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-[140] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !submitting && setShowModal(false)}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl border border-slate-200 w-full max-w-lg max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900">
                {editingCoupon ? `تعديل الكوبون ${editingCoupon.code}` : 'إنشاء كوبون جديد'}
              </h3>
              <button
                type="button"
                onClick={() => !submitting && setShowModal(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {!editingCoupon && (
              <div>
                <label className="block font-bold text-slate-700 mb-1">كود الكوبون *</label>
                <input
                  type="text"
                  required
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/\s+/g, '') })}
                  placeholder="مثال: NAWLNY30"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono text-sm font-black uppercase"
                />
              </div>
            )}

            {/* Scope & Store */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">نطاق الكوبون</label>
                <select
                  value={form.scope}
                  onChange={(e) => {
                    const nextScope = e.target.value as 'PLATFORM' | 'STORE';
                    setForm({
                      ...form,
                      scope: nextScope,
                      funded_by: nextScope === 'PLATFORM' ? 'PLATFORM' : form.funded_by,
                      restaurant: nextScope === 'STORE' ? form.restaurant || (restaurants[0]?.id ?? '') : '',
                    });
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-bold bg-white"
                >
                  <option value="PLATFORM">عام على المنصة كلها</option>
                  <option value="STORE">مخصص لمتجر معين</option>
                </select>
              </div>

              {form.scope === 'STORE' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">المتجر *</label>
                  <select
                    value={form.restaurant}
                    onChange={(e) => setForm({ ...form, restaurant: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-bold bg-white"
                  >
                    <option value="">اختر المتجر...</option>
                    {restaurants.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {form.scope === 'STORE' && (
              <div>
                <label className="block font-bold text-slate-700 mb-1">الجهة الممولة للخصم</label>
                <select
                  value={form.funded_by}
                  onChange={(e) => setForm({ ...form, funded_by: e.target.value as 'PLATFORM' | 'MERCHANT' })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-bold bg-white"
                >
                  <option value="PLATFORM">تمويل المنصة (يُعوّض للتاجر في الفاتورة)</option>
                  <option value="MERCHANT">تمويل المتجر</option>
                </select>
              </div>
            )}

            {/* Discount Type & Values */}
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'PERCENT', label: 'نسبة %', icon: Percent },
                { id: 'FLAT', label: 'مبلغ ثابت', icon: DollarSign },
                { id: 'FREE_DELIVERY', label: 'توصيل مجاني', icon: Truck },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = form.discount_type === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setForm({ ...form, discount_type: opt.id as any })}
                    className={`py-2.5 px-1.5 sm:px-2 rounded-xl border font-bold text-[11px] sm:text-xs flex flex-col items-center gap-1 transition ${
                      active
                        ? 'border-primary bg-pink-50 text-primary'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {form.discount_type !== 'FREE_DELIVERY' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {form.discount_type === 'PERCENT' ? 'نسبة الخصم %' : 'مبلغ الخصم (ج.م)'}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={form.discount_type === 'PERCENT' ? '100' : undefined}
                    step="0.01"
                    value={form.discount_value}
                    onChange={(e) => setForm({ ...form, discount_value: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                  />
                </div>
                {form.discount_type === 'PERCENT' && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">الحد الأقصى للخصم (ج.م)</label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      placeholder="اختياري"
                      value={form.max_discount_amount}
                      onChange={(e) => setForm({ ...form, max_discount_amount: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">الحد الأدنى للطلب (ج.م)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.min_order_amount}
                  onChange={(e) => setForm({ ...form, min_order_amount: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">تاريخ الانتهاء *</label>
                <input
                  type="date"
                  required
                  value={form.valid_to_date}
                  onChange={(e) => setForm({ ...form, valid_to_date: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">الحد الأقصى لكل عميل</label>
                <input
                  type="number"
                  min="1"
                  value={form.max_usage_per_user}
                  onChange={(e) => setForm({ ...form, max_usage_per_user: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">السقف الإجمالي للكوبون (اختياري)</label>
                <input
                  type="number"
                  min="1"
                  placeholder="بلا سقف"
                  value={form.total_usage_limit}
                  onChange={(e) => setForm({ ...form, total_usage_limit: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <label className="flex items-center gap-2 cursor-pointer bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
                <input
                  type="checkbox"
                  checked={form.first_order_only}
                  onChange={(e) => setForm({ ...form, first_order_only: e.target.checked })}
                />
                <span className="font-bold text-slate-700">للطلب الأول فقط</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
                <input
                  type="checkbox"
                  checked={form.exclude_discounted_items}
                  onChange={(e) => setForm({ ...form, exclude_discounted_items: e.target.checked })}
                />
                <span className="font-bold text-slate-700">استثناء الأصناف المخفضة</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                />
                <span className="font-bold text-slate-700">مفعّل</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-xl bg-primary hover:bg-primary/90 text-white font-extrabold disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{editingCoupon ? 'حفظ التعديلات' : 'إنشاء الكوبون'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default CouponsManagement;
