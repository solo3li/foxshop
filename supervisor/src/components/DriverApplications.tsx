import React, { useEffect, useState } from 'react';
import { ProgressiveImage } from './ProgressiveImage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Search,
  CheckCircle,
  XCircle,
  Phone,
  MessageCircle,
  Bike,
  Car,
  Clock,
  RefreshCw,
  UserPlus,
  CreditCard,
  Hash,
  Copy,
  Check,
  ZoomIn,
  X,
  Image as ImageIcon,
  ShieldAlert,
  Calendar,
  MapPin,
  Mail,
  User,
  Eye,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, normalizeMediaUrl } from '../api/client';
import type { DriverRosterItem, FleetStats } from '../types';
import { formatVehicleType } from '../utils/format';
import { ConfirmDialog } from './ConfirmDialog';

interface DriverApplicationsProps {
  stats?: FleetStats | null;
  onDriverAction: (
    driver_id: string,
    action: 'approve' | 'reject' | 'deactivate' | 'toggle_approve' | 'toggle_online' | 'toggle_busy' | 'delete_account' | 'cancel_delete',
    reason?: string
  ) => Promise<{ success: boolean; message: string }>;
}

interface PhotoSlot {
  key: string;
  label: string;
  thumb: string;
  full: string;
}

interface LightboxState {
  photos: PhotoSlot[];
  index: number;
  driverName: string;
}

function buildPhotoSlots(driver: DriverRosterItem): PhotoSlot[] {
  const rawSlots: Array<{ key: string; label: string; thumb?: string | null; full?: string | null }> = [
    { key: 'personal', label: 'الصورة الشخصية', thumb: driver.personal_photo_url, full: driver.personal_photo_full_url },
    {
      key: 'doc_front',
      label:
        driver.id_document_type === 'PASSPORT'
          ? 'صورة جواز السفر'
          : driver.id_document_type === 'BIRTH_CERTIFICATE'
          ? 'صورة شهادة الميلاد'
          : 'وجه البطاقة الشخصية',
      thumb: driver.id_document_front_url,
      full: driver.id_document_front_full_url,
    },
    { key: 'doc_back', label: 'ظهر البطاقة الشخصية', thumb: driver.id_document_back_url, full: driver.id_document_back_full_url },
    { key: 'vehicle', label: 'صورة المركبة / المكنة', thumb: driver.vehicle_photo_url, full: driver.vehicle_photo_full_url },
    { key: 'plate', label: 'صورة اللوحة المرورية', thumb: driver.plate_photo_url, full: driver.plate_photo_full_url },
    {
      key: 'selfie',
      label: 'الكابتن مع المركبة واللوحة',
      thumb: driver.selfie_with_vehicle_photo_url,
      full: driver.selfie_with_vehicle_photo_full_url,
    },
  ];
  return rawSlots
    .filter((s) => Boolean(s.thumb || s.full))
    .map((s) => ({
      key: s.key,
      label: s.label,
      thumb: normalizeMediaUrl(s.thumb || s.full),
      full: normalizeMediaUrl(s.full || s.thumb),
    }));
}

function formatWaHref(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '#';
  const normalized = digits.startsWith('20') ? digits : digits.startsWith('0') ? `2${digits}` : `20${digits}`;
  return `https://wa.me/${normalized}`;
}

function formatAddressOrZone(driver: DriverRosterItem): string {
  if (driver.address && driver.address.trim()) return driver.address.trim();
  if (driver.zone_name && driver.zone_name.trim()) {
    return driver.zone_city && driver.zone_city.trim()
      ? `${driver.zone_name} — ${driver.zone_city}`
      : driver.zone_name;
  }
  return 'غير محدد بعد';
}

