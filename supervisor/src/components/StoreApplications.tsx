import React, { useEffect, useMemo, useState } from 'react';
import { ProgressiveImage } from './ProgressiveImage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Search,
  RefreshCw,
  Store,
  Home,
  Eye,
  X,
  CheckCircle2,
  XCircle,
  Phone,
  MessageCircle,
  MapPin,
  Copy,
  Check,
  CreditCard,
  ShieldAlert,
  Clock,
  Image as ImageIcon,
  ZoomIn,
  ChevronLeft,
  ChevronRight,
  Building2,
  Truck,
  Percent,
  FileCheck2,
  Mail,
  User,
  ExternalLink,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, normalizeMediaUrl } from '../api/client';
import type { StoreApplicationItem } from '../types';
import { ConfirmDialog } from './ConfirmDialog';

interface StoreApplicationsProps {
  onRefreshStats?: () => void;
}

interface PhotoSlot {
  key: string;
  group: 'owner' | 'business';
  label: string;
  thumb: string;
  full: string;
}

interface LightboxState {
  photos: PhotoSlot[];
  index: number;
  storeName: string;
}

function buildPhotoSlots(store: StoreApplicationItem): PhotoSlot[] {
  const docs = store.documents || {};
  const orderedKeys: Array<{ key: string; group: 'owner' | 'business' }> = [
    { key: 'owner_personal_photo', group: 'owner' },
    { key: 'owner_id_document_front', group: 'owner' },
    { key: 'owner_id_document_back', group: 'owner' },
    { key: 'storefront_photo', group: 'business' },
    { key: 'interior_photo', group: 'business' },
    { key: 'commercial_register_photo', group: 'business' },
    { key: 'tax_card_photo', group: 'business' },
    { key: 'product_sample_photo_1', group: 'business' },
    { key: 'product_sample_photo_2', group: 'business' },
  ];
  const slots: PhotoSlot[] = [];
  for (const item of orderedKeys) {
    const doc = docs[item.key];
    if (!doc) continue;
    const thumb = normalizeMediaUrl(doc.thumb_url || doc.full_url);
    const full = normalizeMediaUrl(doc.full_url || doc.thumb_url);
    if (!thumb && !full) continue;
    slots.push({
      key: item.key,
      group: item.group,
      label: doc.label,
      thumb,
      full,
    });
  }
  return slots;
}

