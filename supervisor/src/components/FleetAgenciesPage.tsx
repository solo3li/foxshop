import React, { useEffect, useState, useCallback } from 'react';
import {
  Building2,
  Plus,
  Users,
  Wallet,
  CheckCircle2,
  RefreshCw,
  Edit3,
  EyeOff,
  Eye,
  X,
  UserPlus,
  UserMinus,
  Banknote,
  History,
  Loader2,
  Store,
  Truck,
  Phone,
  ShieldAlert,
  Lock,
} from 'lucide-react';
import { api } from '../api/client';

interface TierRate {
  max_km: number;
  payout: number;
}

interface FleetAgency {
  id: string;
  name: string;
  contact_person: string;
  phone: string;
  city_area?: string;
  notes?: string;
  approval_status?: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  rejection_reason?: string;
  manager_user_id?: string | null;
  manager_username?: string;
  manager_name?: string;
  manager_phone?: string;
  assigned_restaurants?: Array<{ id: string; name: string }>;
  assigned_restaurant_ids?: string[];
  is_store_scoped?: boolean;
  payout_model: 'FLAT' | 'TIERED' | 'ZONE';
  payout_model_label: string;
  fixed_payout_per_order: number;
  tiered_rates: TierRate[];
  cod_ceiling: number;
  hide_payout_from_driver: boolean;
  is_active: boolean;
  drivers_count: number;
  unsettled_trips_count: number;
  unsettled_cod: number;
  unsettled_payout: number;
  unsettled_net: number;
  created_at: string;
}

interface AgencyDriver {
  id: string;
  user_id: string;
  username?: string;
  name: string;
  phone_number: string;
  vehicle_type: string;
  license_plate?: string;
  is_active?: boolean;
  is_suspended?: boolean;
  is_online: boolean;
  is_busy: boolean;
  total_delivered_orders: number;
}

interface OwnFleetStoreItem {
  id: string;
  name: string;
  is_active: boolean;
  is_busy: boolean;
  zone_names: string[];
  owner_name: string;
  owner_phone: string;
  captains: AgencyDriver[];
  captains_count: number;
  online_captains_count: number;
  busy_captains_count: number;
  active_orders_count: number;
  overflow_orders_count: number;
}

interface AgencySettlement {
  id: string;
  period_label: string;
  trips_count: number;
  cod_collected: number;
  payout_due: number;
  adjustments: number;
  net_amount: number;
  status: string;
  notes: string;
  settled_at: string;
  created_at: string;
}

interface PendingModeRequest {
  id: string;
  name: string;
  current_mode: string;
  pending_delivery_mode: string;
  note?: string;
  requested_at?: string | null;
  owner_name?: string;
  owner_phone?: string;
}

interface Props {
  canEdit: boolean;
  canSettle?: boolean;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onSelectDriver?: (driverId: string) => void;
}

type FleetSubTab = 'platform' | 'scoped' | 'own_fleet';

