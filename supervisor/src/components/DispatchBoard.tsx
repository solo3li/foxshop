import React, { useMemo, useState } from 'react';
import {
  Send,
  UserCheck,
  Clock,
  MapPin,
  Store,
  Phone,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Bike,
  Car,
  X,
  Zap,
  Radio,
  Package,
  Crown,
  Users,
  Globe,
  Utensils,
  ShoppingCart,
  Pill,
  Beef,
  Gift,
  ShoppingBag,
} from 'lucide-react';
import { toast } from 'sonner';
import { SECTOR_OPTIONS, type SectorIconKey, type LiveOrderItem, type DriverRadarItem } from '../types';
import { api, normalizeMediaUrl, type DispatchSettingsData } from '../api/client';
import { formatEGP, formatVehicleType } from '../utils/format';
import { DispatchSettingsBar } from './DispatchSettingsBar';

interface DispatchBoardProps {
  orders: LiveOrderItem[];
  drivers: DriverRadarItem[];
  onAssignOrder: (data: {
    order_id?: string;
    order_ids?: string[];
    driver_id?: string;
    driver_ids?: string[];
    mode: 'offer' | 'direct';
    timeout_seconds?: number;
  }) => Promise<{ success: boolean; message: string }>;
  onRefresh: () => void;
}

const SECTOR_ICON_MAP: Record<SectorIconKey, React.ElementType> = {
  globe: Globe,
  utensils: Utensils,
  'shopping-cart': ShoppingCart,
  pill: Pill,
  beef: Beef,
  gift: Gift,
  'shopping-bag': ShoppingBag,
};

