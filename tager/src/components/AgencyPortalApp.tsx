import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowUpCircle,
  Bike,
  Building2,
  Car,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Headphones,
  History,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Package,
  Power,
  Radar,
  RefreshCw,
  Save,
  ShieldAlert,
  Store,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../api/client';
import { centrifugo } from '../api/centrifugo';
import { useAuthStore } from '../store/authStore';
import type {
  AgencyDashboardData,
  AgencySettlementInvoice,
  FleetActiveTripBrief,
  PartnerCaptain,
} from '../types';
import { FleetLiveMap, formatRelativeSeen } from './FleetLiveMap';
import { SupportCenter } from './SupportCenter';

type AgencyTab = 'overview' | 'radar' | 'captains' | 'trips' | 'settlements' | 'support';

const AGENCY_TAB_TO_PATH: Record<AgencyTab, string> = {
  overview: '/agency/overview',
  radar: '/agency/radar',
  captains: '/agency/captains',
  trips: '/agency/trips',
  settlements: '/agency/settlements',
  support: '/agency/support',
};

const fmt = (n: number) => `${Number(n || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;

export const AgencyPortalApp: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const location = useLocation();
  const navigate = useNavigate();

  const tab: AgencyTab = useMemo(() => {
    const clean = location.pathname.replace(/^\/agency\/?/, '').replace(/\/+$/, '');
    const seg = clean.split('/')[0] || '';
    if (seg === 'radar' || seg === 'captains' || seg === 'trips' || seg === 'settlements' || seg === 'support') {
      return seg;
    }
    return 'overview';
  }, [location.pathname]);

  const setTab = useCallback(
    (next: AgencyTab) => {
      navigate(AGENCY_TAB_TO_PATH[next]);
    },
    [navigate]
  );

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AgencyDashboardData | null>(null);
  const [isRealtimeLive, setIsRealtimeLive] = useState(false);

  const [selectedCaptainUserId, setSelectedCaptainUserId] = useState<string | null>(null);
  const [reassignTargetByTrip, setReassignTargetByTrip] = useState<Record<string, string>>({});
  const [reassigningTripId, setReassigningTripId] = useState<string | null>(null);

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

  // Payout settings & Settlement / Withdrawal modal state
  const [payoutAccountInput, setPayoutAccountInput] = useState('');
  const [savingPayoutAccount, setSavingPayoutAccount] = useState(false);
  const [settlementModal, setSettlementModal] = useState<{
    mode: 'request' | 'submit';
    invoice?: AgencySettlementInvoice;
  } | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'INSTAPAY' | 'BANK_TRANSFER' | 'CASH'>('INSTAPAY');
  const [paymentReference, setPaymentReference] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [modalPayoutAccount, setModalPayoutAccount] = useState('');
  const [modalNotes, setModalNotes] = useState('');
  const [submittingSettlement, setSubmittingSettlement] = useState(false);
  const [previewReceiptUrl, setPreviewReceiptUrl] = useState<string | null>(null);

  const loadDashboard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const res = await api.getAgencyDashboard();
    if (res.data) {
      setData(res.data);
      setPayoutAccountInput((prev) =>
        prev === '' && res.data?.agency?.payout_bank_details ? res.data.agency.payout_bank_details : prev
      );
    } else if (res.error && !silent) {
      toast.error(res.error);
    }
    if (!silent) setLoading(false);
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  // Isolated Real-Time Centrifugo subscription (tracking:agency_<id>)
  const trackingChannel = data?.tracking_channel;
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

        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            captains: prev.captains.map((c) =>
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
            ),
          };
        });
      } else if (
        evType === 'FLEET_TRIP_UPDATED' ||
        evType === 'AGENCY_INVOICE_ISSUED' ||
        evType === 'AGENCY_SETTLEMENT_PAID' ||
        evType === 'AGENCY_SETTLEMENT_APPROVED' ||
        evType === 'AGENCY_SETTLEMENT_REJECTED'
      ) {
        if (payload?.message && evType !== 'FLEET_TRIP_UPDATED') {
          toast.info(String(payload.message));
        }
        void loadDashboard(true);
      }
    });

    return () => {
      unsub();
      setIsRealtimeLive(false);
    };
  }, [trackingChannel, loadDashboard]);

  // Gentle fallback polling while viewing live radar
  useEffect(() => {
    if (tab !== 'radar') return;
    const timer = window.setInterval(() => {
      void loadDashboard(true);
    }, 20000);
    return () => window.clearInterval(timer);
  }, [tab, loadDashboard]);

  const handleAddCaptain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim()) return toast.error('يرجى إدخال رقم هاتف الكابتن.');
    setAdding(true);
    const res = await api.addAgencyCaptain({
      name: name.trim(),
      phone_number: phone.trim(),
      password: password.trim() || undefined,
      vehicle_type: vehicleType,
      license_plate: vehicleType === 'BICYCLE' ? '' : licensePlate.trim(),
    });
    setAdding(false);
    if (res.error || !res.data) return toast.error(res.error || 'تعذر إضافة الكابتن.');
    toast.success(res.data.message || 'تم إضافة وتفعيل الكابتن فوراً');
    if (res.data.credentials) setCreatedCreds(res.data.credentials);
    setName('');
    setPhone('');
    setPassword('');
    setLicensePlate('');
    void loadDashboard();
  };

  const handleToggleCaptain = async (c: PartnerCaptain) => {
    setBusyId(c.id);
    const res = await api.updateAgencyCaptain(c.id, { is_active: !c.is_active });
    setBusyId(null);
    if (res.error) return toast.error(res.error);
    toast.success(c.is_active ? 'تم إيقاف الكابتن مؤقتاً' : 'تم تفعيل الكابتن');
    void loadDashboard();
  };

  const handleResetPwd = async (c: PartnerCaptain) => {
    const nextPwd = window.prompt(`أدخل كلمة مرور جديدة للكابتن ${c.name} (6 أحرف على الأقل):`);
    if (!nextPwd) return;
    setBusyId(c.id);
    const res = await api.updateAgencyCaptain(c.id, { password: nextPwd.trim() });
    setBusyId(null);
    if (res.error) return toast.error(res.error);
    toast.success('تم تغيير كلمة مرور الكابتن بنجاح');
  };

  const handleRemoveCaptain = async (c: PartnerCaptain) => {
    if (!window.confirm(`هل تريد فصل الكابتن "${c.name}" عن مكتبك؟`)) return;
    setBusyId(c.id);
    const res = await api.removeAgencyCaptain(c.id);
    setBusyId(null);
    if (res.error) return toast.error(res.error);
    toast.success('تم فصل الكابتن عن مكتبك');
    void loadDashboard();
  };

  const handleReassignTrip = async (trip: FleetActiveTripBrief) => {
    const targetProfileId = reassignTargetByTrip[trip.id];
    if (!targetProfileId) return toast.error('اختر الكابتن البديل من مكتبك أولاً.');
    const reason = window.prompt('سبب تبديل الكابتن (اختياري — يُحفظ في سجل العمليات):') || '';
    setReassigningTripId(trip.id);
    const res = await api.reassignAgencyTrip(trip.id, targetProfileId, reason.trim());
    setReassigningTripId(null);
    if (res.error) return toast.error(res.error);
    toast.success(res.data?.message || 'تم تبديل الكابتن بنجاح');
    setReassignTargetByTrip((p) => ({ ...p, [trip.id]: '' }));
    void loadDashboard(true);
  };

  const handleSavePayoutAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPayoutAccount(true);
    const res = await api.updateAgencyPayoutSettings(payoutAccountInput.trim());
    setSavingPayoutAccount(false);
    if (res.error) return toast.error(res.error);
    toast.success(res.data?.message || 'تم حفظ بيانات حساب الاستلام');
    void loadDashboard(true);
  };

  const openSettlementModal = (mode: 'request' | 'submit', invoice?: AgencySettlementInvoice) => {
    setPaymentMethod('INSTAPAY');
    setPaymentReference('');
    setReceiptFile(null);
    setModalPayoutAccount(agency?.payout_bank_details || payoutAccountInput || '');
    setModalNotes('');
    setSettlementModal({ mode, invoice });
  };

  const handleSubmitSettlementModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlementModal || !agency) return;

    const isPayableToAgency =
      settlementModal.mode === 'submit'
        ? settlementModal.invoice?.direction === 'PAYABLE_TO_AGENCY'
        : agency.unsettled_net < 0;

    const isDueFromAgency =
      settlementModal.mode === 'submit'
        ? settlementModal.invoice?.direction === 'DUE_FROM_AGENCY'
        : agency.unsettled_net > 0;

    if (isPayableToAgency && paymentMethod !== 'CASH' && !modalPayoutAccount.trim()) {
      return toast.error('يرجى إدخال بيانات حساب استلام المكتب (إنستاباي أو الحساب البنكي).');
    }

    if (
      isDueFromAgency &&
      (paymentMethod === 'INSTAPAY' || paymentMethod === 'BANK_TRANSFER') &&
      !receiptFile &&
      !paymentReference.trim()
    ) {
      return toast.error('في التحويل البنكي أو إنستاباي، يجب رفع صورة الإيصال أو إدخال الرقم المرجعي.');
    }

    const fd = new FormData();
    fd.append('payment_method_used', paymentMethod);
    if (paymentReference.trim()) fd.append('payment_reference', paymentReference.trim());
    if (receiptFile) fd.append('payment_receipt', receiptFile);
    if (modalPayoutAccount.trim()) fd.append('agency_payout_account', modalPayoutAccount.trim());
    if (modalNotes.trim()) fd.append('notes', modalNotes.trim());

    setSubmittingSettlement(true);
    const res =
      settlementModal.mode === 'submit' && settlementModal.invoice
        ? await api.submitAgencySettlementPayment(settlementModal.invoice.id, fd)
        : await api.requestAgencySettlement(fd);
    setSubmittingSettlement(false);

    if (res.error) return toast.error(res.error);
    toast.success(res.data?.message || 'تم إرسال الطلب للمراجعة المالية بنجاح');
    setSettlementModal(null);
    void loadDashboard(true);
  };

  const copyText = (val: string, label: string) => {
    if (!val) return;
    navigator.clipboard?.writeText(val);
    toast.success(`تم نسخ ${label}`);
  };

  const agency = data?.agency;
  const activeTrips = data?.active_trips || [];
  const activeCaptains = useMemo(
    () => (data?.captains || []).filter((c) => c.is_active && !c.is_suspended),
    [data?.captains]
  );

  const radarOrderPins = useMemo(
    () =>
      activeTrips.map((t) => ({
        id: t.id,
        order_number: t.order_number,
        customer_name: t.customer_name,
        delivery_address_text: t.delivery_address_text,
        dropoff_lat: t.dropoff_lat,
        dropoff_lng: t.dropoff_lng,
        assigned_driver_name: t.driver_name,
        is_picked_up: t.is_picked_up,
        delivery_sequence: t.delivery_sequence,
      })),
    [activeTrips]
  );

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-800" dir="rtl">
      {/* Top Partner Portal Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/nawlny-logo.png"
            alt="ناولني"
            className="w-10 h-10 rounded-xl object-cover shadow-sm shrink-0"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-black text-sm sm:text-base text-slate-900 truncate">
                {agency?.name || 'مكتب التوصيل الخارجي'}
              </h1>
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-black">
                <Building2 className="w-3 h-3" /> بوابة الشركاء (3PL)
              </span>
            </div>
            <p className="text-[11px] text-slate-500 truncate">
              مدير المكتب: {user?.first_name || user?.username} (@{user?.username})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 cursor-pointer"
            title="تحديث البيانات"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => logout()}
            className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">تسجيل الخروج</span>
          </button>
        </div>
      </header>

      {/* Navigation Tabs */}
      <nav className="bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center gap-1 overflow-x-auto">
        {(
          [
            { id: 'overview', label: 'نظرة عامة والتعاقد', icon: LayoutDashboard },
            {
              id: 'radar',
              label: `المتابعة الحية (الرادار)${activeTrips.length > 0 ? ` • ${activeTrips.length}` : ''}`,
              icon: Radar,
            },
            { id: 'captains', label: `كباتن المكتب (${data?.captains.length ?? 0})`, icon: Users },
            { id: 'trips', label: `الرحلات (${data?.recent_trips.length ?? 0})`, icon: History },
            {
              id: 'settlements',
              label: `التسويات وطلبات السحب${
                (data?.agency?.open_settlement_count ?? 0) > 0
                  ? ` • ${data?.agency?.open_settlement_count}`
                  : ''
              }`,
              icon: Wallet,
            },
            { id: 'support', label: 'الدعم الفني', icon: Headphones },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <NavLink
              key={t.id}
              to={AGENCY_TAB_TO_PATH[t.id]}
              className={`px-4 py-3.5 text-xs font-extrabold border-b-2 transition flex items-center gap-2 shrink-0 cursor-pointer ${
                active
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6">
        {loading && !data ? (
          <div className="p-16 flex justify-center">
            <Loader2 className="w-7 h-7 animate-spin text-primary" />
          </div>
        ) : tab === 'support' ? (
          <SupportCenter />
        ) : !data || !agency ? (
          <div className="p-12 bg-white rounded-2xl border border-slate-200 text-center text-sm font-bold text-slate-500">
            تعذر تحميل بيانات مكتب التوصيل.
          </div>
        ) : tab === 'radar' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Live Radar Map */}
            <div className="lg:col-span-8 space-y-3">
              <FleetLiveMap
                captains={data.captains}
                orderPins={radarOrderPins}
                selectedCaptainUserId={selectedCaptainUserId}
                onSelectCaptain={(c) => setSelectedCaptainUserId(c ? c.user_id : null)}
                isRealtimeConnected={isRealtimeLive}
                heightClass="h-[440px] lg:h-[580px]"
              />
            </div>

            {/* Right Sidebar: Active Trips (Pre-Pickup Internal Reassign) + Quick Captain Focus */}
            <div className="lg:col-span-4 space-y-4">
              {/* Active Trips & Pre-Pickup Reassign */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                  <h2 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                    <Package className="w-4 h-4 text-primary" />
                    <span>الرحلات الجارية الآن ({activeTrips.length})</span>
                  </h2>
                  <span className="text-[10px] font-bold text-slate-400">تبديل داخلي قبل الاستلام</span>
                </div>

                {activeTrips.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400 font-bold">
                    لا توجد رحلات نشطة لكباتن مكتبك حالياً.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
                    {activeTrips.map((trip) => {
                      const otherCaptains = activeCaptains.filter((c) => c.user_id !== trip.driver_id);
                      return (
                        <div key={trip.id} className="p-3.5 space-y-2 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-black text-slate-900">#{trip.order_number}</div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5 truncate">
                                <Store className="w-3 h-3 shrink-0" />
                                <span className="truncate">{trip.restaurant_name}</span>
                              </div>
                            </div>
                            <span
                              className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                trip.is_picked_up
                                  ? 'bg-blue-50 text-blue-700'
                                  : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {trip.status_display}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-slate-600">
                            <button
                              type="button"
                              onClick={() => trip.driver_id && setSelectedCaptainUserId(trip.driver_id)}
                              className="font-bold text-indigo-700 hover:underline flex items-center gap-1 cursor-pointer"
                            >
                              <MapPin className="w-3 h-3" />
                              <span>الكابتن: {trip.driver_name || 'غير محدد'}</span>
                            </button>
                            <span className="font-extrabold text-slate-800">{fmt(trip.total_amount)}</span>
                          </div>

                          {trip.can_reassign_pre_pickup ? (
                            <div className="flex items-center gap-1.5 pt-1">
                              <select
                                value={reassignTargetByTrip[trip.id] || ''}
                                onChange={(e) =>
                                  setReassignTargetByTrip((p) => ({ ...p, [trip.id]: e.target.value }))
                                }
                                className="flex-1 min-w-0 px-2 py-1.5 rounded-xl border border-slate-200 bg-white text-[11px] font-bold"
                              >
                                <option value="">تبديل إلى كابتن آخر بالمكتب...</option>
                                {otherCaptains.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name} ({c.is_online ? (c.is_busy ? 'مشغول' : 'متاح') : 'غير متصل'})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={reassigningTripId === trip.id || !reassignTargetByTrip[trip.id]}
                                onClick={() => void handleReassignTrip(trip)}
                                className="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 shrink-0"
                              >
                                <ArrowLeftRight className="w-3 h-3" />
                                <span>تبديل</span>
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-100 text-[10px] font-bold text-slate-500">
                              <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>تم استلام الطلب — التبديل بعد الاستلام يتم عبر المشرف فقط</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Quick Captain Radar Roster */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 font-black text-xs text-slate-900">
                  كباتن المكتب على الرادار ({data.captains.length})
                </div>
                <div className="divide-y divide-slate-100 max-h-[260px] overflow-y-auto">
                  {data.captains.map((c) => {
                    const isSelected = selectedCaptainUserId === c.user_id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedCaptainUserId(c.user_id)}
                        className={`w-full text-right px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                          isSelected ? 'bg-pink-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              !c.is_online
                                ? 'bg-slate-400'
                                : c.is_busy || (c.active_trips_count || 0) > 0
                                  ? 'bg-blue-600'
                                  : 'bg-emerald-500'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{c.name}</div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {formatRelativeSeen(c.last_seen_at)}
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 flex items-center gap-1.5">
                          {(c.active_trips_count || 0) > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 text-[10px] font-black">
                              {c.active_trips_count} طلب
                            </span>
                          )}
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        ) : tab === 'overview' ? (
          <div className="space-y-5">
            {/* Financial KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                <div className="text-xs text-slate-500 font-bold flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-primary" /> كباتن المكتب
                </div>
                <div className="text-2xl font-black text-slate-900 mt-1">{agency.drivers_count}</div>
                <div className="text-[11px] text-emerald-600 font-bold mt-0.5">
                  متصل الآن: {agency.online_drivers_count ?? 0}
                </div>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                <div className="text-xs text-slate-500 font-bold flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-amber-600" /> COD معلّق (عهدة)
                </div>
                <div className="text-2xl font-black text-amber-600 mt-1">{fmt(agency.unsettled_cod)}</div>
                <div className="text-[11px] text-slate-400 font-bold mt-0.5">
                  السقف التعاقدي: {fmt(agency.cod_ceiling)}
                </div>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                <div className="text-xs text-slate-500 font-bold">مستحق المكتب (غير مسوّى)</div>
                <div className="text-2xl font-black text-emerald-600 mt-1">{fmt(agency.unsettled_payout)}</div>
                <div className="text-[11px] text-slate-400 font-bold mt-0.5">
                  {agency.unsettled_trips_count} رحلة مكتملة
                </div>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                <div className="text-xs text-slate-500 font-bold">صافي التسوية القادمة</div>
                <div className={`text-2xl font-black mt-1 ${agency.unsettled_net > 0 ? 'text-amber-700' : agency.unsettled_net < 0 ? 'text-emerald-600' : 'text-slate-900'}`}>
                  {fmt(Math.abs(agency.unsettled_net))}
                </div>
                <div className="text-[11px] text-slate-400 font-bold mt-0.5">
                  {agency.unsettled_net > 0
                    ? 'عهدة مطلوبة للمنصة'
                    : agency.unsettled_net < 0
                      ? 'مستحقات لصالح مكتبك (قابلة للسحب)'
                      : 'الرصيد متعادل'}
                </div>
              </div>
            </div>

            {/* Quick Financial Action Banner */}
            {(agency.unsettled_trips_count > 0 || data.has_open_settlement) && (
              <div
                className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
                  data.has_open_settlement
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-950'
                    : agency.unsettled_net < 0
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                <div className="text-xs space-y-0.5">
                  <div className="font-black text-sm flex items-center gap-1.5">
                    {data.has_open_settlement ? (
                      <>
                        <Clock className="w-4 h-4 text-indigo-600" />
                        <span>لديك فاتورة تسوية أو طلب سحب مفتوح حالياً</span>
                      </>
                    ) : agency.unsettled_net < 0 ? (
                      <>
                        <ArrowDownCircle className="w-4 h-4 text-emerald-600" />
                        <span>مستحقات جاهزة للسحب: {fmt(Math.abs(agency.unsettled_net))}</span>
                      </>
                    ) : (
                      <>
                        <ArrowUpCircle className="w-4 h-4 text-amber-600" />
                        <span>عهدة COD جاهزة للتوريد والتسوية: {fmt(agency.unsettled_net)}</span>
                      </>
                    )}
                  </div>
                  <p className="opacity-80">
                    {data.has_open_settlement
                      ? 'تابع حالة الفاتورة أو ارفع إيصال التحويل من قسم «الرحلات والتسويات والسحب».'
                      : `دفعة واحدة تشمل كل الرحلات المكتملة غير المسوّاة (${agency.unsettled_trips_count} رحلة).`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('settlements')}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black cursor-pointer shrink-0"
                >
                  فتح التسويات وطلبات السحب
                </button>
              </div>
            )}

            {/* Quick CTA to Live Radar */}
            <div className="bg-gradient-to-l from-slate-900 to-indigo-950 text-white p-5 rounded-2xl flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-black flex items-center gap-2">
                  <Radar className="w-4 h-4 text-emerald-400" />
                  <span>لوحة المتابعة الحية لكباتن مكتبك</span>
                </div>
                <p className="text-xs text-slate-300 mt-1">
                  تابع مواقع كباتنك لحظياً على الخريطة، راقب الرحلات الجارية ({activeTrips.length})، وبدّل الكابتن داخلياً قبل الاستلام عند الحاجة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('radar')}
                className="px-4 py-2 rounded-xl bg-white text-slate-900 hover:bg-slate-100 text-xs font-black cursor-pointer"
              >
                فتح الرادار الحي
              </button>
            </div>

            {/* Read-only Contract Terms & Store Scope */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-black text-slate-900">بنود التعاقد ونطاق العمل (تُدار من إدارة العمليات)</h2>
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {agency.payout_model === 'FLAT'
                    ? `مبلغ ثابت: ${fmt(agency.fixed_payout_per_order)} / طلب`
                    : agency.payout_model === 'TIERED'
                      ? 'تسعير بشرائح المسافة'
                      : 'معادلة المنطقة'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-slate-600 flex items-center gap-1">
                  <Store className="w-4 h-4 text-slate-400" /> نطاق المتاجر:
                </span>
                {agency.is_store_scoped ? (
                  agency.assigned_restaurants.map((r) => (
                    <span
                      key={r.id}
                      className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold text-[11px]"
                    >
                      {r.name}
                    </span>
                  ))
                ) : (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[11px]">
                    يخدم كل متاجر المنصة
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : tab === 'captains' ? (
          <div className="space-y-5">
            {/* Add Captain Form */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <div>
                <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-primary" />
                  <span>إضافة كابتن جديد لمكتبك (تفعيل فوري تحت مسؤولية المكتب)</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  بمجرد الإضافة يتفعل حساب الكابتن مباشرةً للعمل على تطبيق «ناولني كابتن»، مع احتفاظ إدارة المنصة بصلاحية الإيقاف والرقابة.
                </p>
              </div>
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
                  placeholder="كلمة مرور (تلقائية لو فارغة)"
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
                  placeholder="رقم اللوحة"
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
                  <div className="text-emerald-900 space-y-0.5">
                    <div className="font-black flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span>تم إنشاء وتفعيل الكابتن! بيانات الدخول:</span>
                    </div>
                    <div dir="ltr" className="font-mono font-bold text-left">
                      User: {createdCreds.username} | Phone: {createdCreds.phone_number}
                      {createdCreds.password ? ` | Pass: ${createdCreds.password}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const txt = `بيانات دخول كابتن ناولني:\nاسم المستخدم: ${createdCreds.username}\nالموبايل: ${createdCreds.phone_number}${createdCreds.password ? `\nكلمة المرور: ${createdCreds.password}` : ''}`;
                      navigator.clipboard?.writeText(txt);
                      toast.success('تم نسخ بيانات الدخول');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ</span>
                  </button>
                </div>
              )}
            </div>

            {/* Agency Captains Roster */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 font-black text-sm text-slate-900">
                قائمة كباتن مكتبك ({data.captains.length})
              </div>
              {data.captains.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-400 font-bold">
                  لا يوجد كباتن مسجّلون في مكتبك حالياً.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.captains.map((c) => (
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
                                <ShieldAlert className="w-3 h-3" /> موقوف من المنصة
                              </span>
                            ) : !c.is_active ? (
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold">
                                معطّل
                              </span>
                            ) : c.is_busy ? (
                              <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">
                                في رحلة توصيل
                              </span>
                            ) : c.is_online ? (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                متصل الآن
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
                                غير متصل
                              </span>
                            )}
                          </div>
                          <div className="text-slate-500 mt-0.5">
                            {c.phone_number}
                            {c.license_plate ? ` • لوحة: ${c.license_plate}` : ''} • {c.total_delivered_orders} رحلة مكتملة • {formatRelativeSeen(c.last_seen_at)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCaptainUserId(c.user_id);
                            setTab('radar');
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          title="عرض موقع الكابتن على الرادار"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          <span>الخريطة</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === c.id || c.is_suspended}
                          onClick={() => void handleToggleCaptain(c)}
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
                          onClick={() => void handleResetPwd(c)}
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
                          title="فصل الكابتن عن مكتبك"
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
        ) : tab === 'settlements' ? (
          <div className="space-y-5">
            {/* Top Financial Grid: Live Unsettled Batch Action + Payout Account Settings */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Unsettled Batch Action Card */}
              <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-primary" />
                      <span>الرصيد المعلّق وطلبات السحب / التسوية</span>
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      كل فاتورة تغطي دفعة واحدة رسمية لكل الرحلات المكتملة غير المسوّاة دون تداخل.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-black">
                    {agency.unsettled_trips_count} رحلة غير مسوّاة
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-100">
                    <div className="text-[10px] font-bold text-amber-800">عهدة الكاش (COD)</div>
                    <div className="text-sm font-black text-amber-700 mt-0.5">{fmt(agency.unsettled_cod)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-100">
                    <div className="text-[10px] font-bold text-emerald-800">مستحق المكتب</div>
                    <div className="text-sm font-black text-emerald-700 mt-0.5">{fmt(agency.unsettled_payout)}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-900 text-white">
                    <div className="text-[10px] font-bold text-slate-300">
                      {agency.unsettled_net < 0
                        ? 'صافي مستحق للمكتب'
                        : agency.unsettled_net > 0
                          ? 'صافي مطلوب للمنصة'
                          : 'الصافي'}
                    </div>
                    <div className="text-sm font-black mt-0.5">{fmt(Math.abs(agency.unsettled_net))}</div>
                  </div>
                </div>

                {data.has_open_settlement ? (
                  <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 flex items-start gap-2">
                    <Clock className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-black">يوجد فاتورة تسوية مفتوحة أو طلب سحب قيد المراجعة حالياً</div>
                      <p className="text-[11px] opacity-80 mt-0.5">
                        لا يمكن رفع طلب جديد قبل إغلاق أو مراجعة الفاتورة المفتوحة في السجل أدناه.
                      </p>
                    </div>
                  </div>
                ) : agency.unsettled_trips_count === 0 ? (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 font-bold text-center">
                    لا توجد رحلات مكتملة غير مسوّاة حالياً.
                  </div>
                ) : agency.unsettled_net < 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                    <div className="text-xs text-emerald-950">
                      <div className="font-black">رصيدك دائن لصالح مكتبك ({fmt(Math.abs(agency.unsettled_net))})</div>
                      <div className="text-[11px] opacity-80">
                        ارفع طلب سحب رسمي لتقوم الإدارة بتحويل المستحقات وإرفاق إيصال التحويل.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openSettlementModal('request')}
                      className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <ArrowDownCircle className="w-4 h-4" />
                      <span>طلب سحب مستحقات المكتب</span>
                    </button>
                  </div>
                ) : agency.unsettled_net > 0 ? (
                  <div className="space-y-3">
                    {/* Platform Bank / InstaPay Details */}
                    {data.platform_finance && (
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2">
                        <div className="font-black text-slate-800 flex items-center gap-1.5">
                          <Landmark className="w-4 h-4 text-primary" />
                          <span>بيانات حساب المنصة لتوريد العهدة ({data.platform_finance.platform_legal_name || 'ناولني'})</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                          {(data.platform_finance.platform_instapay_address || data.platform_finance.platform_instapay_phone) && (
                            <div className="p-2.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-slate-400 font-bold">إنستاباي (InstaPay)</div>
                                <div className="font-mono font-black text-slate-900 truncate" dir="ltr">
                                  {data.platform_finance.platform_instapay_address || data.platform_finance.platform_instapay_phone}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  copyText(
                                    data.platform_finance?.platform_instapay_address ||
                                      data.platform_finance?.platform_instapay_phone ||
                                      '',
                                    'حساب إنستاباي'
                                  )
                                }
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer shrink-0"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                          {data.platform_finance.platform_bank_account && (
                            <div className="p-2.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-slate-400 font-bold">
                                  {data.platform_finance.platform_bank_name || 'الحساب البنكي'}
                                </div>
                                <div className="font-mono font-black text-slate-900 truncate" dir="ltr">
                                  {data.platform_finance.platform_bank_account}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  copyText(data.platform_finance?.platform_bank_account || '', 'الحساب البنكي')
                                }
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer shrink-0"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                      <div className="text-xs text-amber-950">
                        <div className="font-black">مطلوب توريد صافي العهدة: {fmt(agency.unsettled_net)}</div>
                        <div className="text-[11px] opacity-80">
                          حوّل المبلغ للمنصة وارفع إيصال التحويل أو الرقم المرجعي لاعتماد التصفية.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openSettlementModal('request')}
                        className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Upload className="w-4 h-4" />
                        <span>سداد العهدة ورفع إيصال التحويل</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-xs font-bold text-slate-700">الدفعة متعادلة (الصافي 0 ج.م) — يمكنك إغلاقها للمراجعة.</div>
                    <button
                      type="button"
                      onClick={() => openSettlementModal('request')}
                      className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-black cursor-pointer"
                    >
                      رفع طلب تسوية
                    </button>
                  </div>
                )}
              </div>

              {/* Saved Payout Account Card */}
              <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col justify-between space-y-3">
                <div>
                  <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                    <Landmark className="w-4 h-4 text-indigo-600" />
                    <span>حساب استلام مستحقات المكتب</span>
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-1">
                    احفظ عنوان إنستاباي (InstaPay) أو رقم الحساب البنكي / IBAN أو المحفظة الإلكترونية لتُستخدم تلقائياً عند رفع طلبات السحب.
                  </p>
                </div>
                <form onSubmit={handleSavePayoutAccount} className="space-y-2.5">
                  <textarea
                    rows={3}
                    value={payoutAccountInput}
                    onChange={(e) => setPayoutAccountInput(e.target.value)}
                    placeholder="مثال: InstaPay: agency@instapay أو البنك الأهلي المصري IBAN: EG..."
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-primary"
                  />
                  <button
                    type="submit"
                    disabled={savingPayoutAccount}
                    className="w-full px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingPayoutAccount ? 'جاري الحفظ...' : 'حفظ بيانات حساب الاستلام'}</span>
                  </button>
                </form>
              </div>
            </div>

            {/* Official Settlements & Withdrawal Requests History */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <h2 className="font-black text-sm text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-primary" />
                  <span>فواتير التسوية وطلبات السحب ({data.settlements.length})</span>
                </h2>
              </div>
              {data.settlements.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 font-bold">
                  لا توجد فواتير تسوية أو طلبات سحب مسجلة حتى الآن.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                      <tr>
                        <th className="py-2.5 px-4">رقم الفاتورة / الفترة</th>
                        <th className="py-2.5 px-4">النوع</th>
                        <th className="py-2.5 px-4">الرحلات</th>
                        <th className="py-2.5 px-4">COD / المستحق</th>
                        <th className="py-2.5 px-4">الصافي</th>
                        <th className="py-2.5 px-4">السداد والإيصال</th>
                        <th className="py-2.5 px-4">الحالة والإجراء</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.settlements.map((s) => {
                        const isPayable = s.direction === 'PAYABLE_TO_AGENCY';
                        const isDue = s.direction === 'DUE_FROM_AGENCY';
                        return (
                          <tr key={s.id} className="align-top">
                            <td className="py-3 px-4">
                              <div className="font-mono font-black text-slate-900">{s.invoice_number}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5">{s.period_label}</div>
                              {s.rejection_reason && (
                                <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-700 font-bold flex items-start gap-1">
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                  <span>سبب الرفض: {s.rejection_reason}</span>
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black ${
                                  isPayable
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : isDue
                                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                      : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {isPayable ? 'سحب مستحقات' : isDue ? 'توريد عهدة' : 'متعادل'}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-bold">{s.trips_count}</td>
                            <td className="py-3 px-4 space-y-0.5">
                              <div className="text-amber-700 font-bold">COD: {fmt(s.cod_collected)}</div>
                              <div className="text-emerald-700 font-bold">أجر: {fmt(s.payout_due)}</div>
                            </td>
                            <td className="py-3 px-4 font-black text-slate-900 whitespace-nowrap">
                              {fmt(s.abs_net_amount)}
                            </td>
                            <td className="py-3 px-4 space-y-1">
                              {s.payment_method_display && (
                                <div className="font-bold text-slate-700">{s.payment_method_display}</div>
                              )}
                              {s.payment_reference && (
                                <div className="font-mono text-[10px] text-slate-500">مرجع: {s.payment_reference}</div>
                              )}
                              {s.agency_payout_account && isPayable && (
                                <div className="text-[10px] text-indigo-700 font-bold truncate max-w-[180px]" title={s.agency_payout_account}>
                                  حساب: {s.agency_payout_account}
                                </div>
                              )}
                              {s.payment_receipt_url && (
                                <button
                                  type="button"
                                  onClick={() => setPreviewReceiptUrl(s.payment_receipt_url || null)}
                                  className="text-[11px] font-black text-primary hover:underline cursor-pointer"
                                >
                                  عرض صورة الإيصال
                                </button>
                              )}
                            </td>
                            <td className="py-3 px-4 space-y-1.5">
                              {s.status === 'PAID' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-black">
                                  <CheckCircle2 className="w-3 h-3" /> تمت التسوية
                                </span>
                              ) : s.status === 'UNDER_REVIEW' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-black">
                                  <Clock className="w-3 h-3" /> قيد المراجعة المالية
                                </span>
                              ) : s.status === 'REJECTED' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 text-[10px] font-black">
                                  <XCircle className="w-3 h-3" /> مرفوضة
                                </span>
                              ) : (
                                <div className="flex flex-col items-start gap-1.5">
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[10px] font-black">
                                    بانتظار السداد
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => openSettlementModal('submit', s)}
                                    className="px-2.5 py-1 rounded-lg bg-primary hover:bg-primary-dark text-white text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Upload className="w-3 h-3" />
                                    <span>{isPayable ? 'تأكيد حساب الاستلام' : 'رفع إيصال السداد'}</span>
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Recent Trips (/agency/trips) */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 font-black text-sm text-slate-900">
                أحدث رحلات المكتب ({data.recent_trips.length})
              </div>
              {data.recent_trips.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 font-bold">
                  لا توجد رحلات مسجّلة لهذا المكتب بعد.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                      <tr>
                        <th className="py-2.5 px-4">الطلب</th>
                        <th className="py-2.5 px-4">المتجر</th>
                        <th className="py-2.5 px-4">الكابتن</th>
                        <th className="py-2.5 px-4">الدفع</th>
                        <th className="py-2.5 px-4">إجمالي الطلب</th>
                        <th className="py-2.5 px-4">أجر المكتب</th>
                        <th className="py-2.5 px-4">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.recent_trips.map((t) => (
                        <tr key={t.id}>
                          <td className="py-2.5 px-4 font-black text-slate-900">#{t.order_number}</td>
                          <td className="py-2.5 px-4">{t.restaurant_name}</td>
                          <td className="py-2.5 px-4 font-bold">{t.driver_name}</td>
                          <td className="py-2.5 px-4">{t.payment_method === 'COD' ? 'كاش (COD)' : 'إلكتروني'}</td>
                          <td className="py-2.5 px-4 font-bold">{fmt(t.order_total)}</td>
                          <td className="py-2.5 px-4 font-black text-emerald-700">{fmt(t.agency_payout)}</td>
                          <td className="py-2.5 px-4">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                t.is_settled ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {t.is_settled ? 'مسوّاة' : t.status_display}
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
      </main>

      {/* Withdrawal Request / COD Remittance Proof Modal */}
      {settlementModal && agency && (() => {
        const isPayable =
          settlementModal.mode === 'submit'
            ? settlementModal.invoice?.direction === 'PAYABLE_TO_AGENCY'
            : agency.unsettled_net < 0;
        const isDue =
          settlementModal.mode === 'submit'
            ? settlementModal.invoice?.direction === 'DUE_FROM_AGENCY'
            : agency.unsettled_net > 0;
        const displayAmount =
          settlementModal.mode === 'submit' && settlementModal.invoice
            ? settlementModal.invoice.abs_net_amount
            : Math.abs(agency.unsettled_net);
        const displayTrips =
          settlementModal.mode === 'submit' && settlementModal.invoice
            ? settlementModal.invoice.trips_count
            : agency.unsettled_trips_count;
        const requiresProof = isDue && (paymentMethod === 'INSTAPAY' || paymentMethod === 'BANK_TRANSFER');

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h3 className="font-black text-sm text-slate-900">
                    {isPayable
                      ? 'طلب سحب مستحقات المكتب'
                      : isDue
                        ? 'سداد عهدة COD ورفع إيصال التحويل'
                        : 'رفع طلب تسوية'}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {settlementModal.invoice
                      ? `فاتورة ${settlementModal.invoice.invoice_number} • ${displayTrips} رحلة`
                      : `دفعة واحدة لعدد ${displayTrips} رحلة مكتملة`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSettlementModal(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSubmitSettlementModal} className="p-5 space-y-4 text-xs">
                <div
                  className={`p-3.5 rounded-xl border flex items-center justify-between ${
                    isPayable
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                  }`}
                >
                  <span className="font-bold">
                    {isPayable ? 'المبلغ المطلوب سحبه للمكتب' : 'المبلغ المطلوب توريده للمنصة'}
                  </span>
                  <span className="text-base font-black">{fmt(displayAmount)}</span>
                </div>

                <div className="space-y-1.5">
                  <label className="font-black text-slate-700 block">
                    {isPayable ? 'طريقة استلام المستحقات' : 'طريقة التحويل / السداد'}
                  </label>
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
                        onClick={() => setPaymentMethod(m.id)}
                        className={`py-2 px-3 rounded-xl border text-xs font-black cursor-pointer transition ${
                          paymentMethod === m.id
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {isPayable && paymentMethod !== 'CASH' && (
                  <div className="space-y-1.5">
                    <label className="font-black text-slate-700 block">
                      حساب الاستلام (إنستاباي / رقم الحساب البنكي) *
                    </label>
                    <input
                      required
                      value={modalPayoutAccount}
                      onChange={(e) => setModalPayoutAccount(e.target.value)}
                      placeholder="مثال: agency@instapay أو IBAN..."
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
                    />
                  </div>
                )}

                {isDue && (
                  <>
                    <div className="space-y-1.5">
                      <label className="font-black text-slate-700 block">
                        الرقم المرجعي للتحويل {requiresProof ? '(إجباري أو صورة الإيصال)' : '(اختياري)'}
                      </label>
                      <input
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        placeholder="رقم عملية التحويل أو المرجع"
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="font-black text-slate-700 block">
                        صورة إيصال التحويل {requiresProof ? '(إجباري أو الرقم المرجعي)' : '(اختياري للكاش)'}
                      </label>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                        className="w-full px-3 py-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-xs"
                      />
                      {receiptFile && (
                        <div className="text-[11px] font-bold text-emerald-700">
                          تم اختيار الملف: {receiptFile.name}
                        </div>
                      )}
                    </div>
                  </>
                )}

                <div className="space-y-1.5">
                  <label className="font-black text-slate-700 block">ملاحظات إضافية (اختياري)</label>
                  <textarea
                    rows={2}
                    value={modalNotes}
                    onChange={(e) => setModalNotes(e.target.value)}
                    placeholder="أي توضيحات للإدارة المالية..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setSettlementModal(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={submittingSettlement}
                    className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white font-black cursor-pointer disabled:opacity-50"
                  >
                    {submittingSettlement
                      ? 'جاري الإرسال...'
                      : isPayable
                        ? 'إرسال طلب السحب'
                        : 'إرسال إثبات السداد للمراجعة'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Receipt Preview Lightbox */}
      {previewReceiptUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
          onClick={() => setPreviewReceiptUrl(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <span className="font-black text-xs text-slate-900">صورة إيصال التحويل</span>
              <button
                type="button"
                onClick={() => setPreviewReceiptUrl(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-100 flex justify-center max-h-[75vh] overflow-auto">
              <img src={previewReceiptUrl} alt="إيصال التحويل" className="max-w-full rounded-xl shadow" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