export const DriverApplications: React.FC<DriverApplicationsProps> = ({ stats, onDriverAction }) => {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<'pending' | 'rejected'>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loadingDriverId, setLoadingDriverId] = useState<string | null>(null);
  const [selectedApplicant, setSelectedApplicant] = useState<DriverRosterItem | null>(null);
  const [lightboxState, setLightboxState] = useState<LightboxState | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [confirmRejectDriver, setConfirmRejectDriver] = useState<DriverRosterItem | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 280);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Keyboard navigation: Escape closes Lightbox first, then Side Drawer; Arrow keys step Lightbox photos
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxState) {
          setLightboxState(null);
        } else if (confirmRejectDriver) {
          return;
        } else if (selectedApplicant) {
          setSelectedApplicant(null);
        }
        return;
      }
      if (lightboxState && lightboxState.photos.length > 1) {
        if (e.key === 'ArrowLeft') {
          setLightboxState((prev) =>
            prev ? { ...prev, index: (prev.index + 1) % prev.photos.length } : null
          );
        } else if (e.key === 'ArrowRight') {
          setLightboxState((prev) =>
            prev
              ? { ...prev, index: (prev.index - 1 + prev.photos.length) % prev.photos.length }
              : null
          );
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxState, selectedApplicant, confirmRejectDriver]);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['supervisor', 'driver-applications', statusFilter, debouncedSearch],
    queryFn: async () => {
      const res = await api.getDriversRoster(statusFilter, debouncedSearch);
      if (res.error) throw new Error(res.error);
      return res.data?.drivers || [];
    },
  });

  const applicants = data || [];
  const pendingCount = stats?.fleet.pending_approval ?? (statusFilter === 'pending' ? applicants.length : 0);

  const handleCopy = (val: string) => {
    if (!val) return;
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedText(val);
    setTimeout(() => setCopiedText(null), 1500);
  };

  const handleApprove = async (driver: DriverRosterItem) => {
    setLoadingDriverId(driver.id);
    const res = await onDriverAction(driver.id, 'approve');
    setLoadingDriverId(null);
    if (res.success) {
      toast.success(res.message || 'تم قبول وتفعيل الكابتن بنجاح وإرسال إشعار له');
      if (selectedApplicant?.id === driver.id) setSelectedApplicant(null);
      queryClient.invalidateQueries({ queryKey: ['supervisor', 'driver-applications'] });
      queryClient.invalidateQueries({ queryKey: ['supervisor', 'drivers'] });
    } else {
      toast.error(res.message || 'تعذر اعتماد الطلب');
    }
  };

  const handleConfirmReject = async () => {
    if (!confirmRejectDriver) return;
    const target = confirmRejectDriver;
    setLoadingDriverId(target.id);
    const res = await onDriverAction(target.id, 'reject', rejectReason.trim() || undefined);
    setLoadingDriverId(null);
    setConfirmRejectDriver(null);
    setRejectReason('');
    if (res.success) {
      toast.success(res.message || 'تم رفض الطلب وإشعار الكابتن');
      if (selectedApplicant?.id === target.id) setSelectedApplicant(null);
      queryClient.invalidateQueries({ queryKey: ['supervisor', 'driver-applications'] });
    } else {
      toast.error(res.message || 'تعذر رفض الطلب');
    }
  };

  const openPhotoLightbox = (driver: DriverRosterItem, key?: string) => {
    const photos = buildPhotoSlots(driver);
    if (photos.length === 0) return;
    const idx = key ? Math.max(0, photos.findIndex((p) => p.key === key)) : 0;
    setLightboxState({ photos, index: idx, driverName: driver.name });
  };

  const selectedPhotos = selectedApplicant ? buildPhotoSlots(selectedApplicant) : [];
  const selectedPersonalThumb = selectedApplicant
    ? normalizeMediaUrl(selectedApplicant.personal_photo_url || selectedApplicant.personal_photo_full_url)
    : '';
  const selectedWaNumber = selectedApplicant
    ? selectedApplicant.whatsapp_number || selectedApplicant.phone_number
    : '';
  const activeLightboxPhoto = lightboxState ? lightboxState.photos[lightboxState.index] : null;

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">طلبات التحاق الكباتن الجدد</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                اضغط على أي طلب أو زر «التفاصيل» لعرض البيانات الكاملة والمستندات في اللوحة الجانبية
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('pending');
                setSelectedApplicant(null);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                statusFilter === 'pending'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>بانتظار المراجعة</span>
              {pendingCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-white/25 text-current font-extrabold text-[10px]">
                  {pendingCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusFilter('rejected');
                setSelectedApplicant(null);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                statusFilter === 'rejected'
                  ? 'bg-rose-700 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>طلبات مرفوضة</span>
            </button>

            <button
              type="button"
              onClick={() => refetch()}
              disabled={isFetching}
              className="p-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-600 transition border border-slate-200 disabled:opacity-50"
              title="تحديث الطلبات"
            >
              <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="relative">
          <input
            type="text"
            placeholder="بحث بالاسم، رقم الهاتف، الواتساب، الرقم القومي، أو رقم اللوحة..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-3 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-primary transition"
          />
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
        </div>
      </div>

      {/* Main Clean List (No inline KYC docs / photos) */}
      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-3xl py-16 text-center text-slate-500 text-sm">
          جاري تحميل طلبات الالتحاق...
        </div>
      ) : applicants.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-3xl py-16 text-center">
          <UserPlus className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <div className="text-sm font-bold text-slate-700">
            {statusFilter === 'pending'
              ? 'لا توجد طلبات انضمام جديدة بانتظار المراجعة حالياً'
              : 'لا توجد طلبات مرفوضة'}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            أي كابتن جديد يسجل عبر التطبيق سيظهر هنا فوراً للمراجعة والاعتماد
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Clean Table */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-3xl shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-right border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-extrabold text-slate-500 whitespace-nowrap">
                    <th className="py-3.5 px-5">الكابتن</th>
                    <th className="py-3.5 px-4">التواصل</th>
                    <th className="py-3.5 px-4">المركبة</th>
                    <th className="py-3.5 px-4">تاريخ التقديم</th>
                    <th className="py-3.5 px-4">الحالة</th>
                    <th className="py-3.5 px-5 text-left">التفاصيل والإجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {applicants.map((driver) => {
                    const isRowLoading = loadingDriverId === driver.id;
                    const isSelected = selectedApplicant?.id === driver.id;
                    const personalThumb = normalizeMediaUrl(
                      driver.personal_photo_url || driver.personal_photo_full_url
                    );

                    return (
                      <tr
                        key={driver.id}
                        onClick={() => setSelectedApplicant(driver)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-primary-50/60 hover:bg-primary-50'
                            : 'hover:bg-slate-50/90'
                        }`}
                      >
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <div className="w-[42px] h-[42px] rounded-xl overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                              {personalThumb ? (
                                <img
                                  src={personalThumb}
                                  alt={driver.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : driver.vehicle_type === 'CAR' ? (
                                <Car className="w-5 h-5 text-slate-400" />
                              ) : (
                                <Bike className="w-5 h-5 text-slate-400" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="font-extrabold text-sm text-slate-900 truncate">
                                {driver.name}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400 truncate">
                                @{driver.username}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <a
                            href={`tel:${driver.phone_number}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-bold text-slate-700 hover:text-primary inline-flex items-center gap-1.5 dir-ltr"
                          >
                            <Phone className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                            <span>{driver.phone_number || '—'}</span>
                          </a>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-800">
                            {formatVehicleType(driver.vehicle_type, driver.vehicle_type_display)}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {driver.license_plate || 'بدون لوحة'}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-slate-600 font-medium whitespace-nowrap">
                          {driver.created_at_full || driver.created_at}
                        </td>

                        <td className="py-3.5 px-4">
                          {statusFilter === 'pending' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold whitespace-nowrap">
                              <Clock className="w-3 h-3" />
                              <span>بانتظار المراجعة</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold whitespace-nowrap">
                              <XCircle className="w-3 h-3" />
                              <span>مرفوض</span>
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-5">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedApplicant(driver);
                              }}
                              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 border ${
                                isSelected
                                  ? 'bg-primary text-white border-primary shadow-sm'
                                  : 'bg-slate-900 hover:bg-slate-800 text-white border-slate-900'
                              }`}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>التفاصيل</span>
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleApprove(driver);
                              }}
                              disabled={isRowLoading}
                              className="px-3 py-2 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200 transition disabled:opacity-50 inline-flex items-center gap-1"
                              title="قبول وتفعيل فوري"
                            >
                              <CheckCircle className="w-3.5 h-3.5" />
                              <span>{isRowLoading ? '...' : 'قبول'}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Compact Summary Cards */}
          <div className="md:hidden space-y-3">
            {applicants.map((driver) => {
              const isSelected = selectedApplicant?.id === driver.id;
              const personalThumb = normalizeMediaUrl(
                driver.personal_photo_url || driver.personal_photo_full_url
              );

              return (
                <div
                  key={driver.id}
                  onClick={() => setSelectedApplicant(driver)}
                  className={`bg-white rounded-2xl p-4 shadow-sm border transition cursor-pointer space-y-3 ${
                    isSelected
                      ? 'border-primary ring-2 ring-primary/15'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                        {personalThumb ? (
                          <ProgressiveImage src={personalThumb} alt={driver.name} className="w-full h-full object-cover" />
                        ) : driver.vehicle_type === 'CAR' ? (
                          <Car className="w-5 h-5 text-slate-400" />
                        ) : (
                          <Bike className="w-5 h-5 text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-extrabold text-sm text-slate-900 truncate">{driver.name}</div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">@{driver.username}</div>
                      </div>
                    </div>

                    {statusFilter === 'pending' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold shrink-0">
                        <Clock className="w-3 h-3" />
                        <span>قيد المراجعة</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold shrink-0">
                        <XCircle className="w-3 h-3" />
                        <span>مرفوض</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100 flex-wrap">
                    <a
                      href={`tel:${driver.phone_number}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-bold text-slate-800 inline-flex items-center gap-1 dir-ltr"
                    >
                      <Phone className="w-3 h-3 text-sky-600" />
                      <span>{driver.phone_number || '—'}</span>
                    </a>
                    <span className="font-semibold text-slate-700">
                      {formatVehicleType(driver.vehicle_type, driver.vehicle_type_display)}
                    </span>
                    <span className="text-slate-400">{driver.created_at}</span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedApplicant(driver);
                    }}
                    className="w-full py-2.5 px-4 rounded-xl text-xs font-extrabold bg-slate-900 hover:bg-slate-800 text-white transition flex items-center justify-center gap-1.5"
                  >
                    <Eye className="w-4 h-4" />
                    <span>التفاصيل</span>
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Slide-Over Side Details Panel (Left side opposite right-hand Sidebar in RTL) */}
      {selectedApplicant && (
        <>
          <div
            className="fixed inset-0 z-[60] bg-slate-900/40 backdrop-blur-[2px] transition-opacity"
            onClick={() => setSelectedApplicant(null)}
          />
          <aside
            dir="rtl"
            aria-label="تفاصيل طلب الانضمام"
            className="fixed inset-y-0 left-0 z-[61] w-full sm:w-[540px] lg:w-[620px] bg-white shadow-2xl border-r border-slate-200 flex flex-col animate-drawer-slide-in-left"
          >
            {/* Sticky Header */}
            <div className="shrink-0 p-5 border-b border-slate-200 bg-white flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <button
                  type="button"
                  onClick={() => selectedPersonalThumb && openPhotoLightbox(selectedApplicant, 'personal')}
                  className={`w-14 h-14 rounded-2xl overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 relative group ${
                    selectedPersonalThumb ? 'cursor-pointer hover:border-primary' : 'cursor-default'
                  }`}
                  title={selectedPersonalThumb ? 'تكبير الصورة الشخصية' : undefined}
                >
                  {selectedPersonalThumb ? (
                    <>
                      <img
                        src={selectedPersonalThumb}
                        alt={selectedApplicant.name}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 transition flex items-center justify-center">
                        <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition" />
                      </div>
                    </>
                  ) : selectedApplicant.vehicle_type === 'CAR' ? (
                    <Car className="w-6 h-6 text-slate-400" />
                  ) : (
                    <Bike className="w-6 h-6 text-slate-400" />
                  )}
                </button>

                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-extrabold text-slate-900 truncate">
                      {selectedApplicant.name}
                    </h3>
                    {selectedApplicant.approval_status === 'REJECTED' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                        <XCircle className="w-3 h-3" />
                        <span>مرفوض</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                        <Clock className="w-3 h-3" />
                        <span>بانتظار المراجعة</span>
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 mt-1 flex-wrap">
                    <span className="font-mono text-slate-400">@{selectedApplicant.username}</span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      <span>{selectedApplicant.created_at_full || selectedApplicant.created_at}</span>
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedApplicant(null)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition shrink-0"
                title="إغلاق التفاصيل"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-slate-50/50">
              {/* Rejection Reason Alert */}
              {selectedApplicant.approval_status === 'REJECTED' && selectedApplicant.rejection_reason && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-extrabold mb-0.5">سبب رفض الطلب</div>
                    <div>{selectedApplicant.rejection_reason}</div>
                  </div>
                </div>
              )}

              {/* Section 1: Personal, Contact & Address */}
              <section className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2.5">
                  <User className="w-4 h-4 text-primary" />
                  <span>البيانات الشخصية والتواصل والعنوان</span>
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                    <div className="text-[10px] font-semibold text-slate-400 mb-1">الاسم بالكامل</div>
                    <div className="font-bold text-slate-900">{selectedApplicant.name}</div>
                  </div>

                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                    <div className="text-[10px] font-semibold text-slate-400 mb-1">اسم المستخدم</div>
                    <div className="font-mono font-bold text-slate-800">@{selectedApplicant.username}</div>
                  </div>

                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                    <div className="text-[10px] font-semibold text-slate-400 mb-1">رقم الموبايل</div>
                    <div className="flex items-center justify-between gap-2">
                      <a
                        href={`tel:${selectedApplicant.phone_number}`}
                        className="font-bold text-slate-900 hover:text-primary inline-flex items-center gap-1.5 dir-ltr"
                      >
                        <Phone className="w-3.5 h-3.5 text-sky-600" />
                        <span>{selectedApplicant.phone_number || '—'}</span>
                      </a>
                      {selectedApplicant.phone_number && (
                        <button
                          type="button"
                          onClick={() => handleCopy(selectedApplicant.phone_number)}
                          className="text-slate-400 hover:text-primary p-1 rounded-lg hover:bg-white transition"
                          title="نسخ رقم الموبايل"
                        >
                          {copiedText === selectedApplicant.phone_number ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                    <div className="text-[10px] font-semibold text-slate-400 mb-1">رقم الواتساب</div>
                    <div className="flex items-center justify-between gap-2">
                      <a
                        href={formatWaHref(selectedWaNumber)}
                        target="_blank"
                        rel="noreferrer"
                        className="font-bold text-emerald-700 hover:underline inline-flex items-center gap-1.5 dir-ltr"
                      >
                        <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{selectedWaNumber || '—'}</span>
                      </a>
                      {selectedWaNumber && (
                        <button
                          type="button"
                          onClick={() => handleCopy(selectedWaNumber)}
                          className="text-slate-400 hover:text-emerald-600 p-1 rounded-lg hover:bg-white transition"
                          title="نسخ رقم الواتساب"
                        >
                          {copiedText === selectedWaNumber ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                    <div className="text-[10px] font-semibold text-slate-400 mb-1">البريد الإلكتروني</div>
                    <div className="font-bold text-slate-800 inline-flex items-center gap-1.5 break-all">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{selectedApplicant.email || 'غير مسجل'}</span>
                    </div>
                  </div>

                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                    <div className="text-[10px] font-semibold text-slate-400 mb-1">تاريخ التقديم</div>
                    <div className="font-bold text-slate-800 inline-flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{selectedApplicant.created_at_full || selectedApplicant.created_at}</span>
                    </div>
                  </div>

                  <div className="sm:col-span-2 bg-slate-50 rounded-xl p-3 border border-slate-100">
                    <div className="text-[10px] font-semibold text-slate-400 mb-1">العنوان / المنطقة</div>
                    <div className="font-bold text-slate-800 inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span>{formatAddressOrZone(selectedApplicant)}</span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Section 2: Identity & Vehicle */}
              <section className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2.5">
                  <CreditCard className="w-4 h-4 text-primary" />
                  <span>بيانات الهوية والمركبة</span>
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                    <div className="text-[10px] font-semibold text-slate-400 mb-1">نوع مستند الهوية</div>
                    <div className="font-bold text-slate-900">
                      {selectedApplicant.id_document_type_display || 'بطاقة الرقم القومي'}
                    </div>
                  </div>

                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                    <div className="text-[10px] font-semibold text-slate-400 mb-1">الرقم القومي / رقم المستند</div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-slate-900">
                        {selectedApplicant.national_id || 'غير مرفق'}
                      </span>
                      {selectedApplicant.national_id && (
                        <button
                          type="button"
                          onClick={() => handleCopy(selectedApplicant.national_id || '')}
                          className="text-slate-400 hover:text-primary p-1 rounded-lg hover:bg-white transition"
                          title="نسخ الرقم"
                        >
                          {copiedText === selectedApplicant.national_id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                    <div className="text-[10px] font-semibold text-slate-400 mb-1">نوع المركبة</div>
                    <div className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                      {selectedApplicant.vehicle_type === 'CAR' ? (
                        <Car className="w-3.5 h-3.5 text-slate-500" />
                      ) : (
                        <Bike className="w-3.5 h-3.5 text-slate-500" />
                      )}
                      <span>
                        {formatVehicleType(
                          selectedApplicant.vehicle_type,
                          selectedApplicant.vehicle_type_display
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                    <div className="text-[10px] font-semibold text-slate-400 mb-1">رقم اللوحة المرورية</div>
                    <div className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                      <Hash className="w-3.5 h-3.5 text-slate-500" />
                      <span>
                        {selectedApplicant.license_plate ||
                          (selectedApplicant.vehicle_type === 'BICYCLE'
                            ? 'دراجة هوائية بدون لوحة'
                            : '—')}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Section 3: KYC Documents & Photos Gallery */}
              <section className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                <h4 className="text-xs font-extrabold text-slate-900 flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <span className="inline-flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-primary" />
                    <span>المستندات والصور المرفقة</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold">
                    {selectedPhotos.length} مرفقات
                  </span>
                </h4>

                {selectedPhotos.length === 0 ? (
                  <div className="text-xs text-slate-400 bg-slate-50 rounded-xl p-6 border border-dashed border-slate-200 text-center">
                    لا توجد صور أو مستندات مرفقة لهذا الطلب
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {selectedPhotos.map((photo, idx) => (
                      <div
                        key={photo.key}
                        className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50 flex flex-col hover:border-primary transition"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxState({
                              photos: selectedPhotos,
                              index: idx,
                              driverName: selectedApplicant.name,
                            })
                          }
                          className="relative aspect-[4/3] bg-slate-100 group overflow-hidden"
                        >
                          <img
                            src={photo.thumb}
                            alt={photo.label}
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 transition flex items-center justify-center">
                            <span className="px-3 py-1.5 rounded-lg bg-slate-900/75 text-white text-[11px] font-bold opacity-0 group-hover:opacity-100 transition inline-flex items-center gap-1">
                              <ZoomIn className="w-3.5 h-3.5" />
                              <span>تكبير الصورة</span>
                            </span>
                          </div>
                        </button>
                        <div className="px-3 py-2 text-xs font-bold text-slate-800 bg-white border-t border-slate-100">
                          {photo.label}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Sticky Footer Actions */}
            <div className="shrink-0 p-3.5 sm:p-4 border-t border-slate-200 bg-white flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-2.5">
              <button
                type="button"
                onClick={() => handleApprove(selectedApplicant)}
                disabled={loadingDriverId === selectedApplicant.id}
                className="flex-1 py-2.5 px-5 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
              >
                <CheckCircle className="w-4 h-4" />
                <span>
                  {loadingDriverId === selectedApplicant.id
                    ? 'جاري الاعتماد...'
                    : 'قبول وتفعيل فوري'}
                </span>
              </button>

              {selectedApplicant.approval_status !== 'REJECTED' && (
                <button
                  type="button"
                  onClick={() => {
                    setRejectReason('');
                    setConfirmRejectDriver(selectedApplicant);
                  }}
                  disabled={loadingDriverId === selectedApplicant.id}
                  className="py-2.5 px-4 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 transition disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <XCircle className="w-4 h-4" />
                  <span>رفض الطلب</span>
                </button>
              )}
            </div>
          </aside>
        </>
      )}

      {/* Enhanced Fullscreen Lightbox with Prev/Next Navigation */}
      {lightboxState && activeLightboxPhoto && (
        <div
          className="fixed inset-0 z-[80] bg-slate-950/92 backdrop-blur-sm flex flex-col items-center justify-center p-4"
          dir="rtl"
          onClick={() => setLightboxState(null)}
        >
          <div
            className="w-full max-w-5xl flex items-center justify-between text-white mb-3 gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">
                {activeLightboxPhoto.label} — {lightboxState.driverName}
              </div>
              {lightboxState.photos.length > 1 && (
                <div className="text-[11px] text-slate-300 mt-0.5">
                  صورة {lightboxState.index + 1} من {lightboxState.photos.length}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setLightboxState(null)}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition shrink-0"
              aria-label="إغلاق المعاينة"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div
            className="relative w-full max-w-5xl flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            {lightboxState.photos.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setLightboxState((prev) =>
                    prev
                      ? { ...prev, index: (prev.index - 1 + prev.photos.length) % prev.photos.length }
                      : null
                  )
                }
                className="absolute right-2 z-10 p-2.5 sm:p-3 rounded-full bg-white/15 hover:bg-white/25 text-white transition shrink-0"
                title="الصورة السابقة"
                aria-label="الصورة السابقة"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}

            <img
              src={activeLightboxPhoto.full}
              alt={activeLightboxPhoto.label}
              className="max-w-full max-h-[78dvh] rounded-2xl object-contain shadow-2xl border border-white/10"
            />

            {lightboxState.photos.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setLightboxState((prev) =>
                    prev ? { ...prev, index: (prev.index + 1) % prev.photos.length } : null
                  )
                }
                className="absolute left-2 z-10 p-2.5 sm:p-3 rounded-full bg-white/15 hover:bg-white/25 text-white transition shrink-0"
                title="الصورة التالية"
                aria-label="الصورة التالية"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Reject Confirm Modal */}
      <ConfirmDialog
        isOpen={confirmRejectDriver !== null}
        title="رفض طلب التحاق الكابتن"
        description={`هل تريد رفض طلب انضمام الكابتن (${confirmRejectDriver?.name || ''})؟ سيصله إشعار فوري بالرفض مع السبب داخل تطبيق الكابتن.`}
        confirmLabel="تأكيد الرفض"
        variant="danger"
        inputLabel="سبب الرفض (اختياري — سيظهر للكابتن)"
        inputPlaceholder="مثال: صورة البطاقة غير واضحة أو رقم اللوحة غير مطابق"
        inputValue={rejectReason}
        onInputChange={setRejectReason}
        isLoading={Boolean(confirmRejectDriver && loadingDriverId === confirmRejectDriver.id)}
        onConfirm={handleConfirmReject}
        onCancel={() => {
          setConfirmRejectDriver(null);
          setRejectReason('');
        }}
      />
    </div>
  );
};

export default DriverApplications;