export const DispatchBoard: React.FC<DispatchBoardProps> = ({
  orders,
  drivers,
  onAssignOrder,
  onRefresh,
}) => {
  const [sectorFilter, setSectorFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [unassignedOnly, setUnassignedOnly] = useState<boolean>(false);
  const [selectedOrder, setSelectedOrder] = useState<LiveOrderItem | null>(null);
  const [batchOrderIds, setBatchOrderIds] = useState<string[]>([]);
  const [isBatchModalOpen, setIsBatchModalOpen] = useState<boolean>(false);
  const [dispatchCfg, setDispatchCfg] = useState<DispatchSettingsData | null>(null);
  const [batchPreview, setBatchPreview] = useState<{
    detour_km?: number;
    detour_minutes?: number;
    estimated_driver_earnings?: string;
    cod_warning?: string | null;
    stops?: Array<{ order_number: string; restaurant_name: string; pickup_sequence: number; delivery_sequence: number }>;
  } | null>(null);
  const [selectedDriverId, setSelectedDriverId] = useState<string>('');
  const [dispatchMode, setDispatchMode] = useState<'direct' | 'offer'>('direct');
  const [timeoutSeconds, setTimeoutSeconds] = useState<number>(60);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const availableDrivers = useMemo(
    () =>
      drivers
        .filter((d) => d.is_active)
        .sort((a, b) => {
          if (a.is_online && !a.is_busy && (!b.is_online || b.is_busy)) return -1;
          if (b.is_online && !b.is_busy && (!a.is_online || a.is_busy)) return 1;
          return a.cash_in_hand - b.cash_in_hand;
        }),
    [drivers]
  );

  const readyDriversCount = useMemo(
    () => availableDrivers.filter((d) => d.is_online && !d.is_busy).length,
    [availableDrivers]
  );

  const sectorCounts = useMemo(() => {
    const map: Record<string, number> = { ALL: orders.length };
    for (const o of orders) {
      const sec = o.restaurant?.store_type || 'RESTAURANT';
      map[sec] = (map[sec] || 0) + 1;
    }
    return map;
  }, [orders]);

  const statusCounts = useMemo(() => {
    let unassigned = 0;
    let preparing = 0;
    let ready = 0;
    let onTheWay = 0;
    for (const o of orders) {
      if (o.needs_driver) unassigned++;
      if (o.status === 'PREPARING') preparing++;
      if (o.status === 'READY_FOR_PICKUP') ready++;
      if (o.status === 'ON_THE_WAY') onTheWay++;
    }
    return { all: orders.length, unassigned, preparing, ready, onTheWay };
  }, [orders]);

  const filteredOrders = useMemo(
    () =>
      orders.filter((order) => {
        if (unassignedOnly && !order.needs_driver) return false;
        if (statusFilter !== 'ALL' && order.status !== statusFilter) return false;
        if (sectorFilter !== 'ALL') {
          const orderSector = order.restaurant?.store_type || 'RESTAURANT';
          if (orderSector !== sectorFilter) return false;
        }
        return true;
      }),
    [orders, unassignedOnly, statusFilter, sectorFilter]
  );

  const openAssignModal = (order: LiveOrderItem) => {
    setSelectedOrder(order);
    setIsBatchModalOpen(false);
    setBatchPreview(null);
    const firstFree = availableDrivers.find((d) => d.is_online && !d.is_busy && !d.is_over_limit);
    setSelectedDriverId(firstFree ? firstFree.id : availableDrivers[0]?.id || '');
    setActionError(null);
  };

  const toggleBatchOrder = (orderId: string) => {
    setBatchOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId].slice(0, 5)
    );
  };

  const openBatchModal = async () => {
    if (batchOrderIds.length === 0) return;
    const firstOrder = orders.find((o) => o.id === batchOrderIds[0]) || null;
    setSelectedOrder(firstOrder);
    setIsBatchModalOpen(true);
    const firstFree = availableDrivers.find((d) => d.is_online && !d.is_busy && !d.is_over_limit);
    const targetDriverId = firstFree ? firstFree.id : availableDrivers[0]?.id || '';
    setSelectedDriverId(targetDriverId);
    setActionError(null);
    setBatchPreview(null);
    const res = await api.assignOrder({
      order_ids: batchOrderIds,
      driver_id: targetDriverId || undefined,
      mode: dispatchMode,
      preview: true,
    });
    if (res.data) setBatchPreview(res.data);
  };

  const closeAssignModal = () => {
    setSelectedOrder(null);
    setIsBatchModalOpen(false);
    setBatchPreview(null);
    setSelectedDriverId('');
    setActionError(null);
  };

  const handleExecuteDispatch = async () => {
    if (!selectedDriverId) return;
    if (!isBatchModalOpen && !selectedOrder) return;

    setIsSubmitting(true);
    setActionError(null);

    const payload =
      isBatchModalOpen && batchOrderIds.length > 0
        ? { order_ids: batchOrderIds, driver_id: selectedDriverId, mode: dispatchMode, timeout_seconds: timeoutSeconds }
        : { order_id: selectedOrder!.id, driver_id: selectedDriverId, mode: dispatchMode, timeout_seconds: timeoutSeconds };

    const res = await onAssignOrder(payload);

    setIsSubmitting(false);

    if (res.success) {
      toast.success(res.message || 'تم توجيه الطلب بنجاح');
      if (isBatchModalOpen) setBatchOrderIds([]);
      closeAssignModal();
    } else {
      setActionError(res.message);
      toast.error(res.message);
    }
  };

  const handleToggleLargeOrder = async (order: LiveOrderItem) => {
    const res = await api.toggleLargeOrder(order.id, !order.is_large_order, 1);
    if (res.data) {
      toast.success(order.is_large_order ? 'تم إلغاء تصنيف الأوردر الكبير' : 'تم تصنيف الطلب كأوردر كبير');
      onRefresh();
    } else {
      toast.error(res.error || 'تعذر تحديث تصنيف الطلب');
    }
  };

  const handleRemoveAssistant = async (tripId: string, driverId: string) => {
    const res = await api.assignTripTeam(tripId, { remove_assistant_id: driverId });
    if (res.data) {
      toast.success(res.data.message || 'تمت إزالة المساعد');
      onRefresh();
    } else {
      toast.error(res.error || 'تعذر إزالة المساعد');
    }
  };

  const handleAddAssistant = async (tripId: string, driverId: string) => {
    const res = await api.assignTripTeam(tripId, { assistant_ids: [driverId] });
    if (res.data) {
      toast.success(res.data.message || 'تمت إضافة المساعد للرحلة');
      onRefresh();
    } else {
      toast.error(res.error || 'تعذر إضافة المساعد');
    }
  };

  return (
    <div className="space-y-4">
      {/* Global Dispatch Mode & Smart Route Batching Controls (Admin & Supervisor) */}
      <DispatchSettingsBar onSettingsChange={setDispatchCfg} />

      {/* Multi-Order Manual Batch Action Bar */}
      {batchOrderIds.length > 0 && (
        <div className="bg-primary text-white rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-md">
          <div className="text-xs sm:text-sm font-extrabold">
            تم تحديد {batchOrderIds.length} طلبات للتجميع والإسناد لكابتن واحد
            {dispatchCfg && (
              <span className="text-white/80 font-medium ms-2 text-xs">
                (الحد: {dispatchCfg.effective_max_orders ?? dispatchCfg.max_orders_per_driver})
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void openBatchModal()}
              className="px-4 py-1.5 rounded-xl bg-white text-primary text-xs font-black hover:bg-slate-100 cursor-pointer"
            >
              تجميع وإسناد الآن
            </button>
            <button
              type="button"
              onClick={() => setBatchOrderIds([])}
              className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}

      {/* 6-Sector Filtering Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-black text-slate-800">تصفية قطاعات المتاجر:</span>
            <span className="text-[11px] text-slate-500 font-medium hidden sm:inline">
              عرض وإدارة طلبات القطاعات الستة
            </span>
          </div>
          {sectorFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSectorFilter('ALL')}
              className="text-xs text-primary hover:text-primary-dark font-bold underline cursor-pointer"
            >
              عرض جميع القطاعات
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {SECTOR_OPTIONS.map((sec) => {
            const count = sectorCounts[sec.id] || 0;
            const isSelected = sectorFilter === sec.id;
            const SecIcon = SECTOR_ICON_MAP[sec.iconKey];

            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setSectorFilter(sec.id)}
                className={`px-3 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shrink-0 border cursor-pointer ${
                  isSelected
                    ? 'bg-primary text-white border-primary shadow-sm'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                <SecIcon className="w-3.5 h-3.5 shrink-0" />
                <span>{sec.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full font-extrabold ${
                    isSelected ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filters & Actions Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setStatusFilter('ALL');
              setUnassignedOnly(false);
            }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
              statusFilter === 'ALL' && !unassignedOnly
                ? 'bg-primary text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            جميع الطلبات ({statusCounts.all})
          </button>

          <button
            type="button"
            onClick={() => setUnassignedOnly((prev) => !prev)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
              unassignedOnly
                ? 'bg-rose-600 text-white shadow-sm'
                : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
            }`}
          >
            <AlertCircle className="w-3.5 h-3.5" />
            <span>بانتظار كابتن ({statusCounts.unassigned})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('PREPARING');
              setUnassignedOnly(false);
            }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
              statusFilter === 'PREPARING'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            قيد التجهيز ({statusCounts.preparing})
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('READY_FOR_PICKUP');
              setUnassignedOnly(false);
            }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
              statusFilter === 'READY_FOR_PICKUP'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            جاهز للاستلام ({statusCounts.ready})
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('ON_THE_WAY');
              setUnassignedOnly(false);
            }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
              statusFilter === 'ON_THE_WAY'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            في الطريق ({statusCounts.onTheWay})
          </button>
        </div>

        <div className="text-xs text-slate-600 flex items-center gap-2 shrink-0">
          <span>الكباتن الجاهزون للتكليف:</span>
          <span className="font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
            {readyDriversCount} كابتن متاح
          </span>
        </div>
      </div>

      {/* Orders Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filteredOrders.length === 0 ? (
          <div className="col-span-full bg-white border border-slate-200 rounded-3xl p-8 sm:p-12 text-center text-slate-500 shadow-sm">
            <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto mb-3 opacity-70" />
            <h4 className="text-base font-extrabold text-slate-900 mb-1">لا توجد طلبات جارية</h4>
            <p className="text-xs text-slate-500">جميع الطلبات معينة ومحدثة بشكل سليم</p>
          </div>
        ) : (
          filteredOrders.map((order) => {
            const isUnassigned = order.needs_driver;
            const isLongWait = order.elapsed_minutes > 15;
            const sectorMeta =
              SECTOR_OPTIONS.find((s) => s.id === (order.restaurant?.store_type || 'RESTAURANT')) ||
              SECTOR_OPTIONS[1];
            const SectorIcon = SECTOR_ICON_MAP[sectorMeta.iconKey];
            const logoUrl = normalizeMediaUrl(order.restaurant?.logo);

            return (
              <div
                key={order.id}
                className={`bg-white border rounded-2xl p-4 sm:p-5 flex flex-col justify-between transition hover:shadow-md ${
                  isUnassigned
                    ? 'border-rose-300 ring-1 ring-rose-200'
                    : 'border-slate-200 hover:border-slate-300 shadow-sm'
                }`}
              >
                <div>
                  {/* Card Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3 border-b border-slate-100 pb-3">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      {isUnassigned && (
                        <input
                          type="checkbox"
                          checked={batchOrderIds.includes(order.id)}
                          onChange={() => toggleBatchOrder(order.id)}
                          title="تحديد للتجميع في دفعة واحدة"
                          className="w-4 h-4 accent-primary rounded cursor-pointer shrink-0"
                        />
                      )}
                      <span className="font-mono text-sm font-extrabold text-slate-900">#{order.order_number}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          order.status === 'CONFIRMED'
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : order.status === 'PREPARING'
                            ? 'bg-purple-50 text-purple-700 border-purple-200'
                            : order.status === 'READY_FOR_PICKUP'
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : order.status === 'ON_THE_WAY'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {order.status_display}
                      </span>
                    </div>

                    <div
                      className={`flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-lg border ${
                        isLongWait
                          ? 'bg-rose-50 text-rose-700 border-rose-200 font-bold'
                          : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}
                    >
                      <Clock className="w-3 h-3 text-slate-400" />
                      <span>{order.elapsed_minutes} دقيقة</span>
                    </div>
                  </div>

                  {/* Locations: Store -> Customer */}
                  <div className="space-y-2 mb-4 text-xs">
                    {/* Store */}
                    <div className="flex items-start gap-2.5 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                      {logoUrl ? (
                        <img
                          src={logoUrl}
                          alt={order.restaurant.name}
                          className="w-8 h-8 rounded-lg object-cover border border-slate-200 bg-white shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                          <Store className="w-4 h-4 text-amber-600" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-slate-900 truncate">{order.restaurant.name}</span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md border flex items-center gap-1 shrink-0 ${sectorMeta.badgeClass}`}
                          >
                            <SectorIcon className="w-3 h-3" />
                            <span>{sectorMeta.label}</span>
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{order.restaurant.address}</div>
                      </div>
                      {order.restaurant.phone && (
                        <a
                          href={`tel:${order.restaurant.phone}`}
                          className="p-1.5 rounded-lg hover:bg-slate-200 text-sky-700 shrink-0"
                          title="اتصال بالمتجر"
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>

                    {/* Customer */}
                    <div className="flex items-start gap-2.5 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                      <div className="w-8 h-8 rounded-lg bg-primary-50 border border-primary-100 flex items-center justify-center shrink-0">
                        <MapPin className="w-4 h-4 text-primary" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-slate-900 truncate">{order.customer.name}</div>
                        <div className="text-[11px] text-slate-500 truncate">{order.delivery_address.text}</div>
                      </div>
                      {order.customer.phone && (
                        <a
                          href={`tel:${order.customer.phone}`}
                          className="p-1.5 rounded-lg hover:bg-slate-200 text-sky-700 shrink-0"
                          title="اتصال بالعميل"
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Financials & OTP Info */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100 mb-4">
                    <div>
                      <span className="text-slate-500">القيمة: </span>
                      <strong className="text-slate-900">{formatEGP(order.total_amount)}</strong>
                      <span className="text-[10px] text-slate-500 mr-1">({order.payment_method_display})</span>
                    </div>
                    {order.trip?.delivery_otp && (
                      <div className="bg-primary-50 border border-primary-200 px-2 py-0.5 rounded text-[11px] font-mono text-primary font-bold">
                        OTP: {order.trip.delivery_otp}
                      </div>
                    )}
                  </div>

                  {/* Large Order & Team Controls */}
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleLargeOrder(order)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition inline-flex items-center gap-1.5 ${
                        order.is_large_order
                          ? 'bg-blue-50 text-blue-800 border-blue-300'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <Package className="w-3.5 h-3.5" />
                      <span>
                        {order.is_large_order
                          ? `أوردر كبير (${order.required_assistants || 1} مساعد)`
                          : 'تصنيف كأوردر كبير'}
                      </span>
                    </button>
                    {order.needs_manual_assistant_dispatch && (
                      <span className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        <span>يحتاج تعيين مساعد</span>
                      </span>
                    )}
                  </div>

                  {/* Assigned Driver / Pending Offers */}
                  <div className="mb-4">
                    {order.assigned_driver ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl">
                          <div className="flex items-center gap-2 min-w-0">
                            {order.is_large_order ? (
                              <Crown className="w-4 h-4 text-amber-600 shrink-0" />
                            ) : (
                              <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-emerald-900 truncate">
                                {order.is_large_order ? 'القائد: ' : 'الكابتن: '}
                                {order.assigned_driver.name}
                              </div>
                              <div className="text-[10px] text-emerald-700 truncate">
                                {formatVehicleType(
                                  order.assigned_driver.vehicle_type,
                                  order.assigned_driver.vehicle_type_display
                                )}{' '}
                                • {order.assigned_driver.phone_number}
                              </div>
                            </div>
                          </div>
                          {order.assigned_driver.phone_number && (
                            <a
                              href={`tel:${order.assigned_driver.phone_number}`}
                              className="p-1.5 rounded-lg bg-emerald-100 text-emerald-800 hover:bg-emerald-200 shrink-0"
                            >
                              <Phone className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                        {order.assistants && order.assistants.length > 0 && (
                          <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-2 space-y-1">
                            <div className="text-[11px] font-bold text-blue-900 flex items-center gap-1.5">
                              <Users className="w-3.5 h-3.5 text-blue-700" />
                              <span>المساعدون ({order.assistants.length}):</span>
                            </div>
                            {order.assistants.map((a) => (
                              <div
                                key={a.id}
                                className="flex items-center justify-between text-[11px] text-blue-800 bg-white/80 px-2 py-1 rounded-lg"
                              >
                                <span>
                                  {a.name} • <span className="text-blue-600">{a.status_display}</span>
                                </span>
                                {order.trip?.id && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveAssistant(order.trip!.id, a.driver_id)}
                                    className="text-rose-600 hover:text-rose-800 font-bold"
                                  >
                                    إزالة
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        {order.trip?.id && (
                          <select
                            defaultValue=""
                            onChange={(e) => {
                              const val = e.target.value;
                              if (!val) return;
                              e.target.value = '';
                              handleAddAssistant(order.trip!.id, val);
                            }}
                            className="w-full text-[11px] font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
                          >
                            <option value="">+ إضافة كابتن مساعد للرحلة...</option>
                            {drivers
                              .filter(
                                (d) =>
                                  d.is_online &&
                                  !d.is_busy &&
                                  d.id !== order.assigned_driver?.id &&
                                  !(order.assistants || []).some((a) => a.driver_id === d.id)
                              )
                              .map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.name} ({formatVehicleType(d.vehicle_type, d.vehicle_type_display)})
                                </option>
                              ))}
                          </select>
                        )}
                      </div>
                    ) : order.pending_offers_count > 0 ? (
                      <div className="bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl text-xs text-amber-800 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Radio className="w-4 h-4 text-amber-600 animate-spin" />
                          <span className="font-semibold">
                            مرسل لـ {order.pending_offers_count} كابتن (بانتظار الرد)
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-rose-50 border border-rose-200 px-3 py-2 rounded-xl text-xs text-rose-700 font-bold flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>الطلب يحتاج تعيين كابتن فوراً</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Dispatch Button */}
                <button
                  type="button"
                  onClick={() => openAssignModal(order)}
                  className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-sm ${
                    isUnassigned
                      ? 'bg-primary hover:bg-primary-dark text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isUnassigned ? 'تعيين كابتن يدوي فوراً' : 'إعادة توجيه / تغيير الكابتن'}</span>
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Manual Dispatch Modal */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={closeAssignModal}
        >
          <div
            className="bg-white border border-slate-200 rounded-3xl w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl transition-all"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 p-4 sm:p-5 border-b border-slate-100 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <Zap className="w-5 h-5 text-primary shrink-0" />
                  <span className="truncate">
                    {isBatchModalOpen && batchOrderIds.length > 1
                      ? `تجميع وإسناد ${batchOrderIds.length} طلبات لكابتن واحد`
                      : `توجيه وتعيين كابتن للطلب #${selectedOrder.order_number}`}
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {isBatchModalOpen && batchOrderIds.length > 1
                    ? 'ترتيب المحطات تلقائياً حسب أقرب مسار'
                    : `${selectedOrder.restaurant.name} ← ${selectedOrder.customer.name}`}
                </p>
              </div>
              <button
                type="button"
                onClick={closeAssignModal}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 transition shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 flex-1 min-h-0 overflow-y-auto">
              {isBatchModalOpen && batchPreview && (
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-slate-800">
                    <span>زيادة المسار: +{batchPreview.detour_km ?? 0} كم (~{Math.round(batchPreview.detour_minutes ?? 0)} د)</span>
                    <span className="text-primary">إجمالي أرباح الكابتن: {batchPreview.estimated_driver_earnings} ج.م</span>
                  </div>
                  {batchPreview.cod_warning && (
                    <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 font-bold">
                      {batchPreview.cod_warning}
                    </div>
                  )}
                  {batchPreview.stops && batchPreview.stops.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {batchPreview.stops.map((s) => (
                        <div key={s.order_number} className="flex items-center justify-between text-[11px] text-slate-600">
                          <span>#{s.order_number} — {s.restaurant_name}</span>
                          <span className="font-mono font-bold text-slate-800">استلام {s.pickup_sequence} • تسليم {s.delivery_sequence}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">طريقة التعيين:</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setDispatchMode('direct')}
                    className={`p-3 rounded-2xl border text-right transition flex items-start gap-2.5 ${
                      dispatchMode === 'direct'
                        ? 'border-primary bg-primary-50 text-slate-900 shadow-sm'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Zap className={`w-4 h-4 mt-0.5 shrink-0 ${dispatchMode === 'direct' ? 'text-primary' : 'text-slate-400'}`} />
                    <div>
                      <div className="text-xs font-bold">تعيين مباشر وإلزامي</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        يتم تعيين الكابتن فوراً وتكليفه بالطلب مباشرة
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDispatchMode('offer')}
                    className={`p-3 rounded-2xl border text-right transition flex items-start gap-2.5 ${
                      dispatchMode === 'offer'
                        ? 'border-primary bg-primary-50 text-slate-900 shadow-sm'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Radio className={`w-4 h-4 mt-0.5 shrink-0 ${dispatchMode === 'offer' ? 'text-primary' : 'text-slate-400'}`} />
                    <div>
                      <div className="text-xs font-bold">إرسال عرض مع مهلة</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        يصل العرض لتطبيق الكابتن مع عداد زمني للقبول
                      </div>
                    </div>
                  </button>
                </div>

                {dispatchMode === 'offer' && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs">
                    <span className="font-bold text-slate-700">مهلة قبول العرض (ثانية):</span>
                    <input
                      type="number"
                      min={15}
                      max={300}
                      value={timeoutSeconds}
                      onChange={(e) => setTimeoutSeconds(Math.max(15, Number(e.target.value) || 60))}
                      className="w-20 px-2 py-1 rounded-lg border border-slate-200 bg-white text-center font-mono font-bold"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  اختر الكابتن المطلوب ({availableDrivers.length} كابتن نشط):
                </label>
                <div className="space-y-2 max-h-56 overflow-y-auto pl-1">
                  {availableDrivers.map((driver) => {
                    const isSelected = selectedDriverId === driver.id;
                    return (
                      <div
                        key={driver.id}
                        onClick={() => setSelectedDriverId(driver.id)}
                        className={`p-3 rounded-xl border cursor-pointer transition flex items-center justify-between ${
                          isSelected
                            ? 'bg-primary-50 border-primary text-slate-900 shadow-sm'
                            : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                              driver.is_online && !driver.is_busy
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : driver.is_busy
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : 'bg-slate-100 text-slate-500 border border-slate-200'
                            }`}
                          >
                            {driver.vehicle_type === 'CAR' ? <Car className="w-4 h-4" /> : <Bike className="w-4 h-4" />}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold flex items-center gap-2 flex-wrap">
                              <span className="truncate">{driver.name}</span>
                              {driver.is_online && !driver.is_busy ? (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> متاح
                                </span>
                              ) : driver.is_busy ? (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> مشغول
                                </span>
                              ) : (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
                                  أوفلاين
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {driver.phone_number} • {formatVehicleType(driver.vehicle_type, driver.vehicle_type_display)}
                            </div>
                          </div>
                        </div>

                        <div className="text-left shrink-0 mr-2">
                          <div
                            className={`text-xs font-extrabold ${
                              driver.is_over_limit ? 'text-rose-600' : 'text-slate-800'
                            }`}
                          >
                            {formatEGP(driver.cash_in_hand)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {driver.is_over_limit ? 'مديونية مرتفعة' : 'كاش بيده'}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {actionError && (
                <div className="p-3 rounded-xl text-xs font-bold bg-rose-50 text-rose-800 border border-rose-200">
                  {actionError}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 p-4 sm:p-5 border-t border-slate-100 bg-slate-50/50 shrink-0">
              <button
                type="button"
                onClick={closeAssignModal}
                className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleExecuteDispatch}
                disabled={!selectedDriverId || isSubmitting}
                className="px-6 py-2.5 rounded-xl text-xs font-bold bg-primary hover:bg-primary-dark disabled:opacity-50 text-white transition flex items-center gap-2 shadow-sm"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSubmitting ? 'جاري الإرسال...' : 'تأكيد وإرسال التكليف'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DispatchBoard;
