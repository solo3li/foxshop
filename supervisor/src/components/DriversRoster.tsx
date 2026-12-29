import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Search,
  CheckCircle,
  Phone,
  Bike,
  Car,
  Star,
  ShieldCheck,
  ShieldAlert,
  Power,
  Clock,
  AlertTriangle,
  RefreshCw,
  Eye,
  Trash2,
  RotateCcw,
  XCircle,
  Lock,
  Unlock,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../api/client';
import type { DriverRosterItem, FleetStats } from '../types';
import { formatEGP, formatVehicleType } from '../utils/format';
import { ConfirmDialog } from './ConfirmDialog';
import { SuspendDriverModal, type SuspendDriverTarget } from './SuspendDriverModal';

interface DriversRosterProps {
  stats?: FleetStats | null;
  isOpsManager?: boolean;
  onDriverAction: (
    driver_id: string,
    action: 'approve' | 'reject' | 'deactivate' | 'suspend' | 'unsuspend' | 'toggle_approve' | 'toggle_online' | 'toggle_busy' | 'lock_shift_today' | 'unlock_shift' | 'delete_account' | 'cancel_delete',
    reason?: string
  ) => Promise<{ success: boolean; message: string }>;
  onSelectDriver?: (driverId: string) => void;
}

export const DriversRoster: React.FC<DriversRosterProps> = ({
  stats,
  isOpsManager = false,
  onDriverAction,
  onSelectDriver,
}) => {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [loadingDriverId, setLoadingDriverId] = useState<string | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<SuspendDriverTarget | null>(null);
  const [rejectReason, setRejectReason] = useState<string>('');
  const [confirmState, setConfirmState] = useState<{
    driver: DriverRosterItem;
    action: 'reject' | 'toggle_approve' | 'toggle_online' | 'lock_shift_today' | 'unlock_shift' | 'delete_account' | 'cancel_delete';
    title: string;
    description: string;
    confirmLabel: string;
    withReasonInput?: boolean;
    reasonRequired?: boolean;
  } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['supervisor', 'drivers', statusFilter, debouncedSearch],
    queryFn: async () => {
      const res = await api.getDriversRoster(statusFilter, debouncedSearch);
      if (res.error) throw new Error(res.error);
      return res.data?.drivers || [];
    },
  });

  const drivers = data || [];
  const totalCount = stats?.fleet.total_drivers ?? drivers.length;
  const pendingCount =
    stats?.fleet.pending_approval ??
    drivers.filter((d) => !d.is_active && (d.approval_status === 'PENDING' || !d.approval_status)).length;
  const deletionRequestsCount =
    stats?.fleet.deletion_requests ?? drivers.filter((d) => d.deletion_requested && !d.scheduled_deletion).length;
  const scheduledDeletionsCount =
    stats?.fleet.scheduled_deletions ?? drivers.filter((d) => d.scheduled_deletion).length;

  const executeAction = async (
    driverId: string,
    action: 'approve' | 'reject' | 'deactivate' | 'suspend' | 'unsuspend' | 'toggle_approve' | 'toggle_online' | 'toggle_busy' | 'lock_shift_today' | 'unlock_shift' | 'delete_account' | 'cancel_delete',
    reason?: string
  ) => {
    setLoadingDriverId(driverId);
    const res = await onDriverAction(driverId, action, reason);
    setLoadingDriverId(null);
    setConfirmState(null);
    setRejectReason('');

    if (res.success) {
      toast.success(res.message || 'تم تحديث حالة الكابتن بنجاح');
      queryClient.invalidateQueries({ queryKey: ['supervisor', 'drivers'] });
    } else {
      toast.error(res.message || 'تعذر تنفيذ الإجراء');
    }
  };

  const requestAction = (
    driver: DriverRosterItem,
    action: 'approve' | 'reject' | 'toggle_approve' | 'toggle_online' | 'lock_shift_today' | 'unlock_shift' | 'delete_account' | 'cancel_delete'
  ) => {
    if (action === 'lock_shift_today') {
      setRejectReason('');
      setConfirmState({
        driver,
        action: 'lock_shift_today',
        title: 'قفل شفت الكابتن لباقي اليوم',
        description: `سيتم منع الكابتن (${driver.name}) من تفعيل حالة متصل حتى الساعة 12:00 منتصف الليل بتوقيت القاهرة. لو لديه طلب نشط حالياً سيكمله ولن تصله طلبات جديدة.`,
        confirmLabel: 'تأكيد قفل الشفت',
        withReasonInput: true,
        reasonRequired: true,
      });
      return;
    }
    if (action === 'unlock_shift') {
      setConfirmState({
        driver,
        action: 'unlock_shift',
        title: 'فك قفل شفت الكابتن',
        description: `هل تريد فك القفل عن شفت الكابتن (${driver.name}) والسماح له بالعودة للعمل الآن؟`,
        confirmLabel: 'فك قفل الشفت',
      });
      return;
    }
    if (action === 'reject') {
      setRejectReason('');
      setConfirmState({
        driver,
        action: 'reject',
        title: 'رفض طلب التحاق الكابتن',
        description: `هل تريد رفض طلب انضمام الكابتن (${driver.name})؟ سيصله إشعار فوري بالرفض داخل تطبيق الكابتن.`,
        confirmLabel: 'تأكيد الرفض',
        withReasonInput: true,
      });
      return;
    }
    if (action === 'delete_account') {
      setConfirmState({
        driver,
        action: 'delete_account',
        title: 'اعتماد وجدولة حذف الكابتن بعد 30 يوماً',
        description: `هل أنت متأكد من اعتماد حذف حساب الكابتن (${driver.name})؟ سيتم تعطيل الحساب فوراً وإيقاف جلساته وبدء مهلة 30 يوماً قبل المسح النهائي للبيانات (مع إمكانية إلغاء الجدولة خلال المهلة).`,
        confirmLabel: 'اعتماد الجدولة (30 يوم)',
      });
      return;
    }
    if (action === 'cancel_delete') {
      setConfirmState({
        driver,
        action: 'cancel_delete',
        title: 'إلغاء جدولة الحذف وإعادة التفعيل',
        description: `هل تريد إلغاء حذف حساب الكابتن (${driver.name}) وإعادة تفعيله للعمل فوراً؟`,
        confirmLabel: 'إلغاء الحذف والتفعيل',
      });
      return;
    }
    if (action === 'toggle_approve' && driver.is_active) {
      setConfirmState({
        driver,
        action: 'toggle_approve',
        title: 'تعطيل حساب الكابتن',
        description: `هل أنت متأكد من تعطيل حساب الكابتن (${driver.name})؟ لن يتمكن من استقبال أي طلبات جديدة حتى إعادة تفعيله.`,
        confirmLabel: 'تأكيد التعطيل',
      });
      return;
    }
    if (action === 'toggle_online' && driver.is_online) {
      setConfirmState({
        driver,
        action: 'toggle_online',
        title: 'إيقاف وردية الكابتن',
        description: `هل أنت متأكد من تحويل الكابتن (${driver.name}) إلى حالة غير متصل وإيقاف ورديته الحالية؟`,
        confirmLabel: 'إيقاف الوردية',
      });
      return;
    }
    executeAction(driver.id, action);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible [&_button]:shrink-0 [&_button]:whitespace-nowrap">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
                statusFilter === 'all'
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              جميع الكباتن المعتمدين ({totalCount})
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('online')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                statusFilter === 'online'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>متصل الآن</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('busy')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                statusFilter === 'busy'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-blue-500" />
              <span>في مهمة توصيل</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('returning')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                statusFilter === 'returning'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-purple-500" />
              <span>إرجاع مرتجع</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('settling')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                statusFilter === 'settling'
                  ? 'bg-orange-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-orange-500" />
              <span>تصفية عهد</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('suspended')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                statusFilter === 'suspended'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
              }`}
            >
              <ShieldAlert className={`w-3.5 h-3.5 ${statusFilter === 'suspended' ? 'text-white' : 'text-amber-600'}`} />
              <span>الموقوفون</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('deletion_requested')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                statusFilter === 'deletion_requested'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
              }`}
            >
              <Trash2 className={`w-3.5 h-3.5 ${statusFilter === 'deletion_requested' ? 'text-white' : 'text-rose-600'}`} />
              <span>طلبات حذف الحساب</span>
              {deletionRequestsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-200 text-rose-900 font-extrabold text-[10px]">
                  {deletionRequestsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('scheduled_deletion')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                statusFilter === 'scheduled_deletion'
                  ? 'bg-slate-800 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200'
              }`}
            >
              <Clock className={`w-3.5 h-3.5 ${statusFilter === 'scheduled_deletion' ? 'text-white' : 'text-slate-600'}`} />
              <span>مجدول للحذف (30 يوم)</span>
              {scheduledDeletionsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 font-extrabold text-[10px]">
                  {scheduledDeletionsCount}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto">
            <div className="relative flex-1 md:flex-initial">
              <input
                type="text"
                placeholder="ابحث بالاسم، الهاتف أو اللوحة..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-3 pr-9 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-primary w-full md:w-64 shadow-sm"
              />
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
            </div>
            <button
              type="button"
              onClick={() => refetch()}
              className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 transition"
              title="تحديث السجل"
            >
              <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin text-primary' : ''}`} />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 bg-slate-50/50 whitespace-nowrap">
                <th className="py-3 px-4 font-bold">الكابتن</th>
                <th className="py-3 px-4 font-bold">المركبة واللوحة</th>
                <th className="py-3 px-4 font-bold">حالة الحساب</th>
                <th className="py-3 px-4 font-bold">حالة الوردية</th>
                <th className="py-3 px-4 font-bold">التقييم والمنجز</th>
                <th className="py-3 px-4 font-bold">الكاش بيده</th>
                <th className="py-3 px-4 font-bold text-center">الإجراء والتحكم</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td colSpan={7} className="py-4 px-4">
                      <div className="h-8 bg-slate-100 rounded-xl" />
                    </td>
                  </tr>
                ))
              ) : drivers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    لا يوجد كباتن مطابقين للبحث أو الفلتر المختار
                  </td>
                </tr>
              ) : (
                drivers.map((driver) => {
                  const isRowLoading = loadingDriverId === driver.id;

                  return (
                    <tr key={driver.id} className="hover:bg-slate-50 transition">
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                              driver.is_active
                                ? 'bg-primary-50 text-primary border border-primary-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {driver.vehicle_type === 'CAR' ? <Car className="w-4 h-4" /> : <Bike className="w-4 h-4" />}
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 text-sm flex items-center gap-2">
                              {onSelectDriver ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectDriver(driver.id)}
                                  className="hover:text-primary transition text-right font-extrabold"
                                >
                                  {driver.name}
                                </button>
                              ) : (
                                <span>{driver.name}</span>
                              )}
                              <span className="text-[10px] text-slate-400 font-mono font-normal">@{driver.username}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                              <Phone className="w-3 h-3 text-sky-600" />
                              <a href={`tel:${driver.phone_number}`} className="hover:underline">
                                {driver.phone_number || '—'}
                              </a>
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-4 px-4">
                        <div className="font-bold text-slate-800">
                          {formatVehicleType(driver.vehicle_type, driver.vehicle_type_display)}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {driver.license_plate || 'بدون لوحة مسجلة'}
                        </div>
                      </td>

                      <td className="py-4 px-4">
                        {driver.is_active ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>معتمد ومفعل</span>
                          </span>
                        ) : driver.approval_status === 'REJECTED' ? (
                          <div>
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold">
                              <XCircle className="w-3.5 h-3.5" />
                              <span>طلب مرفوض</span>
                            </span>
                            {driver.rejection_reason && (
                              <div className="text-[11px] text-rose-600 mt-1 max-w-[180px] truncate" title={driver.rejection_reason}>
                                {driver.rejection_reason}
                              </div>
                            )}
                          </div>
                        ) : driver.approval_status === 'APPROVED' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>موقوف من الإدارة</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">
                            <Clock className="w-3.5 h-3.5" />
                            <span>طلب التحاق جديد</span>
                          </span>
                        )}
                        {driver.deletion_requested && (
                          <div className="mt-1">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                              <Trash2 className="w-3 h-3" /> طلب حذف حساب
                            </span>
                          </div>
                        )}
                        {driver.scheduled_deletion && (
                          <div className="mt-1">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-bold">
                              <Clock className="w-3 h-3" /> يحذف خلال {driver.days_until_deletion ?? 30} يوم
                            </span>
                          </div>
                        )}
                      </td>

                      <td className="py-4 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {driver.is_suspended ? (
                            <span
                              title={driver.suspension_reason || ''}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                                driver.suspension_type === 'TEMPORARY'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : driver.suspension_type === 'PERMANENT'
                                    ? 'bg-red-600 text-white border-red-600'
                                    : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              <ShieldAlert className="w-3 h-3" />
                              {driver.suspension_type === 'PERMANENT'
                                ? 'معطّل نهائياً'
                                : driver.suspension_type === 'TEMPORARY'
                                  ? 'موقوف مؤقتاً'
                                  : 'موقوف عن العمل'}
                            </span>
                          ) : driver.pending_suspension ? (
                            <span
                              title={driver.pending_suspension_reason || ''}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold"
                            >
                              <Clock className="w-3 h-3" />
                              إيقاف مجدول بعد الرحلة
                            </span>
                          ) : driver.is_shift_locked ? (
                            <span
                              title={driver.shift_lock_reason || 'مقفول من المشرف لباقي اليوم'}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold"
                            >
                              <Lock className="w-3 h-3" />
                              شفت مقفول اليوم
                            </span>
                          ) : driver.work_mode === 'RETURNING_ORDER' ? (
                            <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200 text-[11px] font-bold">
                              إرجاع مرتجع{driver.active_return_order_number ? ` #${driver.active_return_order_number}` : ''}
                            </span>
                          ) : driver.work_mode === 'SETTLING_CUSTODY' || driver.is_settling_custody ? (
                            <span className="px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200 text-[11px] font-bold">
                              تصفية عهد
                            </span>
                          ) : driver.is_busy ? (
                            <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-bold">
                              في مهمة توصيل
                            </span>
                          ) : driver.is_online ? (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                              متصل ومستعد
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px]">
                              غير متصل
                            </span>
                          )}

                          {driver.is_suspended || driver.pending_suspension ? (
                            (driver.suspension_type !== 'PERMANENT' || isOpsManager) && (
                              <button
                                type="button"
                                onClick={() => void executeAction(driver.id, 'unsuspend')}
                                disabled={isRowLoading}
                                className="p-1.5 rounded-lg border bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100 transition"
                                title={driver.pending_suspension ? 'إلغاء الإيقاف المجدول' : 'رفع الإيقاف وإعادة التفعيل'}
                              >
                                <Unlock className="w-3.5 h-3.5" />
                              </button>
                            )
                          ) : driver.is_shift_locked ? (
                            <button
                              type="button"
                              onClick={() => requestAction(driver, 'unlock_shift')}
                              disabled={isRowLoading}
                              className="p-1.5 rounded-lg border bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100 transition"
                              title="فك قفل الشفت"
                            >
                              <Unlock className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => requestAction(driver, 'toggle_online')}
                                disabled={isRowLoading}
                                className={`p-1.5 rounded-lg border transition ${
                                  driver.is_online
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                                    : 'bg-slate-100 border-slate-200 text-slate-500 hover:text-slate-800'
                                }`}
                                title={driver.is_online ? 'إيقاف الوردية' : 'تفعيل الوردية أونلاين'}
                              >
                                <Power className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                        {driver.is_suspended && driver.suspension_reason ? (
                          <div className="text-[10px] text-rose-600 mt-1 truncate max-w-[200px]">
                            السبب: {driver.suspension_reason}
                          </div>
                        ) : driver.is_shift_locked && driver.shift_lock_reason ? (
                          <div className="text-[10px] text-rose-600 mt-1 truncate max-w-[200px]">
                            السبب: {driver.shift_lock_reason}
                          </div>
                        ) : null}
                      </td>

                      <td className="py-4 px-4">
                        <div className="flex items-center gap-1 text-amber-600 font-bold">
                          <Star className="w-3.5 h-3.5 fill-current" />
                          <span>{driver.rating}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {driver.total_delivered_orders} طلب منجز
                        </div>
                      </td>

                      <td className="py-4 px-4">
                        <div
                          className={`font-bold ${
                            driver.is_over_limit ? 'text-rose-600' : 'text-slate-800'
                          }`}
                        >
                          {formatEGP(driver.cash_in_hand, { decimals: 2 })}
                        </div>
                        {driver.is_over_limit && (
                          <div className="text-[10px] text-rose-600 font-bold flex items-center gap-1 mt-0.5">
                            <AlertTriangle className="w-3 h-3" /> حظر مديونية
                          </div>
                        )}
                      </td>

                      <td className="py-4 px-4 text-center">
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                          {onSelectDriver && (
                            <button
                              type="button"
                              onClick={() => onSelectDriver(driver.id)}
                              className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white transition inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>ملف الكابتن</span>
                            </button>
                          )}
                          {driver.is_suspended || driver.pending_suspension ? (
                            (driver.suspension_type !== 'PERMANENT' || isOpsManager) ? (
                              <button
                                type="button"
                                onClick={() => void executeAction(driver.id, 'unsuspend')}
                                disabled={isRowLoading}
                                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition disabled:opacity-50 inline-flex items-center gap-1"
                              >
                                <Unlock className="w-3.5 h-3.5" />
                                <span>{driver.pending_suspension ? 'إلغاء الإيقاف' : 'رفع الإيقاف'}</span>
                              </button>
                            ) : (
                              <span className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-red-50 text-red-700 border border-red-200">
                                حظر دائم (للأدمن)
                              </span>
                            )
                          ) : driver.is_active ? (
                            <button
                              type="button"
                              onClick={() =>
                                setSuspendTarget({
                                  id: driver.id,
                                  name: driver.name,
                                  username: driver.username,
                                  is_busy: driver.is_busy,
                                  work_mode: driver.work_mode,
                                })
                              }
                              disabled={isRowLoading}
                              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 transition disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              <ShieldAlert className="w-3.5 h-3.5" />
                              <span>إيقاف / تعطيل</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => requestAction(driver, 'approve')}
                                disabled={isRowLoading}
                                className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition disabled:opacity-50 flex items-center gap-1.5"
                              >
                                <CheckCircle className="w-3.5 h-3.5" />
                                <span>{isRowLoading ? 'جاري الاعتماد...' : 'اعتماد وتفعيل فوري'}</span>
                              </button>
                              {driver.approval_status !== 'REJECTED' && !driver.scheduled_deletion && (
                                <button
                                  type="button"
                                  onClick={() => requestAction(driver, 'reject')}
                                  disabled={isRowLoading}
                                  className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 transition disabled:opacity-50 inline-flex items-center gap-1"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>رفض</span>
                                </button>
                              )}
                            </>
                          )}
                          {driver.scheduled_deletion ? (
                            <button
                              type="button"
                              onClick={() => requestAction(driver, 'cancel_delete')}
                              disabled={isRowLoading}
                              title="إلغاء جدولة الحذف وإعادة تفعيل الكابتن"
                              className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200 transition disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>إلغاء الحذف</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => requestAction(driver, 'delete_account')}
                              disabled={isRowLoading}
                              title="تعطيل الحساب وجدولة الحذف النهائي بعد 30 يوماً"
                              className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 transition disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف (30 يوم)</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <SuspendDriverModal
        driver={suspendTarget}
        isOpsManager={isOpsManager}
        onClose={() => setSuspendTarget(null)}
        onSuccess={(msg) => {
          toast.success(msg);
          queryClient.invalidateQueries({ queryKey: ['supervisor', 'drivers'] });
        }}
      />

      <ConfirmDialog
        isOpen={confirmState !== null}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'تأكيد'}
        variant="danger"
        inputLabel={
          confirmState?.withReasonInput
            ? confirmState.action === 'lock_shift_today'
              ? 'سبب قفل الشفت لباقي اليوم (إجباري — يظهر للكابتن)'
              : 'سبب الرفض (اختياري — سيظهر للكابتن)'
            : undefined
        }
        inputPlaceholder={
          confirmState?.action === 'lock_shift_today'
            ? 'مثال: عدم الالتزام بالمواعيد أو تأخر متكرر في التسليم'
            : 'مثال: بيانات المركبة غير مكتملة أو رقم الهاتف غير واضح'
        }
        inputValue={rejectReason}
        onInputChange={setRejectReason}
        isLoading={Boolean(confirmState && loadingDriverId === confirmState.driver.id)}
        onConfirm={() => {
          if (!confirmState) return;
          if (confirmState.reasonRequired && !rejectReason.trim()) {
            toast.error('يرجى كتابة سبب قفل الشفت لباقي اليوم');
            return;
          }
          void executeAction(
            confirmState.driver.id,
            confirmState.action,
            confirmState.action === 'reject' || confirmState.action === 'lock_shift_today'
              ? rejectReason.trim() || undefined
              : confirmState.driver.deletion_reason || undefined
          );
        }}
        onCancel={() => {
          setConfirmState(null);
          setRejectReason('');
        }}
      />
    </div>
  );
};

export default DriversRoster;
