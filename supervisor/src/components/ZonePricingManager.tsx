import React, { useState, useEffect, useMemo } from 'react';
import {
  Sliders,
  Save,
  Calculator,
  RefreshCw,
  ShieldCheck,
  Truck,
  Percent,
  Receipt,
  Flame,
  Users,
  MapPin,
  Plus,
  Trash2,
  Link2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  ZonePricingItem,
  ZoneCurrencyOption,
  ZoneSupervisorOption,
  ZoneMapStorePin,
} from '../types';
import { formatEGP } from '../utils/format';
import { ConfirmDialog } from './ConfirmDialog';
import { ZonePolygonMap, isPointInPolygon } from './ZonePolygonMap';

interface ZonePricingManagerProps {
  onNotify?: (message: string, type: 'success' | 'error' | 'info') => void;
  canEdit?: boolean;
}

type InnerTab = 'map' | 'pricing';

function makeEmptyZoneDraft(defaultCurrency = 'EGP'): ZonePricingItem {
  return {
    id: '__NEW__',
    name: '',
    city: 'القاهرة',
    currency: defaultCurrency,
    is_active: true,
    polygon_coordinates: [],
    stores_count: 0,
    orders_count: 0,
    operational_zone_id: null,
    operational_zone_code: null,
    operational_zone_drivers_count: 0,
    supervisor_ids: [],
    base_delivery_fee: 15,
    base_distance_km: 3,
    per_km_fee: 1.5,
    max_delivery_fee: 35,
    min_order_amount: 150,
    driver_base_fee: 20,
    driver_base_distance_km: 3,
    driver_per_km_fee: 2.5,
    driver_min_earnings: 20,
    driver_max_earnings: 45,
    subsidy_enabled: true,
    subsidy_min_order_subtotal: 100,
    subsidy_max_commission_share_percent: 40,
    customer_min_delivery_fee: 0,
    max_subsidy_amount: 20,
    protect_platform_coupon_margin: true,
    service_fee_fixed: 0,
    service_fee_percent: 0,
    service_fee_max: 15,
    driver_assistant_fee: 15,
    heavy_order_fee_per_assistant: 15,
    return_trip_payout_percent: 100,
    return_trip_min_earnings: 15,
    is_manual_surge_active: false,
    manual_surge_percent: 20,
    is_auto_surge_enabled: true,
    auto_surge_percent: 25,
    auto_surge_threshold_ratio: 2,
  };
}

