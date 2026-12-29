import React, { useCallback, useEffect, useState } from 'react';
import { ProgressiveImage } from './ProgressiveImage';
import {
  ArrowRight,
  Award,
  Bike,
  Camera,
  Car,
  CheckCircle2,
  Clock,
  DollarSign,
  FileText,
  Headphones,
  Loader2,
  MapPin,
  Navigation,
  Package,
  Phone,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  TrendingUp,
  Users,
  Wallet,
  X,
  AlertTriangle,
  Trash2,
  Lock,
  Unlock,
} from 'lucide-react';
import { api, normalizeMediaUrl } from '../api/client';
import type { SupervisorDriverDetailResponse } from '../types';
import { formatDateEG, formatEGP, formatPaymentMethodAr, formatVehicleType } from '../utils/format';
import { SuspendDriverModal } from './SuspendDriverModal';

interface DriverProfilePageProps {
  driverId: string;
  backLabel?: string;
  isOpsManager: boolean;
  onBack: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onDriverAction: (
    driver_id: string,
    action: 'approve' | 'deactivate' | 'suspend' | 'unsuspend' | 'toggle_approve' | 'toggle_online' | 'toggle_busy' | 'lock_shift_today' | 'unlock_shift' | 'delete_account' | 'cancel_delete',
    reason?: string
  ) => Promise<{ success: boolean; message: string }>;
  onSettleCash: (
    driver_id: string,
    amount?: number | string,
    notes?: string
  ) => Promise<{ success: boolean; message: string }>;
  onTrackOnRadar: (driverId: string) => void;
  onOpenDriverSupport: (driverQuery: string) => void;
}

type DriverSubTab = 'overview' | 'trips' | 'finance' | 'operations';

const PERIOD_OPTIONS = [
  { id: '1', label: 'اليوم' },
  { id: '7', label: 'آخر 7 أيام' },
  { id: '30', label: 'آخر 30 يوم' },
  { id: 'all', label: 'الكل' },
];

const TRIP_STATUS_FILTERS = [
  { id: 'ALL', label: 'كل الرحلات' },
  { id: 'COMPLETED', label: 'مكتملة' },
  { id: 'ACTIVE', label: 'جارية الآن' },
  { id: 'CANCELLED', label: 'ملغاة' },
];

