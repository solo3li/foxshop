import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bike,
  Car,
  CheckCircle2,
  CheckSquare,
  Copy,
  KeyRound,
  Layers,
  Loader2,
  MapPin,
  Package,
  Power,
  Radar,
  RefreshCw,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  Truck,
  Undo2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../api/client';
import { centrifugo } from '../api/centrifugo';
import type { MerchantFleetActiveOrder, PartnerCaptain } from '../types';
import { FleetLiveMap, formatRelativeSeen } from './FleetLiveMap';

type FleetSubTab = 'dispatch' | 'captains';

interface PendingConfirmAction {
  type: 'assign' | 'batch' | 'unassign';
  orderIds: string[];
  driverProfileId?: string;
  orderNumbersLabel: string;
}

export const MerchantFleetPage: React.FC = () => {
  const { tab: routeFleetTab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const subTab: FleetSubTab = routeFleetTab === 'captains' ? 'captains' : 'dispatch';
  const setSubTab = useCallback(
    (next: FleetSubTab) => {
      navigate(next === 'captains' ? '/fleet/captains' : '/fleet');
    },
    [navigate]
  );
  const [loading, setLoading] = useState(true);
  const [captains, setCaptains] = useState<PartnerCaptain[]>([]);
  const [activeOrders, setActiveOrders] = useState<MerchantFleetActiveOrder[]>([]);
  const [storeInfo, setStoreInfo] = useState<{
    id: string;
    name: string;
    latitude: number | null;
    longitude: number | null;
  } | null>(null);
  const [trackingChannel, setTrackingChannel] = useState<string | null>(null);
  const [maxPerCaptain, setMaxPerCaptain] = useState<number>(5);
  const [isRealtimeLive, setIsRealtimeLive] = useState(false);

  // Dispatch room state
  const [selectedCaptainUserId, setSelectedCaptainUserId] = useState<string | null>(null);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [batchTargetCaptainId, setBatchTargetCaptainId] = useState<string>('');
  const [selectedCaptainByOrder, setSelectedCaptainByOrder] = useState<Record<string, string>>({});
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [orderFilter, setOrderFilter] = useState<'all' | 'unassigned' | 'assigned'>('all');

  // Post-pickup confirmation modal state
  const [confirmAction, setConfirmAction] = useState<PendingConfirmAction | null>(null);
  const [confirmReason, setConfirmReason] = useState('');
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Add captain form state
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [vehicleType, setVehicleType] = useState<'MOTORCYCLE' | 'CAR' | 'BICYCLE'>('MOTORCYCLE');
  const [licensePlate, setLicensePlate] = useState('');
  const [adding, setAdding] = useState(false);
  const [createdCreds, setCreatedCreds] = useState<{
    username: string;
    phone_number: string;
    password?: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadFleet = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const res = await api.getMerchantFleet();
    if (res.data) {
      setCaptains(res.data.captains || []);
      setActiveOrders(res.data.active_orders || []);
      if (res.data.store) setStoreInfo(res.data.store);
      if (res.data.tracking_channel) setTrackingChannel(res.data.tracking_channel);
      if (res.data.max_orders_per_captain) setMaxPerCaptain(res.data.max_orders_per_captain);
    } else if (res.error && !silent) {
      toast.error(res.error);
    }
    if (!silent) setLoading(false);
  }, []);

  useEffect(() => {
    void loadFleet();
  }, [loadFleet]);

  // Isolated Real-Time Centrifugo subscription (tracking:store_<id>)
  useEffect(() => {
    if (!trackingChannel) return;
    centrifugo.connect();
    setIsRealtimeLive(true);

    const unsub = centrifugo.subscribe(trackingChannel, (msg: any) => {
      if (!msg) return;
      const evType = msg.type || msg.event;
      const payload = msg.data || msg;

      if (evType === 'DRIVER_LOCATION' && payload?.driver_id) {
        const drvId = String(payload.driver_id);
        const lat = Number(payload.latitude);
        const lng = Number(payload.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        const tsIso = payload.timestamp
          ? new Date(Number(payload.timestamp) * 1000).toISOString()
          : new Date().toISOString();

        setCaptains((prev) =>
          prev.map((c) =>
            c.user_id === drvId
              ? {
                  ...c,
                  latitude: lat,
                  longitude: lng,
                  heading: Number(payload.heading ?? c.heading ?? 0),
                  speed: Number(payload.speed ?? c.speed ?? 0),
                  last_seen_at: tsIso,
                  is_online: true,
                  active_trips_count:
                    typeof payload.active_trips_count === 'number'
                      ? payload.active_trips_count
                      : c.active_trips_count,
                }
              : c
          )
        );
      } else if (evType === 'FLEET_DISPATCH_UPDATED') {
        void loadFleet(true);
      }
    });

    return () => {
      unsub();
      setIsRealtimeLive(false);
    };
  }, [trackingChannel, loadFleet]);

  // Gentle fallback polling while viewing dispatch radar
  useEffect(() => {
    if (subTab !== 'dispatch') return;
    const timer = window.setInterval(() => {
      void loadFleet(true);
    }, 20000);
    return () => window.clearInterval(timer);
  }, [subTab, loadFleet]);

  const toggleSelectOrder = useCallback((orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  }, []);

  const activeCaptains = useMemo(
    () => captains.filter((c) => c.is_active && !c.is_suspended),
    [captains]
  );

  const selectedBatchCaptain = useMemo(
    () => activeCaptains.find((c) => c.id === batchTargetCaptainId) || null,
    [activeCaptains, batchTargetCaptainId]
  );

  const projectedBatchCount = useMemo(() => {
    if (!selectedBatchCaptain) return selectedOrderIds.length;
    const alreadyOnTarget = activeOrders.filter(
      (o) =>
        selectedOrderIds.includes(o.id) &&
        o.assigned_driver_id === selectedBatchCaptain.user_id
    ).length;
    const currentCount = selectedBatchCaptain.active_trips_count || 0;
    return currentCount + (selectedOrderIds.length - alreadyOnTarget);
  }, [selectedBatchCaptain, selectedOrderIds, activeOrders]);

  const handleAddCaptain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim()) return toast.error('يرجى إدخال رقم هاتف الكابتن.');
    setAdding(true);
    const res = await api.addMerchantCaptain({
      name: name.trim(),
      phone_number: phone.trim(),
      password: password.trim() || undefined,
      vehicle_type: vehicleType,
      license_plate: vehicleType === 'BICYCLE' ? '' : licensePlate.trim(),
    });
    setAdding(false);
    if (res.error || !res.data) return toast.error(res.error || 'تعذر إضافة الكابتن.');
    toast.success(res.data.message || 'تم إضافة الكابتن لأسطول متجرك');
    if (res.data.credentials) setCreatedCreds(res.data.credentials);
    setName('');
    setPhone('');
    setPassword('');
    setLicensePlate('');
    void loadFleet();
  };

  const handleToggleActive = async (c: PartnerCaptain) => {
    setBusyId(c.id);
    const res = await api.updateMerchantCaptain(c.id, { is_active: !c.is_active });
    setBusyId(null);
    if (res.error) return toast.error(res.error);
    toast.success(c.is_active ? 'تم إيقاف الكابتن مؤقتاً' : 'تم إعادة تفعيل الكابتن');
    void loadFleet();
  };

  const handleResetPassword = async (c: PartnerCaptain) => {
    const nextPwd = window.prompt(`أدخل كلمة مرور جديدة للكابتن ${c.name} (6 أحرف على الأقل):`);
    if (!nextPwd) return;
    setBusyId(c.id);
    const res = await api.updateMerchantCaptain(c.id, { password: nextPwd.trim() });
    setBusyId(null);
    if (res.error) return toast.error(res.error);
    toast.success('تم تحديث كلمة مرور الكابتن بنجاح');
  };

  const handleRemoveCaptain = async (c: PartnerCaptain) => {
    if (!window.confirm(`هل تريد فصل الكابتن "${c.name}" عن أسطول متجرك؟`)) return;
    setBusyId(c.id);
    const res = await api.removeMerchantCaptain(c.id);
    setBusyId(null);
    if (res.error) return toast.error(res.error);
    toast.success('تم فصل الكابتن عن المتجر');
    void loadFleet();
  };

  const executeAssignSingle = async (
    order: MerchantFleetActiveOrder,
    driverProfileId: string,
    forceAfterPickup = false,
    reason = ''
  ) => {
    setAssigningId(order.id);
    const res = await api.assignOrderToOwnCaptain(order.id, driverProfileId, {
      force_after_pickup: forceAfterPickup,
      reason,
    });
    setAssigningId(null);
    if (res.status === 409 && res.errorData?.requires_confirmation) {
      setConfirmAction({
        type: 'assign',
        orderIds: [order.id],
        driverProfileId,
        orderNumbersLabel: `#${order.order_number}`,
      });
      setConfirmReason('');
      return;
    }
    if (res.error) return toast.error(res.error);
    toast.success(res.data?.message || 'تم إسناد الطلب للكابتن');
    if (res.data?.warning) toast.warning(res.data.warning);
    setSelectedCaptainByOrder((p) => ({ ...p, [order.id]: '' }));
    void loadFleet(true);
  };

  const handleAssignOrder = async (order: MerchantFleetActiveOrder) => {
    const driverProfileId = selectedCaptainByOrder[order.id];
    if (!driverProfileId) return toast.error('اختر كابتن من أسطولك أولاً.');
    await executeAssignSingle(order, driverProfileId, false, '');
  };

  const executeBatchAssign = async (
    orderIds: string[],
    driverProfileId: string,
    forceAfterPickup = false,
    reason = ''
  ) => {
    setAssigningId('batch');
    const res = await api.batchAssignOwnFleetOrders({
      order_ids: orderIds,
      driver_profile_id: driverProfileId,
      force_after_pickup: forceAfterPickup,
      reason,
    });
    setAssigningId(null);
    if (res.status === 409 && res.errorData?.requires_confirmation) {
      const nums = (res.errorData.picked_up_orders || [])
        .map((x: any) => `#${x.order_number}`)
        .join('، ');
      setConfirmAction({
        type: 'batch',
        orderIds,
        driverProfileId,
        orderNumbersLabel: nums || `${orderIds.length} طلبات`,
      });
      setConfirmReason('');
      return;
    }
    if (res.error) return toast.error(res.error);
    toast.success(res.data?.message || 'تم تجميع وإسناد الطلبات بنجاح');
    if (res.data?.warning) toast.warning(res.data.warning);
    setSelectedOrderIds([]);
    setBatchTargetCaptainId('');
    void loadFleet(true);
  };

  const handleBatchAssign = async () => {
    if (selectedOrderIds.length === 0) return toast.error('حدد طلباً واحداً على الأقل.');
    if (!batchTargetCaptainId) return toast.error('اختر الكابتن المستهدف للتجميع.');
    if (projectedBatchCount > maxPerCaptain) {
      return toast.error(`الحد الأقصى للتحميل على الكابتن الواحد هو ${maxPerCaptain} طلبات.`);
    }
    await executeBatchAssign(selectedOrderIds, batchTargetCaptainId, false, '');
  };

  const executeUnassignOrder = async (
    order: MerchantFleetActiveOrder,
    forceAfterPickup = false,
    reason = ''
  ) => {
    setAssigningId(order.id);
    const res = await api.unassignOwnFleetOrder(order.id, {
      force_after_pickup: forceAfterPickup,
      reason,
    });
    setAssigningId(null);
    if (res.status === 409 && res.errorData?.requires_confirmation) {
      setConfirmAction({
        type: 'unassign',
        orderIds: [order.id],
        orderNumbersLabel: `#${order.order_number}`,
      });
      setConfirmReason('');
      return;
    }
    if (res.error) return toast.error(res.error);
    toast.success(res.data?.message || 'تم سحب الطلب وإعادته للانتظار');
    void loadFleet(true);
  };

  const handleConfirmPostPickup = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    const reason = confirmReason.trim() || 'تأكيد تبديل/سحب يدوي بعد الاستلام من التاجر';
    if (confirmAction.type === 'batch' && confirmAction.driverProfileId) {
      await executeBatchAssign(confirmAction.orderIds, confirmAction.driverProfileId, true, reason);
    } else if (confirmAction.type === 'assign' && confirmAction.driverProfileId) {
      const ord = activeOrders.find((o) => o.id === confirmAction.orderIds[0]);
      if (ord) await executeAssignSingle(ord, confirmAction.driverProfileId, true, reason);
    } else if (confirmAction.type === 'unassign') {
      const ord = activeOrders.find((o) => o.id === confirmAction.orderIds[0]);
      if (ord) await executeUnassignOrder(ord, true, reason);
    }
    setConfirmBusy(false);
    setConfirmAction(null);
    setConfirmReason('');
  };

  const handleRequestOverflow = async (orderId: string) => {
    setAssigningId(orderId);
    const res = await api.requestPlatformDriver(orderId);
    setAssigningId(null);
    if (res.error) return toast.error(res.error);
    toast.success(res.data?.message || 'تم تحويل الطلب لأسطول ناولني');
    void loadFleet(true);
  };

  const onlineCount = captains.filter((c) => c.is_active && c.is_online).length;
  const busyCount = captains.filter(
    (c) => c.is_active && (c.is_busy || (c.active_trips_count || 0) > 0)
  ).length;
  const unassignedCount = activeOrders.filter((o) => !o.assigned_driver_id).length;

  const filteredOrders = useMemo(() => {
    if (orderFilter === 'unassigned') return activeOrders.filter((o) => !o.assigned_driver_id);
    if (orderFilter === 'assigned') return activeOrders.filter((o) => Boolean(o.assigned_driver_id));
    return activeOrders;
  }, [activeOrders, orderFilter]);

  const mapOrderPins = useMemo(
    () =>
      activeOrders.map((o) => ({
        id: o.id,
        order_number: o.order_number,
        customer_name: o.customer_name,
        delivery_address_text: o.delivery_address_text,
        dropoff_lat: o.dropoff_lat,
        dropoff_lng: o.dropoff_lng,
        assigned_driver_name: o.assigned_driver_name,
        is_picked_up: o.is_picked_up,
        delivery_sequence: o.delivery_sequence,
        selected: selectedOrderIds.includes(o.id),
      })),
    [activeOrders, selectedOrderIds]
  );

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full space-y-5 overflow-y-auto" dir="rtl">
      {/* Header + Sub-Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
            <Truck className="w-5 h-5 text-primary" />
            <span>غرفة توزيع ومتابعة أسطول المتجر الخاص</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            تابع كباتنك لحظياً على الخريطة، جمّع حتى {maxPerCaptain} طلبات على كابتن واحد بترتيب مسار تلقائي، بدّل أو اسحب الطلبات، أو حوّل وقت الزحمة لأسطول ناولني.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200 text-xs font-extrabold">
            <button
              type="button"
              onClick={() => setSubTab('dispatch')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition cursor-pointer ${
                subTab === 'dispatch'
                  ? 'bg-white text-primary shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Radar className="w-3.5 h-3.5" />
              <span>التوزيع والرادار الحي</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('captains')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition cursor-pointer ${
                subTab === 'captains'
                  ? 'bg-white text-primary shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>إدارة الكباتن ({captains.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadFleet()}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">تحديث</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 font-bold">إجمالي الكباتن</div>
          <div className="text-2xl font-black text-slate-900 mt-1">{captains.length}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 font-bold">متصلون الآن</div>
          <div className="text-2xl font-black text-emerald-600 mt-1">{onlineCount}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 font-bold">في توصيلة حالياً</div>
          <div className="text-2xl font-black text-blue-600 mt-1">{busyCount}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <div className="text-xs text-slate-500 font-bold">طلبات نشطة للتسليم</div>
          <div className="text-2xl font-black text-primary mt-1">
            {activeOrders.length}
            {unassignedCount > 0 && (
              <span className="mr-2 text-xs font-bold text-amber-600">
                ({unassignedCount} بانتظار التوزيع)
              </span>
            )}
          </div>
        </div>
      </div>

      {subTab === 'dispatch' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Dispatch Column (Orders + Multi-Order Batching + Reassign/Unassign) */}
          <div className="lg:col-span-5 space-y-3">
            {/* Multi-Order SMART_BATCH Action Bar */}
            {selectedOrderIds.length > 0 && (
              <div className="bg-slate-900 text-white p-4 rounded-2xl shadow-md space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-black flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-pink-400" />
                    <span>تجميع متعدد ({selectedOrderIds.length} طلبات محددة)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedOrderIds([])}
                    className="text-[11px] text-slate-300 hover:text-white underline cursor-pointer"
                  >
                    إلغاء التحديد
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={batchTargetCaptainId}
                    onChange={(e) => setBatchTargetCaptainId(e.target.value)}
                    className="flex-1 min-w-[160px] px-2.5 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs font-bold"
                  >
                    <option value="">اختر الكابتن لتحميل المجموعة...</option>
                    {activeCaptains.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} — {c.is_online ? 'متصل' : 'غير متصل'} ({c.active_trips_count || 0}/{maxPerCaptain})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={assigningId === 'batch' || !batchTargetCaptainId || projectedBatchCount > maxPerCaptain}
                    onClick={() => void handleBatchAssign()}
                    className="px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white font-black cursor-pointer disabled:opacity-40"
                  >
                    {assigningId === 'batch' ? 'جاري التحميل...' : 'تجميع وإسناد'}
                  </button>
                </div>

                {selectedBatchCaptain && projectedBatchCount > 3 && projectedBatchCount <= maxPerCaptain && (
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[11px] font-bold">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>تنبيه: الكابتن سيحمل {projectedBatchCount} طلبات معاً (أكثر من 3 قد يزيد وقت التوصيل).</span>
                  </div>
                )}
                {selectedBatchCaptain && projectedBatchCount > maxPerCaptain && (
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[11px] font-bold">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>تجاوز الحد الأقصى ({maxPerCaptain} طلبات للكابتن الواحد) — الإجمالي سيصبح {projectedBatchCount}.</span>
                  </div>
                )}
              </div>
            )}

            {/* Active Orders Card */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-indigo-600" />
                  <span>الطلبات النشطة ({filteredOrders.length})</span>
                </h3>
                <div className="flex items-center gap-1 text-[10px] font-extrabold">
                  {(
                    [
                      { id: 'all', label: `الكل (${activeOrders.length})` },
                      { id: 'unassigned', label: `غير مسند (${unassignedCount})` },
                      { id: 'assigned', label: `مسند (${activeOrders.length - unassignedCount})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setOrderFilter(f.id)}
                      className={`px-2 py-1 rounded-lg border cursor-pointer ${
                        orderFilter === f.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {loading && activeOrders.length === 0 ? (
                <div className="p-10 flex justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-primary" />
                </div>
              ) : filteredOrders.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 font-bold">
                  لا توجد طلبات مطابقة للتصفية حالياً.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                  {filteredOrders.map((ord) => {
                    const isChecked = selectedOrderIds.includes(ord.id);
                    const isAssigned = Boolean(ord.assigned_driver_id);
                    return (
                      <div
                        key={ord.id}
                        className={`p-3.5 space-y-2.5 text-xs transition ${
                          isChecked ? 'bg-pink-50/40' : 'hover:bg-slate-50/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => toggleSelectOrder(ord.id)}
                              className="mt-0.5 text-slate-400 hover:text-primary cursor-pointer shrink-0"
                              title="تحديد للتجميع المتعدد"
                            >
                              {isChecked ? (
                                <CheckSquare className="w-4 h-4 text-primary" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-black text-slate-900">#{ord.order_number}</span>
                                <span className="font-extrabold text-slate-700">{ord.total_amount.toFixed(0)} ج.م</span>
                                {ord.delivery_sequence && isAssigned && (
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-black">
                                    محطة #{ord.delivery_sequence}
                                  </span>
                                )}
                                {ord.is_picked_up && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black">
                                    تم الاستلام (في الطريق)
                                  </span>
                                )}
                              </div>
                              {(ord.customer_name || ord.delivery_address_text) && (
                                <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                  {ord.customer_name}
                                  {ord.delivery_address_text ? ` • ${ord.delivery_address_text}` : ''}
                                </div>
                              )}
                            </div>
                          </div>

                          {isAssigned ? (
                            <button
                              type="button"
                              onClick={() => ord.assigned_driver_id && setSelectedCaptainUserId(ord.assigned_driver_id)}
                              className="shrink-0 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-[10px] inline-flex items-center gap-1 cursor-pointer"
                              title="تحديد الكابتن على الخريطة"
                            >
                              <MapPin className="w-3 h-3" />
                              <span>{ord.assigned_driver_name}</span>
                            </button>
                          ) : (
                            <span className="shrink-0 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-bold text-[10px]">
                              غير مسند
                            </span>
                          )}
                        </div>

                        {/* Single-Order Controls: Assign / Reassign / Unassign / Overflow */}
                        <div className="flex flex-wrap items-center gap-1.5 pr-6">
                          <select
                            value={selectedCaptainByOrder[ord.id] || ''}
                            onChange={(e) =>
                              setSelectedCaptainByOrder((p) => ({ ...p, [ord.id]: e.target.value }))
                            }
                            className="flex-1 min-w-[140px] px-2 py-1.5 rounded-xl border border-slate-200 bg-white text-[11px] font-bold"
                          >
                            <option value="">
                              {isAssigned ? 'تبديل إلى كابتن آخر...' : 'اختر كابتن من أسطولك...'}
                            </option>
                            {activeCaptains
                              .filter((c) => c.user_id !== ord.assigned_driver_id)
                              .map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name} ({c.is_online ? 'متصل' : 'غير متصل'} • {c.active_trips_count || 0}/{maxPerCaptain})
                                </option>
                              ))}
                          </select>

                          <button
                            type="button"
                            disabled={assigningId === ord.id || !selectedCaptainByOrder[ord.id]}
                            onClick={() => void handleAssignOrder(ord)}
                            className="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            {isAssigned ? (
                              <>
                                <ArrowLeftRight className="w-3 h-3" />
                                <span>تبديل</span>
                              </>
                            ) : (
                              <>
                                <Send className="w-3 h-3" />
                                <span>إسناد</span>
                              </>
                            )}
                          </button>

                          {isAssigned ? (
                            <button
                              type="button"
                              disabled={assigningId === ord.id}
                              onClick={() => void executeUnassignOrder(ord, false, '')}
                              className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                              title="سحب الطلب من الكابتن وإعادته لقائمة الانتظار"
                            >
                              <Undo2 className="w-3 h-3" />
                              <span>سحب</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={assigningId === ord.id}
                              onClick={() => void handleRequestOverflow(ord.id)}
                              className="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold cursor-pointer disabled:opacity-40"
                              title="تحويل الطلب لأسطول ناولني (Overflow)"
                            >
                              تحويل لناولني
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Live Map Column */}
          <div className="lg:col-span-7 space-y-3">
            <FleetLiveMap
              captains={captains}
              storePin={storeInfo}
              orderPins={mapOrderPins}
              selectedCaptainUserId={selectedCaptainUserId}
              onSelectCaptain={(c) => setSelectedCaptainUserId(c ? c.user_id : null)}
              onToggleOrderSelect={toggleSelectOrder}
              isRealtimeConnected={isRealtimeLive}
              heightClass="h-[440px] lg:h-[580px]"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Add Captain Form */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-primary" />
              <span>إضافة أو ربط كابتن جديد لمتجرك</span>
            </h3>
            <form onSubmit={handleAddCaptain} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="اسم الكابتن"
                className="px-3 py-2.5 rounded-xl border border-slate-200"
              />
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="رقم الهاتف *"
                className="px-3 py-2.5 rounded-xl border border-slate-200"
              />
              <input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="كلمة المرور (تلقائية لو فارغة)"
                className="px-3 py-2.5 rounded-xl border border-slate-200"
              />
              <select
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value as 'MOTORCYCLE' | 'CAR' | 'BICYCLE')}
                className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white"
              >
                <option value="MOTORCYCLE">دراجة نارية</option>
                <option value="CAR">سيارة</option>
                <option value="BICYCLE">دراجة هوائية</option>
              </select>
              <input
                value={licensePlate}
                onChange={(e) => setLicensePlate(e.target.value)}
                disabled={vehicleType === 'BICYCLE'}
                placeholder="رقم اللوحة (اختياري)"
                className="px-3 py-2.5 rounded-xl border border-slate-200 disabled:bg-slate-50"
              />
              <button
                type="submit"
                disabled={adding}
                className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white font-black cursor-pointer disabled:opacity-50"
              >
                {adding ? 'جاري الإضافة...' : '+ إضافة وتفعيل فوري'}
              </button>
            </form>

            {createdCreds && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 text-emerald-900">
                  <div className="font-black flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>بيانات دخول الكابتن لتطبيق «ناولني كابتن»:</span>
                  </div>
                  <div dir="ltr" className="font-mono font-bold text-left">
                    User: {createdCreds.username} | Phone: {createdCreds.phone_number}
                    {createdCreds.password ? ` | Pass: ${createdCreds.password}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const txt = `بيانات دخول تطبيق كابتن ناولني:\nاسم المستخدم: ${createdCreds.username}\nالموبايل: ${createdCreds.phone_number}${createdCreds.password ? `\nكلمة المرور: ${createdCreds.password}` : ''}`;
                    navigator.clipboard?.writeText(txt);
                    toast.success('تم نسخ بيانات الدخول');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>نسخ البيانات</span>
                </button>
              </div>
            )}
          </div>

          {/* Captains Roster */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900">قائمة كباتن متجرك ({captains.length})</h3>
            </div>
            {loading && captains.length === 0 ? (
              <div className="p-12 flex justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-primary" />
              </div>
            ) : captains.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400 font-bold">
                لم تقم بإضافة أي كابتن بعد. أضف أول سائق من النموذج بالأعلى ليبدأ العمل فوراً.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {captains.map((c) => (
                  <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600">
                        {c.vehicle_type === 'CAR' ? <Car className="w-5 h-5" /> : <Bike className="w-5 h-5" />}
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-black text-sm text-slate-900">{c.name}</span>
                          <span className="text-[11px] font-mono text-slate-400">@{c.username}</span>
                          {c.is_suspended ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                              <ShieldAlert className="w-3 h-3" /> موقوف من الإدارة
                            </span>
                          ) : !c.is_active ? (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold">
                              معطّل مؤقتاً
                            </span>
                          ) : (c.active_trips_count || 0) > 0 || c.is_busy ? (
                            <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">
                              في توصيلة ({c.active_trips_count || 1}/{maxPerCaptain})
                            </span>
                          ) : c.is_online ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                              متصل ومتاح
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
                              غير متصل
                            </span>
                          )}
                        </div>
                        <div className="text-slate-500 mt-0.5">
                          {c.phone_number}
                          {c.license_plate ? ` • لوحة: ${c.license_plate}` : ''} • {c.total_delivered_orders} طلب مكتمل • {formatRelativeSeen(c.last_seen_at)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCaptainUserId(c.user_id);
                          setSubTab('dispatch');
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>الخريطة</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === c.id || c.is_suspended}
                        onClick={() => void handleToggleActive(c)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                          c.is_active
                            ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{c.is_active ? 'إيقاف' : 'تفعيل'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === c.id}
                        onClick={() => void handleResetPassword(c)}
                        className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 cursor-pointer"
                        title="تغيير كلمة المرور"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busyId === c.id}
                        onClick={() => void handleRemoveCaptain(c)}
                        className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white cursor-pointer"
                        title="فصل الكابتن عن المتجر"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Post-Pickup Confirmation Modal (ON_THE_WAY Guard) */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4 text-xs" dir="rtl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-700">
                <div className="w-9 h-9 rounded-xl bg-amber-100 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-amber-600" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">تأكيد تعديل طلب تم استلامه بالفعل</h3>
                  <p className="text-[11px] text-slate-500">الطلب: {confirmAction.orderNumbersLabel}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold leading-relaxed">
              {confirmAction.type === 'unassign'
                ? 'الكابتن الحالي استلم الطلب بالفعل وهو في الطريق (ON_THE_WAY). هل أنت متأكد من سحب الطلب وإعادته لحالة جاهز للاستلام؟'
                : 'الكابتن الحالي استلم الطلب بالفعل وهو في الطريق (ON_THE_WAY). يرجى التأكد من تسليم الطلب يدوياً للكابتن الجديد قبل المتابعة.'}
            </div>

            <div className="space-y-1.5">
              <label className="block font-extrabold text-slate-700">سبب التبديل / السحب (يُسجّل في سجل العمليات):</label>
              <input
                value={confirmReason}
                onChange={(e) => setConfirmReason(e.target.value)}
                placeholder="مثال: عطل دراجة الكابتن وتم التسليم يدوياً..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void handleConfirmPostPickup()}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black cursor-pointer disabled:opacity-50"
              >
                {confirmBusy ? 'جاري التنفيذ...' : 'تأكيد والمتابعة'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
