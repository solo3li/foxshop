import React, { useEffect, useState, useMemo } from 'react';
import {
  ArrowRight,
  Printer,
  AlertTriangle,
  Phone,
  MapPin,
  Clock,
  CheckCircle2,
  XCircle,
  Bike,
  Truck,
  CreditCard,
  Package,
  AlertCircle,
  Scale,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import type { Order, OrderItem } from '../types';
import { api } from '../api/client';
import { OrderEmergencyModal } from './OrderEmergencyModal';
import { formatEGP, formatDateEG } from '../utils/format';

interface OrderDetailPageProps {
  orderId: string;
  onBack: () => void;
  onNavigateToSupport?: () => void;
  onOrderStatusUpdated?: (updatedOrder: Order) => void;
}

const isWeightedOrderItem = (item: OrderItem): boolean =>
  Boolean(
    item.is_weighted ||
      item.requested_weight != null ||
      (item.pricing_unit && item.pricing_unit !== 'PIECE')
  );

const formatUnitLabel = (unit?: string): string => {
  switch (unit) {
    case 'KG':
      return 'كجم';
    case 'GRAM':
      return 'جرام';
    case 'LITER':
      return 'لتر';
    case 'PIECE':
      return 'قطعة';
    default:
      return unit || 'كجم';
  }
};

export const OrderDetailPage: React.FC<OrderDetailPageProps> = ({
  orderId,
  onBack,
  onNavigateToSupport,
  onOrderStatusUpdated,
}) => {
  const [order, setOrder] = useState<Order | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [showEmergencyModal, setShowEmergencyModal] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [actualWeights, setActualWeights] = useState<Record<string, string>>({});
  const [isSavingWeights, setIsSavingWeights] = useState(false);
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [deliveryOtp, setDeliveryOtp] = useState('');
  const [isRequestingPlatform, setIsRequestingPlatform] = useState(false);

  const fetchDetail = async () => {
    setIsLoading(true);
    setError(null);
    const res = await api.getOrderDetail(orderId);
    if (res.data) {
      setOrder(res.data);
      const initWeights: Record<string, string> = {};
      res.data.items?.forEach((it) => {
        if (isWeightedOrderItem(it)) {
          initWeights[it.id] = String(it.actual_weight ?? it.requested_weight ?? '');
        }
      });
      setActualWeights(initWeights);
    } else {
      setError(res.error || 'تعذر تحميل تفاصيل الطلب');
    }
    setIsLoading(false);
  };

  useEffect(() => {
    fetchDetail();
  }, [orderId]);

  const hasWeightedItems = useMemo(
    () => Boolean(order?.items?.some((it) => isWeightedOrderItem(it))),
    [order]
  );

  const handleConfirmWeights = async () => {
    if (!order || isSavingWeights) return;
    const weightedItems = (order.items || []).filter(isWeightedOrderItem);
    const itemsToUpdate = weightedItems
      .map((it) => ({
        item_id: it.id,
        actual_weight: parseFloat(actualWeights[it.id] || ''),
      }))
      .filter((entry) => Number.isFinite(entry.actual_weight) && entry.actual_weight > 0);

    if (itemsToUpdate.length === 0) {
      toast.warning('يرجى إدخال وزن فعلي صحيح للأصناف بالوزن المتغير');
      return;
    }

    setIsSavingWeights(true);
    const res = await api.confirmOrderWeights(order.id, itemsToUpdate);
    if (res.data?.order) {
      setOrder(res.data.order);
      if (onOrderStatusUpdated) {
        onOrderStatusUpdated(res.data.order);
      }
      toast.success('تم تأكيد الوزن الفعلي وإعادة احتساب إجمالي الفاتورة بنجاح');
    } else {
      toast.error(res.error || 'تعذر تأكيد الأوزان');
    }
    setIsSavingWeights(false);
  };

  const handleUpdateStatus = async (
    newStatus: 'CONFIRMED' | 'PREPARING' | 'READY_FOR_PICKUP' | 'ON_THE_WAY' | 'DELIVERED' | 'CANCELLED',
    otpCode?: string
  ) => {
    if (!order || isUpdatingStatus) return;
    setIsUpdatingStatus(true);
    const res = await api.updateOrderStatus(order.id, newStatus, otpCode ? { delivery_otp: otpCode } : undefined);
    if (res.data) {
      const updatedOrder: Order = (res.data as { order?: Order })?.order || (res.data as Order);
      setOrder(updatedOrder);
      if (onOrderStatusUpdated) {
        onOrderStatusUpdated(updatedOrder);
      }
      setShowOtpModal(false);
      setDeliveryOtp('');
      toast.success('تم تحديث حالة الطلب بنجاح');
    } else {
      toast.error(res.error || 'تعذر تحديث حالة الطلب');
    }
    setIsUpdatingStatus(false);
  };

  const handleRequestPlatformDriver = async () => {
    if (!order || isRequestingPlatform) return;
    setIsRequestingPlatform(true);
    const res = await api.requestPlatformDriver(order.id);
    if (res.data?.is_platform_overflow) {
      toast.success(res.data.message || 'تم تحويل الطلب لأسطول ناولني بنجاح');
      await fetchDetail();
    } else {
      toast.error(res.error || 'تعذر طلب كابتن من ناولني');
    }
    setIsRequestingPlatform(false);
  };

  const handlePrint = () => {
    window.print();
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'PENDING':
        return { label: 'بانتظار الموافقة', bg: 'bg-amber-100 text-amber-800 border-amber-300' };
      case 'CONFIRMED':
        return { label: 'تم التأكيد', bg: 'bg-blue-100 text-blue-800 border-blue-300' };
      case 'PREPARING':
        return { label: 'قيد التجهيز بالمتجر', bg: 'bg-orange-100 text-orange-800 border-orange-300' };
      case 'READY_FOR_PICKUP':
        return { label: 'جاهز للاستلام', bg: 'bg-purple-100 text-purple-800 border-purple-300' };
      case 'ASSIGNED':
      case 'PICKED_UP':
      case 'OUT_FOR_DELIVERY':
      case 'ON_THE_WAY':
        return { label: 'في الطريق مع الكابتن', bg: 'bg-indigo-100 text-indigo-800 border-indigo-300' };
      case 'DELIVERED':
        return { label: 'تم التسليم بنجاح', bg: 'bg-emerald-100 text-emerald-800 border-emerald-300' };
      case 'CANCELLED':
        return { label: 'ملغي', bg: 'bg-rose-100 text-rose-800 border-rose-300' };
      default:
        return { label: status, bg: 'bg-slate-100 text-slate-800 border-slate-300' };
    }
  };

  const getTimelineSteps = (): Array<{ key: string; label: string; done: boolean; isError?: boolean }> => {
    const isCancelled = order?.status === 'CANCELLED';
    if (isCancelled) {
      return [
        { key: 'created', label: 'تم إنشاء الطلب', done: true },
        { key: 'cancelled', label: 'تم الإلغاء', done: true, isError: true },
      ];
    }

    const status = order?.status || '';
    const postPrep = ['PREPARING', 'READY_FOR_PICKUP', 'ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'ON_THE_WAY', 'DELIVERED'];
    const postReady = ['READY_FOR_PICKUP', 'ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'ON_THE_WAY', 'DELIVERED'];

    return [
      { key: 'PENDING', label: 'تم إنشاء الطلب', done: true },
      { key: 'CONFIRMED', label: 'تأكيد الطلب', done: status !== 'PENDING' },
      { key: 'PREPARING', label: 'قيد التجهيز', done: postPrep.includes(status) },
      { key: 'READY_FOR_PICKUP', label: 'جاهز للاستلام', done: postReady.includes(status) },
      { key: 'DELIVERED', label: 'تم التسليم', done: status === 'DELIVERED' },
    ];
  };

  if (isLoading) {
    return (
      <div className="flex-1 p-6 flex flex-col items-center justify-center min-h-[400px]">
        <div className="w-10 h-10 border-2 border-primary border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-sm font-bold text-slate-500">جاري تحميل تفاصيل الطلب...</p>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="flex-1 p-6 flex flex-col items-center justify-center min-h-[400px]">
        <AlertCircle size={48} className="text-rose-500 mb-3" />
        <h3 className="text-lg font-black text-slate-800 mb-1">تعذر العثور على الطلب</h3>
        <p className="text-sm text-slate-500 mb-4">{error || 'قد يكون الطلب غير متاح أو تم حذفه'}</p>
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 px-4 py-2 bg-slate-800 text-white rounded-xl text-xs font-bold hover:bg-slate-900 transition-colors"
        >
          <ArrowRight size={16} />
          <span>العودة للطلبات</span>
        </button>
      </div>
    );
  }

  const badge = getStatusBadge(order.status);
  const driver = order.delivery_info;

  return (
    <div className="flex-1 flex flex-col p-4 md:p-6 max-w-6xl mx-auto w-full space-y-5 overflow-y-auto">
      {/* Top Navigation & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="no-print p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-black"
            title="العودة"
          >
            <ArrowRight size={16} />
            <span className="hidden sm:inline">رجوع</span>
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                طلب #{order.order_number || order.id.slice(0, 8).toUpperCase()}
              </h2>
              <span className={`text-[11px] font-black px-2.5 py-0.5 rounded-full border ${badge.bg}`}>
                {badge.label}
              </span>
            </div>
            <p className="text-[11px] font-semibold text-slate-400 mt-0.5">
              تاريخ الطلب: {formatDateEG(order.created_at)}
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="no-print flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all shadow-sm cursor-pointer"
            title="طباعة إيصال التجهيز والطلب"
          >
            <Printer size={15} />
            <span className="hidden sm:inline">طباعة الفاتورة</span>
          </button>

          <button
            type="button"
            onClick={() => setShowEmergencyModal(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 text-xs font-black transition-all cursor-pointer"
            title="إبلاغ عن طوارئ بهذا الطلب"
          >
            <AlertTriangle size={15} />
            <span>طلب مساعدة طارئة</span>
          </button>
        </div>
      </div>

      {/* Active Return & Store OTP Banner */}
      {order.active_return && (
        <div className="bg-orange-50 border border-orange-200 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-4 shadow-sm">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full bg-orange-600 text-white text-[11px] font-black">
                {order.active_return.return_type_display || 'طلب إرجاع'}
              </span>
              <span className="text-xs font-black text-orange-900">
                {order.active_return.status_display} • مبلغ الاسترداد:{' '}
                {formatEGP(order.active_return.refund_amount)}
              </span>
            </div>
            {order.active_return.driver_name && (
              <p className="text-xs text-orange-800 font-bold">
                كابتن المرتجع: {order.active_return.driver_name}{' '}
                {order.active_return.driver_phone ? `(${order.active_return.driver_phone})` : ''}
              </p>
            )}
            {order.active_return.reason && (
              <p className="text-[11px] text-orange-700">السبب: {order.active_return.reason}</p>
            )}
          </div>

          {order.active_return.return_store_otp && order.active_return.return_type === 'PHYSICAL_RETURN' && (
            <div className="bg-white border-2 border-orange-400 rounded-xl px-4 py-2 text-center shadow-sm">
              <p className="text-[11px] font-bold text-slate-600">رمز استلام المرتجع من الكابتن</p>
              <p className="text-2xl font-black tracking-[0.25em] text-orange-600 font-mono mt-0.5">
                {order.active_return.return_store_otp}
              </p>
              <p className="text-[10px] text-slate-400">أعطه للكابتن فقط عند تسليمك المرتجع</p>
            </div>
          )}
        </div>
      )}

      {/* Interactive Status Transition Actions (If active) */}
      {order.status !== 'DELIVERED' && order.status !== 'CANCELLED' && (
        <div className="no-print bg-gradient-to-r from-slate-900 to-slate-800 p-4 rounded-2xl text-white flex flex-wrap items-center justify-between gap-3 shadow-md">
          <div className="flex items-center gap-2.5">
            <Package size={22} className="text-primary shrink-0" />
            <div>
              <p className="text-xs font-extrabold">التحكم في حالة الطلب المباشرة</p>
              <p className="text-[11px] text-slate-300">
                قم بتحديث حالة تجهيز الطلب في المتجر لإشعار العميل والكابتن فوراً
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {order.status === 'PENDING' && (
              <button
                type="button"
                disabled={isUpdatingStatus}
                onClick={() => handleUpdateStatus('CONFIRMED')}
                className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                الموافقة والتأكيد
              </button>
            )}
            {(order.status === 'PENDING' || order.status === 'CONFIRMED') && (
              <button
                type="button"
                disabled={isUpdatingStatus}
                onClick={() => handleUpdateStatus('PREPARING')}
                className="px-3.5 py-1.5 rounded-xl bg-primary hover:bg-pink-700 text-white font-black text-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                <Package size={14} />
                <span>بدء التجهيز</span>
              </button>
            )}
            {order.status === 'PREPARING' && (
              <button
                type="button"
                disabled={isUpdatingStatus}
                onClick={() => handleUpdateStatus('READY_FOR_PICKUP')}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                <CheckCircle2 size={14} />
                <span>جاهز للاستلام</span>
              </button>
            )}
            {order.restaurant_delivery_mode === 'STORE_OWN_FLEET' && !order.is_platform_overflow && (
              <button
                type="button"
                disabled={isRequestingPlatform}
                onClick={handleRequestPlatformDriver}
                className="px-3.5 py-1.5 rounded-xl bg-primary hover:bg-pink-700 text-white font-black text-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                <Bike size={14} />
                <span>{isRequestingPlatform ? 'جاري التحويل...' : 'اطلب كابتن من ناولني'}</span>
              </button>
            )}
            {order.status === 'READY_FOR_PICKUP' && order.restaurant_delivery_mode === 'STORE_OWN_FLEET' && !order.is_platform_overflow && (
              <button
                type="button"
                disabled={isUpdatingStatus}
                onClick={() => handleUpdateStatus('ON_THE_WAY')}
                className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                <Truck size={14} />
                <span>خروج للتوصيل (سائق المتجر)</span>
              </button>
            )}
            {order.status === 'ON_THE_WAY' && order.restaurant_delivery_mode === 'STORE_OWN_FLEET' && !order.is_platform_overflow && (
              <button
                type="button"
                disabled={isUpdatingStatus}
                onClick={() => setShowOtpModal(true)}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                <CheckCircle2 size={14} />
                <span>تأكيد التسليم (OTP)</span>
              </button>
            )}
            <button
              type="button"
              disabled={isUpdatingStatus}
              onClick={() => setShowCancelModal(true)}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-rose-500/20 text-rose-300 font-bold text-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              إلغاء الطلب
            </button>
          </div>
        </div>
      )}

      {/* Timeline Stepper */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <h4 className="text-xs font-black text-slate-500 mb-4 flex items-center gap-1.5">
          <Clock size={14} />
          <span>مسار مراحل الطلب</span>
        </h4>
        <div className="relative flex items-center justify-between">
          <div className="absolute top-1/2 -translate-y-1/2 left-4 right-4 h-1 bg-slate-100 z-0" />
          {getTimelineSteps().map((step, idx) => {
            const isDone = step.done;
            const isError = Boolean(step.isError);
            return (
              <div key={step.key} className="relative z-10 flex flex-col items-center gap-1.5">
                <div
                  className={`
                    w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-xs font-black transition-all
                    ${
                      isError
                        ? 'bg-rose-600 text-white ring-4 ring-rose-100 shadow-sm'
                        : isDone
                        ? 'bg-primary text-white ring-4 ring-primary/20 shadow-sm'
                        : 'bg-slate-200 text-slate-500'
                    }
                  `}
                >
                  {isError ? (
                    <XCircle size={16} />
                  ) : isDone ? (
                    <CheckCircle2 size={15} />
                  ) : (
                    idx + 1
                  )}
                </div>
                <span
                  className={`text-[10px] sm:text-[11px] font-bold text-center ${
                    isError ? 'text-rose-600 font-black' : isDone ? 'text-slate-800' : 'text-slate-400'
                  }`}
                >
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Two Column Layout: Details & Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Column 1: Customer & Delivery Driver Cards */}
        <div className="space-y-5">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            {order.restaurant_delivery_mode === 'STORE_OWN_FLEET' && !order.is_platform_overflow ? (
              <>
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <h4 className="text-xs font-black text-slate-800 flex items-center gap-2">
                    <Truck size={16} className="text-indigo-600" />
                    <span>أسطول المتجر الخاص</span>
                  </h4>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                    سائق المتجر
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-100 text-xs text-indigo-900 space-y-2">
                  <p className="font-extrabold">توصيل داخلي بواسطة أسطول المتجر</p>
                  <p className="text-[11px] text-indigo-700 leading-relaxed">
                    يتطلب تأكيد التسليم إدخال كود التحقق (OTP) من العميل. في حالة الضغط يمكنك تحويل الطلب فوراً لأسطول ناولني.
                  </p>
                </div>
                {showOtpModal && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                    <label className="text-[11px] font-black text-emerald-900 block">أدخل كود التسليم (4 أرقام) من العميل:</label>
                    <input
                      type="text"
                      maxLength={6}
                      value={deliveryOtp}
                      onChange={(e) => setDeliveryOtp(e.target.value.replace(/\D/g, ''))}
                      placeholder="1234"
                      className="w-full px-3 py-2 rounded-lg border border-emerald-300 bg-white text-center font-black tracking-widest text-sm"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={isUpdatingStatus || deliveryOtp.length < 4}
                        onClick={() => handleUpdateStatus('DELIVERED', deliveryOtp)}
                        className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-black disabled:opacity-50 cursor-pointer"
                      >
                        تأكيد التسليم
                      </button>
                      <button
                        type="button"
                        onClick={() => { setShowOtpModal(false); setDeliveryOtp(''); }}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <h4 className="text-xs font-black text-slate-800 flex items-center gap-2">
                    <Bike size={16} className="text-primary" />
                    <span>بيانات كابتن التوصيل</span>
                  </h4>
                  {driver?.status_display && (
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                      {driver.status_display}
                    </span>
                  )}
                </div>

                {driver && driver.driver_name ? (
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 font-bold">اسم الكابتن:</span>
                      <span className="font-extrabold text-slate-900">{driver.driver_name}</span>
                    </div>
                    {driver.driver_phone && (
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500 font-bold">رقم الهاتف:</span>
                        <a
                          href={`tel:${driver.driver_phone}`}
                          dir="ltr"
                          className="font-bold text-primary hover:underline flex items-center gap-1"
                        >
                          <Phone size={12} />
                          <span>{driver.driver_phone}</span>
                        </a>
                      </div>
                    )}
                    {driver.delivery_otp && (
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between">
                        <span className="text-amber-800 font-bold text-[11px]">كود الاستلام:</span>
                        <span className="font-black text-amber-900 tracking-wider text-sm font-mono">
                          {driver.delivery_otp}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-center text-xs text-slate-500">
                    <p className="font-bold">جاري البحث عن كابتن مؤهل للطلب</p>
                    <span className="text-[10px] text-slate-400">
                      سيتم إشعارك فور تعيين كابتن من النظام الآلي
                    </span>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Customer & Destination Card */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <h4 className="text-xs font-black text-slate-800 flex items-center gap-2 pb-2 border-b border-slate-100">
              <MapPin size={16} className="text-emerald-600" />
              <span>بيانات العميل وعنوان التوصيل</span>
            </h4>
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-bold">العميل:</span>
                <span className="font-extrabold text-slate-900">{order.customer_name || 'عميل ناولني'}</span>
              </div>
              {order.customer_phone && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-bold">رقم الهاتف:</span>
                  <a
                    href={`tel:${order.customer_phone}`}
                    dir="ltr"
                    className="font-bold text-slate-800 hover:text-primary transition-colors flex items-center gap-1"
                  >
                    <Phone size={12} />
                    <span>{order.customer_phone}</span>
                  </a>
                </div>
              )}
              {order.delivery_address_display && (
                <div className="pt-2 border-t border-slate-100">
                  <span className="text-slate-500 font-bold block mb-1">العنوان:</span>
                  <p className="text-slate-700 text-[11px] leading-relaxed bg-slate-50 p-2 rounded-xl">
                    {order.delivery_address_display}
                  </p>
                </div>
              )}
              {order.customer_notes && (
                <div className="pt-2 border-t border-slate-100">
                  <span className="text-amber-700 font-black block mb-1">ملاحظات العميل الخاصة:</span>
                  <p className="text-amber-900 text-[11px] bg-amber-50/70 p-2 rounded-xl border border-amber-200">
                    {order.customer_notes}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Column 2: Invoice Items Breakdown & Financials */}
        <div className="lg:col-span-2 space-y-5">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 flex-wrap gap-2">
              <h4 className="text-xs font-black text-slate-800 flex items-center gap-2">
                <Package size={16} className="text-primary" />
                <span>تفاصيل أصناف الطلب ({order.items ? order.items.length : 0} صنف)</span>
              </h4>
              {order.is_weight_confirmed ? (
                <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                  <CheckCircle2 size={12} />
                  <span>تم اعتماد الأوزان الفعلية</span>
                </span>
              ) : (
                hasWeightedItems && (
                  <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                    <Scale size={12} />
                    <span>يتطلب وزن فعلي قبل التسليم</span>
                  </span>
                )
              )}
            </div>

            {/* Variable Weight Notice & Confirm Action */}
            {hasWeightedItems && (
              <div className="no-print p-3.5 rounded-xl bg-amber-50/80 border border-amber-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                    <Scale size={14} className="text-amber-600" />
                    <span>أصناف بالوزن المتغير</span>
                  </p>
                  <p className="text-[11px] text-amber-700 leading-relaxed">
                    قم بوزن الأصناف على الميزان وأدخل القيمة الفعلية أدناه، ثم اضغط على تأكيد الوزن الفعلي لإعادة احتساب قيمة الطلب بدقة وتعديل المبلغ تلقائياً للعميل.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleConfirmWeights}
                  disabled={isSavingWeights}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs transition-colors shadow-sm flex items-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  {isSavingWeights ? <RefreshCw size={14} className="animate-spin" /> : <Scale size={14} />}
                  <span>{isSavingWeights ? 'جاري الاعتماد...' : 'تأكيد الوزن الفعلي'}</span>
                </button>
              </div>
            )}

            <div className="divide-y divide-slate-100">
              {order.items &&
                order.items.map((item, idx) => {
                  const isWeighted = isWeightedOrderItem(item);
                  const unitLabel = formatUnitLabel(item.pricing_unit);
                  return (
                    <div
                      key={item.id || idx}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs"
                    >
                      <div className="flex items-start gap-3 flex-1">
                        <span className="w-6 h-6 rounded-lg bg-pink-50 text-primary font-black flex items-center justify-center shrink-0 text-xs">
                          {item.quantity}×
                        </span>
                        <div className="space-y-1 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-extrabold text-slate-900">
                              {item.item_name || item.menu_item_name}
                            </p>
                            {isWeighted && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200 flex items-center gap-1">
                                <Scale size={11} />
                                <span>صنف بالوزن ({unitLabel})</span>
                              </span>
                            )}
                          </div>

                          {item.modifiers && item.modifiers.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {item.modifiers.map((mod: any, mIdx: number) => (
                                <span
                                  key={mod.id || mIdx}
                                  className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-md font-semibold"
                                >
                                  + {mod.modifier_name || mod.name} (
                                  {Number(mod.price_delta) > 0
                                    ? `+${formatEGP(mod.price_delta)}`
                                    : 'مجاني'}
                                  )
                                </span>
                              ))}
                            </div>
                          )}
                          {item.special_instructions && (
                            <p className="text-[11px] text-amber-600 font-bold mt-1">
                              تعليمات: {item.special_instructions}
                            </p>
                          )}

                          {isWeighted && (
                            <div className="mt-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-3">
                              <span className="text-[11px] font-bold text-slate-600">
                                الوزن التقديري المطلوب:{' '}
                                <b className="text-slate-800">
                                  {item.requested_weight ?? item.quantity} {unitLabel}
                                </b>
                              </span>
                              <div className="no-print flex items-center gap-1.5">
                                <label className="text-[11px] font-black text-slate-700">
                                  الوزن الفعلي:
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  placeholder="0.00"
                                  value={actualWeights[item.id] ?? ''}
                                  onChange={(e) =>
                                    setActualWeights((prev) => ({
                                      ...prev,
                                      [item.id]: e.target.value,
                                    }))
                                  }
                                  className="w-24 px-2 py-1 bg-white rounded-lg border border-slate-300 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-primary"
                                />
                                <span className="text-[10px] text-slate-500 font-bold">{unitLabel}</span>
                              </div>
                              {item.actual_weight != null && (
                                <span className="text-[10px] text-emerald-700 font-bold">
                                  (المسجل: {item.actual_weight} {unitLabel})
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="text-left shrink-0 self-end sm:self-start">
                        <span className="font-black text-slate-900">
                          {formatEGP(item.total_price || Number(item.unit_price) * item.quantity)}
                        </span>
                        <span className="block text-[10px] text-slate-400">
                          ({formatEGP(item.unit_price || 0)} / {item.pricing_unit ? unitLabel : 'وحدة'})
                        </span>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Financials & Payment Breakdown */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <h4 className="text-xs font-black text-slate-800 flex items-center gap-2 pb-2 border-b border-slate-100">
              <CreditCard size={16} className="text-blue-600" />
              <span>الملخص المالي وطريقة السداد</span>
            </h4>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between text-slate-600 font-semibold">
                <span>المجموع الفرعي للأصناف:</span>
                <span className="font-bold text-slate-800">
                  {formatEGP(order.subtotal || order.total_amount)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600 font-semibold">
                <span>رسوم التوصيل:</span>
                <span className="font-bold text-slate-800">{formatEGP(order.delivery_fee || 0)}</span>
              </div>
              {Number(order.discount_amount) > 0 && (
                <div className="flex justify-between text-emerald-600 font-bold">
                  <span>الخصم المطبق:</span>
                  <span>- {formatEGP(order.discount_amount)}</span>
                </div>
              )}
              {Boolean(order.preauth_hold_amount && Number(order.preauth_hold_amount) > 0) && (
                <div
                  className={`flex justify-between items-center text-xs font-bold p-2.5 rounded-xl border ${
                    order.is_weight_confirmed
                      ? 'bg-slate-50 text-slate-500 border-slate-200'
                      : 'bg-indigo-50/70 text-indigo-700 border-indigo-100'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Scale
                      size={14}
                      className={order.is_weight_confirmed ? 'text-slate-400' : 'text-indigo-600'}
                    />
                    <span>حجز مسبق لفرق الوزن المتغير (+15%):</span>
                  </span>
                  <span>
                    {order.is_weight_confirmed
                      ? 'تم تحرير الحجز وتحصيل الفعلي فقط'
                      : `+${formatEGP(order.preauth_hold_amount)}`}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-200 flex justify-between items-center text-sm">
                <div>
                  <span className="font-black text-slate-900 block">المبلغ الإجمالي المستحق:</span>
                  {order.is_weight_confirmed ? (
                    <span className="text-[10px] text-emerald-600 font-bold">
                      تم اعتماد المبلغ بعد وزن الأصناف
                    </span>
                  ) : hasWeightedItems ? (
                    <span className="text-[10px] text-amber-600 font-bold">
                      المبلغ تقريبي لحين تأكيد الوزن الفعلي
                    </span>
                  ) : null}
                </div>
                <span className="font-black text-primary text-base">
                  {formatEGP(order.total_amount)}
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-slate-500 font-bold">طريقة الدفع:</span>
                <span className="font-extrabold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800">
                  {order.payment_method === 'COD'
                    ? 'الدفع نقداً عند الاستلام'
                    : 'دفع إلكتروني (بطاقة أو محفظة)'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500 font-bold">حالة السداد:</span>
                <span
                  className={`font-black px-2 py-0.5 rounded-md text-[11px] ${
                    order.is_paid || order.payment_status === 'PAID'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {order.is_paid || order.payment_status === 'PAID'
                    ? 'تم الدفع بنجاح'
                    : 'معلق / تحصيل عند الاستلام'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Cancel Order Confirmation Modal */}
      {showCancelModal && (
        <div className="no-print fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 mx-auto flex items-center justify-center">
              <XCircle size={24} />
            </div>
            <div>
              <h4 className="font-extrabold text-slate-800 text-base">تأكيد إلغاء الطلب</h4>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                هل أنت متأكد من رغبتك في إلغاء الطلب{' '}
                <strong>#{order.order_number || order.id.slice(0, 8).toUpperCase()}</strong>؟
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                تراجع
              </button>
              <button
                type="button"
                disabled={isUpdatingStatus}
                onClick={async () => {
                  setShowCancelModal(false);
                  await handleUpdateStatus('CANCELLED');
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all flex items-center gap-1.5"
              >
                {isUpdatingStatus && <RefreshCw size={14} className="animate-spin" />}
                <span>نعم، إلغاء الطلب</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Contextual Order Emergency Modal */}
      {showEmergencyModal && (
        <OrderEmergencyModal
          order={order}
          isOpen={showEmergencyModal}
          onClose={() => setShowEmergencyModal(false)}
          onOpenTicket={() => {
            setShowEmergencyModal(false);
            if (onNavigateToSupport) {
              onNavigateToSupport();
            }
          }}
        />
      )}
    </div>
  );
};