export const DriverProfilePage: React.FC<DriverProfilePageProps> = ({
  driverId,
  backLabel = 'العودة لسجل الكباتن',
  isOpsManager,
  onBack,
  onNotify,
  onDriverAction,
  onSettleCash,
  onTrackOnRadar,
  onOpenDriverSupport,
}) => {
  const [data, setData] = useState<SupervisorDriverDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState('30');
  const [tripStatusFilter, setTripStatusFilter] = useState('ALL');
  const [subTab, setSubTab] = useState<DriverSubTab>('overview');
  const [actionBusy, setActionBusy] = useState(false);

  // Ops Manager Edit Form
  const [zoneId, setZoneId] = useState('');
  const [vehicleType, setVehicleType] = useState('MOTORCYCLE');
  const [licensePlate, setLicensePlate] = useState('');
  const [editReason, setEditReason] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Settle Cash Modal
  const [showSettleModal, setShowSettleModal] = useState(false);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleNotes, setSettleNotes] = useState('');
  const [submittingSettle, setSubmittingSettle] = useState(false);

  // Image Lightbox (POD / Pickup / Settlement Receipts)
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [showLockShiftModal, setShowLockShiftModal] = useState(false);
  const [lockShiftReason, setLockShiftReason] = useState('');
  const [showSuspendModal, setShowSuspendModal] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await api.getDriverDetail(driverId, days, tripStatusFilter);
    if (res.data) {
      setData(res.data);
      setZoneId(res.data.driver.zone_id || '');
      setVehicleType(res.data.driver.vehicle_type || 'MOTORCYCLE');
      setLicensePlate(res.data.driver.license_plate || '');
    } else {
      const msg = res.error || 'تعذر تحميل ملف الكابتن';
      setError(msg);
      onNotify(msg, 'error');
    }
    setLoading(false);
  }, [driverId, days, tripStatusFilter, onNotify]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleAction = async (
    action: 'approve' | 'suspend' | 'unsuspend' | 'toggle_approve' | 'toggle_online' | 'lock_shift_today' | 'unlock_shift' | 'delete_account' | 'cancel_delete',
    reason?: string
  ) => {
    if (!data) return;
    setActionBusy(true);
    const res = await onDriverAction(data.driver.id, action, reason);
    setActionBusy(false);
    if (res.success) {
      onNotify(res.message || 'تم تحديث حالة الكابتن بنجاح', 'success');
      if (action === 'delete_account') {
        setShowDeleteModal(false);
      }
      if (action === 'lock_shift_today') {
        setShowLockShiftModal(false);
        setLockShiftReason('');
      }
      await loadDetail();
    } else {
      onNotify(res.message || 'تعذر تنفيذ الإجراء', 'error');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSavingProfile(true);
    const res = await api.updateDriverProfile(data.driver.id, {
      zone_id: zoneId || null,
      vehicle_type: vehicleType,
      license_plate: licensePlate,
      reason: editReason.trim(),
    });
    setSavingProfile(false);
    if (res.data) {
      onNotify(res.data.message || 'تم تحديث بيانات الكابتن', 'success');
      setEditReason('');
      await loadDetail();
    } else {
      onNotify(res.error || 'تعذر تحديث البيانات', 'error');
    }
  };

  const handleSettleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSubmittingSettle(true);
    const res = await onSettleCash(data.driver.id, settleAmount || data.driver.cash_in_hand, settleNotes);
    setSubmittingSettle(false);
    if (res.success) {
      onNotify(res.message || 'تم تسجيل التوريد بنجاح', 'success');
      setShowSettleModal(false);
      setSettleAmount('');
      setSettleNotes('');
      await loadDetail();
    } else {
      onNotify(res.message || 'تعذر تسجيل التوريد', 'error');
    }
  };

  if (loading && !data) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-20 text-center" dir="rtl">
        <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto mb-3" />
        <p className="text-xs font-bold text-slate-500">جاري تحميل ملف الكابتن الكامل وإحصائياته...</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-12 text-center space-y-3" dir="rtl">
        <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
        <p className="text-sm font-bold text-rose-700">{error}</p>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
        >
          <ArrowRight className="w-4 h-4" />
          <span>{backLabel}</span>
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { driver, performance } = data;
  const avatar = normalizeMediaUrl(driver.avatar_url);
  const cashPct = driver.cod_max_ceiling > 0 ? Math.min(100, (driver.cash_in_hand / driver.cod_max_ceiling) * 100) : 0;

  return (
    <div className="space-y-6" dir="rtl">
      {/* Top Navigation & Period Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-extrabold text-slate-800 shadow-sm transition"
        >
          <ArrowRight className="w-4 h-4 text-primary" />
          <span>{backLabel}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2 max-w-full">
          <div className="inline-flex max-w-full overflow-x-auto bg-white p-1 rounded-xl border border-slate-200 shadow-sm [&_button]:whitespace-nowrap [&_button]:shrink-0">
            {PERIOD_OPTIONS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setDays(p.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  days === p.id ? 'bg-primary text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={loadDetail}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 shadow-sm"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {/* Hero Profile Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-5">
          <div className="flex items-start gap-3 sm:gap-4 min-w-0">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-primary-50 border border-primary-200 overflow-hidden flex items-center justify-center shrink-0">
              {avatar ? (
                <ProgressiveImage src={avatar} alt={driver.name} priority className="w-full h-full object-cover" />
              ) : driver.vehicle_type === 'CAR' ? (
                <Car className="w-8 h-8 text-primary" />
              ) : (
                <Bike className="w-8 h-8 text-primary" />
              )}
            </div>
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-black text-slate-900">{driver.name}</h1>
                <span className="text-xs font-mono text-slate-400">@{driver.username}</span>
                {driver.is_active ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                    <ShieldCheck className="w-3.5 h-3.5" /> معتمد ومفعل
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
                    <ShieldAlert className="w-3.5 h-3.5" /> بانتظار الاعتماد / معطل
                  </span>
                )}
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    driver.work_mode === 'AVAILABLE'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : driver.work_mode === 'DELIVERING_ORDER'
                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                      : driver.work_mode === 'RETURNING_ORDER'
                      ? 'bg-purple-50 text-purple-700 border-purple-200'
                      : driver.work_mode === 'SETTLING_CUSTODY'
                      ? 'bg-orange-50 text-orange-700 border-orange-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {driver.work_mode === 'AVAILABLE'
                    ? 'متصل ومستعد'
                    : driver.work_mode === 'DELIVERING_ORDER'
                    ? 'في مهمة توصيل'
                    : driver.work_mode === 'RETURNING_ORDER'
                    ? `إرجاع مرتجع ${driver.active_return_order_number ? `#${driver.active_return_order_number}` : ''}`
                    : driver.work_mode === 'SETTLING_CUSTODY'
                    ? 'في رحلة تصفية عهد'
                    : 'غير متصل'}
                </span>
                {driver.is_suspended && (
                  <span
                    title={driver.suspension_reason || ''}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold ${
                      driver.suspension_type === 'TEMPORARY'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : driver.suspension_type === 'PERMANENT'
                          ? 'bg-red-600 text-white border-red-600'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    {driver.suspension_type === 'PERMANENT'
                      ? 'معطّل نهائياً'
                      : driver.suspension_type === 'TEMPORARY'
                        ? `موقوف مؤقتاً${driver.suspended_until ? ` حتى ${formatDateEG(driver.suspended_until)}` : ''}`
                        : 'موقوف عن العمل'}
                    {driver.suspension_reason ? `: ${driver.suspension_reason}` : ''}
                  </span>
                )}
                {!driver.is_suspended && driver.pending_suspension && (
                  <span
                    title={driver.pending_suspension_reason || ''}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-extrabold"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    إيقاف مجدول فور انتهاء الرحلة الحالية
                  </span>
                )}
                {driver.is_shift_locked && !driver.is_suspended && (
                  <span
                    title={driver.shift_lock_reason || ''}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-extrabold"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    شفت مقفول اليوم{driver.shift_lock_reason ? `: ${driver.shift_lock_reason}` : ''}
                  </span>
                )}
                {driver.is_over_limit && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-extrabold">
                    <AlertTriangle className="w-3.5 h-3.5" /> تجاوز سقف الكاش ({formatEGP(driver.cod_max_ceiling)})
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 font-semibold">
                {driver.phone_number && (
                  <a href={`tel:${driver.phone_number}`} className="inline-flex items-center gap-1 text-primary hover:underline" dir="ltr">
                    <Phone className="w-3.5 h-3.5" />
                    {driver.phone_number}
                  </a>
                )}
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  المنطقة: <strong className="text-slate-900">{driver.zone_name}</strong>
                </span>
                <span>
                  {formatVehicleType(driver.vehicle_type, driver.vehicle_type_display)}
                  {driver.license_plate ? ` • لوحة ${driver.license_plate}` : ''}
                </span>
                <span className="inline-flex items-center gap-1 text-amber-600 font-bold">
                  <Star className="w-3.5 h-3.5 fill-amber-400" />
                  {driver.rating.toFixed(1)} • {driver.total_delivered_orders_lifetime} طلب إجمالي
                </span>
                <span className="text-slate-400">
                  انضم في {driver.joined_at ? formatDateEG(driver.joined_at) : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Quick Operational Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {driver.is_suspended || driver.pending_suspension ? (
              (driver.suspension_type !== 'PERMANENT' || isOpsManager) ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleAction('unsuspend')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700 text-xs font-extrabold transition"
                >
                  <Unlock className="w-4 h-4" />
                  <span>{driver.pending_suspension ? 'إلغاء الإيقاف المجدول' : 'رفع الإيقاف وتفعيل الحساب'}</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border bg-red-50 border-red-200 text-red-700 text-xs font-extrabold">
                  <Lock className="w-4 h-4" />
                  <span>حظر نهائي (يُرفع من الأدمن فقط)</span>
                </span>
              )
            ) : (
              <>
                {driver.is_shift_locked ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleAction('unlock_shift')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700 text-xs font-extrabold transition"
                  >
                    <Unlock className="w-4 h-4" />
                    <span>فك قفل الشفت</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleAction('toggle_online')}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition ${
                      driver.is_online
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                        : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <Power className="w-4 h-4" />
                    <span>{driver.is_online ? 'إيقاف الوردية' : 'تفعيل أونلاين'}</span>
                  </button>
                )}

                {driver.is_active ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => setShowSuspendModal(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-600 hover:text-white text-xs font-extrabold transition"
                  >
                    <ShieldAlert className="w-4 h-4" />
                    <span>إيقاف / تعطيل الحساب</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleAction('approve')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700 text-xs font-bold transition"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>اعتماد وتفعيل</span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setSettleAmount(driver.cash_in_hand > 0 ? String(driver.cash_in_hand) : '');
                setShowSettleModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition"
            >
              <DollarSign className="w-4 h-4" />
              <span>توريد كاش</span>
            </button>

            <button
              type="button"
              onClick={() => onTrackOnRadar(driver.id)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold transition"
            >
              <Navigation className="w-4 h-4" />
              <span>تتبع على الرادار</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenDriverSupport(driver.name || driver.username)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition"
            >
              <Headphones className="w-4 h-4" />
              <span>تذاكر الدعم</span>
            </button>

            {driver.scheduled_deletion ? (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleAction('cancel_delete')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition"
              >
                <RotateCcw className="w-4 h-4" />
                <span>إلغاء جدولة الحذف وإعادة التفعيل</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => {
                  setDeleteReason(driver.deletion_reason || '');
                  setShowDeleteModal(true);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition ${
                  driver.deletion_requested
                    ? 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700 shadow-sm'
                    : 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                }`}
              >
                <Trash2 className="w-4 h-4" />
                <span>{driver.deletion_requested ? 'اعتماد الحذف (بعد 30 يوم)' : 'تعطيل وجدولة الحذف (30 يوم)'}</span>
              </button>
            )}
          </div>
        </div>

        {driver.scheduled_deletion && (
          <div className="bg-slate-900 text-white rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-bold">
              <Clock className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                الحساب معطّل ومجدول للحذف النهائي خلال {driver.days_until_deletion ?? 30} يوم
                {driver.deletion_reason ? ` — السبب: ${driver.deletion_reason}` : ''}
              </span>
            </div>
            {driver.scheduled_deletion_at && (
              <span className="text-[11px] text-slate-300 font-semibold">
                موعد التنفيذ: {formatDateEG(driver.scheduled_deletion_at)}
              </span>
            )}
          </div>
        )}

        {!driver.scheduled_deletion && driver.deletion_requested && (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900">
            <div className="flex items-center gap-2 font-bold">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                الكابتن تقدم بطلب حذف حسابه نهائياً
                {driver.deletion_reason ? ` — السبب: ${driver.deletion_reason}` : ''}
              </span>
            </div>
            {driver.deletion_requested_at && (
              <span className="text-[11px] text-rose-700 font-semibold">
                بتاريخ {formatDateEG(driver.deletion_requested_at)}
              </span>
            )}
          </div>
        )}

        {/* Sub-Tabs */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
          {[
            { id: 'overview' as DriverSubTab, label: 'نظرة عامة والأداء', icon: TrendingUp },
            { id: 'trips' as DriverSubTab, label: `الأوردرات والرحلات (${data.trips.length})`, icon: Package },
            { id: 'finance' as DriverSubTab, label: 'المالية والكاش والمحفظة', icon: Wallet },
            {
              id: 'operations' as DriverSubTab,
              label: `المرتجعات والدعم والرقابة (${data.returns.length + data.support_tickets.length})`,
              icon: FileText,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold transition ${
                  active ? 'bg-primary text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SUB-TAB 1: OVERVIEW & PERFORMANCE */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          {/* Row 1: Key KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-500">الكاش بيده الآن</span>
                <DollarSign className={`w-4 h-4 ${driver.is_over_limit ? 'text-rose-500' : 'text-amber-500'}`} />
              </div>
              <div className={`text-2xl font-black ${driver.is_over_limit ? 'text-rose-600' : 'text-slate-900'}`}>
                {formatEGP(driver.cash_in_hand, { decimals: 2 })}
              </div>
              <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden mt-2.5">
                <div
                  className={`h-full rounded-full ${driver.is_over_limit ? 'bg-rose-500' : 'bg-amber-500'}`}
                  style={{ width: `${cashPct}%` }}
                />
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                السقف المسموح: {formatEGP(driver.cod_max_ceiling)}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-500">رصيد المحفظة والأرباح</span>
                <Wallet className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-black text-emerald-700">
                {formatEGP(driver.wallet_balance, { decimals: 2 })}
              </div>
              <div className="text-[11px] text-slate-500 mt-2">
                أرباح التوصيل في الفترة: <strong className="text-slate-900">{formatEGP(performance.total_earnings)}</strong>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                إجمالي المسافة: {performance.total_distance_km} كم
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-500">إنجاز الرحلات في الفترة</span>
                <Package className="w-4 h-4 text-blue-600" />
              </div>
              <div className="text-2xl font-black text-slate-900">
                {performance.completed_trips}{' '}
                <span className="text-xs font-semibold text-slate-400">مكتملة / {performance.total_trips}</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-2 flex items-center gap-3">
                <span>جارية: <strong>{performance.active_trips}</strong></span>
                <span className={performance.cancelled_trips > 0 ? 'text-rose-600 font-bold' : ''}>
                  ملغاة: {performance.cancelled_trips}
                </span>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-500">انضباط وقبول العروض</span>
                <Award className="w-4 h-4 text-primary" />
              </div>
              <div className="text-2xl font-black text-primary">{performance.acceptance_rate}%</div>
              <div className="text-[11px] text-slate-500 mt-2">
                قُبل: <strong>{performance.offers_accepted}</strong> • رُفض: <strong className="text-rose-600">{performance.offers_rejected}</strong> • انتهت: {performance.offers_timed_out}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                متوسط الاستجابة: {performance.avg_offer_response_sec !== null && performance.avg_offer_response_sec !== undefined ? `${performance.avg_offer_response_sec} ث` : '—'}
              </div>
            </div>
          </div>

          {/* Row 2: Operational Timing & Assistant Stats */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-slate-500">متوسط زمن الاستلام من المتجر</div>
                <div className="text-xl font-black text-slate-900 mt-1">
                  {performance.avg_pickup_minutes !== null && performance.avg_pickup_minutes !== undefined
                    ? `${performance.avg_pickup_minutes} دقيقة`
                    : '—'}
                </div>
              </div>
              <Clock className="w-6 h-6 text-slate-300" />
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-slate-500">متوسط زمن التوصيل الكلي</div>
                <div className="text-xl font-black text-slate-900 mt-1">
                  {performance.avg_delivery_minutes !== null && performance.avg_delivery_minutes !== undefined
                    ? `${performance.avg_delivery_minutes} دقيقة`
                    : '—'}
                </div>
              </div>
              <TrendingUp className="w-6 h-6 text-slate-300" />
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-slate-500">مهام المساعدة للطلبات الكبيرة</div>
                <div className="text-xl font-black text-slate-900 mt-1">
                  {performance.assistant_completed_count} / {performance.assistant_tasks_count} مهمة
                </div>
                <div className="text-[11px] text-emerald-700 font-bold">
                  أجر المساعدة: {formatEGP(performance.assistant_earnings)}
                </div>
              </div>
              <Users className="w-6 h-6 text-slate-300" />
            </div>
          </div>

          {/* Row 3: Zone & Vehicle Settings (OPS_MANAGER / ADMIN Only) */}
          {isOpsManager && (
            <form
              onSubmit={handleSaveProfile}
              className="bg-amber-50/50 border border-amber-200 rounded-2xl p-5 space-y-4"
            >
              <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900">
                <SlidersHorizontal className="w-4 h-4 text-amber-600" />
                <span>تعيين المنطقة التشغيلية وبيانات المركبة (صلاحية مدير العمليات / الأدمن)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">المنطقة التشغيلية (Zone)</label>
                  <select
                    value={zoneId}
                    onChange={(e) => setZoneId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                  >
                    <option value="">غير معين لمنطقة محددة</option>
                    {data.zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">نوع المركبة</label>
                  <select
                    value={vehicleType}
                    onChange={(e) => setVehicleType(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                  >
                    <option value="MOTORCYCLE">دراجة نارية / سكوتر</option>
                    <option value="CAR">سيارة</option>
                    <option value="BICYCLE">دراجة هوائية</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">رقم اللوحة</label>
                  <input
                    type="text"
                    value={licensePlate}
                    onChange={(e) => setLicensePlate(e.target.value)}
                    placeholder="مثال: س م ص 1234"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">سبب التعديل (لسجل الرقابة)</label>
                  <input
                    type="text"
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder="اختياري..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="w-full py-2 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold disabled:opacity-50"
                  >
                    {savingProfile ? 'جاري الحفظ...' : 'حفظ التغييرات'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* KYC Documents & Identity Summary */}
          {(driver.national_id ||
            driver.whatsapp_number ||
            driver.personal_photo_url ||
            driver.id_document_front_url ||
            driver.vehicle_photo_url) && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-slate-900">ملف الهوية والوثائق المرفقة</h3>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                  {driver.whatsapp_number && (
                    <span>
                      واتساب: <strong className="text-emerald-700 font-mono">{driver.whatsapp_number}</strong>
                    </span>
                  )}
                  {driver.national_id && (
                    <span>
                      {driver.id_document_type_display || 'الرقم القومي'}:{' '}
                      <strong className="text-slate-900 font-mono">{driver.national_id}</strong>
                    </span>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                {[
                  { label: 'الصورة الشخصية', thumb: driver.personal_photo_url, full: driver.personal_photo_full_url },
                  {
                    label:
                      driver.id_document_type === 'PASSPORT'
                        ? 'جواز السفر'
                        : driver.id_document_type === 'BIRTH_CERTIFICATE'
                        ? 'شهادة الميلاد'
                        : 'وجه البطاقة',
                    thumb: driver.id_document_front_url,
                    full: driver.id_document_front_full_url,
                  },
                  { label: 'ظهر البطاقة', thumb: driver.id_document_back_url, full: driver.id_document_back_full_url },
                  { label: 'صورة المركبة', thumb: driver.vehicle_photo_url, full: driver.vehicle_photo_full_url },
                  { label: 'صورة اللوحة', thumb: driver.plate_photo_url, full: driver.plate_photo_full_url },
                  {
                    label: 'الكابتن مع المركبة',
                    thumb: driver.selfie_with_vehicle_photo_url,
                    full: driver.selfie_with_vehicle_photo_full_url,
                  },
                ]
                  .filter((p) => Boolean(p.thumb || p.full))
                  .map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() =>
                        setLightboxImage({
                          url: normalizeMediaUrl(p.full || p.thumb),
                          title: `${p.label} — ${driver.name}`,
                        })
                      }
                      className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50 hover:border-primary transition text-right"
                    >
                      <img
                        src={normalizeMediaUrl(p.thumb || p.full)}
                        alt={p.label}
                        className="w-full h-24 object-cover"
                      />
                      <div className="px-2 py-1.5 text-[11px] font-bold text-slate-700 bg-white truncate">
                        {p.label}
                      </div>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: TRIPS & ORDERS */}
      {subTab === 'trips' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-extrabold text-slate-900">سجل أوردرات ورحلات الكابتن</h2>
            <div className="flex flex-wrap gap-1.5">
              {TRIP_STATUS_FILTERS.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTripStatusFilter(tf.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    tripStatusFilter === tf.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          </div>

          {data.trips.length === 0 ? (
            <div className="py-14 text-center text-xs text-slate-400">لا توجد رحلات مطابقة للفلتر في هذه الفترة</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold whitespace-nowrap">
                  <tr>
                    <th className="py-3 px-4">رقم الطلب والمتجر</th>
                    <th className="py-3 px-3">العميل</th>
                    <th className="py-3 px-3">المبلغ والدفع</th>
                    <th className="py-3 px-3">المسافة وأرباح الكابتن</th>
                    <th className="py-3 px-3">الحالة والتوقيت</th>
                    <th className="py-3 px-4">صور الإثبات (POD)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.trips.map((tr) => (
                    <tr key={tr.id} className="hover:bg-slate-50 transition">
                      <td className="py-3 px-4">
                        <div className="font-extrabold text-slate-900">#{tr.order_number}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{tr.restaurant_name}</div>
                      </td>
                      <td className="py-3 px-3 font-semibold text-slate-800">{tr.customer_name}</td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-900">{formatEGP(tr.order_total)}</div>
                        <div className="text-[10px] text-slate-500">{formatPaymentMethodAr(tr.payment_method)}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-extrabold text-emerald-700">+{formatEGP(tr.driver_earnings)}</div>
                        <div className="text-[10px] text-slate-400">{tr.distance_km} كم</div>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            tr.status === 'COMPLETED'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : tr.status === 'CANCELLED'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}
                        >
                          {tr.status_display}
                        </span>
                        <div className="text-[10px] text-slate-400 mt-1">
                          {tr.completed_at
                            ? formatDateEG(tr.completed_at)
                            : tr.offered_at
                            ? formatDateEG(tr.offered_at)
                            : '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1.5">
                          {tr.pickup_photo_url && (
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxImage({
                                  url: tr.pickup_photo_url!,
                                  title: `صورة الاستلام — طلب #${tr.order_number}`,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold"
                            >
                              <Camera className="w-3 h-3" />
                              الاستلام
                            </button>
                          )}
                          {tr.pod_photo_url && (
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxImage({
                                  url: tr.pod_photo_url!,
                                  title: `إثبات التسليم (POD) — طلب #${tr.order_number}`,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[10px] font-bold"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              التسليم POD
                            </button>
                          )}
                          {!tr.pickup_photo_url && !tr.pod_photo_url && (
                            <span className="text-[10px] text-slate-400">لا توجد صور</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: FINANCE, CASH & WALLET */}
      {subTab === 'finance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
              <div className="text-xs font-semibold text-slate-500">كاش محصّل في الفترة</div>
              <div className="text-xl font-black text-slate-900 mt-1">{formatEGP(performance.cod_collected_period)}</div>
            </div>
            <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-sm">
              <div className="text-xs font-semibold text-emerald-700">توريدات معتمدة في الفترة</div>
              <div className="text-xl font-black text-emerald-700 mt-1">
                {formatEGP(performance.approved_settlements_total)}
              </div>
              {performance.pending_settlements_count > 0 && (
                <div className="text-[11px] text-amber-600 font-bold mt-1">
                  معلق: {performance.pending_settlements_count} ({formatEGP(performance.pending_settlements_total)})
                </div>
              )}
            </div>
            <div className="bg-white rounded-2xl border border-blue-200 p-4 shadow-sm">
              <div className="text-xs font-semibold text-blue-700">إجمالي السحوبات المعتمدة</div>
              <div className="text-xl font-black text-blue-700 mt-1">{formatEGP(performance.approved_payouts_total)}</div>
              {performance.pending_payouts_count > 0 && (
                <div className="text-[11px] text-amber-600 font-bold mt-1">
                  معلق: {performance.pending_payouts_count} ({formatEGP(performance.pending_payouts_total)})
                </div>
              )}
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col justify-between">
              <div>
                <div className="text-xs font-semibold text-slate-500">تسوية سريعة للكابتن</div>
                <div className="text-sm font-black text-slate-900 mt-1">
                  بيده الآن: {formatEGP(driver.cash_in_hand)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSettleAmount(driver.cash_in_hand > 0 ? String(driver.cash_in_hand) : '');
                  setShowSettleModal(true);
                }}
                className="mt-2 py-1.5 px-3 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
              >
                تسجيل سند توريد كاش
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Settlements */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <h3 className="text-sm font-extrabold text-slate-900 mb-3">
                سجل توريدات الكاش ({data.settlements.length})
              </h3>
              {data.settlements.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">لا توجد توريدات مسجلة</p>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto text-xs">
                  {data.settlements.map((st) => (
                    <div key={st.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-extrabold text-slate-900">+{formatEGP(st.amount, { decimals: 2 })}</div>
                        <div className="text-[10px] text-slate-500">
                          {st.created_at ? formatDateEG(st.created_at) : '—'} • {st.status_display}
                        </div>
                        {(st.notes || st.reference_number) && (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {st.reference_number} {st.notes}
                          </div>
                        )}
                      </div>
                      {st.receipt_url && (
                        <button
                          type="button"
                          onClick={() => setLightboxImage({ url: st.receipt_url!, title: `إيصال توريد كاش` })}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-primary hover:bg-slate-100"
                        >
                          صورة الإيصال
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Payout Requests */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <h3 className="text-sm font-extrabold text-slate-900 mb-3">
                طلبات سحب الأرباح ({data.payout_requests.length})
              </h3>
              {data.payout_requests.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">لا توجد طلبات سحب</p>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto text-xs">
                  {data.payout_requests.map((pr) => (
                    <div key={pr.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-extrabold text-primary">-{formatEGP(pr.amount, { decimals: 2 })}</div>
                        <div className="text-[10px] text-slate-500">
                          {pr.created_at ? formatDateEG(pr.created_at) : '—'} • {pr.status_display}
                        </div>
                        {(pr.notes || pr.reference_number) && (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {pr.reference_number} {pr.notes}
                          </div>
                        )}
                      </div>
                      <span className="text-[10px] font-bold text-slate-600">{pr.reviewed_by_name || ''}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Wallet Transactions */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="text-sm font-extrabold text-slate-900 mb-3">
              حركات المحفظة والأرباح ({data.transactions.length})
            </h3>
            {data.transactions.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">لا توجد حركات محفظة مسجلة</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold whitespace-nowrap">
                    <tr>
                      <th className="py-2.5 px-3">التاريخ</th>
                      <th className="py-2.5 px-3">النوع</th>
                      <th className="py-2.5 px-3">البيان</th>
                      <th className="py-2.5 px-3">المرجع</th>
                      <th className="py-2.5 px-3">المبلغ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-2.5 px-3 text-slate-500">{tx.created_at ? formatDateEG(tx.created_at) : '—'}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-800">{tx.transaction_type_display}</td>
                        <td className="py-2.5 px-3 text-slate-700">{tx.description}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-500">{tx.reference_id || '—'}</td>
                        <td
                          className={`py-2.5 px-3 font-extrabold ${
                            tx.transaction_type === 'PAYOUT' ? 'text-rose-600' : 'text-emerald-700'
                          }`}
                        >
                          {tx.transaction_type === 'PAYOUT' ? '-' : '+'}
                          {formatEGP(Math.abs(tx.amount), { decimals: 2 })}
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

      {/* SUB-TAB 4: RETURNS, ASSISTANCE, SUPPORT & AUDIT LOG */}
      {subTab === 'operations' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          {/* Returns */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900 mb-3">
              <RotateCcw className="w-4 h-4 text-purple-600" />
              <span>مهام المرتجعات ({data.returns.length})</span>
            </div>
            {data.returns.length === 0 ? (
              <p className="text-slate-400 py-6 text-center">لا توجد مهام إرجاع مسندة للكابتن</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                  {data.returns.map((r) => (
                    <div key={r.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">
                          #{r.order_number} — {r.restaurant_name}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {r.return_type_display} • {r.status_display} • {r.liability_display}
                        </div>
                      </div>
                      <div className="text-left font-bold text-emerald-700 shrink-0 whitespace-nowrap">+{formatEGP(r.driver_earnings)}</div>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* Assistant Tasks */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900 mb-3">
              <Users className="w-4 h-4 text-blue-600" />
              <span>مهام المساعدة ({data.assistant_assignments.length})</span>
            </div>
            {data.assistant_assignments.length === 0 ? (
              <p className="text-slate-400 py-6 text-center">لا توجد مهام مساعدة مسجلة</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                  {data.assistant_assignments.map((a) => (
                    <div key={a.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">
                          #{a.order_number} — {a.restaurant_name}
                        </div>
                        <div className="text-[10px] text-slate-500">{a.status_display}</div>
                      </div>
                      <div className="font-bold text-emerald-700 shrink-0 whitespace-nowrap">+{formatEGP(a.assistant_fee)}</div>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* Support Tickets */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900">
                <Headphones className="w-4 h-4 text-primary" />
                <span>تذاكر دعم الكابتن ({data.support_tickets.length})</span>
              </div>
              <button
                type="button"
                onClick={() => onOpenDriverSupport(driver.name || driver.username)}
                className="text-primary font-bold hover:underline"
              >
                فتح مركز الدعم
              </button>
            </div>
            {data.support_tickets.length === 0 ? (
              <p className="text-slate-400 py-6 text-center">لا توجد تذاكر دعم مسجلة لهذا الكابتن</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                  {data.support_tickets.map((tk) => (
                    <div key={tk.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">
                          {tk.ticket_number}: {tk.subject}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {tk.category_display} • {tk.priority_display}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-bold text-slate-700 shrink-0 whitespace-nowrap">
                        {tk.status_display}
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* Audit Logs */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900 mb-3">
              <FileText className="w-4 h-4 text-slate-600" />
              <span>سجل إجراءات المشرفين على الكابتن ({data.audit_logs.length})</span>
            </div>
            {data.audit_logs.length === 0 ? (
              <p className="text-slate-400 py-6 text-center">لا توجد إجراءات رقابية مسجلة</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {data.audit_logs.map((lg) => (
                  <div key={lg.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{lg.action_label}</span>
                      <span className="text-[10px] text-slate-400">
                        {lg.created_at ? formatDateEG(lg.created_at) : '—'}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">بواسطة: {lg.actor_name}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Settle Cash Modal */}
      {showSettleModal && (
        <div className="fixed inset-0 z-[140] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
          <form
            onSubmit={handleSettleSubmit}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h3 className="text-sm sm:text-base font-black text-slate-900 truncate">تسجيل توريد كاش — {driver.name}</h3>
              <button
                type="button"
                onClick={() => setShowSettleModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">المبلغ المورّد (ج.م)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={settleAmount}
                onChange={(e) => setSettleAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">ملاحظات / رقم السند</label>
              <input
                type="text"
                value={settleNotes}
                onChange={(e) => setSettleNotes(e.target.value)}
                placeholder="اختياري..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSettleModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submittingSettle}
                className="px-5 py-2 rounded-xl bg-primary text-white font-extrabold disabled:opacity-50"
              >
                {submittingSettle ? 'جاري التسجيل...' : 'تأكيد التوريد'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Driver Account Confirmation Modal */}
      {showDeleteModal && (
        <div
          className="fixed inset-0 z-[140] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !actionBusy && setShowDeleteModal(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAction('delete_account', deleteReason.trim());
            }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-black text-rose-700 flex items-center gap-2 min-w-0">
                <Trash2 className="w-4 h-4 shrink-0" />
                <span className="truncate">اعتماد وجدولة حذف الكابتن (30 يوماً) — {driver.name}</span>
              </h3>
              <button
                type="button"
                onClick={() => !actionBusy && setShowDeleteModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 leading-relaxed">
              من لحظة موافقتك الآن، سيتم تعطيل حساب الكابتن وإيقاف جميع جلساته فوراً، وتبدأ مهلة سماح مدتها <strong>30 يوماً</strong>؛ بعدها تُمحى بياناته الشخصية تلقائياً مع الحفاظ على السجلات المالية والطلبات. يمكنك إلغاء الجدولة في أي وقت قبل انتهاء المدة.
            </p>
            <div>
              <label className="block font-bold text-slate-700 mb-1">سبب / مرجع الحذف</label>
              <input
                type="text"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="مثال: بناءً على طلب الكابتن بعد تصفية العهدة..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setShowDeleteModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold disabled:opacity-50"
              >
                {actionBusy ? 'جاري التنفيذ...' : 'اعتماد وجدولة الحذف (30 يوم)'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Lock Driver Shift Today Modal */}
      {showLockShiftModal && (
        <div
          className="fixed inset-0 z-[150] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
          dir="rtl"
          onClick={() => !actionBusy && setShowLockShiftModal(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!lockShiftReason.trim()) {
                onNotify('يرجى إدخال سبب قفل الشفت لباقي اليوم', 'error');
                return;
              }
              void handleAction('lock_shift_today', lockShiftReason.trim());
            }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-black text-slate-900">قفل شفت الكابتن لباقي اليوم</h3>
              </div>
              <button
                type="button"
                onClick={() => !actionBusy && setShowLockShiftModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 leading-relaxed">
              لن يتمكن الكابتن <strong>{driver.name}</strong> من تفعيل حالة متصل حتى الساعة <strong>12:00 منتصف الليل بتوقيت القاهرة</strong>. لو لديه طلب نشط حالياً سيكمله ولن تصله أي طلبات جديدة، وسيصله إشعار فوري بالسبب.
            </p>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                سبب قفل الشفت <span className="text-rose-600">*</span>
              </label>
              <textarea
                rows={3}
                required
                value={lockShiftReason}
                onChange={(e) => setLockShiftReason(e.target.value)}
                placeholder="مثال: عدم الالتزام بتعليمات السلامة أو تأخر متكرر..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-rose-400 focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setShowLockShiftModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={actionBusy || !lockShiftReason.trim()}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold disabled:opacity-50"
              >
                {actionBusy ? 'جاري التنفيذ...' : 'تأكيد قفل الشفت'}
              </button>
            </div>
          </form>
        </div>
      )}

      <SuspendDriverModal
        driver={
          showSuspendModal
            ? {
                id: driver.id,
                name: driver.name,
                username: driver.username,
                is_busy: driver.is_busy,
                work_mode: driver.work_mode,
              }
            : null
        }
        isOpsManager={isOpsManager}
        onClose={() => setShowSuspendModal(false)}
        onSuccess={(msg) => {
          onNotify(msg, 'success');
          void loadDetail();
        }}
      />

      {/* POD / Receipt Image Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[150] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="font-extrabold text-sm text-slate-900 min-w-0 truncate">{lightboxImage.title}</span>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-900 flex items-center justify-center max-h-[75dvh]">
              <img src={lightboxImage.url} alt={lightboxImage.title} className="max-w-full max-h-[70dvh] object-contain rounded-xl" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
