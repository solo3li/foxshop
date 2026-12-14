import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Receipt,
  KeyRound,
  CheckCircle2,
  Clock,
  RefreshCw,
  Bike,
  Phone,
  AlertCircle,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../api/client';
import type { ShiftSettlement, UnsettledDriver } from '../types';
import { formatEGP, formatDateEG } from '../utils/format';

interface SettlementsQueryData {
  settlements: ShiftSettlement[];
  unsettledDrivers: UnsettledDriver[];
  pendingByDriver: Record<string, ShiftSettlement>;
}

export const DriverSettlementsView: React.FC = () => {
  const queryClient = useQueryClient();
  const [isGeneratingOtp, setIsGeneratingOtp] = useState<string | null>(null);
  const [newlyGeneratedOtps, setNewlyGeneratedOtps] = useState<Record<string, ShiftSettlement>>({});

  const { data, isLoading, isFetching, error, refetch } = useQuery<SettlementsQueryData>({
    queryKey: ['merchant-driver-settlements'],
    queryFn: async () => {
      const [listRes, pendingRes] = await Promise.all([
        api.getSettlements(),
        api.getPendingSettlements(),
      ]);

      if (listRes.error && !listRes.data) {
        throw new Error(listRes.error || 'تعذر تحميل بيانات التسويات');
      }

      const pendingMap: Record<string, ShiftSettlement> = {};
      (pendingRes.data || []).forEach((s) => {
        if (s.status === 'PENDING') {
          const key = (s as ShiftSettlement & { driver_id?: string }).driver_id || s.driver;
          if (key) pendingMap[key] = s;
        }
      });

      // Clear local newly-generated cache once backend refreshes
      setNewlyGeneratedOtps({});

      return {
        settlements: listRes.data?.settlements || [],
        unsettledDrivers: listRes.data?.unsettled_drivers || [],
        pendingByDriver: pendingMap,
      };
    },
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
  });

  const settlements = data?.settlements ?? [];
  const unsettledDrivers = data?.unsettledDrivers ?? [];

  // Fresh map of active pending OTPs — completed/cancelled settlements clear immediately
  const activeOtpMap = useMemo(() => {
    return {
      ...(data?.pendingByDriver || {}),
      ...newlyGeneratedOtps,
    };
  }, [data?.pendingByDriver, newlyGeneratedOtps]);

  const handleGenerateOtp = async (driverId: string) => {
    setIsGeneratingOtp(driverId);
    const res = await api.createSettlementOTP(driverId);
    if (res.data?.settlement) {
      setNewlyGeneratedOtps((prev) => ({
        ...prev,
        [driverId]: res.data!.settlement,
      }));
      toast.success('تم توليد رمز التسوية بنجاح');
      await queryClient.invalidateQueries({ queryKey: ['merchant-driver-settlements'] });
    } else {
      toast.error(res.error || 'تعذر إنشاء رمز التسوية للكابتن');
    }
    setIsGeneratingOtp(null);
  };

  const getStatusBadge = (status: ShiftSettlement['status']) => {
    switch (status) {
      case 'COMPLETED':
        return {
          label: 'مكتملة ومسواة',
          classes: 'bg-emerald-100 text-emerald-800 border-emerald-200',
          icon: CheckCircle2,
        };
      case 'CANCELLED':
        return {
          label: 'ملغاة',
          classes: 'bg-rose-100 text-rose-800 border-rose-200',
          icon: XCircle,
        };
      default:
        return {
          label: 'بانتظار التحقق',
          classes: 'bg-amber-100 text-amber-800 border-amber-200',
          icon: Clock,
        };
    }
  };

  return (
    <div className="flex-1 p-4 md:p-6 overflow-y-auto max-w-6xl mx-auto w-full space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-800 flex items-center gap-2">
            <Receipt size={24} className="text-primary" />
            <span>تسوية شفتات الكباتن النقدية</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            استلام مبالغ الطلبات النقدية من الكباتن بنسبة 100% وإخلاء العهدة عبر رمز التحقق الآمن.
          </p>
        </div>

        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer self-start sm:self-auto disabled:opacity-50 shadow-sm"
        >
          <RefreshCw size={14} className={isFetching ? 'animate-spin text-primary' : ''} />
          <span>تحديث البيانات</span>
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error instanceof Error ? error.message : 'تعذر تحميل بيانات التسويات'}</span>
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-3 py-1 rounded-lg bg-rose-600 text-white hover:bg-rose-700 text-xs font-bold"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* Rules & Transparency Banner */}
      <div className="bg-gradient-to-r from-slate-900 to-slate-800 p-5 rounded-2xl text-white shadow-sm space-y-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck size={22} className="text-emerald-400" />
          <h3 className="font-extrabold text-sm">قواعد تسوية النقدية المباشرة مع الكباتن</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-300">
          <div className="p-3 rounded-xl bg-white/5 border border-white/10">
            <p className="font-bold text-white mb-1">1. استلام 100% من قيمة البضاعة</p>
            <p className="text-[11px] leading-relaxed text-slate-300">
              يقوم الكابتن بتوريد كامل قيمة الطلبات النقدية للمتجر نقداً بدون خصم عمولة المنصة.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-white/5 border border-white/10">
            <p className="font-bold text-white mb-1">2. خصم العمولة آلياً من المحفظة</p>
            <p className="text-[11px] leading-relaxed text-slate-300">
              تُخصم عمولة المنصة تلقائياً من محفظة المتجر الرقمية فور تأكيد الكابتن لرمز التسوية.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-white/5 border border-white/10">
            <p className="font-bold text-white mb-1">3. تسليم رمز التحقق بعد عدّ النقدية</p>
            <p className="text-[11px] leading-relaxed text-slate-300">
              لا تعطِ رمز التحقق المكون من 6 أرقام للكابتن إلا بعد عد واستلام المبلغ كاملاً بيدك.
            </p>
          </div>
        </div>
      </div>

      {/* Unsettled Drivers Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
            <Bike size={18} className="text-primary" />
            <span>كباتن بانتظار تسوية العهدة النقدية ({unsettledDrivers.length})</span>
          </h3>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[0, 1].map((i) => (
              <div key={i} className="bg-white rounded-2xl border border-slate-200 p-5 h-52 animate-pulse" />
            ))}
          </div>
        ) : unsettledDrivers.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2 shadow-sm">
            <CheckCircle2 size={36} className="text-emerald-500 mx-auto" />
            <h4 className="font-extrabold text-slate-800 text-sm">جميع الشفتات مسواة بالكامل</h4>
            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              لا توجد مبالغ نقدية معلقة في ذمة أي كابتن لطلبات تم تسليمها حالياً.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {unsettledDrivers.map((ud) => {
              const activeSettlement = activeOtpMap[ud.driver_id];
              return (
                <div
                  key={ud.driver_id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4 transition-all hover:border-slate-300"
                >
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-pink-50 text-primary flex items-center justify-center font-black">
                        <Bike size={20} />
                      </div>
                      <div>
                        <h4 className="font-extrabold text-slate-900 text-sm">{ud.driver_name}</h4>
                        {ud.phone_number && (
                          <a
                            href={`tel:${ud.phone_number}`}
                            dir="ltr"
                            className="text-[11px] font-bold text-slate-400 hover:text-primary transition-colors flex items-center gap-1"
                          >
                            <Phone size={11} />
                            <span>{ud.phone_number}</span>
                          </a>
                        )}
                      </div>
                    </div>

                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                      {ud.orders_count} طلبات نقدية
                    </span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <div>
                      <span className="text-[11px] font-bold text-slate-500 block">
                        المبلغ المستحق استلامه نقدياً:
                      </span>
                      <span className="text-xl font-black text-slate-900 mt-0.5 block">
                        {formatEGP(ud.total_goods_amount)}
                      </span>
                    </div>
                    <div className="text-left">
                      <span className="text-[10px] font-bold text-slate-400 block">قيمة البضاعة (100%)</span>
                      <span className="text-[10px] font-bold text-emerald-600">بدون خصم عمولة</span>
                    </div>
                  </div>

                  {activeSettlement && activeSettlement.status === 'PENDING' ? (
                    <div className="p-4 rounded-xl bg-emerald-50/80 border-2 border-emerald-300 text-center space-y-2">
                      <span className="text-[11px] font-extrabold text-emerald-800 flex items-center justify-center gap-1.5">
                        <KeyRound size={15} />
                        <span>رمز تسوية الشفت المعطى للكابتن:</span>
                      </span>
                      <div className="text-3xl font-black font-mono tracking-widest text-emerald-900 py-1 bg-white rounded-lg border border-emerald-200 shadow-sm inline-block px-6">
                        {activeSettlement.otp_code}
                      </div>
                      <p className="text-[10px] font-bold text-emerald-700">
                        أعطِ هذا الرمز للكابتن ليدخله في تطبيقه بعد استلامك{' '}
                        {formatEGP(activeSettlement.total_goods_amount)} نقداً.
                      </p>
                      <button
                        type="button"
                        onClick={() => handleGenerateOtp(ud.driver_id)}
                        disabled={isGeneratingOtp === ud.driver_id}
                        className="mt-1 text-[11px] text-slate-500 hover:text-primary font-bold underline cursor-pointer disabled:opacity-50"
                      >
                        {isGeneratingOtp === ud.driver_id ? 'جاري التحديث...' : 'توليد رمز جديد'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleGenerateOtp(ud.driver_id)}
                      disabled={isGeneratingOtp === ud.driver_id}
                      className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <KeyRound size={15} />
                      <span>
                        {isGeneratingOtp === ud.driver_id
                          ? 'جاري إنشاء الرمز...'
                          : 'إنشاء رمز التسوية النقدية'}
                      </span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Settlements Archive: Desktop Table + Mobile Cards */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm space-y-4 p-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
              <Clock size={16} className="text-slate-500" />
              <span>سجل التسويات النقدية السابقة ({settlements.length})</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              أرشيف عمليات التسوية النقدية بين المتجر وكباتن التوصيل.
            </p>
          </div>
        </div>

        {settlements.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400 font-bold">
            لا توجد تسويات نقدية سابقة مسجلة حتى الآن.
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="space-y-3 md:hidden">
              {settlements.map((st) => {
                const badge = getStatusBadge(st.status);
                const BadgeIcon = badge.icon;
                return (
                  <div
                    key={st.id}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-black text-slate-800">
                        #{st.id.slice(0, 8).toUpperCase()}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${badge.classes}`}
                      >
                        <BadgeIcon size={12} />
                        <span>{badge.label}</span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-slate-900">{st.driver_name || 'كابتن'}</span>
                      <span className="text-slate-500 font-bold">{st.orders_count} طلبات</span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-200/70">
                      <div>
                        <span className="text-[10px] text-slate-400 block">المبلغ المستلم</span>
                        <span className="font-black text-slate-900">{formatEGP(st.total_goods_amount)}</span>
                      </div>
                      <div className="text-left">
                        <span className="text-[10px] text-slate-400 block">عمولة المنصة</span>
                        <span className="font-bold text-rose-600">
                          - {formatEGP(st.platform_commission_amount)}
                        </span>
                      </div>
                    </div>
                    <div className="text-[10px] text-slate-400 font-semibold">
                      {formatDateEG(st.settled_at || st.created_at)}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <th className="py-2.5 px-3 font-bold">رقم العملية</th>
                    <th className="py-2.5 px-3 font-bold">الكابتن</th>
                    <th className="py-2.5 px-3 font-bold">عدد الطلبات</th>
                    <th className="py-2.5 px-3 font-bold">المبلغ المستلم (100%)</th>
                    <th className="py-2.5 px-3 font-bold">عمولة المنصة</th>
                    <th className="py-2.5 px-3 font-bold">الحالة</th>
                    <th className="py-2.5 px-3 font-bold">التاريخ والتوقيت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {settlements.map((st) => {
                    const badge = getStatusBadge(st.status);
                    const BadgeIcon = badge.icon;
                    return (
                      <tr key={st.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-3 font-mono font-bold text-slate-700">
                          #{st.id.slice(0, 8).toUpperCase()}
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-extrabold text-slate-900 block">
                            {st.driver_name || 'كابتن'}
                          </span>
                          {st.driver_phone && (
                            <span className="text-[10px] text-slate-400 font-mono">{st.driver_phone}</span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-bold text-slate-700">{st.orders_count} طلبات</td>
                        <td className="py-3 px-3 font-black text-slate-900">
                          {formatEGP(st.total_goods_amount)}
                        </td>
                        <td className="py-3 px-3 font-bold text-rose-600">
                          - {formatEGP(st.platform_commission_amount)}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${badge.classes}`}
                          >
                            <BadgeIcon size={12} />
                            <span>{badge.label}</span>
                          </span>
                        </td>
                        <td className="py-3 px-3 text-slate-500 text-[11px]">
                          {formatDateEG(st.settled_at || st.created_at)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