function formatWaLink(phone: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('20')) return `https://wa.me/${digits}`;
  if (digits.startsWith('0')) return `https://wa.me/2${digits}`;
  return `https://wa.me/20${digits}`;
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  const diffMin = Math.floor((Date.now() - dt.getTime()) / 60000);
  if (diffMin < 1) return 'الآن';
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `منذ ${diffHr} س`;
  return dt.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const StoreApplications: React.FC<StoreApplicationsProps> = ({ onRefreshStats }) => {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<'pending' | 'rejected' | 'all'>('pending');
  const [kindFilter, setKindFilter] = useState<'all' | 'COMMERCIAL_STORE' | 'HOME_BASED'>('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [commissionInput, setCommissionInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [confirmState, setConfirmState] = useState<{
    mode: 'approve' | 'reject';
    store: StoreApplicationItem;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 280);
    return () => window.clearTimeout(t);
  }, [search]);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['supervisor', 'store-applications', statusFilter, kindFilter, debouncedSearch],
    queryFn: async () => {
      const res = await api.getStoreApplications({
        status: statusFilter,
        business_kind: kindFilter,
        q: debouncedSearch,
      });
      if (res.error || !res.data) throw new Error(res.error || 'تعذر تحميل طلبات المتاجر');
      return res.data;
    },
    staleTime: 10000,
  });

  const applications = data?.applications || [];
  const selectedStore = useMemo(
    () => applications.find((s) => s.id === selectedId) || null,
    [applications, selectedId]
  );

  useEffect(() => {
    if (selectedStore) {
      setCommissionInput(
        selectedStore.commission_rate != null ? String(selectedStore.commission_rate) : ''
      );
    }
  }, [selectedStore?.id]);

  // Lightbox keyboard navigation
  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
      else if (e.key === 'ArrowRight') {
        setLightbox((prev) =>
          prev ? { ...prev, index: (prev.index - 1 + prev.photos.length) % prev.photos.length } : null
        );
      } else if (e.key === 'ArrowLeft') {
        setLightbox((prev) =>
          prev ? { ...prev, index: (prev.index + 1) % prev.photos.length } : null
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox]);

  // Close drawer on Escape (when no modal/lightbox above it)
  useEffect(() => {
    if (!selectedStore || lightbox || confirmState) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedStore, lightbox, confirmState]);

  const handleCopy = (value: string, key: string) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).then(() => {
      setCopiedId(key);
      toast.success('تم النسخ إلى الحافظة');
      window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
    });
  };

  const handleExecuteDecision = async () => {
    if (!confirmState) return;
    const { mode, store } = confirmState;
    if (mode === 'reject' && !rejectReason.trim()) {
      toast.error('يرجى كتابة سبب واضح لرفض الطلب');
      return;
    }
    setIsSubmitting(true);
    try {
      const payload: {
        action: 'approve' | 'reject';
        reason?: string;
        commission_rate?: string | null;
      } = { action: mode };

      if (mode === 'approve') {
        const trimmed = commissionInput.trim();
        if (trimmed !== '') {
          const parsed = Number(trimmed);
          if (Number.isNaN(parsed) || parsed < 0 || parsed > 60) {
            toast.error('نسبة العمولة يجب أن تكون بين 0% و 60%');
            setIsSubmitting(false);
            return;
          }
          payload.commission_rate = trimmed;
        }
      } else {
        payload.reason = rejectReason.trim();
      }

      const res = await api.storeAction(store.id, payload);
      if (res.data) {
        toast.success(res.data.message);
        setConfirmState(null);
        setRejectReason('');
        setSelectedId(null);
        await queryClient.invalidateQueries({ queryKey: ['supervisor', 'store-applications'] });
        onRefreshStats?.();
      } else {
        toast.error(res.error || 'تعذر تنفيذ الإجراء');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedPhotos = useMemo(
    () => (selectedStore ? buildPhotoSlots(selectedStore) : []),
    [selectedStore]
  );
  const ownerPhotos = selectedPhotos.filter((p) => p.group === 'owner');
  const businessPhotos = selectedPhotos.filter((p) => p.group === 'business');

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-violet-50 border border-violet-200 text-violet-700 flex items-center justify-center shrink-0">
              <Store className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">طلبات انضمام المتاجر والمشاريع المنزلية</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                مراجعة مستندات الهوية وصور النشاط/العينات وتحديد العمولة واعتماد المتاجر التجارية والمشاريع المنزلية.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition self-start md:self-auto"
          >
            <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>

        {/* Summary Counters + Filters */}
        <div className="mt-4 flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'pending' as const, label: 'بانتظار المراجعة', count: data?.pending_count ?? 0, active: 'bg-amber-500 text-white border-amber-500' },
              { id: 'rejected' as const, label: 'مرفوضة', count: data?.rejected_count ?? 0, active: 'bg-rose-500 text-white border-rose-500' },
              { id: 'all' as const, label: 'الكل', count: (data?.pending_count ?? 0) + (data?.rejected_count ?? 0), active: 'bg-slate-900 text-white border-slate-900' },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setStatusFilter(chip.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  statusFilter === chip.id
                    ? chip.active
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>{chip.label}</span>
                <span className={`px-1.5 py-0.5 rounded-md text-[10px] ${statusFilter === chip.id ? 'bg-white/25' : 'bg-white border border-slate-200 text-slate-700'}`}>
                  {chip.count}
                </span>
              </button>
            ))}

            <span className="hidden sm:inline-block w-px h-5 bg-slate-200 mx-1" />

            {[
              { id: 'all' as const, label: 'كل الأنواع', icon: null },
              { id: 'COMMERCIAL_STORE' as const, label: `محلات تجارية (${data?.commercial_count ?? 0})`, icon: Building2 },
              { id: 'HOME_BASED' as const, label: `مشاريع منزلية (${data?.home_based_count ?? 0})`, icon: Home },
            ].map((k) => {
              const Icon = k.icon;
              const active = kindFilter === k.id;
              return (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setKindFilter(k.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                    active
                      ? k.id === 'HOME_BASED'
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'bg-primary text-white border-primary'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {Icon && <Icon className="w-3.5 h-3.5" />}
                  <span>{k.label}</span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالاسم، المالك، الهاتف، الرقم القومي..."
              className="w-full pr-9 pl-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none transition"
            />
          </div>
        </div>
      </div>

      {/* Table (Desktop) / Compact Cards (Mobile) */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        {isLoading ? (
          <div className="p-8 space-y-3 animate-pulse">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 bg-slate-100 rounded-xl" />
            ))}
          </div>
        ) : applications.length === 0 ? (
          <div className="py-16 px-4 text-center">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-400 mx-auto flex items-center justify-center mb-3">
              <FileCheck2 className="w-7 h-7" />
            </div>
            <p className="text-sm font-bold text-slate-700">لا توجد طلبات مطابقة حالياً</p>
            <p className="text-xs text-slate-500 mt-1">
              عند تقديم متجر تجاري أو مشروع منزلي لطلب انضمام سيظهر هنا فوراً مع إشعار لحظي.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[820px] text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 whitespace-nowrap">
                  <tr>
                    <th className="py-3 px-4 font-bold">المتجر / النشاط</th>
                    <th className="py-3 px-4 font-bold">صاحب الطلب</th>
                    <th className="py-3 px-4 font-bold">القسم والمنطقة</th>
                    <th className="py-3 px-4 font-bold">المستندات</th>
                    <th className="py-3 px-4 font-bold">الحالة</th>
                    <th className="py-3 px-4 font-bold">وقت التقديم</th>
                    <th className="py-3 px-4 font-bold text-left">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {applications.map((app) => {
                    const isHome = app.business_kind === 'HOME_BASED';
                    const isSelected = selectedId === app.id;
                    return (
                      <tr
                        key={app.id}
                        className={`hover:bg-slate-50/80 transition cursor-pointer ${isSelected ? 'bg-violet-50/40' : ''}`}
                        onClick={() => setSelectedId(app.id)}
                      >
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            {app.logo_url ? (
                              <img
                                src={normalizeMediaUrl(app.logo_url)}
                                alt={app.name}
                                className="w-10 h-10 rounded-xl object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${isHome ? 'bg-violet-50 text-violet-600 border-violet-200' : 'bg-blue-50 text-blue-600 border-blue-200'}`}>
                                {isHome ? <Home className="w-4 h-4" /> : <Store className="w-4 h-4" />}
                              </div>
                            )}
                            <div>
                              <div className="font-extrabold text-slate-900">{app.name}</div>
                              <span
                                className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  isHome
                                    ? 'bg-violet-50 text-violet-700 border-violet-200'
                                    : 'bg-blue-50 text-blue-700 border-blue-200'
                                }`}
                              >
                                {isHome ? <Home className="w-2.5 h-2.5" /> : <Building2 className="w-2.5 h-2.5" />}
                                {isHome ? 'مشروع منزلي' : 'محل تجاري'}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-800">{app.owner.full_name}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 font-mono" dir="ltr">
                            {app.owner.phone_number || app.whatsapp_number || '—'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-700">{app.sector_name}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {app.zones.map((z) => z.name).join('، ') || 'غير محدد'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold text-[11px]">
                            <ImageIcon className="w-3.5 h-3.5 text-slate-500" />
                            <span>{app.documents_count} مرفق</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          {app.approval_status === 'REJECTED' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[10px]">
                              <XCircle className="w-3 h-3" /> مرفوض
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-bold text-[10px]">
                              <Clock className="w-3 h-3" /> بانتظار المراجعة
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">
                          {formatRelativeTime(app.created_at)}
                        </td>
                        <td className="py-3.5 px-4 text-left">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(app.id);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-primary text-white text-xs font-bold transition shadow-sm"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>التفاصيل</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile compact cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {applications.map((app) => {
                const isHome = app.business_kind === 'HOME_BASED';
                return (
                  <div
                    key={app.id}
                    className="p-4 flex items-center justify-between gap-3"
                    onClick={() => setSelectedId(app.id)}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${isHome ? 'bg-violet-50 text-violet-600 border-violet-200' : 'bg-blue-50 text-blue-600 border-blue-200'}`}>
                        {isHome ? <Home className="w-4 h-4" /> : <Store className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <div className="font-extrabold text-sm text-slate-900 truncate">{app.name}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {app.owner.full_name} • {app.zones[0]?.name || app.sector_name}
                        </div>
                        <div className="flex items-center gap-2 mt-1">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${isHome ? 'bg-violet-50 text-violet-700' : 'bg-blue-50 text-blue-700'}`}>
                            {isHome ? 'مشروع منزلي' : 'محل تجاري'}
                          </span>
                          <span className="text-[10px] text-slate-400">{app.documents_count} مرفق</span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(app.id);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>التفاصيل</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Left Slide-Over Side Details Drawer */}
      {selectedStore && (
        <>
          <div
            className="fixed inset-0 z-[60] bg-slate-900/45 backdrop-blur-[2px]"
            onClick={() => setSelectedId(null)}
          />
          <aside
            className="fixed inset-y-0 left-0 z-[61] w-full max-w-xl bg-white shadow-2xl border-r border-slate-200 flex flex-col drawer-slide-in-left"
            dir="rtl"
          >
            {/* Drawer Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/70">
              <div className="flex items-center gap-3 min-w-0">
                {selectedStore.logo_url ? (
                  <img
                    src={normalizeMediaUrl(selectedStore.logo_url)}
                    alt={selectedStore.name}
                    className="w-12 h-12 rounded-2xl object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border ${selectedStore.business_kind === 'HOME_BASED' ? 'bg-violet-100 text-violet-700 border-violet-200' : 'bg-blue-100 text-blue-700 border-blue-200'}`}>
                    {selectedStore.business_kind === 'HOME_BASED' ? <Home className="w-5 h-5" /> : <Store className="w-5 h-5" />}
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="font-extrabold text-base text-slate-900 truncate">{selectedStore.name}</h3>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        selectedStore.business_kind === 'HOME_BASED'
                          ? 'bg-violet-50 text-violet-700 border-violet-200'
                          : 'bg-blue-50 text-blue-700 border-blue-200'
                      }`}
                    >
                      {selectedStore.business_kind === 'HOME_BASED' ? <Home className="w-3 h-3" /> : <Building2 className="w-3 h-3" />}
                      {selectedStore.business_kind_display}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                      {selectedStore.sector_name}
                    </span>
                    {selectedStore.approval_status === 'REJECTED' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                        مرفوض
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="p-2 rounded-xl hover:bg-slate-200/70 text-slate-500 transition shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {selectedStore.approval_status === 'REJECTED' && selectedStore.rejection_reason && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs text-rose-800">
                  <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">سبب الرفض السابق:</div>
                    <p className="mt-0.5">{selectedStore.rejection_reason}</p>
                  </div>
                </div>
              )}

              {/* Owner & Identity */}
              <section className="bg-slate-50/70 border border-slate-200 rounded-2xl p-4 space-y-3">
                <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <User className="w-4 h-4 text-primary" />
                  بيانات صاحب النشاط والهوية
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-500">الاسم الكامل</div>
                    <div className="font-bold text-slate-900 mt-0.5">{selectedStore.owner.full_name}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">اسم المستخدم</div>
                    <div className="font-mono font-bold text-slate-800 mt-0.5" dir="ltr">
                      @{selectedStore.owner.username}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">رقم الهاتف</div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <a href={`tel:${selectedStore.owner.phone_number}`} className="font-mono font-bold text-primary hover:underline flex items-center gap-1" dir="ltr">
                        <Phone className="w-3.5 h-3.5" />
                        {selectedStore.owner.phone_number || '—'}
                      </a>
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">رقم الواتساب</div>
                    <div className="flex items-center gap-2 mt-0.5">
                      {selectedStore.whatsapp_number ? (
                        <a
                          href={formatWaLink(selectedStore.whatsapp_number)}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono font-bold text-emerald-700 hover:underline flex items-center gap-1"
                          dir="ltr"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          {selectedStore.whatsapp_number}
                        </a>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </div>
                  </div>
                  {selectedStore.owner.email && (
                    <div className="sm:col-span-2 min-w-0">
                      <div className="text-[11px] text-slate-500">البريد الإلكتروني</div>
                      <div className="font-medium text-slate-800 mt-0.5 flex items-center gap-1 break-all min-w-0" dir="ltr">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{selectedStore.owner.email}</span>
                      </div>
                    </div>
                  )}
                  <div className="sm:col-span-2 bg-white border border-slate-200 rounded-xl p-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[10px] text-slate-500 flex items-center gap-1">
                        <CreditCard className="w-3 h-3" />
                        {selectedStore.owner_id_document_type_display}
                      </div>
                      <div className="font-mono font-extrabold text-sm text-slate-900 mt-0.5" dir="ltr">
                        {selectedStore.owner_national_id || '—'}
                      </div>
                    </div>
                    {selectedStore.owner_national_id && (
                      <button
                        type="button"
                        onClick={() => handleCopy(selectedStore.owner_national_id, 'nid')}
                        className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 transition"
                        title="نسخ الرقم"
                      >
                        {copiedId === 'nid' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                      </button>
                    )}
                  </div>
                </div>
              </section>

              {/* Location & Business Details */}
              <section className="bg-slate-50/70 border border-slate-200 rounded-2xl p-4 space-y-3 text-xs">
                <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-primary" />
                  الموقع والتفاصيل التشغيلية
                </h4>
                {selectedStore.description && (
                  <p className="text-slate-600 bg-white border border-slate-200 rounded-xl p-2.5 leading-relaxed">
                    {selectedStore.description}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <div className="text-[11px] text-slate-500">
                      العنوان الكامل {selectedStore.business_kind === 'HOME_BASED' ? '(سري — لا يظهر للعملاء)' : ''}
                    </div>
                    <div className="font-bold text-slate-900 mt-0.5">{selectedStore.address_text}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">مناطق التغطية</div>
                    <div className="font-bold text-slate-800 mt-0.5">
                      {selectedStore.zones.map((z) => `${z.name} (${z.city})`).join('، ') || 'غير محدد'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">نظام التوصيل</div>
                    <div className="font-bold text-slate-800 mt-0.5 flex items-center gap-1">
                      <Truck className="w-3.5 h-3.5 text-slate-500" />
                      {selectedStore.delivery_mode_display}
                    </div>
                  </div>
                  {selectedStore.latitude != null && selectedStore.longitude != null && (
                    <div className="sm:col-span-2">
                      <a
                        href={`https://www.google.com/maps?q=${selectedStore.latitude},${selectedStore.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-primary text-primary font-bold transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        فتح الموقع الدقيق على خرائط جوجل
                      </a>
                    </div>
                  )}
                  {(selectedStore.payout_bank_details || selectedStore.commercial_register || selectedStore.tax_number) && (
                    <div className="sm:col-span-2 pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {selectedStore.payout_bank_details && (
                        <div className="sm:col-span-2 min-w-0">
                          <div className="text-[11px] text-slate-500">بيانات التحويل / InstaPay</div>
                          <div className="font-mono font-bold text-slate-800 mt-0.5 break-all">{selectedStore.payout_bank_details}</div>
                        </div>
                      )}
                      {selectedStore.commercial_register && (
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-500">السجل التجاري</div>
                          <div className="font-mono font-bold text-slate-800 mt-0.5 break-all">{selectedStore.commercial_register}</div>
                        </div>
                      )}
                      {selectedStore.tax_number && (
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-500">الرقم الضريبي</div>
                          <div className="font-mono font-bold text-slate-800 mt-0.5 break-all">{selectedStore.tax_number}</div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>

              {/* KYC Gallery */}
              <section className="space-y-3">
                <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-primary" />
                  المستندات والصور المرفقة ({selectedPhotos.length})
                </h4>
                {selectedPhotos.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-400">
                    لا توجد صور مرفقة لهذا الطلب
                  </div>
                ) : (
                  <div className="space-y-3">
                    {ownerPhotos.length > 0 && (
                      <div>
                        <div className="text-[11px] font-bold text-slate-500 mb-2">وثائق هوية المالك</div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          {ownerPhotos.map((photo) => {
                            const idx = selectedPhotos.findIndex((p) => p.key === photo.key);
                            return (
                              <button
                                key={photo.key}
                                type="button"
                                onClick={() => setLightbox({ photos: selectedPhotos, index: idx, storeName: selectedStore.name })}
                                className="group relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-square text-right hover:border-primary transition"
                              >
                                <ProgressiveImage src={photo.thumb} alt={photo.label} className="w-full h-full object-cover group-hover:scale-105 transition" />
                                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-900/85 via-slate-900/40 to-transparent p-2">
                                  <span className="text-[10px] font-bold text-white block truncate">{photo.label}</span>
                                </div>
                                <div className="absolute top-2 left-2 w-6 h-6 rounded-lg bg-slate-900/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                                  <ZoomIn className="w-3.5 h-3.5" />
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {businessPhotos.length > 0 && (
                      <div>
                        <div className="text-[11px] font-bold text-slate-500 mb-2">
                          {selectedStore.business_kind === 'HOME_BASED' ? 'صور عينات المنتجات ومكان العمل' : 'صور المحل والمستندات التجارية'}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          {businessPhotos.map((photo) => {
                            const idx = selectedPhotos.findIndex((p) => p.key === photo.key);
                            return (
                              <button
                                key={photo.key}
                                type="button"
                                onClick={() => setLightbox({ photos: selectedPhotos, index: idx, storeName: selectedStore.name })}
                                className="group relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-square text-right hover:border-primary transition"
                              >
                                <ProgressiveImage src={photo.thumb} alt={photo.label} className="w-full h-full object-cover group-hover:scale-105 transition" />
                                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-900/85 via-slate-900/40 to-transparent p-2">
                                  <span className="text-[10px] font-bold text-white block truncate">{photo.label}</span>
                                </div>
                                <div className="absolute top-2 left-2 w-6 h-6 rounded-lg bg-slate-900/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                                  <ZoomIn className="w-3.5 h-3.5" />
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Commission Override */}
              <section className="bg-amber-50/60 border border-amber-200 rounded-2xl p-4 space-y-2">
                <label className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                  <Percent className="w-4 h-4 text-amber-600" />
                  نسبة عمولة المنصة الخاصة (اختياري قبل الاعتماد)
                </label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max="60"
                    step="0.5"
                    value={commissionInput}
                    onChange={(e) => setCommissionInput(e.target.value)}
                    placeholder={`الافتراضية: ${selectedStore.default_commission_rate}%`}
                    className="w-full sm:w-44 px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-amber-400/30"
                  />
                  <span className="text-[11px] text-amber-800">
                    اتركه فارغاً لتطبيق نسبة المنصة الافتراضية ({selectedStore.default_commission_rate}%).
                  </span>
                </div>
              </section>
            </div>

            {/* Sticky Bottom Footer */}
            <div className="p-3.5 sm:p-4 border-t border-slate-200 bg-white flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => setConfirmState({ mode: 'approve', store: selectedStore })}
                disabled={isSubmitting}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition shadow-sm disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>اعتماد وتفعيل المتجر</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmState({ mode: 'reject', store: selectedStore })}
                disabled={isSubmitting}
                className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold transition disabled:opacity-50"
              >
                <XCircle className="w-4 h-4" />
                <span>رفض الطلب</span>
              </button>
            </div>
          </aside>
        </>
      )}

      {/* Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-[80] bg-slate-950/92 backdrop-blur-sm flex flex-col items-center justify-center p-4"
          dir="rtl"
          onClick={() => setLightbox(null)}
        >
          <div
            className="w-full max-w-5xl flex items-center justify-between text-white mb-3 px-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="text-sm font-extrabold">{lightbox.photos[lightbox.index]?.label}</div>
              <div className="text-[11px] text-slate-300">
                {lightbox.storeName} • {lightbox.index + 1} / {lightbox.photos.length}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={lightbox.photos[lightbox.index]?.full}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                الأصل
              </a>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div
            className="relative w-full max-w-5xl flex-1 flex items-center justify-center min-h-0"
            onClick={(e) => e.stopPropagation()}
          >
            {lightbox.photos.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setLightbox((prev) =>
                    prev ? { ...prev, index: (prev.index - 1 + prev.photos.length) % prev.photos.length } : null
                  )
                }
                className="absolute right-2 p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white transition z-10"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
            <img
              src={lightbox.photos[lightbox.index]?.full}
              alt={lightbox.photos[lightbox.index]?.label}
              className="max-h-[78dvh] max-w-full rounded-2xl object-contain shadow-2xl"
            />
            {lightbox.photos.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setLightbox((prev) =>
                    prev ? { ...prev, index: (prev.index + 1) % prev.photos.length } : null
                  )
                }
                className="absolute left-2 p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white transition z-10"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Confirm Dialog (Approve / Reject with reason) */}
      <ConfirmDialog
        isOpen={Boolean(confirmState)}
        title={confirmState?.mode === 'approve' ? 'تأكيد اعتماد وتفعيل المتجر' : 'رفض طلب انضمام المتجر'}
        description={
          confirmState?.mode === 'approve'
            ? `سيتم تفعيل «${confirmState.store.name}» وحساب المالك (${confirmState.store.owner.full_name}) فوراً وإرسال إشعار لحظي له.${
                commissionInput.trim() ? ` سيتم تطبيق عمولة مخصصة ${commissionInput.trim()}%.` : ''
              }`
            : `يرجى كتابة سبب واضح لرفض طلب «${confirmState?.store.name || ''}» ليظهر لصاحب الطلب:`
        }
        confirmLabel={confirmState?.mode === 'approve' ? 'اعتماد وتفعيل' : 'تأكيد الرفض'}
        variant={confirmState?.mode === 'approve' ? 'success' : 'danger'}
        inputLabel={confirmState?.mode === 'reject' ? 'سبب الرفض *' : undefined}
        inputPlaceholder="مثال: صورة الهوية غير واضحة أو صورة واجهة المحل ناقصة..."
        inputValue={rejectReason}
        onInputChange={setRejectReason}
        isLoading={isSubmitting}
        onCancel={() => {
          if (!isSubmitting) {
            setConfirmState(null);
            setRejectReason('');
          }
        }}
        onConfirm={handleExecuteDecision}
      />
    </div>
  );
};
