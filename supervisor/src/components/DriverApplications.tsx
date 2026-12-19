import React, { useEffect, useState } from 'react';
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

export const DriverApplications: React.FC<DriverApplicationsProps> = ({ stats, onDriverAction }) => {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<'pending' | 'rejected'>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loadingDriverId, setLoadingDriverId] = useState<string | null>(null);
  const [selectedApplicant, setSelectedApplicant] = useState<DriverRosterItem | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ label: string; url: string } | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [confirmRejectDriver, setConfirmRejectDriver] = useState<DriverRosterItem | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 280);
    return () => clearTimeout(t);
  }, [searchQuery]);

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
                مراجعة بيانات الهوية والوثائق وصور المركبة واللوحة قبل اعتماد الحساب وتفعيله
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter('pending')}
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
              onClick={() => setStatusFilter('rejected')}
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

      {/* Cards Grid */}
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
            أي كابتن جديد يسجل عبر التطبيق سيظهر هنا فوراً بكامل مستنداته وصوره
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {applicants.map((driver) => {
            const photos = buildPhotoSlots(driver);
            const isRowLoading = loadingDriverId === driver.id;
            const personalThumb = normalizeMediaUrl(driver.personal_photo_url || driver.personal_photo_full_url);
            const waNumber = driver.whatsapp_number || driver.phone_number;

            return (
              <div
                key={driver.id}
                className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm hover:shadow-md transition flex flex-col justify-between gap-4"
              >
                <div className="space-y-4">
                  {/* Top Row: Photo + Name + Status */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          personalThumb &&
                          setLightboxImage({
                            label: `الصورة الشخصية — ${driver.name}`,
                            url: normalizeMediaUrl(driver.personal_photo_full_url || personalThumb),
                          })
                        }
                        className="w-14 h-14 rounded-2xl overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 relative group"
                      >
                        {personalThumb ? (
                          <img src={personalThumb} alt={driver.name} className="w-full h-full object-cover" />
                        ) : driver.vehicle_type === 'CAR' ? (
                          <Car className="w-6 h-6 text-slate-400" />
                        ) : (
                          <Bike className="w-6 h-6 text-slate-400" />
                        )}
                      </button>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-extrabold text-sm text-slate-900 truncate">{driver.name}</h3>
                          <span className="text-[11px] font-mono text-slate-400">@{driver.username}</span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-1 flex-wrap">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-slate-400" />
                            {driver.created_at_full || driver.created_at}
                          </span>
                          <span>•</span>
                          <span className="font-semibold text-slate-700">
                            {formatVehicleType(driver.vehicle_type, driver.vehicle_type_display)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {statusFilter === 'pending' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold shrink-0">
                        <Clock className="w-3 h-3" />
                        <span>بانتظار المراجعة</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold shrink-0">
                        <XCircle className="w-3 h-3" />
                        <span>مرفوض</span>
                      </span>
                    )}
                  </div>

                  {/* Metadata Grid: Phone, WhatsApp, National ID, Plate */}
                  <div className="grid grid-cols-2 gap-2.5 bg-slate-50 rounded-2xl p-3 border border-slate-100 text-xs">
                    <div>
                      <div className="text-[10px] font-semibold text-slate-400 mb-0.5">رقم الموبايل</div>
                      <a
                        href={`tel:${driver.phone_number}`}
                        className="font-bold text-slate-800 hover:text-primary inline-flex items-center gap-1 dir-ltr"
                      >
                        <Phone className="w-3 h-3 text-sky-600" />
                        <span>{driver.phone_number || '—'}</span>
                      </a>
                    </div>

                    <div>
                      <div className="text-[10px] font-semibold text-slate-400 mb-0.5">رقم الواتساب</div>
                      <a
                        href={formatWaHref(waNumber)}
                        target="_blank"
                        rel="noreferrer"
                        className="font-bold text-emerald-700 hover:underline inline-flex items-center gap-1 dir-ltr"
                      >
                        <MessageCircle className="w-3 h-3 text-emerald-600" />
                        <span>{waNumber || '—'}</span>
                      </a>
                    </div>

                    <div>
                      <div className="text-[10px] font-semibold text-slate-400 mb-0.5">
                        {driver.id_document_type_display || 'الرقم القومي'}
                      </div>
                      <div className="flex items-center gap-1">
                        <CreditCard className="w-3 h-3 text-primary shrink-0" />
                        <span className="font-mono font-bold text-slate-900 text-[11px]">
                          {driver.national_id || 'غير مرفق'}
                        </span>
                        {driver.national_id && (
                          <button
                            type="button"
                            onClick={() => handleCopy(driver.national_id || '')}
                            className="text-slate-400 hover:text-primary p-0.5"
                            title="نسخ الرقم"
                          >
                            {copiedText === driver.national_id ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] font-semibold text-slate-400 mb-0.5">رقم اللوحة</div>
                      <div className="flex items-center gap-1 font-bold text-slate-800">
                        <Hash className="w-3 h-3 text-slate-500 shrink-0" />
                        <span>{driver.license_plate || (driver.vehicle_type === 'BICYCLE' ? 'دراجة هوائية' : '—')}</span>
                      </div>
                    </div>
                  </div>

                  {/* Rejection reason if rejected */}
                  {statusFilter === 'rejected' && driver.rejection_reason && (
                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <span>سبب الرفض: {driver.rejection_reason}</span>
                    </div>
                  )}

                  {/* KYC Photos Thumbnail Strip */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
                        <ImageIcon className="w-3.5 h-3.5 text-primary" />
                        <span>الوثائق وصور المركبة ({photos.length})</span>
                      </span>
                      {photos.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedApplicant(driver)}
                          className="text-[11px] font-bold text-primary hover:underline"
                        >
                          مراجعة شاملة مكبرة
                        </button>
                      )}
                    </div>

                    {photos.length === 0 ? (
                      <div className="text-xs text-slate-400 bg-slate-50 rounded-xl p-3 border border-dashed border-slate-200 text-center">
                        لا توجد صور مرفقة لهذا الطلب
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                        {photos.map((photo) => (
                          <button
                            key={photo.key}
                            type="button"
                            onClick={() => setLightboxImage({ label: `${photo.label} — ${driver.name}`, url: photo.full })}
                            className="group relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-100 hover:border-primary transition"
                            title={photo.label}
                          >
                            <img src={photo.thumb} alt={photo.label} className="w-full h-full object-cover" />
                            <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 transition flex items-center justify-center">
                              <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition" />
                            </div>
                            <span className="absolute bottom-0 inset-x-0 bg-slate-900/65 text-white text-[9px] font-bold px-1 py-0.5 truncate">
                              {photo.label}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => handleApprove(driver)}
                    disabled={isRowLoading}
                    className="flex-1 py-2.5 px-4 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition disabled:opacity-50 flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle className="w-4 h-4" />
                    <span>{isRowLoading ? 'جاري التنفيذ...' : 'قبول وتفعيل فوري'}</span>
                  </button>

                  {statusFilter === 'pending' && (
                    <button
                      type="button"
                      onClick={() => {
                        setRejectReason('');
                        setConfirmRejectDriver(driver);
                      }}
                      disabled={isRowLoading}
                      className="py-2.5 px-4 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 transition disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>رفض الطلب</span>
                    </button>
                  )}

                  {photos.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedApplicant(driver)}
                      className="py-2.5 px-3 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition inline-flex items-center gap-1"
                    >
                      <ZoomIn className="w-4 h-4" />
                      <span>التفاصيل</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full KYC Application Review Modal */}
      {selectedApplicant && (
        <div
          className="fixed inset-0 z-[65] bg-slate-900/55 backdrop-blur-sm flex items-center justify-center p-4"
          dir="rtl"
          onClick={() => setSelectedApplicant(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-3xl w-full max-w-4xl max-h-[90vh] overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-5 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  مراجعة مستندات الكابتن: {selectedApplicant.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  @{selectedApplicant.username} • {selectedApplicant.id_document_type_display || 'بطاقة قومية'}:{' '}
                  <span className="font-mono font-bold text-slate-800">{selectedApplicant.national_id || '—'}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedApplicant(null)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {/* Key Info Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-100 text-xs">
                <div>
                  <span className="text-[10px] text-slate-400 block">رقم الموبايل</span>
                  <span className="font-bold text-slate-900">{selectedApplicant.phone_number}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">رقم الواتساب</span>
                  <a
                    href={formatWaHref(selectedApplicant.whatsapp_number || selectedApplicant.phone_number)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-bold text-emerald-700 hover:underline inline-flex items-center gap-1"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{selectedApplicant.whatsapp_number || selectedApplicant.phone_number}</span>
                  </a>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">المركبة واللوحة</span>
                  <span className="font-bold text-slate-900">
                    {formatVehicleType(selectedApplicant.vehicle_type, selectedApplicant.vehicle_type_display)}{' '}
                    {selectedApplicant.license_plate ? `(${selectedApplicant.license_plate})` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">الرقم القومي / المستند</span>
                  <span className="font-mono font-bold text-slate-900">{selectedApplicant.national_id || '—'}</span>
                </div>
              </div>

              {/* High-res Photo Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                {buildPhotoSlots(selectedApplicant).map((photo) => (
                  <div
                    key={photo.key}
                    className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50 flex flex-col"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxImage({
                          label: `${photo.label} — ${selectedApplicant.name}`,
                          url: photo.full,
                        })
                      }
                      className="relative aspect-[4/3] bg-slate-100 group overflow-hidden"
                    >
                      <img src={photo.thumb} alt={photo.label} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 transition flex items-center justify-center">
                        <span className="px-2.5 py-1 rounded-lg bg-slate-900/75 text-white text-[11px] font-bold opacity-0 group-hover:opacity-100 transition inline-flex items-center gap-1">
                          <ZoomIn className="w-3.5 h-3.5" /> تكبير الصورة
                        </span>
                      </div>
                    </button>
                    <div className="px-3 py-2 text-xs font-bold text-slate-800 bg-white border-t border-slate-100">
                      {photo.label}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 p-4 border-t border-slate-100 bg-slate-50">
              {selectedApplicant.approval_status !== 'REJECTED' && (
                <button
                  type="button"
                  onClick={() => {
                    setRejectReason('');
                    setConfirmRejectDriver(selectedApplicant);
                  }}
                  disabled={loadingDriverId === selectedApplicant.id}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 transition disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <XCircle className="w-4 h-4" />
                  <span>رفض الطلب</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleApprove(selectedApplicant)}
                disabled={loadingDriverId === selectedApplicant.id}
                className="px-5 py-2.5 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <CheckCircle className="w-4 h-4" />
                <span>
                  {loadingDriverId === selectedApplicant.id ? 'جاري الاعتماد...' : 'اعتماد وتفعيل الكابتن'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[80] bg-slate-950/90 backdrop-blur-sm flex flex-col items-center justify-center p-4"
          dir="rtl"
          onClick={() => setLightboxImage(null)}
        >
          <div className="w-full max-w-4xl flex items-center justify-between text-white mb-3">
            <span className="text-sm font-bold">{lightboxImage.label}</span>
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <img
            src={lightboxImage.url}
            alt={lightboxImage.label}
            className="max-w-full max-h-[82vh] rounded-2xl object-contain shadow-2xl border border-white/10"
            onClick={(e) => e.stopPropagation()}
          />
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
