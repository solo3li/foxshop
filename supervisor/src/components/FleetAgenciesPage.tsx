import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Banknote,
  Building2,
  CheckCircle2,
  Loader2,
  Lock,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Store,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { AgencyDetailView } from './AgencyDetailView';
import { AgencySettlementsPanel } from './AgencySettlementsPanel';
import { OwnFleetStoreDetailView } from './OwnFleetStoreDetailView';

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
  online_drivers_count?: number;
  unsettled_trips_count: number;
  unsettled_cod: number;
  unsettled_payout: number;
  unsettled_net: number;
  payout_bank_details?: string;
  open_settlement_count?: number;
  pending_review_count?: number;
  created_at: string;
}

interface OwnFleetStoreItem {
  id: string;
  name: string;
  is_active: boolean;
  is_busy: boolean;
  zone_names: string[];
  owner_name: string;
  owner_phone: string;
  delivery_fee?: number;
  own_fleet_customer_pricing_mode?: string;
  own_fleet_driver_payout_mode?: string;
  captains_count: number;
  online_captains_count: number;
  busy_captains_count: number;
  active_orders_count: number;
  overflow_orders_count: number;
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

type FleetSubTab = 'platform' | 'scoped' | 'own_fleet' | 'settlements';
type AgencyFilter = 'all' | 'active' | 'pending' | 'inactive' | 'cod_risk';

const formatEGP = (val: number) => `${Number(val || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;

export const FleetAgenciesPage: React.FC<Props> = ({ canEdit, canSettle, onNotify, onSelectDriver }) => {
  const allowSettle = canSettle !== undefined ? canSettle : canEdit;
  const location = useLocation();
  const navigate = useNavigate();

  // Derive active view & sub-tab from URL (/agencies, /agencies/scoped, /agencies/own-fleet, /agencies/settlements, /agencies/:id/:tab?, /agencies/own-fleet/:storeId/:tab?)
  const routeState = useMemo(() => {
    const clean = location.pathname.replace(/^\/agencies\/?/, '').replace(/\/+$/, '');
    const segs = clean ? clean.split('/') : [];
    const first = segs[0] || '';
    const second = segs[1] || '';

    if (first === 'own-fleet' && second) {
      return { subTab: 'own_fleet' as FleetSubTab, activeAgencyId: null as string | null, activeOwnStoreId: second };
    }
    if (first === 'own-fleet') {
      return { subTab: 'own_fleet' as FleetSubTab, activeAgencyId: null, activeOwnStoreId: null };
    }
    if (first === 'scoped') {
      return { subTab: 'scoped' as FleetSubTab, activeAgencyId: null, activeOwnStoreId: null };
    }
    if (first === 'settlements') {
      return { subTab: 'settlements' as FleetSubTab, activeAgencyId: null, activeOwnStoreId: null };
    }
    if (first && first !== 'platform') {
      return { subTab: 'platform' as FleetSubTab, activeAgencyId: first, activeOwnStoreId: null };
    }
    return { subTab: 'platform' as FleetSubTab, activeAgencyId: null, activeOwnStoreId: null };
  }, [location.pathname]);

  const subTab = routeState.subTab;
  const activeAgencyId = routeState.activeAgencyId;
  const activeOwnStoreId = routeState.activeOwnStoreId;

  const setSubTab = useCallback(
    (next: FleetSubTab) => {
      const pathMap: Record<FleetSubTab, string> = {
        platform: '/agencies',
        scoped: '/agencies/scoped',
        own_fleet: '/agencies/own-fleet',
        settlements: '/agencies/settlements',
      };
      navigate(pathMap[next]);
    },
    [navigate]
  );

  const setActiveAgencyId = useCallback(
    (id: string | null) => {
      if (id) navigate(`/agencies/${id}`);
      else navigate('/agencies');
    },
    [navigate]
  );

  const setActiveOwnStoreId = useCallback(
    (id: string | null) => {
      if (id) navigate(`/agencies/own-fleet/${id}`);
      else navigate('/agencies/own-fleet');
    },
    [navigate]
  );

  const [agencies, setAgencies] = useState<FleetAgency[]>([]);
  const [ownFleetStores, setOwnFleetStores] = useState<OwnFleetStoreItem[]>([]);
  const [pendingModeRequests, setPendingModeRequests] = useState<PendingModeRequest[]>([]);
  const [restaurants, setRestaurants] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);

  const [detailRefreshTick, setDetailRefreshTick] = useState(0);

  // Directory search & filters
  const [searchQuery, setSearchQuery] = useState('');
  const [agencyFilter, setAgencyFilter] = useState<AgencyFilter>('all');
  const [modeDecisionBusyId, setModeDecisionBusyId] = useState<string | null>(null);
  const [quickActionBusyId, setQuickActionBusyId] = useState<string | null>(null);

  // Create / Edit Agency modal state
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<FleetAgency | null>(null);
  const [saving, setSaving] = useState(false);
  const [formState, setFormState] = useState({
    name: '',
    contact_person: '',
    phone: '',
    payout_model: 'FLAT' as 'FLAT' | 'TIERED' | 'ZONE',
    fixed_payout_per_order: '22',
    cod_ceiling: '15000',
    hide_payout_from_driver: true,
    is_active: true,
    tiered_rates_text: '4:20, 8:28, 999:35',
    scope_mode: 'ALL' as 'ALL' | 'SCOPED',
    assigned_restaurant_ids: [] as string[],
    manager_username: '',
    manager_password: '',
    manager_phone: '',
  });

  // Bulk Settle / Issue Official Invoice modal state
  const [settleTargetAgency, setSettleTargetAgency] = useState<FleetAgency | null>(null);
  const [settleForm, setSettleForm] = useState({
    mode: 'paid' as 'paid' | 'issue',
    period_label: new Date().toISOString().slice(0, 10),
    adjustments: '0',
    payment_method_used: 'INSTAPAY' as 'INSTAPAY' | 'BANK_TRANSFER' | 'CASH',
    payment_reference: '',
    notes: '',
  });
  const [settleReceiptFile, setSettleReceiptFile] = useState<File | null>(null);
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

  useEffect(() => {
    void loadAgencies();
  }, [loadAgencies]);

  const openCreate = () => {
    setEditing(null);
    setFormState({
      name: '',
      contact_person: '',
      phone: '',
      payout_model: 'FLAT',
      fixed_payout_per_order: '22',
      cod_ceiling: '15000',
      hide_payout_from_driver: true,
      is_active: true,
      tiered_rates_text: '4:20, 8:28, 999:35',
      scope_mode: subTab === 'scoped' ? 'SCOPED' : 'ALL',
      assigned_restaurant_ids: [],
      manager_username: '',
      manager_password: '',
      manager_phone: '',
    });
    setShowForm(true);
  };

  const openEdit = (ag: FleetAgency) => {
    setEditing(ag);
    const tiersTxt = (ag.tiered_rates || []).map((t) => `${t.max_km}:${t.payout}`).join(', ') || '4:20, 8:28, 999:35';
    const assignedIds = ag.assigned_restaurant_ids || (ag.assigned_restaurants || []).map((r) => r.id);
    setFormState({
      name: ag.name,
      contact_person: ag.contact_person || '',
      phone: ag.phone || '',
      payout_model: ag.payout_model,
      fixed_payout_per_order: String(ag.fixed_payout_per_order ?? 22),
      cod_ceiling: String(ag.cod_ceiling ?? 15000),
      hide_payout_from_driver: ag.hide_payout_from_driver,
      is_active: ag.is_active,
      tiered_rates_text: tiersTxt,
      scope_mode: assignedIds.length > 0 ? 'SCOPED' : 'ALL',
      assigned_restaurant_ids: assignedIds,
      manager_username: ag.manager_username || '',
      manager_password: '',
      manager_phone: ag.manager_phone || ag.phone || '',
    });
    setShowForm(true);
  };

  const parseTiers = (txt: string): TierRate[] =>
    txt
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((pair) => {
        const [km, pay] = pair.split(':').map((x) => Number(x.trim()));
        return { max_km: Number.isFinite(km) ? km : 999, payout: Number.isFinite(pay) ? pay : 25 };
      })
      .sort((a, b) => a.max_km - b.max_km);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.name.trim()) return;
    setSaving(true);
    const payload: Record<string, any> = {
      name: formState.name.trim(),
      contact_person: formState.contact_person.trim(),
      phone: formState.phone.trim(),
      payout_model: formState.payout_model,
      fixed_payout_per_order: Number(formState.fixed_payout_per_order || 22),
      cod_ceiling: Number(formState.cod_ceiling || 15000),
      hide_payout_from_driver: formState.hide_payout_from_driver,
      is_active: formState.is_active,
      tiered_rates: parseTiers(formState.tiered_rates_text),
      assigned_restaurant_ids: formState.scope_mode === 'SCOPED' ? formState.assigned_restaurant_ids : [],
    };
    if (formState.manager_username.trim()) payload.manager_username = formState.manager_username.trim();
    if (formState.manager_password.trim()) payload.manager_password = formState.manager_password.trim();
    if (formState.manager_phone.trim()) payload.manager_phone = formState.manager_phone.trim();

    const res = editing ? await api.updateFleetAgency(editing.id, payload) : await api.createFleetAgency(payload);
    setSaving(false);
    if (res.error) {
      onNotify(res.error, 'error');
      return;
    }
    onNotify(res.data?.message || 'تم حفظ المكتب بنجاح', 'success');
    setShowForm(false);
    await loadAgencies();
    setDetailRefreshTick((x) => x + 1);
  };

  const handleSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleTargetAgency) return;

    const adjNum = Number(settleForm.adjustments || 0);
    const previewNet = (settleTargetAgency.unsettled_net || 0) + adjNum;

    if (
      settleForm.mode === 'paid' &&
      previewNet !== 0 &&
      (settleForm.payment_method_used === 'INSTAPAY' || settleForm.payment_method_used === 'BANK_TRANSFER') &&
      !settleReceiptFile &&
      !settleForm.payment_reference.trim()
    ) {
      return onNotify('في حالة إنستاباي أو التحويل البنكي، يجب إرفاق صورة الإيصال أو إدخال الرقم المرجعي.', 'error');
    }

    const fd = new FormData();
    fd.append('mode', settleForm.mode);
    fd.append('period_label', settleForm.period_label.trim() || new Date().toISOString().slice(0, 10));
    fd.append('adjustments', String(adjNum));
    fd.append('notes', settleForm.notes.trim());
    if (settleForm.mode === 'paid') {
      fd.append('payment_method_used', settleForm.payment_method_used);
      if (settleForm.payment_reference.trim()) fd.append('payment_reference', settleForm.payment_reference.trim());
      if (settleReceiptFile) fd.append('payment_receipt', settleReceiptFile);
    }

    setSettling(true);
    const res = await api.settleFleetAgency(settleTargetAgency.id, fd);
    setSettling(false);
    if (res.error) return onNotify(res.error, 'error');
    onNotify(res.data?.message || 'تم تنفيذ التسوية المجمّعة بنجاح', 'success');
    setSettleTargetAgency(null);
    setSettleReceiptFile(null);
    setSettleForm({
      mode: 'paid',
      period_label: new Date().toISOString().slice(0, 10),
      adjustments: '0',
      payment_method_used: 'INSTAPAY',
      payment_reference: '',
      notes: '',
    });
    await loadAgencies();
    setDetailRefreshTick((x) => x + 1);
  };

  const handleQuickAgencyApproval = async (ag: FleetAgency, action: 'approve' | 'reject') => {
    let reason = '';
    if (action === 'reject') {
      const r = window.prompt(`سبب رفض طلب مكتب «${ag.name}» (اختياري):`);
      if (r === null) return;
      reason = r.trim();
    }
    setQuickActionBusyId(ag.id);
    const res = await api.agencyAction(ag.id, action, reason);
    setQuickActionBusyId(null);
    if (res.error) return onNotify(res.error, 'error');
    onNotify(res.data?.message || 'تم تنفيذ القرار بنجاح', 'success');
    await loadAgencies();
  };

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

  const platformAgencies = useMemo(() => agencies.filter((a) => !a.is_store_scoped), [agencies]);
  const scopedAgencies = useMemo(() => agencies.filter((a) => Boolean(a.is_store_scoped)), [agencies]);

  const filteredAgencies = useMemo(() => {
    const base = subTab === 'scoped' ? scopedAgencies : platformAgencies;
    const q = searchQuery.trim().toLowerCase();
    return base.filter((ag) => {
      if (q) {
        const hit =
          ag.name.toLowerCase().includes(q) ||
          (ag.contact_person || '').toLowerCase().includes(q) ||
          (ag.phone || '').toLowerCase().includes(q) ||
          (ag.manager_username || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (agencyFilter === 'active') return ag.approval_status !== 'PENDING' && ag.approval_status !== 'REJECTED' && ag.is_active;
      if (agencyFilter === 'pending') return ag.approval_status === 'PENDING';
      if (agencyFilter === 'inactive') return !ag.is_active || ag.approval_status === 'REJECTED';
      if (agencyFilter === 'cod_risk') {
        const pct = ag.cod_ceiling > 0 ? (ag.unsettled_cod / ag.cod_ceiling) * 100 : 0;
        return pct >= 70;
      }
      return true;
    });
  }, [subTab, platformAgencies, scopedAgencies, searchQuery, agencyFilter]);

  const filteredOwnStores = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return ownFleetStores;
    return ownFleetStores.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.owner_name || '').toLowerCase().includes(q) ||
        (s.owner_phone || '').toLowerCase().includes(q) ||
        (s.zone_names || []).some((z) => z.toLowerCase().includes(q))
    );
  }, [ownFleetStores, searchQuery]);

  const totals = useMemo(
    () =>
      agencies.reduce(
        (acc, a) => {
          acc.drivers += a.drivers_count || 0;
          acc.unsettledCod += a.unsettled_cod || 0;
          acc.unsettledPayout += a.unsettled_payout || 0;
          acc.unsettledTrips += a.unsettled_trips_count || 0;
          acc.pendingReviews += a.pending_review_count || 0;
          return acc;
        },
        { drivers: 0, unsettledCod: 0, unsettledPayout: 0, unsettledTrips: 0, pendingReviews: 0 }
      ),
    [agencies]
  );
  const totalOwnFleetCaptains = useMemo(
    () => ownFleetStores.reduce((sum, s) => sum + (s.captains_count || 0), 0),
    [ownFleetStores]
  );

  // Full-Page Advanced Detail Views
  const renderMainBody = () => {
    if (activeAgencyId) {
      return (
        <AgencyDetailView
          agencyId={activeAgencyId}
          canEdit={canEdit}
          canSettle={allowSettle}
          onBack={() => {
            setActiveAgencyId(null);
            void loadAgencies();
          }}
          onEditAgency={(ag) => openEdit(ag)}
          onOpenSettle={(ag) => setSettleTargetAgency(ag)}
          onNotify={onNotify}
          onSelectDriver={onSelectDriver}
          refreshSignal={detailRefreshTick}
        />
      );
    }

    if (activeOwnStoreId) {
      return (
        <OwnFleetStoreDetailView
          storeId={activeOwnStoreId}
          onBack={() => {
            setActiveOwnStoreId(null);
            void loadAgencies();
          }}
          onNotify={onNotify}
          onSelectDriver={onSelectDriver}
        />
      );
    }

    return (
      <div className="space-y-5" dir="rtl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-black text-slate-900 flex items-center gap-2">
              <Building2 className="w-6 h-6 text-primary" />
              <span>المكاتب الخارجية والأساطيل الخاصة</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              دليل المكاتب العامة والمخصصة والمطاعم ذات الأسطول الخاص — اضغط على أي بطاقة للدخول إلى صفحة التفاصيل والرادار الحي.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAgencies()}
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
              يمكنك إنشاء وتعديل المكاتب الخارجية وتسعيرها وربط المتاجر والكباتن والموافقة على طلبات تبديل الأسطول، بينما التسويات المالية المجمّعة متاحة للأدمن ومدير العمليات فقط.
            </span>
          </div>
        )}

        {/* Pending Merchant Delivery-Mode Switch Requests Banner */}
        {pendingModeRequests.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
            <h3 className="text-xs font-black text-amber-900 flex items-center gap-2">
              <Truck className="w-4 h-4 text-amber-600" />
              <span>طلبات تبديل نظام التوصيل المعلقة من المتاجر ({pendingModeRequests.length})</span>
            </h3>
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

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[11px] font-bold text-slate-500">المكاتب الخارجية (عام / مخصص)</span>
            <p className="text-2xl font-black text-slate-900 mt-1">
              {agencies.length}{' '}
              <span className="text-xs font-bold text-indigo-600">({scopedAgencies.length} مخصص)</span>
            </p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[11px] font-bold text-slate-500">سائقو المكاتب / أساطيل المتاجر</span>
            <p className="text-2xl font-black text-indigo-600 mt-1">
              {totals.drivers}{' '}
              <span className="text-xs font-bold text-emerald-600">/ {totalOwnFleetCaptains} خاص</span>
            </p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[11px] font-bold text-slate-500">عهدة COD غير مسوّاة (المكاتب)</span>
            <p className="text-xl font-black text-amber-600 mt-1">{formatEGP(totals.unsettledCod)}</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-[11px] font-bold text-slate-500">مستحقات المكاتب ({totals.unsettledTrips} رحلة)</span>
            <p className="text-xl font-black text-emerald-600 mt-1">{formatEGP(totals.unsettledPayout)}</p>
          </div>
        </div>

        {/* 3 Operational Sub-Tabs + Search & Filter Bar */}
        <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSubTab('platform')}
                className={`px-3.5 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer ${
                  subTab === 'platform' ? 'bg-primary text-white shadow-sm' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Building2 className="w-4 h-4" />
                <span>مكاتب المنصة العامة ({platformAgencies.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab('scoped')}
                className={`px-3.5 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer ${
                  subTab === 'scoped' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Store className="w-4 h-4" />
                <span>مكاتب مخصصة لمتاجر ({scopedAgencies.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab('own_fleet')}
                className={`px-3.5 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer ${
                  subTab === 'own_fleet' ? 'bg-emerald-600 text-white shadow-sm' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Truck className="w-4 h-4" />
                <span>المطاعم ذات الأسطول الخاص ({ownFleetStores.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab('settlements')}
                className={`px-3.5 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer ${
                  subTab === 'settlements' ? 'bg-slate-900 text-white shadow-sm' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Banknote className="w-4 h-4" />
                <span>التسويات وطلبات السحب</span>
                {totals.pendingReviews > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black leading-none">
                    {totals.pendingReviews}
                  </span>
                )}
              </button>
            </div>

            {subTab !== 'settlements' && (
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={subTab === 'own_fleet' ? 'ابحث باسم المطعم أو المنطقة...' : 'ابحث باسم المكتب أو الهاتف...'}
                  className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 text-xs font-bold focus:outline-none focus:border-primary"
                />
              </div>
            )}
          </div>

          {subTab !== 'own_fleet' && subTab !== 'settlements' && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 text-[11px] font-extrabold">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'active', label: 'نشط' },
                  { id: 'pending', label: 'بانتظار الاعتماد' },
                  { id: 'inactive', label: 'موقوف / مرفوض' },
                  { id: 'cod_risk', label: 'قريب من سقف COD (+70%)' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAgencyFilter(f.id)}
                  className={`px-2.5 py-1 rounded-full border cursor-pointer ${
                    agencyFilter === f.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Cards Grid / Settlements Panel */}
        {subTab === 'settlements' ? (
          <AgencySettlementsPanel
            canSettle={allowSettle}
            onNotify={onNotify}
            onOpenAgency={(id) => setActiveAgencyId(id)}
            onMutated={() => void loadAgencies()}
          />
        ) : loading ? (
          <div className="bg-white p-14 rounded-2xl border border-slate-200 flex justify-center">
            <Loader2 className="w-7 h-7 animate-spin text-primary" />
          </div>
        ) : subTab === 'own_fleet' ? (
          filteredOwnStores.length === 0 ? (
            <div className="bg-white p-12 rounded-2xl border border-slate-200 text-center space-y-2">
              <Truck className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-black text-slate-700">لا توجد مطاعم مطابقة بنظام الأسطول الخاص حالياً</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredOwnStores.map((st) => (
                <div
                  key={st.id}
                  onClick={() => setActiveOwnStoreId(st.id)}
                  className="bg-white rounded-2xl border border-slate-200 hover:border-emerald-400 hover:shadow-md transition-all cursor-pointer overflow-hidden flex flex-col"
                >
                  <div className="p-4 border-b border-slate-100 bg-slate-50/60 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-black text-sm text-slate-900 truncate">{st.name}</h3>
                      <span
                        className={`shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full ${
                          !st.is_active ? 'bg-rose-50 text-rose-700' : st.is_busy ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {!st.is_active ? 'معطّل' : st.is_busy ? 'مشغول' : 'نشط'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                      {st.zone_names.length > 0 && <span>{st.zone_names.join('، ')}</span>}
                      {st.owner_phone && (
                        <span className="inline-flex items-center gap-1 text-slate-600 font-bold" dir="ltr">
                          <Phone className="w-3 h-3" /> {st.owner_phone}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-4 flex-1 space-y-3 text-xs">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                        <span className="text-[10px] text-slate-400 block">الكباتن</span>
                        <strong className="text-emerald-700">
                          {st.online_captains_count}/{st.captains_count}
                        </strong>
                      </div>
                      <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                        <span className="text-[10px] text-slate-400 block">طلبات نشطة</span>
                        <strong className="text-indigo-600">{st.active_orders_count}</strong>
                      </div>
                      <div className="p-2 rounded-xl bg-amber-50 border border-amber-100">
                        <span className="text-[10px] text-amber-700 block">Overflow</span>
                        <strong className="text-amber-800">{st.overflow_orders_count}</strong>
                      </div>
                    </div>

                    <div className="text-[11px] font-bold text-slate-500 flex items-center justify-between">
                      <span>تسعير العميل:</span>
                      <span className="text-slate-800">
                        {st.own_fleet_customer_pricing_mode === 'FIXED'
                          ? `ثابت (${formatEGP(st.delivery_fee || 0)})`
                          : 'معادلة المنصة'}
                      </span>
                    </div>
                  </div>

                  <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-xs font-black text-emerald-700">
                    <span>فتح تفاصيل الأسطول والرادار</span>
                    <ArrowLeft className="w-4 h-4" />
                  </div>
                </div>
              ))}
            </div>
          )
        ) : filteredAgencies.length === 0 ? (
          <div className="bg-white p-12 rounded-2xl border border-slate-200 text-center space-y-2">
            <Building2 className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-black text-slate-700">
              {subTab === 'scoped' ? 'لا توجد مكاتب مخصصة لمتاجر مطابقة للبحث' : 'لا توجد مكاتب عامة مطابقة للبحث'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredAgencies.map((ag) => {
              const codPct = ag.cod_ceiling > 0 ? Math.min(100, Math.round((ag.unsettled_cod / ag.cod_ceiling) * 100)) : 0;
              const barColor = codPct >= 90 ? 'bg-rose-600' : codPct >= 70 ? 'bg-amber-500' : 'bg-emerald-500';
              return (
                <div
                  key={ag.id}
                  onClick={() => setActiveAgencyId(ag.id)}
                  className="bg-white rounded-2xl border border-slate-200 hover:border-primary hover:shadow-md transition-all cursor-pointer overflow-hidden flex flex-col"
                >
                  <div className="p-4 border-b border-slate-100 bg-slate-50/50 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-black text-sm text-slate-900 truncate">{ag.name}</h3>
                      {ag.approval_status === 'PENDING' ? (
                        <span className="shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                          بانتظار الاعتماد
                        </span>
                      ) : ag.approval_status === 'REJECTED' ? (
                        <span className="shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
                          مرفوض
                        </span>
                      ) : (
                        <span
                          className={`shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full ${
                            ag.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {ag.is_active ? 'نشط' : 'موقوف'}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      {ag.contact_person || '—'} • {ag.phone || 'بدون هاتف'}
                      {ag.manager_username ? ` • @${ag.manager_username}` : ''}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                        {ag.is_store_scoped
                          ? `مخصص لـ ${(ag.assigned_restaurants || []).length} متجر`
                          : 'نطاق المنصة ككل'}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {ag.payout_model === 'FLAT'
                          ? `${formatEGP(ag.fixed_payout_per_order)} / طلب`
                          : ag.payout_model_label}
                      </span>
                      {(ag.pending_review_count || 0) > 0 && (
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200">
                          {ag.pending_review_count} طلب سحب/تسوية للمراجعة
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-4 flex-1 space-y-3 text-xs">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                        <span className="text-[10px] text-slate-400 block">الكباتن</span>
                        <strong className="text-slate-900 inline-flex items-center gap-0.5">
                          <Users className="w-3 h-3 text-primary" /> {ag.online_drivers_count ?? 0}/{ag.drivers_count}
                        </strong>
                      </div>
                      <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                        <span className="text-[10px] text-slate-400 block">رحلات معلّقة</span>
                        <strong className="text-indigo-700">{ag.unsettled_trips_count}</strong>
                      </div>
                      <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                        <span className="text-[10px] text-slate-400 block">مستحق المكتب</span>
                        <strong className="text-emerald-700">{Math.round(ag.unsettled_payout)} ج.م</strong>
                      </div>
                    </div>

                    {/* COD Ceiling Progress Bar */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span className="text-slate-500">عهدة COD المعلّقة: {formatEGP(ag.unsettled_cod)}</span>
                        <span className={codPct >= 90 ? 'text-rose-600 font-black' : 'text-slate-600'}>{codPct}%</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${codPct}%` }} />
                      </div>
                    </div>

                    {canEdit && ag.approval_status === 'PENDING' && (
                      <div
                        className="flex items-center gap-2 pt-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={quickActionBusyId === ag.id}
                          onClick={() => void handleQuickAgencyApproval(ag, 'approve')}
                          className="flex-1 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> اعتماد فوري
                        </button>
                        <button
                          type="button"
                          disabled={quickActionBusyId === ag.id}
                          onClick={() => void handleQuickAgencyApproval(ag, 'reject')}
                          className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-[11px] font-black cursor-pointer"
                        >
                          رفض
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-xs font-black text-primary">
                    <span>فتح تفاصيل المكتب</span>
                    <ArrowLeft className="w-4 h-4" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {renderMainBody()}

      {/* Create/Edit Agency Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white rounded-2xl w-full max-w-lg p-5 space-y-4 shadow-xl max-h-[92vh] overflow-y-auto" dir="rtl">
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

      {/* Bulk Settlement / Issue Official Invoice Modal */}
      {settleTargetAgency && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSettle}
            className="bg-white rounded-2xl w-full max-w-lg p-5 space-y-4 shadow-xl max-h-[92vh] overflow-y-auto"
            dir="rtl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-black text-slate-900 flex items-center gap-2">
                <Wallet className="w-5 h-5 text-emerald-600" />
                <span>فاتورة تسوية — {settleTargetAgency.name}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setSettleTargetAgency(null);
                  setSettleReceiptFile(null);
                }}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 p-3.5 rounded-xl text-xs space-y-1">
              <div className="flex justify-between"><span>عدد الرحلات المكتملة:</span><strong>{settleTargetAgency.unsettled_trips_count}</strong></div>
              <div className="flex justify-between"><span>إجمالي COD المحصّل:</span><strong className="text-amber-600">{formatEGP(settleTargetAgency.unsettled_cod)}</strong></div>
              <div className="flex justify-between"><span>مستحق المكتب:</span><strong className="text-emerald-600">{formatEGP(settleTargetAgency.unsettled_payout)}</strong></div>
              <div className="flex justify-between border-t border-slate-200 pt-1">
                <span>الصافي المبدئي:</span>
                <strong>
                  {formatEGP(Math.abs(settleTargetAgency.unsettled_net))}{' '}
                  ({settleTargetAgency.unsettled_net < 0 ? 'مستحق للمكتب' : settleTargetAgency.unsettled_net > 0 ? 'على المكتب للمنصة' : 'متعادل'})
                </strong>
              </div>
              {settleTargetAgency.payout_bank_details && (
                <div className="pt-1 border-t border-slate-200 text-[11px] text-indigo-700 font-bold">
                  حساب المكتب المسجّل: {settleTargetAgency.payout_bank_details}
                </div>
              )}
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-black text-slate-700 block mb-1.5">نوع الفاتورة</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSettleForm((s) => ({ ...s, mode: 'paid' }))}
                    className={`py-2 px-3 rounded-xl border text-xs font-black cursor-pointer ${
                      settleForm.mode === 'paid'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    تسوية فورية (مدفوعة الآن)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettleForm((s) => ({ ...s, mode: 'issue' }))}
                    className={`py-2 px-3 rounded-xl border text-xs font-black cursor-pointer ${
                      settleForm.mode === 'issue'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    إصدار فاتورة بانتظار السداد
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
              </div>

              {settleForm.mode === 'paid' && (
                <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    <label className="font-black text-slate-700 block mb-1.5">طريقة التحويل / السداد</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'INSTAPAY', label: 'إنستاباي' },
                          { id: 'BANK_TRANSFER', label: 'تحويل بنكي' },
                          { id: 'CASH', label: 'نقدي (كاش)' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSettleForm((s) => ({ ...s, payment_method_used: m.id }))}
                          className={`py-2 px-2 rounded-xl border text-xs font-black cursor-pointer ${
                            settleForm.payment_method_used === m.id
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="font-bold text-slate-600 block mb-1">
                      الرقم المرجعي للتحويل {settleForm.payment_method_used !== 'CASH' ? '(إجباري أو صورة الإيصال)' : '(اختياري)'}
                    </label>
                    <input
                      value={settleForm.payment_reference}
                      onChange={(e) => setSettleForm((s) => ({ ...s, payment_reference: e.target.value }))}
                      placeholder="رقم التحويل المرجعي"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-600 block mb-1">
                      صورة إيصال التحويل {settleForm.payment_method_used !== 'CASH' ? '(إجباري أو الرقم المرجعي)' : '(اختياري للكاش)'}
                    </label>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => setSettleReceiptFile(e.target.files?.[0] || null)}
                      className="w-full px-3 py-2 rounded-xl border border-dashed border-slate-300 bg-white"
                    />
                  </div>
                </div>
              )}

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
              <button
                type="button"
                onClick={() => {
                  setSettleTargetAgency(null);
                  setSettleReceiptFile(null);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={settling}
                className="px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black cursor-pointer disabled:opacity-50"
              >
                {settling
                  ? 'جاري التنفيذ...'
                  : settleForm.mode === 'issue'
                    ? 'إصدار الفاتورة للمكتب'
                    : 'تأكيد التسوية وإغلاق الرحلات'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