const formatEGP = (val: number) => `${Number(val || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;

export const FleetAgenciesPage: React.FC<Props> = ({ canEdit, canSettle, onNotify, onSelectDriver }) => {
  const allowSettle = canSettle !== undefined ? canSettle : canEdit;
  const [subTab, setSubTab] = useState<FleetSubTab>('platform');
  const [agencies, setAgencies] = useState<FleetAgency[]>([]);
  const [ownFleetStores, setOwnFleetStores] = useState<OwnFleetStoreItem[]>([]);
  const [pendingModeRequests, setPendingModeRequests] = useState<PendingModeRequest[]>([]);
  const [modeDecisionBusyId, setModeDecisionBusyId] = useState<string | null>(null);
  const [restaurants, setRestaurants] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAgencyId, setSelectedAgencyId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<{
    agency: FleetAgency;
    drivers: AgencyDriver[];
    available_drivers: AgencyDriver[];
    settlements: AgencySettlement[];
    restaurants?: Array<{ id: string; name: string }>;
  } | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<FleetAgency | null>(null);
  const [formState, setFormState] = useState({
    name: '',
    contact_person: '',
    phone: '',
    city_area: '',
    notes: '',
    payout_model: 'FLAT' as 'FLAT' | 'TIERED' | 'ZONE',
    fixed_payout_per_order: '22',
    cod_ceiling: '15000',
    hide_payout_from_driver: true,
    is_active: true,
    tiered_rates_text: '4:20, 8:28, 999:35',
    manager_username: '',
    manager_password: '',
    manager_phone: '',
    scope_mode: 'ALL' as 'ALL' | 'SCOPED',
    assigned_restaurant_ids: [] as string[],
  });
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const [showSettleModal, setShowSettleModal] = useState(false);
  const [settleForm, setSettleForm] = useState({
    period_label: new Date().toISOString().slice(0, 10),
    adjustments: '0',
    notes: '',
  });
  const [settling, setSettling] = useState(false);

  const loadAgencies = useCallback(async () => {
    setLoading(true);
    const res = await api.getFleetAgencies();
    if (res.data?.agencies) {
      setAgencies(res.data.agencies);
      setOwnFleetStores(res.data.own_fleet_stores || []);
      setPendingModeRequests(res.data.pending_delivery_mode_requests || []);
      if (res.data.restaurants) setRestaurants(res.data.restaurants);
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
    setLoading(false);
  }, [onNotify]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    const res = await api.getFleetAgencyDetail(id);
    if (res.data) {
      setDetail(res.data);
      if ((res.data as any).restaurants) setRestaurants((res.data as any).restaurants);
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
    setDetailLoading(false);
  }, [onNotify]);

  useEffect(() => {
    loadAgencies();
  }, [loadAgencies]);

  useEffect(() => {
    if (selectedAgencyId) loadDetail(selectedAgencyId);
  }, [selectedAgencyId, loadDetail]);

  const openCreate = () => {
    setEditing(null);
    setFormState({
      name: '',
      contact_person: '',
      phone: '',
      city_area: '',
      notes: '',
      payout_model: 'FLAT',
      fixed_payout_per_order: '22',
      cod_ceiling: '15000',
      hide_payout_from_driver: true,
      is_active: true,
      tiered_rates_text: '4:20, 8:28, 999:35',
      manager_username: '',
      manager_password: '',
      manager_phone: '',
      scope_mode: 'ALL',
      assigned_restaurant_ids: [],
    });
    setShowForm(true);
  };

  const openEdit = (ag: FleetAgency) => {
    setEditing(ag);
    const scopedIds = ag.assigned_restaurant_ids || (ag.assigned_restaurants || []).map((r) => r.id);
    setFormState({
      name: ag.name,
      contact_person: ag.contact_person || '',
      phone: ag.phone || '',
      city_area: ag.city_area || '',
      notes: ag.notes || '',
      payout_model: ag.payout_model,
      fixed_payout_per_order: String(ag.fixed_payout_per_order),
      cod_ceiling: String(ag.cod_ceiling),
      hide_payout_from_driver: ag.hide_payout_from_driver,
      is_active: ag.is_active,
      tiered_rates_text: (ag.tiered_rates || []).map((t) => `${t.max_km}:${t.payout}`).join(', '),
      manager_username: ag.manager_username || '',
      manager_password: '',
      manager_phone: ag.manager_phone || '',
      scope_mode: scopedIds.length > 0 ? 'SCOPED' : 'ALL',
      assigned_restaurant_ids: scopedIds,
    });
    setShowForm(true);
  };

  const handleAgencyApproval = async (agencyId: string, action: 'approve' | 'reject') => {
    let reason = '';
    if (action === 'reject') {
      const prompted = window.prompt('سبب رفض طلب انضمام مكتب التوصيل (سيظهر لصاحب المكتب):', '');
      if (prompted === null) return;
      reason = prompted.trim();
    }
    setActionBusy(true);
    const res = await api.agencyAction(agencyId, action, reason);
    setActionBusy(false);
    if (res.error) return onNotify(res.error, 'error');
    onNotify(res.data?.message || (action === 'approve' ? 'تم اعتماد وتفعيل المكتب.' : 'تم رفض الطلب.'), 'success');
    await loadAgencies();
    if (selectedAgencyId === agencyId) await loadDetail(agencyId);
  };

  const parseTiers = (text: string): TierRate[] =>
    text
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((pair) => {
        const [km, pay] = pair.split(':').map((x) => Number(x.trim()));
        return { max_km: Number.isFinite(km) ? km : 999, payout: Number.isFinite(pay) ? pay : 20 };
      });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.name.trim()) return onNotify('يرجى إدخال اسم المكتب.', 'error');
    setSaving(true);
    const payload: Record<string, any> = {
      name: formState.name.trim(),
      contact_person: formState.contact_person.trim(),
      phone: formState.phone.trim(),
      city_area: formState.city_area.trim(),
      notes: formState.notes.trim(),
      payout_model: formState.payout_model,
      fixed_payout_per_order: Number(formState.fixed_payout_per_order) || 0,
      cod_ceiling: Number(formState.cod_ceiling) || 0,
      hide_payout_from_driver: formState.hide_payout_from_driver,
      is_active: formState.is_active,
      tiered_rates: parseTiers(formState.tiered_rates_text),
      assigned_restaurant_ids: formState.scope_mode === 'SCOPED' ? formState.assigned_restaurant_ids : [],
    };
    if (formState.manager_username.trim()) payload.manager_username = formState.manager_username.trim();
    if (formState.manager_password.trim()) payload.manager_password = formState.manager_password.trim();
    if (formState.manager_phone.trim()) payload.manager_phone = formState.manager_phone.trim();
    const res = editing
      ? await api.updateFleetAgency(editing.id, payload)
      : await api.createFleetAgency(payload);
    setSaving(false);
    if (res.error) return onNotify(res.error, 'error');
    onNotify(editing ? 'تم تحديث بيانات المكتب.' : 'تم إنشاء مكتب التوصيل بنجاح.', 'success');
    setShowForm(false);
    await loadAgencies();
    if (editing && selectedAgencyId === editing.id) loadDetail(editing.id);
  };

  const handleAssignDriver = async (driverProfileId: string, action: 'assign' | 'remove') => {
    if (!selectedAgencyId) return;
    const res = await api.assignDriverToAgency(selectedAgencyId, driverProfileId, action);
    if (res.error) return onNotify(res.error, 'error');
    onNotify(action === 'assign' ? 'تم ربط الكابتن بالمكتب.' : 'تم فصل الكابتن عن المكتب.', 'success');
    await Promise.all([loadAgencies(), loadDetail(selectedAgencyId)]);
  };

  const handleSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgencyId) return;
    setSettling(true);
    const res = await api.settleFleetAgency(selectedAgencyId, {
      period_label: settleForm.period_label,
      adjustments: Number(settleForm.adjustments) || 0,
      notes: settleForm.notes,
    });
    setSettling(false);
    if (res.error) return onNotify(res.error, 'error');
    onNotify(res.data?.message || 'تمت التسوية المجمعة بنجاح.', 'success');
    setShowSettleModal(false);
    await Promise.all([loadAgencies(), loadDetail(selectedAgencyId)]);
  };

  const totals = agencies.reduce(
    (acc, a) => ({
      drivers: acc.drivers + a.drivers_count,
      unsettledTrips: acc.unsettledTrips + a.unsettled_trips_count,
      unsettledCod: acc.unsettledCod + a.unsettled_cod,
      unsettledPayout: acc.unsettledPayout + a.unsettled_payout,
    }),
    { drivers: 0, unsettledTrips: 0, unsettledCod: 0, unsettledPayout: 0 }
  );

  const handleDeliveryModeDecision = async (req: PendingModeRequest, action: 'approve' | 'reject') => {
    let reason = '';
    if (action === 'reject') {
      const r = window.prompt(`سبب رفض طلب تحويل «${req.name}» (اختياري):`);
      if (r === null) return;
      reason = r.trim();
    }
    setModeDecisionBusyId(req.id);
    const res = await api.decideStoreDeliveryMode(req.id, { action, reason });
    setModeDecisionBusyId(null);
    if (res.error) return onNotify(res.error, 'error');
    onNotify(res.data?.message || 'تم تنفيذ القرار بنجاح', 'success');
    await loadAgencies();
  };

  const platformAgencies = agencies.filter((a) => !a.is_store_scoped);
  const scopedAgencies = agencies.filter((a) => Boolean(a.is_store_scoped));
  const visibleAgencies = subTab === 'scoped' ? scopedAgencies : platformAgencies;
  const totalOwnFleetCaptains = ownFleetStores.reduce((s, st) => s + st.captains_count, 0);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" />
            <span>المكاتب الخارجية (3PL) والأساطيل الخاصة بالمتاجر</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            متابعة شاملة لمكاتب التوصيل العامة، المكاتب المخصصة لمتاجر محددة، والمطاعم التي تعمل بأسطولها الخاص وكباتنها الحيين.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAgencies}
            className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
            title="تحديث"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={openCreate}
              className="px-4 py-2 rounded-xl bg-primary hover:bg-pink-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة مكتب توصيل</span>
            </button>
          )}
        </div>
      </div>

      {/* Financial settlement notice for regular Supervisors */}
      {!allowSettle && (
        <div className="px-4 py-2.5 rounded-2xl bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-2">
          <Lock className="w-4 h-4 text-slate-500 shrink-0" />
          <span>
            يمكنك إنشاء وتعديل المكاتب الخارجية وتسعيرها وربط المتاجر والكباتن والموافقة على طلبات تبديل الأسطول، بينما التسويات المالية المجمّعة (إغلاق العهدة) متاحة للأدمن ومدير العمليات فقط.
          </span>
        </div>
      )}

      {/* Pending Merchant Delivery-Mode Switch Requests Banner */}
      {pendingModeRequests.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-black text-amber-900 flex items-center gap-2">
              <Truck className="w-4 h-4 text-amber-600" />
              <span>طلبات تبديل نظام التوصيل المعلقة من المتاجر ({pendingModeRequests.length})</span>
            </h3>
          </div>
          <div className="divide-y divide-amber-200/70">
            {pendingModeRequests.map((req) => (
              <div key={req.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-black text-slate-900">{req.name}</span>
                  <span className="mx-2 text-amber-700 font-bold">
                    {req.current_mode === 'STORE_OWN_FLEET' ? 'أسطول خاص' : 'أسطول المنصة'} ⟵{' '}
                    {req.pending_delivery_mode === 'STORE_OWN_FLEET' ? 'أسطول المتجر الخاص' : 'أسطول منصة ناولني'}
                  </span>
                  {req.note && <span className="block text-[11px] text-slate-600 mt-0.5">ملاحظة التاجر: {req.note}</span>}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={modeDecisionBusyId === req.id}
                    onClick={() => void handleDeliveryModeDecision(req, 'approve')}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black cursor-pointer disabled:opacity-50"
                  >
                    موافقة وتفعيل
                  </button>
                  <button
                    type="button"
                    disabled={modeDecisionBusyId === req.id}
                    onClick={() => void handleDeliveryModeDecision(req, 'reject')}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-[11px] font-black cursor-pointer disabled:opacity-50"
                  >
                    رفض
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3 Operational Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
        <button
          type="button"
          onClick={() => {
            setSubTab('platform');
            setSelectedAgencyId(null);
          }}
          className={`px-4 py-2.5 rounded-xl text-xs font-black transition flex items-center gap-2 cursor-pointer ${
            subTab === 'platform'
              ? 'bg-primary text-white shadow-sm'
              : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>مكاتب المنصة العامة ({platformAgencies.length})</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab('scoped');
            setSelectedAgencyId(null);
          }}
          className={`px-4 py-2.5 rounded-xl text-xs font-black transition flex items-center gap-2 cursor-pointer ${
            subTab === 'scoped'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Store className="w-4 h-4" />
          <span>مكاتب مخصصة لمتاجر محددة ({scopedAgencies.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('own_fleet')}
          className={`px-4 py-2.5 rounded-xl text-xs font-black transition flex items-center gap-2 cursor-pointer ${
            subTab === 'own_fleet'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Truck className="w-4 h-4" />
          <span>المطاعم ذات الأسطول الخاص ({ownFleetStores.length})</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-[11px] font-bold text-slate-500">المكاتب الخارجية (عام / مخصص)</span>
          <p className="text-2xl font-black text-slate-900 mt-1">
            {agencies.length}{' '}
            <span className="text-xs font-bold text-indigo-600">({scopedAgencies.length} مخصص)</span>
          </p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-[11px] font-bold text-slate-500">سائقو المكاتب / أساطيل المتاجر</span>
          <p className="text-2xl font-black text-indigo-600 mt-1">
            {totals.drivers}{' '}
            <span className="text-xs font-bold text-emerald-600">/ {totalOwnFleetCaptains} خاص</span>
          </p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-[11px] font-bold text-slate-500">عهدة COD غير مسوّاة (المكاتب)</span>
          <p className="text-xl font-black text-amber-600 mt-1">{formatEGP(totals.unsettledCod)}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-[11px] font-bold text-slate-500">مستحقات المكاتب ({totals.unsettledTrips} رحلة)</span>
          <p className="text-xl font-black text-emerald-600 mt-1">{formatEGP(totals.unsettledPayout)}</p>
        </div>
      </div>

      {/* Tab 3: Own-Fleet Restaurants Operational View */}
      {subTab === 'own_fleet' ? (
        <div className="space-y-4">
          {loading ? (
            <div className="bg-white p-12 rounded-2xl border border-slate-200 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : ownFleetStores.length === 0 ? (
            <div className="bg-white p-12 rounded-2xl border border-slate-200 text-center space-y-2">
              <Truck className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-black text-slate-700">لا توجد مطاعم أو متاجر تعمل بنظام الأسطول الخاص حالياً</p>
              <p className="text-xs text-slate-400">
                عند تفعيل نظام «أسطول المتجر الخاص» لأي متجر سيظهر هنا تلقائياً مع كباتنه الحيين وإحصائيات الـ Overflow.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {ownFleetStores.map((st) => (
                <div
                  key={st.id}
                  className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col"
                >
                  <div className="p-4 border-b border-slate-100 flex flex-wrap items-start justify-between gap-2 bg-slate-50/50">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-black text-sm text-slate-900">{st.name}</h3>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            !st.is_active
                              ? 'bg-rose-50 text-rose-700'
                              : st.is_busy
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {!st.is_active ? 'معطّل' : st.is_busy ? 'مشغول مؤقتاً' : 'نشط'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                        {st.zone_names.length > 0 && <span>المنطقة: {st.zone_names.join('، ')}</span>}
                        {st.owner_phone && (
                          <a href={`tel:${st.owner_phone}`} className="inline-flex items-center gap-1 text-primary font-bold" dir="ltr">
                            <Phone className="w-3 h-3" /> {st.owner_phone}
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-black">
                        {st.online_captains_count}/{st.captains_count} متصل
                      </span>
                      {st.overflow_orders_count > 0 && (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-black">
                          Overflow: {st.overflow_orders_count}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-4 flex-1 space-y-2">
                    <div className="text-[11px] font-extrabold text-slate-600 flex items-center justify-between">
                      <span>كباتن المتجر الخاص ({st.captains_count})</span>
                      <span className="text-slate-400">طلبات نشطة: {st.active_orders_count}</span>
                    </div>

                    {st.captains.length === 0 ? (
                      <p className="text-xs text-slate-400 py-3">لم يضف المتجر كباتن خاصين بعد من لوحة التاجر.</p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {st.captains.map((cap) => (
                          <div key={cap.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-900">{cap.name}</span>
                                {cap.is_suspended ? (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700">
                                    <ShieldAlert className="w-3 h-3" /> موقوف
                                  </span>
                                ) : cap.is_busy ? (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-700">
                                    في توصيلة
                                  </span>
                                ) : cap.is_online ? (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                                    متصل
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500">
                                    غير متصل
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {cap.phone_number} • {cap.total_delivered_orders} توصيلة
                              </div>
                            </div>
                            {onSelectDriver && (
                              <button
                                type="button"
                                onClick={() => onSelectDriver(cap.user_id)}
                                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                              >
                                ملف الكابتن
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
      /* Main Split View (Tabs 1 & 2: Platform Agencies vs Store-Scoped Agencies) */
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* List */}
        <div className="lg:col-span-5 space-y-3">
          {loading ? (
            <div className="bg-white p-10 rounded-2xl border border-slate-200 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : visibleAgencies.length === 0 ? (
            <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center space-y-2">
              <Building2 className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-black text-slate-700">
                {subTab === 'scoped' ? 'لا توجد مكاتب مخصصة لمتاجر محددة بعد' : 'لا توجد مكاتب عامة بعد'}
              </p>
              <p className="text-xs text-slate-400">
                {subTab === 'scoped'
                  ? 'يمكن للأدمن أو مدير العمليات تخصيص أي مكتب لمتاجر بعينها من إعدادات المكتب.'
                  : 'أضف أول مكتب توصيل خارجي لربط سائقيه وإدارة تسوياته المجمّعة.'}
              </p>
            </div>
          ) : (
            visibleAgencies.map((ag) => {
              const active = selectedAgencyId === ag.id;
              return (
                <button
                  key={ag.id}
                  type="button"
                  onClick={() => setSelectedAgencyId(ag.id)}
                  className={`w-full text-right p-4 rounded-2xl border transition-all cursor-pointer ${
                    active ? 'bg-primary/5 border-primary ring-2 ring-primary/20' : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-sm text-slate-900">{ag.name}</span>
                        {ag.approval_status === 'PENDING' ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            بانتظار الاعتماد
                          </span>
                        ) : ag.approval_status === 'REJECTED' ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
                            مرفوض
                          </span>
                        ) : (
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${ag.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                            {ag.is_active ? 'نشط' : 'موقوف'}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {ag.contact_person || '—'} • {ag.phone || 'بدون هاتف'}
                        {ag.manager_username ? ` • بوابة الشركاء: @${ag.manager_username}` : ''}
                      </p>
                      <p className="text-[10px] font-bold mt-1 text-indigo-600">
                        {ag.is_store_scoped
                          ? `نطاق مخصص (${(ag.assigned_restaurants || []).length} متجر)`
                          : 'نطاق العمل: المنصة ككل'}
                      </p>
                    </div>
                    <span className="text-[10px] font-black px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                      {ag.payout_model === 'FLAT'
                        ? `ثابت ${ag.fixed_payout_per_order} ج.م`
                        : ag.payout_model === 'TIERED'
                        ? 'شرائح مسافة'
                        : 'تسعير المنطقة'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-100 text-[11px]">
                    <div>
                      <span className="text-slate-400 block">السائقون</span>
                      <span className="font-black text-slate-800">{ag.drivers_count}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">COD معلّق</span>
                      <span className="font-black text-amber-600">{formatEGP(ag.unsettled_cod)}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">مستحق المكتب</span>
                      <span className="font-black text-emerald-600">{formatEGP(ag.unsettled_payout)}</span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Detail */}
        <div className="lg:col-span-7">
          {!selectedAgencyId ? (
            <div className="bg-white p-12 rounded-2xl border border-slate-200 text-center text-slate-400 text-xs font-bold">
              اختر مكتباً من القائمة لعرض سائقيه وتنفيذ التسوية المجمّعة.
            </div>
          ) : detailLoading || !detail ? (
            <div className="bg-white p-12 rounded-2xl border border-slate-200 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : (
            <div className="space-y-4">
              {/* Agency Header & Bulk Settle */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-black text-slate-900">{detail.agency.name}</h3>
                    <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-slate-500">
                      <span className="flex items-center gap-1 font-bold">
                        {detail.agency.hide_payout_from_driver ? (
                          <><EyeOff className="w-3.5 h-3.5 text-amber-600" /> السعر مخفي عن السائق</>
                        ) : (
                          <><Eye className="w-3.5 h-3.5 text-emerald-600" /> السعر ظاهر للسائق</>
                        )}
                      </span>
                      <span>•</span>
                      <span>سقف الكاش: {formatEGP(detail.agency.cod_ceiling)}</span>
                      {detail.agency.manager_username && (
                        <>
                          <span>•</span>
                          <span className="font-bold text-slate-700">حساب مدير المكتب: @{detail.agency.manager_username}</span>
                        </>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {detail.agency.is_store_scoped ? (
                        (detail.agency.assigned_restaurants || []).map((r) => (
                          <span key={r.id} className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                            متجر: {r.name}
                          </span>
                        ))
                      ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                          يخدم كل متاجر المنصة
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canEdit && detail.agency.approval_status === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleAgencyApproval(detail.agency.id, 'approve')}
                          className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>اعتماد وتفعيل المكتب</span>
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleAgencyApproval(detail.agency.id, 'reject')}
                          className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-xs font-black cursor-pointer disabled:opacity-50"
                        >
                          رفض الطلب
                        </button>
                      </>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEdit(detail.agency)}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>تعديل</span>
                      </button>
                    )}
                    {allowSettle && detail.agency.unsettled_trips_count > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowSettleModal(true)}
                        className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
                      >
                        <Banknote className="w-4 h-4" />
                        <span>تسوية مجمّعة ({detail.agency.unsettled_trips_count} رحلة)</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-100 text-xs">
                  <div>
                    <span className="text-slate-400 block">إجمالي COD المحصّل</span>
                    <span className="font-black text-amber-600 text-sm">{formatEGP(detail.agency.unsettled_cod)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">مستحق المكتب</span>
                    <span className="font-black text-emerald-600 text-sm">{formatEGP(detail.agency.unsettled_payout)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">صافي التسوية (COD - مستحق)</span>
                    <span className={`font-black text-sm ${detail.agency.unsettled_net >= 0 ? 'text-slate-900' : 'text-rose-600'}`}>
                      {formatEGP(detail.agency.unsettled_net)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Drivers */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-primary" />
                  <span>سائقو المكتب ({detail.drivers.length})</span>
                </h4>
                {detail.drivers.length === 0 ? (
                  <p className="text-xs text-slate-400">لا يوجد سائقون مربوطون بهذا المكتب حالياً.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {detail.drivers.map((d) => (
                      <div key={d.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-black text-slate-800">{d.name}</span>
                          <span className="text-slate-400 mr-2">{d.phone_number}</span>
                          <span className={`mr-2 text-[10px] font-bold px-1.5 py-0.5 rounded ${d.is_online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                            {d.is_online ? 'متصل' : 'غير متصل'}
                          </span>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleAssignDriver(d.id, 'remove')}
                            className="text-rose-600 hover:bg-rose-50 px-2 py-1 rounded-lg flex items-center gap-1 font-bold cursor-pointer"
                          >
                            <UserMinus className="w-3.5 h-3.5" />
                            <span>فصل</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {canEdit && detail.available_drivers.length > 0 && (
                  <div className="pt-3 border-t border-slate-100">
                    <label className="text-[11px] font-bold text-slate-500 block mb-1.5">ربط كابتن حر بهذا المكتب:</label>
                    <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto">
                      {detail.available_drivers.slice(0, 15).map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => handleAssignDriver(d.id, 'assign')}
                          className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-primary/10 hover:text-primary border border-slate-200 flex items-center gap-1 cursor-pointer"
                        >
                          <UserPlus className="w-3 h-3" />
                          <span>{d.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Settlement History */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <History className="w-4 h-4 text-emerald-600" />
                  <span>سجل التسويات المجمّعة ({detail.settlements.length})</span>
                </h4>
                {detail.settlements.length === 0 ? (
                  <p className="text-xs text-slate-400">لم تُنفَّذ أي تسويات لهذا المكتب بعد.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right">
                      <thead className="text-slate-400 border-b border-slate-100">
                        <tr>
                          <th className="py-2 font-bold">الفترة</th>
                          <th className="py-2 font-bold">الرحلات</th>
                          <th className="py-2 font-bold">COD</th>
                          <th className="py-2 font-bold">المستحق</th>
                          <th className="py-2 font-bold">الصافي</th>
                          <th className="py-2 font-bold">الحالة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detail.settlements.map((s) => (
                          <tr key={s.id}>
                            <td className="py-2 font-bold text-slate-800">{s.period_label}</td>
                            <td className="py-2">{s.trips_count}</td>
                            <td className="py-2 text-amber-600 font-bold">{formatEGP(s.cod_collected)}</td>
                            <td className="py-2 text-emerald-600 font-bold">{formatEGP(s.payout_due)}</td>
                            <td className="py-2 font-black text-slate-900">{formatEGP(s.net_amount)}</td>
                            <td className="py-2">
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                                <CheckCircle2 className="w-3 h-3" /> مدفوعة
                              </span>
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
        </div>
      </div>
      )}

      {/* Create/Edit Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white rounded-2xl w-full max-w-lg p-5 space-y-4 shadow-xl" dir="rtl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-black text-slate-900">{editing ? 'تعديل مكتب التوصيل' : 'إضافة مكتب توصيل جديد'}</h3>
              <button type="button" onClick={() => setShowForm(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="font-bold text-slate-600 block mb-1">اسم المكتب / الشركة *</label>
                <input
                  required
                  value={formState.name}
                  onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">المسؤول</label>
                <input
                  value={formState.contact_person}
                  onChange={(e) => setFormState((s) => ({ ...s, contact_person: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">الهاتف</label>
                <input
                  value={formState.phone}
                  onChange={(e) => setFormState((s) => ({ ...s, phone: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">نموذج التسعير</label>
                <select
                  value={formState.payout_model}
                  onChange={(e) => setFormState((s) => ({ ...s, payout_model: e.target.value as 'FLAT' | 'TIERED' | 'ZONE' }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                >
                  <option value="FLAT">مبلغ ثابت لكل طلب (FLAT)</option>
                  <option value="TIERED">شرائح حسب المسافة (TIERED)</option>
                  <option value="ZONE">معادلة المنطقة (ZONE)</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">سقف عهدة COD (ج.م)</label>
                <input
                  type="number"
                  step="0.01"
                  value={formState.cod_ceiling}
                  onChange={(e) => setFormState((s) => ({ ...s, cod_ceiling: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              {formState.payout_model === 'FLAT' && (
                <div className="sm:col-span-2">
                  <label className="font-bold text-slate-600 block mb-1">المبلغ الثابت للمكتب عن كل طلب (ج.م)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={formState.fixed_payout_per_order}
                    onChange={(e) => setFormState((s) => ({ ...s, fixed_payout_per_order: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              )}
              {formState.payout_model === 'TIERED' && (
                <div className="sm:col-span-2">
                  <label className="font-bold text-slate-600 block mb-1">الشرائح (بصيغة كم:مبلغ مفصولة بفاصلة)</label>
                  <input
                    value={formState.tiered_rates_text}
                    onChange={(e) => setFormState((s) => ({ ...s, tiered_rates_text: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    placeholder="4:20, 8:28, 999:35"
                  />
                </div>
              )}
              <label className="sm:col-span-2 flex items-center gap-2 font-bold text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={formState.hide_payout_from_driver}
                  onChange={(e) => setFormState((s) => ({ ...s, hide_payout_from_driver: e.target.checked }))}
                  className="rounded border-slate-300"
                />
                <span>إخفاء سعر عقد المكتب عن السائق في تطبيق الكابتن (يظهر «حساب المكتب»)</span>
              </label>
              <label className="sm:col-span-2 flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formState.is_active}
                  onChange={(e) => setFormState((s) => ({ ...s, is_active: e.target.checked }))}
                  className="rounded border-slate-300"
                />
                <span>المكتب نشط</span>
              </label>

              {/* Store Scoping */}
              <div className="sm:col-span-2 pt-2 border-t border-slate-100 space-y-2">
                <label className="font-black text-slate-800 block">نطاق التوصيل للمكتب:</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setFormState((s) => ({ ...s, scope_mode: 'ALL', assigned_restaurant_ids: [] }))}
                    className={`flex-1 py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                      formState.scope_mode === 'ALL' ? 'bg-primary text-white border-primary' : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    يخدم كل متاجر المنصة
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormState((s) => ({ ...s, scope_mode: 'SCOPED' }))}
                    className={`flex-1 py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                      formState.scope_mode === 'SCOPED' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    مخصص لمتاجر محددة فقط
                  </button>
                </div>
                {formState.scope_mode === 'SCOPED' && (
                  <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl p-2 space-y-1 bg-slate-50">
                    {restaurants.length === 0 ? (
                      <p className="text-[11px] text-slate-400">لا توجد متاجر معتمدة حالياً.</p>
                    ) : (
                      restaurants.map((r) => {
                        const checked = formState.assigned_restaurant_ids.includes(r.id);
                        return (
                          <label key={r.id} className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer py-0.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setFormState((s) => ({
                                  ...s,
                                  assigned_restaurant_ids: checked
                                    ? s.assigned_restaurant_ids.filter((id) => id !== r.id)
                                    : [...s.assigned_restaurant_ids, r.id],
                                }))
                              }
                            />
                            <span>{r.name}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* Partner Portal (Tager) Manager Login Credentials */}
              <div className="sm:col-span-2 pt-2 border-t border-slate-100 space-y-2">
                <label className="font-black text-slate-800 block">
                  حساب مدير المكتب للدخول على بوابة الشركاء (tager):
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    value={formState.manager_username}
                    onChange={(e) => setFormState((s) => ({ ...s, manager_username: e.target.value }))}
                    placeholder="اسم المستخدم (Username)"
                    className="px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <input
                    type="password"
                    value={formState.manager_password}
                    onChange={(e) => setFormState((s) => ({ ...s, manager_password: e.target.value }))}
                    placeholder={editing?.manager_username ? 'كلمة مرور جديدة (اختياري)' : 'كلمة المرور (6+ أحرف)'}
                    className="px-3 py-2 rounded-xl border border-slate-200"
                  />
                  <input
                    value={formState.manager_phone}
                    onChange={(e) => setFormState((s) => ({ ...s, manager_phone: e.target.value }))}
                    placeholder="موبايل المدير"
                    className="px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer">
                إلغاء
              </button>
              <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl bg-primary text-white text-xs font-black cursor-pointer disabled:opacity-50">
                {saving ? 'جاري الحفظ...' : 'حفظ'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Settlement Modal */}
      {showSettleModal && detail && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSettle} className="bg-white rounded-2xl w-full max-w-md p-5 space-y-4 shadow-xl" dir="rtl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-black text-slate-900 flex items-center gap-2">
                <Wallet className="w-5 h-5 text-emerald-600" />
                <span>تسوية مجمّعة — {detail.agency.name}</span>
              </h3>
              <button type="button" onClick={() => setShowSettleModal(false)} className="p-1 text-slate-400 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-slate-50 p-3 rounded-xl text-xs space-y-1">
              <div className="flex justify-between"><span>عدد الرحلات:</span><strong>{detail.agency.unsettled_trips_count}</strong></div>
              <div className="flex justify-between"><span>إجمالي COD المحصّل:</span><strong className="text-amber-600">{formatEGP(detail.agency.unsettled_cod)}</strong></div>
              <div className="flex justify-between"><span>مستحق المكتب:</span><strong className="text-emerald-600">{formatEGP(detail.agency.unsettled_payout)}</strong></div>
              <div className="flex justify-between border-t border-slate-200 pt-1"><span>الصافي المبدئي:</span><strong>{formatEGP(detail.agency.unsettled_net)}</strong></div>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-600 block mb-1">اسم/تاريخ الفترة</label>
                <input
                  value={settleForm.period_label}
                  onChange={(e) => setSettleForm((s) => ({ ...s, period_label: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">تسويات / خصومات (+/- ج.م)</label>
                <input
                  type="number"
                  step="0.01"
                  value={settleForm.adjustments}
                  onChange={(e) => setSettleForm((s) => ({ ...s, adjustments: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">ملاحظات</label>
                <textarea
                  rows={2}
                  value={settleForm.notes}
                  onChange={(e) => setSettleForm((s) => ({ ...s, notes: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setShowSettleModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer">
                إلغاء
              </button>
              <button type="submit" disabled={settling} className="px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black cursor-pointer disabled:opacity-50">
                {settling ? 'جاري التنفيذ...' : 'تأكيد التسوية المجمّعة'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