export function ZonePricingManager({ onNotify, canEdit = true }: ZonePricingManagerProps) {
  const [zones, setZones] = useState<ZonePricingItem[]>([]);
  const [currencies, setCurrencies] = useState<ZoneCurrencyOption[]>([
    { code: 'EGP', name: 'جنيه مصري', symbol: 'ج.م' },
  ]);
  const [supervisors, setSupervisors] = useState<ZoneSupervisorOption[]>([]);
  const [stores, setStores] = useState<ZoneMapStorePin[]>([]);
  const [defaultComm, setDefaultComm] = useState(15);

  const [selectedZoneId, setSelectedZoneId] = useState<string>('');
  const [isCreating, setIsCreating] = useState(false);
  const [innerTab, setInnerTab] = useState<InnerTab>('map');
  const [draft, setDraft] = useState<ZonePricingItem | null>(null);
  const [autoAssignOnCreate, setAutoAssignOnCreate] = useState(true);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncingStores, setSyncingStores] = useState(false);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [disableFallbackMsg, setDisableFallbackMsg] = useState<string | null>(null);

  // Live Preview Simulator inputs
  const [simSubtotal, setSimSubtotal] = useState(150);
  const [simDistanceKm, setSimDistanceKm] = useState(2.5);
  const [simCommRate, setSimCommRate] = useState(15);
  const [simPlatformCoupon, setSimPlatformCoupon] = useState(0);
  const [simAssistants, setSimAssistants] = useState(0);
  const [simApplySurge, setSimApplySurge] = useState(false);

  const loadZones = async (preferredZoneId?: string) => {
    setLoading(true);
    const res = await api.getZonePricing();
    if (res.data) {
      const nextZones = res.data.zones || [];
      setZones(nextZones);
      if (res.data.currencies?.length) setCurrencies(res.data.currencies);
      setSupervisors(res.data.supervisors || []);
      setStores(res.data.stores || []);
      const comm = res.data.default_commission_percent ?? 15;
      setDefaultComm(comm);
      setSimCommRate(comm);

      const targetId =
        preferredZoneId && nextZones.some((z) => z.id === preferredZoneId)
          ? preferredZoneId
          : selectedZoneId && nextZones.some((z) => z.id === selectedZoneId)
          ? selectedZoneId
          : nextZones[0]?.id || '';
      setSelectedZoneId(targetId);
      setIsCreating(false);
      const matched = nextZones.find((z) => z.id === targetId) || null;
      setDraft(matched ? { ...matched, polygon_coordinates: [...(matched.polygon_coordinates || [])], supervisor_ids: [...(matched.supervisor_ids || [])] } : null);
    } else {
      onNotify?.(res.error || 'تعذر تحميل بيانات المناطق والتسعير', 'error');
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadZones();
  }, []);

  const handleSelectZone = (zoneId: string) => {
    setIsCreating(false);
    setDisableFallbackMsg(null);
    setSelectedZoneId(zoneId);
    const matched = zones.find((z) => z.id === zoneId) || null;
    setDraft(
      matched
        ? {
            ...matched,
            polygon_coordinates: [...(matched.polygon_coordinates || [])],
            supervisor_ids: [...(matched.supervisor_ids || [])],
          }
        : null,
    );
  };

  const handleStartCreate = () => {
    setIsCreating(true);
    setDisableFallbackMsg(null);
    setInnerTab('map');
    setAutoAssignOnCreate(true);
    setDraft(makeEmptyZoneDraft(currencies[0]?.code || 'EGP'));
  };

  const handleCancelCreate = () => {
    setIsCreating(false);
    const fallback = zones.find((z) => z.id === selectedZoneId) || zones[0] || null;
    setDraft(
      fallback
        ? {
            ...fallback,
            polygon_coordinates: [...(fallback.polygon_coordinates || [])],
            supervisor_ids: [...(fallback.supervisor_ids || [])],
          }
        : null,
    );
  };

  const updateField = <K extends keyof ZonePricingItem>(key: K, value: ZonePricingItem[K]) => {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const toggleSupervisor = (supId: string) => {
    if (!canEdit || !draft) return;
    const exists = draft.supervisor_ids.includes(supId);
    updateField(
      'supervisor_ids',
      exists ? draft.supervisor_ids.filter((id) => id !== supId) : [...draft.supervisor_ids, supId],
    );
  };

  const handleSave = async () => {
    if (!draft || !canEdit) return;
    if (!draft.name.trim()) {
      onNotify?.('يرجى إدخال اسم المنطقة', 'error');
      setInnerTab('map');
      return;
    }
    if (!draft.city.trim()) {
      onNotify?.('يرجى إدخال اسم المدينة', 'error');
      setInnerTab('map');
      return;
    }
    if (draft.polygon_coordinates.length > 0 && draft.polygon_coordinates.length < 3) {
      onNotify?.('يجب رسم 3 نقاط على الأقل لتكوين مضلع صالح أو مسح النقاط', 'error');
      setInnerTab('map');
      return;
    }

    const commonPayload = {
      name: draft.name.trim(),
      city: draft.city.trim(),
      currency: draft.currency,
      is_active: draft.is_active,
      polygon_coordinates: draft.polygon_coordinates,
      supervisor_ids: draft.supervisor_ids,
      base_delivery_fee: draft.base_delivery_fee,
      base_distance_km: draft.base_distance_km,
      per_km_fee: draft.per_km_fee,
      max_delivery_fee: draft.max_delivery_fee,
      min_order_amount: draft.min_order_amount,
      driver_base_fee: draft.driver_base_fee,
      driver_base_distance_km: draft.driver_base_distance_km,
      driver_per_km_fee: draft.driver_per_km_fee,
      driver_min_earnings: draft.driver_min_earnings,
      driver_max_earnings: draft.driver_max_earnings,
      subsidy_enabled: draft.subsidy_enabled,
      subsidy_min_order_subtotal: draft.subsidy_min_order_subtotal,
      subsidy_max_commission_share_percent: draft.subsidy_max_commission_share_percent,
      customer_min_delivery_fee: draft.customer_min_delivery_fee,
      max_subsidy_amount: draft.max_subsidy_amount,
      protect_platform_coupon_margin: draft.protect_platform_coupon_margin,
      service_fee_fixed: draft.service_fee_fixed,
      service_fee_percent: draft.service_fee_percent,
      service_fee_max: draft.service_fee_max,
      driver_assistant_fee: draft.driver_assistant_fee,
      heavy_order_fee_per_assistant: draft.heavy_order_fee_per_assistant,
      return_trip_payout_percent: draft.return_trip_payout_percent,
      return_trip_min_earnings: draft.return_trip_min_earnings,
      is_manual_surge_active: draft.is_manual_surge_active,
      manual_surge_percent: draft.manual_surge_percent,
      is_auto_surge_enabled: draft.is_auto_surge_enabled,
      auto_surge_percent: draft.auto_surge_percent,
      auto_surge_threshold_ratio: draft.auto_surge_threshold_ratio,
    };

    setSaving(true);
    if (isCreating) {
      const res = await api.createZonePricing({
        ...commonPayload,
        auto_assign_stores: autoAssignOnCreate,
      });
      setSaving(false);
      if (res.data) {
        onNotify?.(res.data.message || 'تم إنشاء المنطقة بنجاح', 'success');
        await loadZones(res.data.zone.id);
      } else {
        onNotify?.(res.error || 'فشل إنشاء المنطقة', 'error');
      }
      return;
    }

    const res = await api.updateZonePricing({
      zone_id: draft.id,
      ...commonPayload,
    });
    setSaving(false);

    if (res.data) {
      const updated = res.data.zone;
      setZones((prev) => prev.map((z) => (z.id === updated.id ? updated : z)));
      setDraft({
        ...updated,
        polygon_coordinates: [...(updated.polygon_coordinates || [])],
        supervisor_ids: [...(updated.supervisor_ids || [])],
      });
      setDisableFallbackMsg(null);
      onNotify?.(res.data.message || 'تم حفظ بيانات وتسعير المنطقة بنجاح', 'success');
    } else {
      onNotify?.(res.error || 'فشل حفظ المنطقة', 'error');
    }
  };

  const handleSyncStores = async () => {
    if (!draft || isCreating || !canEdit) return;
    if (draft.polygon_coordinates.length < 3) {
      onNotify?.('ارسم مضلعاً من 3 نقاط على الأقل واحفظه أولاً', 'error');
      return;
    }
    setSyncingStores(true);
    const res = await api.syncZoneStores(draft.id, false);
    setSyncingStores(false);
    if (res.data) {
      onNotify?.(res.data.message, 'success');
      await loadZones(draft.id);
    } else {
      onNotify?.(res.error || 'فشل ربط المتاجر بالمنطقة', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!draft || isCreating || !canEdit) return;
    setDeleting(true);
    const res = await api.deleteZonePricing(draft.id);
    setDeleting(false);
    setDeleteDialogOpen(false);
    if (res.status === 409) {
      const msg =
        res.error ||
        'لا يمكن حذف المنطقة لارتباطها بمتاجر أو طلبات سابقة — يمكنك تعطيلها بدلاً من الحذف.';
      setDisableFallbackMsg(msg);
      onNotify?.(msg, 'error');
      return;
    }
    if (res.data) {
      onNotify?.(res.data.message || 'تم حذف المنطقة بنجاح', 'success');
      await loadZones();
    } else {
      onNotify?.(res.error || 'تعذر حذف المنطقة', 'error');
    }
  };

  const handleDisableZone = async () => {
    if (!draft || isCreating || !canEdit) return;
    setSaving(true);
    const res = await api.updateZonePricing({ zone_id: draft.id, is_active: false });
    setSaving(false);
    if (res.data) {
      const updated = res.data.zone;
      setZones((prev) => prev.map((z) => (z.id === updated.id ? updated : z)));
      setDraft({
        ...updated,
        polygon_coordinates: [...(updated.polygon_coordinates || [])],
        supervisor_ids: [...(updated.supervisor_ids || [])],
      });
      setDisableFallbackMsg(null);
      onNotify?.('تم تعطيل المنطقة بنجاح مع الحفاظ على سجل المتاجر والطلبات', 'success');
    } else {
      onNotify?.(res.error || 'تعذر تعطيل المنطقة', 'error');
    }
  };

  const otherZoneOutlines = useMemo(
    () =>
      zones
        .filter((z) => isCreating || z.id !== draft?.id)
        .filter((z) => (z.polygon_coordinates || []).length >= 3)
        .map((z) => ({
          id: z.id,
          name: z.name,
          coordinates: z.polygon_coordinates,
        })),
    [zones, draft?.id, isCreating],
  );

  const insideStoresCount = useMemo(() => {
    if (!draft || draft.polygon_coordinates.length < 3) return 0;
    return stores.filter((s) => isPointInPolygon(s.latitude, s.longitude, draft.polygon_coordinates)).length;
  }, [draft?.polygon_coordinates, stores]);

  const preview = useMemo(() => {
    if (!draft) return null;
    const subtotal = Math.max(0, Number(simSubtotal) || 0);
    const dist = Math.max(0, Number(simDistanceKm) || 0);
    const commRate = Math.max(0, Number(simCommRate) || 0);
    const coupon = Math.max(0, Number(simPlatformCoupon) || 0);

    const estComm = Math.round(subtotal * (commRate / 100) * 100) / 100;
    const surgePct = simApplySurge ? Math.min(100, draft.manual_surge_percent) : 0;
    const surgeMult = 1 + surgePct / 100;

    const custExtra = Math.max(0, dist - draft.base_distance_km);
    const rawCustomerFee = Math.round(
      Math.min((draft.base_delivery_fee + custExtra * draft.per_km_fee) * surgeMult, draft.max_delivery_fee),
    );

    const rawService = draft.service_fee_fixed + subtotal * (draft.service_fee_percent / 100);
    const serviceFee =
      Math.round((draft.service_fee_max > 0 ? Math.min(rawService, draft.service_fee_max) : rawService) * 100) / 100;

    const drvExtra = Math.max(0, dist - draft.driver_base_distance_km);
    const drvRaw = (draft.driver_base_fee + drvExtra * draft.driver_per_km_fee) * surgeMult;
    const drvClamped = Math.min(
      draft.driver_max_earnings >= draft.driver_min_earnings
        ? draft.driver_max_earnings
        : Math.max(draft.driver_min_earnings, drvRaw),
      Math.max(draft.driver_min_earnings, drvRaw),
    );
    const driverPayout = Math.round(drvClamped);

    const assistantsCount = Math.max(0, Math.min(3, Number(simAssistants) || 0));
    const heavyOrderFee = Math.round(draft.heavy_order_fee_per_assistant * assistantsCount * 100) / 100;
    const assistantPayout = Math.round(draft.driver_assistant_fee * assistantsCount * 100) / 100;
    const totalFleetPayout = driverPayout + assistantPayout;
    const netFleetGap = Math.max(0, totalFleetPayout - heavyOrderFee);

    const returnDriverPayout = Math.max(
      draft.return_trip_min_earnings,
      Math.round(driverPayout * (draft.return_trip_payout_percent / 100)),
    );

    let finalCustomerFee = Math.max(draft.customer_min_delivery_fee, rawCustomerFee);
    if (draft.subsidy_enabled && subtotal >= draft.subsidy_min_order_subtotal && subtotal > 0) {
      const couponDed = draft.protect_platform_coupon_margin ? coupon : 0;
      const commPool = Math.max(0, estComm - couponDed);
      const rawMaxSub = Math.round(commPool * (draft.subsidy_max_commission_share_percent / 100));
      const maxSubsidy = draft.max_subsidy_amount > 0 ? Math.min(rawMaxSub, draft.max_subsidy_amount) : rawMaxSub;
      const effectiveMinFee =
        draft.max_subsidy_amount > 0
          ? Math.max(draft.customer_min_delivery_fee, netFleetGap - draft.max_subsidy_amount)
          : draft.customer_min_delivery_fee;
      const subsidizedFee = Math.max(effectiveMinFee, netFleetGap - maxSubsidy);
      const rawCoversFleet = (estComm + rawCustomerFee + serviceFee - couponDed) >= netFleetGap;
      finalCustomerFee = rawCoversFleet
        ? Math.max(effectiveMinFee, Math.min(rawCustomerFee, subsidizedFee))
        : Math.max(effectiveMinFee, subsidizedFee);
    } else if (subtotal > 0 || coupon > 0) {
      const netBefore = estComm + finalCustomerFee + serviceFee + heavyOrderFee - coupon;
      if (netBefore < totalFleetPayout) {
        const netNonDel = Math.max(0, estComm + serviceFee - coupon);
        finalCustomerFee = Math.max(draft.customer_min_delivery_fee, Math.min(netFleetGap, Math.max(finalCustomerFee, Math.round(netFleetGap - netNonDel))));
      }
    }

    const deliverySubsidy = Math.max(0, totalFleetPayout - finalCustomerFee - heavyOrderFee);
    const netMargin =
      Math.round((estComm + finalCustomerFee + serviceFee + heavyOrderFee - totalFleetPayout - coupon) * 100) / 100;

    return {
      estComm,
      rawCustomerFee,
      finalCustomerFee,
      serviceFee,
      heavyOrderFee,
      assistantPayout,
      returnDriverPayout,
      driverPayout,
      deliverySubsidy,
      netMargin,
    };
  }, [draft, simSubtotal, simDistanceKm, simCommRate, simPlatformCoupon, simAssistants, simApplySurge]);

  const numInput = (label: string, key: keyof ZonePricingItem, step = '0.5', suffix?: string) => (
    <label className="block space-y-1">
      <span className="text-[11px] font-semibold text-slate-600">{label}</span>
      <div className="relative">
        <input
          type="number"
          step={step}
          min={0}
          disabled={!canEdit}
          value={draft ? Number(draft[key]) : 0}
          onChange={(e) => updateField(key, (e.target.value === '' ? 0 : Number(e.target.value)) as never)}
          className={`w-full py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-60 disabled:cursor-not-allowed ${
            suffix ? 'pl-10 pr-3' : 'px-3'
          }`}
        />
        {suffix && (
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-semibold pointer-events-none">
            {suffix}
          </span>
        )}
      </div>
    </label>
  );

  return (
    <div className="space-y-4" dir="rtl">
      {/* Top Zones Selector & Create Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-slate-900 text-base">إدارة المناطق والتسعير</h2>
              <p className="text-xs text-slate-500">
                إنشاء وتعديل مناطق التوصيل والمضلعات الجغرافية ومزامنتها تلقائياً مع مناطق التشغيل والمشرفين ({defaultComm}% عمولة افتراضية)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadZones()}
              className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
              title="تحديث المناطق"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={handleStartCreate}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة منطقة جديدة</span>
              </button>
            )}
          </div>
        </div>

        {/* Zones pills */}
        {zones.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
            {zones.map((z) => {
              const active = !isCreating && z.id === selectedZoneId;
              return (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => handleSelectZone(z.id)}
                  className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                    active
                      ? 'bg-primary text-white border-primary shadow-sm shadow-primary/20'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      z.is_active ? (active ? 'bg-emerald-300' : 'bg-emerald-500') : 'bg-slate-400'
                    }`}
                  />
                  <span>{z.name}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${active ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-600'}`}>
                    {z.currency}
                  </span>
                  <span className={`text-[10px] ${active ? 'text-white/90' : 'text-slate-500'}`}>
                    {z.stores_count} متجر
                  </span>
                  {z.is_manual_surge_active && (
                    <Flame className={`w-3.5 h-3.5 ${active ? 'text-amber-200' : 'text-rose-500'}`} />
                  )}
                </button>
              );
            })}
            {isCreating && (
              <span className="px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-bold flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" />
                <span>منطقة جديدة (غير محفوظة)</span>
                <button type="button" onClick={handleCancelCreate} className="hover:text-rose-600 mr-1 cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Main Editor Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-5 shadow-sm space-y-5">
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-500">جاري تحميل بيانات المناطق...</div>
        ) : !draft ? (
          <div className="py-12 text-center space-y-3">
            <p className="text-xs text-slate-500">لا توجد مناطق توصيل مسجلة حالياً.</p>
            {canEdit && (
              <button
                type="button"
                onClick={handleStartCreate}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة أول منطقة</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Inner Sub-tabs + Save / Delete Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-1.5 sm:gap-2 bg-slate-100 p-1 rounded-xl w-full sm:w-fit max-w-full overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setInnerTab('map')}
                  className={`px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 flex-1 sm:flex-initial ${
                    innerTab === 'map' ? 'bg-white text-primary shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span>البيانات والخريطة والمشرفين</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInnerTab('pricing')}
                  className={`px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 flex-1 sm:flex-initial ${
                    innerTab === 'pricing' ? 'bg-white text-primary shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5 shrink-0" />
                  <span>التسعير والذروة ومحاكي الربحية</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canEdit ? (
                  <>
                    {!isCreating && (
                      <button
                        type="button"
                        onClick={() => setDeleteDialogOpen(true)}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف المنطقة</span>
                      </button>
                    )}
                    {isCreating && (
                      <button
                        type="button"
                        onClick={handleCancelCreate}
                        className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                      >
                        إلغاء
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSave()}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-dark disabled:opacity-50 text-white text-xs font-bold shadow-sm cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      <span>{saving ? 'جاري الحفظ...' : isCreating ? 'إنشاء المنطقة ومزامنتها' : 'حفظ التعديلات'}</span>
                    </button>
                  </>
                ) : (
                  <span className="text-[11px] font-bold px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200">
                    للعرض فقط — التعديل لمدير العمليات والأدمن
                  </span>
                )}
              </div>
            </div>

            {disableFallbackMsg && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="font-bold text-amber-900">{disableFallbackMsg}</span>
                {canEdit && draft.is_active && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDisableZone()}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
                  >
                    تعطيل المنطقة بدلاً من الحذف
                  </button>
                )}
              </div>
            )}

            {/* TAB 1: Metadata, Operational Sync, Supervisors & Polygon Map */}
            {innerTab === 'map' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-slate-600">اسم المنطقة / النطاق *</span>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={draft.name}
                      onChange={(e) => updateField('name', e.target.value)}
                      placeholder="مثال: التجمع الخامس"
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 disabled:opacity-60"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-slate-600">المدينة *</span>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={draft.city}
                      onChange={(e) => updateField('city', e.target.value)}
                      placeholder="مثال: القاهرة"
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 disabled:opacity-60"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-slate-600">العملة</span>
                    <select
                      disabled={!canEdit}
                      value={draft.currency}
                      onChange={(e) => updateField('currency', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 disabled:opacity-60"
                    >
                      {currencies.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex flex-col justify-end">
                    <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer text-xs font-bold text-slate-800">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={draft.is_active}
                        onChange={(e) => updateField('is_active', e.target.checked)}
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 disabled:opacity-60"
                      />
                      <span>{draft.is_active ? 'المنطقة مفعّلة للتوصيل' : 'المنطقة معطّلة مؤقتاً'}</span>
                    </label>
                  </div>
                </div>

                {/* Linked Stats & Auto-assign Stores Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
                  <div className="flex flex-wrap items-center gap-3 font-semibold text-slate-700">
                    {!isCreating && (
                      <>
                        <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200">
                          المتاجر المرتبطة: <strong>{draft.stores_count}</strong>
                        </span>
                        <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200">
                          الطلبات التاريخية: <strong>{draft.orders_count}</strong>
                        </span>
                        {draft.operational_zone_code ? (
                          <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800">
                            منطقة تشغيل متزامنة: <strong className="font-mono">{draft.operational_zone_code}</strong> ({draft.operational_zone_drivers_count ?? 0} كابتن)
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
                            سيتم إنشاء منطقة تشغيل متزامنة عند الحفظ
                          </span>
                        )}
                      </>
                    )}
                    {isCreating && (
                      <label className="flex items-center gap-2 cursor-pointer font-bold text-emerald-800">
                        <input
                          type="checkbox"
                          checked={autoAssignOnCreate}
                          onChange={(e) => setAutoAssignOnCreate(e.target.checked)}
                          className="rounded border-emerald-400 text-emerald-600"
                        />
                        <span>ربط المتاجر النشطة داخل المضلع تلقائياً عند الإنشاء ({insideStoresCount} متجر حالياً)</span>
                      </label>
                    )}
                  </div>

                  {!isCreating && canEdit && (
                    <button
                      type="button"
                      disabled={syncingStores || draft.polygon_coordinates.length < 3}
                      onClick={() => void handleSyncStores()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>
                        {syncingStores
                          ? 'جاري الربط...'
                          : `ربط المتاجر داخل المضلع تلقائياً (${insideStoresCount})`}
                      </span>
                    </button>
                  )}
                </div>

                {/* Interactive Leaflet Polygon Map */}
                <ZonePolygonMap
                  coordinates={draft.polygon_coordinates}
                  onChange={(coords) => updateField('polygon_coordinates', coords)}
                  otherZones={otherZoneOutlines}
                  stores={stores}
                  canEdit={canEdit}
                />

                {/* Assigned Supervisors */}
                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-primary shrink-0" />
                      <span>المشرفون المسؤولون عن المنطقة (مزامنة مع منطقة التشغيل)</span>
                    </h4>
                    <span className="text-[11px] font-semibold text-slate-500 shrink-0">
                      محدد: {draft.supervisor_ids.length}
                    </span>
                  </div>
                  {supervisors.length === 0 ? (
                    <p className="text-xs text-slate-400">لا يوجد مشرفون نشطون متاحون حالياً.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {supervisors.map((sup) => {
                        const selected = draft.supervisor_ids.includes(sup.id);
                        return (
                          <button
                            key={sup.id}
                            type="button"
                            disabled={!canEdit}
                            onClick={() => toggleSupervisor(sup.id)}
                            className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                              selected
                                ? 'bg-primary text-white border-primary shadow-sm'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {sup.name} <span className={`text-[10px] ${selected ? 'text-white/80' : 'text-slate-400'}`}>({sup.role_display})</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: Pricing, Surge & Live Profitability Simulator */}
            {innerTab === 'pricing' && (
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
                <div className="xl:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/40 space-y-3">
                    <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                      <Receipt className="w-4 h-4 text-primary" />
                      <span>رسوم التوصيل الأساسية للعميل</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {numInput('الرسوم الأساسية', 'base_delivery_fee', '0.5', 'ج.م')}
                      {numInput('المسافة الأساسية', 'base_distance_km', '0.5', 'كم')}
                      {numInput('سعر الكم الإضافي', 'per_km_fee', '0.25', 'ج.م')}
                      {numInput('الحد الأقصى للعميل', 'max_delivery_fee', '1', 'ج.م')}
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl border border-blue-200 bg-blue-50/30 space-y-3">
                    <h4 className="text-xs font-extrabold text-blue-900 flex items-center gap-1.5">
                      <Truck className="w-4 h-4 text-blue-600" />
                      <span>أجر الكابتن المستقل (داخلي)</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {numInput('أجر الكابتن الأساسي', 'driver_base_fee', '1', 'ج.م')}
                      {numInput('المسافة الأساسية', 'driver_base_distance_km', '0.5', 'كم')}
                      {numInput('سعر الكم الإضافي', 'driver_per_km_fee', '0.5', 'ج.م')}
                      {numInput('الحد الأدنى للأجر', 'driver_min_earnings', '1', 'ج.م')}
                      <div className="sm:col-span-2">
                        {numInput('الحد الأقصى لأجر الكابتن', 'driver_max_earnings', '1', 'ج.م')}
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/30 space-y-3">
                    <h4 className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>الدعم الممول ذاتياً وحماية الهامش</span>
                    </h4>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={draft.subsidy_enabled}
                          onChange={(e) => updateField('subsidy_enabled', e.target.checked)}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 disabled:opacity-60"
                        />
                        <span>تفعيل دعم التوصيل</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={draft.protect_platform_coupon_margin}
                          onChange={(e) => updateField('protect_platform_coupon_margin', e.target.checked)}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 disabled:opacity-60"
                        />
                        <span>حماية هامش كوبونات المنصة</span>
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {numInput('الحد الأدنى للسلة (0 = بدون حد)', 'min_order_amount', '10', 'ج.م')}
                      {numInput('حد السلة لبدء الدعم', 'subsidy_min_order_subtotal', '10', 'ج.م')}
                      {numInput('أقصى نسبة من العمولة', 'subsidy_max_commission_share_percent', '1', '%')}
                      {numInput('أدنى رسوم للعميل (0 = مجاني)', 'customer_min_delivery_fee', '1', 'ج.م')}
                      <div className="sm:col-span-2">
                        {numInput('أقصى دعم توصيل للأوردر (0 = بلا سقف)', 'max_subsidy_amount', '1', 'ج.م')}
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/30 space-y-3">
                    <h4 className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                      <Percent className="w-4 h-4 text-amber-600" />
                      <span>رسوم الخدمة (اختيارية — مخفية عند 0)</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {numInput('رسوم خدمة ثابتة', 'service_fee_fixed', '0.5', 'ج.م')}
                      {numInput('نسبة رسوم الخدمة', 'service_fee_percent', '0.5', '%')}
                      <div className="sm:col-span-2">
                        {numInput('الحد الأقصى لرسوم الخدمة', 'service_fee_max', '1', 'ج.م')}
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl border border-indigo-200 bg-indigo-50/30 space-y-3">
                    <h4 className="text-xs font-extrabold text-indigo-900 flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-indigo-600" />
                      <span>الأوردرات الكبيرة والمرتجعات</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {numInput('أجر الكابتن المساعد', 'driver_assistant_fee', '1', 'ج.م')}
                      {numInput('رسوم الحمولة الثقيلة/مساعد', 'heavy_order_fee_per_assistant', '1', 'ج.م')}
                      {numInput('نسبة أجر المرتجع', 'return_trip_payout_percent', '5', '%')}
                      {numInput('الحد الأدنى للمرتجع', 'return_trip_min_earnings', '1', 'ج.م')}
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50/30 space-y-3">
                    <h4 className="text-xs font-extrabold text-rose-900 flex items-center gap-1.5">
                      <Flame className="w-4 h-4 text-rose-600" />
                      <span>إدارة الذروة والطقس (Surge)</span>
                    </h4>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={draft.is_manual_surge_active}
                          onChange={(e) => updateField('is_manual_surge_active', e.target.checked)}
                          className="rounded border-slate-300 text-rose-600 focus:ring-rose-500 disabled:opacity-60"
                        />
                        <span>ذروة طقس/طوارئ يدوية</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={draft.is_auto_surge_enabled}
                          onChange={(e) => updateField('is_auto_surge_enabled', e.target.checked)}
                          className="rounded border-slate-300 text-rose-600 focus:ring-rose-500 disabled:opacity-60"
                        />
                        <span>ذروة تلقائية</span>
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {numInput('نسبة الذروة اليدوية', 'manual_surge_percent', '5', '%')}
                      {numInput('نسبة الذروة التلقائية', 'auto_surge_percent', '5', '%')}
                      <div className="sm:col-span-2">
                        {numInput('معامل عتبة الذروة (الطلبات/الكباتن)', 'auto_surge_threshold_ratio', '0.25')}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live Profitability Simulator */}
                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-900 text-white space-y-4 h-fit">
                  <div className="flex items-center gap-2 border-b border-white/10 pb-3">
                    <Calculator className="w-4 h-4 text-emerald-400" />
                    <h4 className="text-sm font-extrabold">محاكي الربحية الفوري</h4>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-300">قيمة السلة (ج.م)</span>
                      <input
                        type="number"
                        value={simSubtotal}
                        min={0}
                        onChange={(e) => setSimSubtotal(Number(e.target.value) || 0)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-white font-bold"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-300">المسافة (كم)</span>
                      <input
                        type="number"
                        step="0.5"
                        value={simDistanceKm}
                        min={0}
                        onChange={(e) => setSimDistanceKm(Number(e.target.value) || 0)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-white font-bold"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-300">عمولة المتجر (%)</span>
                      <input
                        type="number"
                        step="1"
                        value={simCommRate}
                        min={0}
                        max={100}
                        onChange={(e) => setSimCommRate(Number(e.target.value) || 0)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-white font-bold"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-300">كوبون منصة (ج.م)</span>
                      <input
                        type="number"
                        value={simPlatformCoupon}
                        min={0}
                        onChange={(e) => setSimPlatformCoupon(Number(e.target.value) || 0)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-white font-bold"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-300">عدد المساعدين</span>
                      <select
                        value={simAssistants}
                        onChange={(e) => setSimAssistants(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-white/15 text-white font-bold"
                      >
                        <option value={0}>0 (كابتن واحد)</option>
                        <option value={1}>1 مساعد</option>
                        <option value={2}>2 مساعدين</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer pt-4 text-[11px] text-slate-200 font-semibold">
                      <input
                        type="checkbox"
                        checked={simApplySurge}
                        onChange={(e) => setSimApplySurge(e.target.checked)}
                        className="rounded border-white/30 text-rose-500"
                      />
                      <span>تطبيق الذروة ({draft.manual_surge_percent}%)</span>
                    </label>
                  </div>

                  {preview && (
                    <div className="space-y-2 pt-2 border-t border-white/10 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-300">توصيل العميل (قبل / بعد)</span>
                        <span className="font-bold">
                          {preview.finalCustomerFee < preview.rawCustomerFee ? (
                            <>
                              <span className="line-through text-slate-400 ml-1">{preview.rawCustomerFee}</span>
                              <span className="text-emerald-300">
                                {preview.finalCustomerFee === 0 ? 'مجاني' : formatEGP(preview.finalCustomerFee)}
                              </span>
                            </>
                          ) : (
                            formatEGP(preview.finalCustomerFee)
                          )}
                        </span>
                      </div>
                      {preview.heavyOrderFee > 0 && (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-300">رسوم الحمولة الثقيلة ({simAssistants})</span>
                          <span className="font-bold text-indigo-300">{formatEGP(preview.heavyOrderFee)}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between">
                        <span className="text-slate-300">أجر الكابتن القائد</span>
                        <span className="font-bold text-blue-300">{formatEGP(preview.driverPayout)}</span>
                      </div>
                      {preview.assistantPayout > 0 && (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-300">أجور المساعدين ({simAssistants})</span>
                          <span className="font-bold text-blue-300">{formatEGP(preview.assistantPayout)}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between">
                        <span className="text-slate-300">تقدير مشوار المرتجع</span>
                        <span className="font-bold text-orange-300">{formatEGP(preview.returnDriverPayout)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-300">الدعم الممول من العمولة</span>
                        <span className="font-bold text-amber-300">{formatEGP(preview.deliverySubsidy)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-300">عمولة المنصة ({simCommRate}%)</span>
                        <span className="font-bold">{formatEGP(preview.estComm)}</span>
                      </div>
                      {preview.serviceFee > 0 && (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-300">رسوم الخدمة</span>
                          <span className="font-bold">{formatEGP(preview.serviceFee)}</span>
                        </div>
                      )}
                      <div
                        className={`flex items-center justify-between p-2.5 rounded-xl mt-2 font-extrabold ${
                          preview.netMargin >= 0
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                            : 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                        }`}
                      >
                        <span>صافي ربح المنصة للطلب</span>
                        <span>{formatEGP(preview.netMargin)}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Safe Delete Confirm Dialog */}
      <ConfirmDialog
        isOpen={deleteDialogOpen}
        title="تأكيد حذف المنطقة"
        description={
          draft
            ? `هل أنت متأكد من حذف المنطقة «${draft.name}»؟ إذا كانت مرتبطة بمتاجر أو طلبات سابقة سيمنع النظام الحذف النهائي ويقترح تعطيلها.`
            : ''
        }
        confirmLabel="حذف المنطقة"
        cancelLabel="إلغاء"
        variant="danger"
        isLoading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteDialogOpen(false)}
      />
    </div>
  );
}
