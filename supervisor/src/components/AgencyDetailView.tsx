import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  Building2,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  FileText,
  History,
  Loader2,
  Lock,
  Package,
  Phone,
  Power,
  Printer,
  Radar,
  RefreshCw,
  Search,
  ShieldAlert,
  Star,
  Store,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { api } from '../api/client';
import { EntityFleetMiniMap, formatRelativeTimeAr } from './EntityFleetMiniMap';

interface Props {
  agencyId: string;
  canEdit: boolean;
  canSettle: boolean;
  onBack: () => void;
  onEditAgency: (agency: any) => void;
  onOpenSettle: (agency: any) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onSelectDriver?: (driverId: string) => void;
  refreshSignal?: number;
}

type DetailTab = 'overview' | 'drivers' | 'trips' | 'settlements' | 'contract';

const fmtEGP = (val: number) => `${Number(val || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const AgencyDetailView: React.FC<Props> = ({
  agencyId,
  canEdit,
  canSettle,
  onBack,
  onEditAgency,
  onOpenSettle,
  onNotify,
  onSelectDriver,
  refreshSignal = 0,
}) => {
  const [tab, setTab] = useState<DetailTab>('overview');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getFleetAgencyDetail>>['data']>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Driver management states
  const [freeSearch, setFreeSearch] = useState('');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [newVehicle, setNewVehicle] = useState<'MOTORCYCLE' | 'CAR' | 'BICYCLE'>('MOTORCYCLE');
  const [newPlate, setNewPlate] = useState('');
  const [creatingDriver, setCreatingDriver] = useState(false);
  const [createdCreds, setCreatedCreds] = useState<{ username: string; phone_number: string; password?: string } | null>(null);

  // Trips filter
  const [tripFilter, setTripFilter] = useState<'all' | 'active' | 'unsettled' | 'settled'>('all');

  const loadDetail = useCallback(async () => {
    setLoading(true);
    const res = await api.getFleetAgencyDetail(agencyId);
    if (res.data) {
      setData(res.data);
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
    setLoading(false);
  }, [agencyId, onNotify]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, refreshSignal]);

  const agency = data?.agency;
  const kpis = data?.kpis;
  const drivers = data?.drivers || [];
  const availableDrivers = data?.available_drivers || [];
  const activeTrips = data?.active_trips || [];
  const recentTrips = data?.recent_trips || [];
  const settlements = data?.settlements || [];
  const auditLogs = data?.audit_logs || [];

  const filteredAvailableDrivers = useMemo(() => {
    const q = freeSearch.trim().toLowerCase();
    if (!q) return availableDrivers.slice(0, 20);
    return availableDrivers
      .filter(
        (d: any) =>
          (d.name || '').toLowerCase().includes(q) ||
          (d.phone_number || '').toLowerCase().includes(q) ||
          (d.username || '').toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [availableDrivers, freeSearch]);

  const filteredTrips = useMemo(() => {
    if (tripFilter === 'active') {
      return recentTrips.filter((t: any) => !['COMPLETED', 'CANCELLED'].includes(t.status));
    }
    if (tripFilter === 'unsettled') {
      return recentTrips.filter((t: any) => t.status === 'COMPLETED' && !t.is_settled);
    }
    if (tripFilter === 'settled') {
      return recentTrips.filter((t: any) => Boolean(t.is_settled));
    }
    return recentTrips;
  }, [recentTrips, tripFilter]);

  const handleAgencyApproval = async (action: 'approve' | 'reject') => {
    if (!agency) return;
    let reason = '';
    if (action === 'reject') {
      const r = window.prompt(`سبب رفض طلب مكتب «${agency.name}» (اختياري):`);
      if (r === null) return;
      reason = r.trim();
    }
    setBusyAction(true);
    const res = await api.agencyAction(agency.id, action, reason);
    setBusyAction(false);
    if (res.error) return onNotify(res.error, 'error');
    onNotify(res.data?.message || 'تم تنفيذ القرار بنجاح', 'success');
    void loadDetail();
  };

  const handleToggleActive = async () => {
    if (!agency) return;
    setBusyAction(true);
    const res = await api.updateFleetAgency(agency.id, { is_active: !agency.is_active });
    setBusyAction(false);
    if (res.error) return onNotify(res.error, 'error');
    onNotify(agency.is_active ? 'تم إيقاف المكتب مؤقتاً' : 'تم تفعيل المكتب', 'success');
    void loadDetail();
  };

  const handleAssignDriver = async (profileId: string, action: 'assign' | 'remove') => {
    if (!agency) return;
    const res = await api.assignDriverToAgency(agency.id, profileId, action);
    if (res.error) return onNotify(res.error, 'error');
    onNotify(res.data?.message || 'تم التحديث', 'success');
    void loadDetail();
  };

  const handleCreateDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agency || !newPhone.trim()) return onNotify('يرجى إدخال رقم هاتف الكابتن.', 'error');
    setCreatingDriver(true);
    const res = await api.createAgencyDriver(agency.id, {
      name: newName.trim(),
      phone_number: newPhone.trim(),
      password: newPwd.trim() || undefined,
      vehicle_type: newVehicle,
      license_plate: newVehicle === 'BICYCLE' ? '' : newPlate.trim(),
    });
    setCreatingDriver(false);
    if (res.error || !res.data) return onNotify(res.error || 'تعذر إنشاء الكابتن', 'error');
    onNotify(res.data.message || 'تم إنشاء وتفعيل الكابتن بنجاح', 'success');
    if (res.data.credentials) setCreatedCreds(res.data.credentials);
    setNewName('');
    setNewPhone('');
    setNewPwd('');
    setNewPlate('');
    void loadDetail();
  };

  const handleExportTripsCsv = () => {
    if (!agency) return;
    downloadCsv(
      `agency-${agency.name}-trips.csv`,
      ['رقم الطلب', 'المتجر', 'الكابتن', 'الحالة', 'الدفع', 'إجمالي الطلب', 'أجر المكتب', 'المسافة (كم)', 'مسوّاة؟', 'التاريخ'],
      filteredTrips.map((t: any) => [
        `#${t.order_number}`,
        t.restaurant_name,
        t.driver_name,
        t.status_display,
        t.payment_method,
        t.order_total,
        t.agency_payout,
        t.distance_km,
        t.is_settled ? 'نعم' : 'لا',
        t.offered_at ? new Date(t.offered_at).toLocaleString('ar-EG') : '',
      ])
    );
  };

  const handleExportSettlementsCsv = () => {
    if (!agency) return;
    downloadCsv(
      `agency-${agency.name}-settlements.csv`,
      ['الفترة', 'عدد الرحلات', 'COD محصّل', 'مستحق المكتب', 'التعديلات', 'الصافي', 'الحالة', 'ملاحظات', 'التاريخ'],
      settlements.map((s: any) => [
        s.period_label,
        s.trips_count,
        s.cod_collected,
        s.payout_due,
        s.adjustments,
        s.net_amount,
        s.status,
        s.notes || '',
        s.settled_at ? new Date(s.settled_at).toLocaleString('ar-EG') : '',
      ])
    );
  };

  const handlePrintStatement = () => {
    if (!agency) return;
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) return;
    const rowsHtml = settlements
      .map(
        (s: any) => `
        <tr>
          <td>${s.period_label || ''}</td>
          <td>${s.trips_count}</td>
          <td>${fmtEGP(s.cod_collected)}</td>
          <td>${fmtEGP(s.payout_due)}</td>
          <td><strong>${fmtEGP(s.net_amount)}</strong></td>
          <td>${s.settled_at ? new Date(s.settled_at).toLocaleDateString('ar-EG') : '—'}</td>
        </tr>`
      )
      .join('');
    win.document.write(`
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>كشف حساب مكتب ${agency.name}</title>
        <style>
          body { font-family: Tahoma, Arial, sans-serif; padding: 28px; color: #0f172a; }
          h1 { margin: 0 0 6px; font-size: 20px; }
          .meta { color: #475569; font-size: 12px; margin-bottom: 18px; }
          .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 20px; }
          .box { border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px; }
          .box span { display: block; font-size: 11px; color: #64748b; }
          .box strong { font-size: 16px; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 12px; }
          th, td { border: 1px solid #e2e8f0; padding: 8px; text-align: right; }
          th { background: #f8fafc; }
        </style>
      </head>
      <body>
        <h1>كشف حساب وتسويات مكتب التوصيل: ${agency.name}</h1>
        <div class="meta">المسؤول: ${agency.contact_person || '—'} • الهاتف: ${agency.phone || '—'} • تاريخ الطباعة: ${new Date().toLocaleString('ar-EG')}</div>
        <div class="grid">
          <div class="box"><span>COD معلّق غير مسوّى</span><strong>${fmtEGP(agency.unsettled_cod)}</strong></div>
          <div class="box"><span>مستحق المكتب غير المسوّى (${agency.unsettled_trips_count} رحلة)</span><strong>${fmtEGP(agency.unsettled_payout)}</strong></div>
          <div class="box"><span>صافي التسوية القادمة</span><strong>${fmtEGP(agency.unsettled_net)}</strong></div>
        </div>
        <h3>سجل التسويات المجمّعة (${settlements.length})</h3>
        <table>
          <thead><tr><th>الفترة</th><th>الرحلات</th><th>COD</th><th>المستحق</th><th>الصافي</th><th>تاريخ التسوية</th></tr></thead>
          <tbody>${rowsHtml || '<tr><td colspan="6">لا توجد تسويات مسجّلة بعد.</td></tr>'}</tbody>
        </table>
      </body>
      </html>
    `);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  if (loading && !data) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-16 flex justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-primary" />
      </div>
    );
  }

  if (!agency) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
        <p className="text-sm font-black text-slate-700">تعذر تحميل تفاصيل المكتب.</p>
        <button type="button" onClick={onBack} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer">
          العودة لدليل المكاتب
        </button>
      </div>
    );
  }

  const codPct = Math.min(100, Math.max(0, Number(kpis?.cod_utilization_pct || 0)));
  const codBarColor = codPct >= 90 ? 'bg-rose-600' : codPct >= 70 ? 'bg-amber-500' : 'bg-emerald-500';

  return (
    <div className="space-y-5" dir="rtl">
      {/* Top Workspace Header */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={onBack}
              className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer shrink-0"
              title="رجوع لدليل المكاتب"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black text-slate-900">{agency.name}</h2>
                {agency.approval_status === 'PENDING' ? (
                  <span className="text-[11px] font-black px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                    بانتظار الاعتماد
                  </span>
                ) : agency.approval_status === 'REJECTED' ? (
                  <span className="text-[11px] font-black px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700">
                    مرفوض
                  </span>
                ) : (
                  <span
                    className={`text-[11px] font-black px-2.5 py-0.5 rounded-full ${
                      agency.is_active ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {agency.is_active ? 'نشط ومفعّل' : 'موقوف مؤقتاً'}
                  </span>
                )}
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {agency.is_store_scoped
                    ? `مخصص لـ ${(agency.assigned_restaurants || []).length} متجر`
                    : 'مكتب عام للمنصة'}
                </span>
              </div>
              <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                <span>المسؤول: {agency.contact_person || '—'}</span>
                {agency.phone && (
                  <a href={`tel:${agency.phone}`} className="text-primary font-bold inline-flex items-center gap-1" dir="ltr">
                    <Phone className="w-3 h-3" /> {agency.phone}
                  </a>
                )}
                {agency.city_area && <span>• {agency.city_area}</span>}
                {agency.manager_username && <span className="font-mono text-indigo-700">• @{agency.manager_username}</span>}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadDetail()}
              className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 cursor-pointer"
              title="تحديث"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {canEdit && agency.approval_status === 'PENDING' && (
              <>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleAgencyApproval('approve')}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" /> اعتماد وتفعيل
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleAgencyApproval('reject')}
                  className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-xs font-black cursor-pointer"
                >
                  رفض
                </button>
              </>
            )}

            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => onEditAgency(agency)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 text-primary" /> تعديل التعاقد والتسعير
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleToggleActive()}
                  className={`px-3 py-2 rounded-xl border text-xs font-black flex items-center gap-1 cursor-pointer ${
                    agency.is_active
                      ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{agency.is_active ? 'إيقاف' : 'تفعيل'}</span>
                </button>
              </>
            )}

            {canSettle && agency.unsettled_trips_count > 0 && (
              <button
                type="button"
                onClick={() => onOpenSettle(agency)}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Banknote className="w-4 h-4" />
                <span>تسوية مجمّعة ({agency.unsettled_trips_count} رحلة)</span>
              </button>
            )}
          </div>
        </div>

        {/* 5 KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
            <span className="text-[11px] font-bold text-slate-500">كباتن المكتب</span>
            <div className="text-xl font-black text-slate-900 mt-1">
              {kpis?.online_drivers_count ?? 0}
              <span className="text-xs font-bold text-slate-400"> / {kpis?.drivers_count ?? drivers.length}</span>
            </div>
            <div className="text-[10px] font-bold text-blue-600 mt-0.5 flex items-center gap-1">
              <span>في توصيلة: {kpis?.busy_drivers_count ?? 0}</span>
              <span>•</span>
              <span className="inline-flex items-center gap-0.5 text-amber-600">
                <Star className="w-2.5 h-2.5 fill-amber-400" /> {kpis?.avg_driver_rating ?? 5}
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
            <span className="text-[11px] font-bold text-slate-500">نشاط الرحلات</span>
            <div className="text-xl font-black text-indigo-600 mt-1">{kpis?.trips_today ?? 0} اليوم</div>
            <div className="text-[10px] font-bold text-slate-500 mt-0.5">
              الأسبوع: {kpis?.trips_week ?? 0} • الكلي: {kpis?.completed_total ?? 0} مكتمل
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
              <span>عهدة COD المعلّقة</span>
              <span className={codPct >= 90 ? 'text-rose-600 font-black' : 'text-slate-600'}>{codPct}%</span>
            </div>
            <div className="text-lg font-black text-amber-600 mt-1">{fmtEGP(agency.unsettled_cod)}</div>
            <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden mt-1.5">
              <div className={`h-full rounded-full ${codBarColor}`} style={{ width: `${codPct}%` }} />
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">السقف: {fmtEGP(agency.cod_ceiling)}</div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
            <span className="text-[11px] font-bold text-slate-500">مستحق المكتب غير المسوّى</span>
            <div className="text-lg font-black text-emerald-600 mt-1">{fmtEGP(agency.unsettled_payout)}</div>
            <div className="text-[10px] font-bold text-slate-500 mt-0.5">{agency.unsettled_trips_count} رحلة مكتملة</div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-900 text-white">
            <span className="text-[11px] font-bold text-slate-300">صافي التسوية القادمة</span>
            <div className={`text-lg font-black mt-1 ${agency.unsettled_net >= 0 ? 'text-white' : 'text-rose-300'}`}>
              {fmtEGP(agency.unsettled_net)}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              {agency.unsettled_net >= 0 ? 'يورّده المكتب للمنصة' : 'تدفعه المنصة للمكتب'}
            </div>
          </div>
        </div>
      </div>

      {/* 5 Internal Detail Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
        {(
          [
            { id: 'overview', label: 'نظرة عامة والرادار الحي', icon: Radar },
            { id: 'drivers', label: `كباتن المكتب (${drivers.length})`, icon: Users },
            { id: 'trips', label: `الرحلات والطلبات (${recentTrips.length})`, icon: Package },
            { id: 'settlements', label: `التسويات المالية (${settlements.length})`, icon: Banknote },
            { id: 'contract', label: 'التعاقد والسجل', icon: FileText },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer ${
                active ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Overview + Live Mini-Radar */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8">
            <EntityFleetMiniMap
              drivers={drivers}
              trackingChannel={data?.tracking_channel}
              orderPins={activeTrips.map((t: any) => ({
                id: t.id,
                order_number: t.order_number,
                dropoff_lat: t.dropoff_lat,
                dropoff_lng: t.dropoff_lng,
                assigned_driver_name: t.driver_name,
              }))}
              onSelectDriverProfile={onSelectDriver}
              heightClass="h-[420px]"
            />
          </div>

          <div className="lg:col-span-4 space-y-4 text-xs">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
              <h3 className="font-black text-slate-900 flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-primary" /> ملخص التعاقد والتسعير
              </h3>
              <div className="space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">نظام التسعير:</span>
                  <span className="font-black text-slate-900">{agency.payout_model_label}</span>
                </div>
                {agency.payout_model === 'FLAT' && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">الأجر الثابت / أوردر:</span>
                    <span className="font-black text-emerald-700">{fmtEGP(agency.fixed_payout_per_order)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">إخفاء الأجر عن الكابتن:</span>
                  <span className="font-bold">{agency.hide_payout_from_driver ? 'نعم (مخفي)' : 'لا (ظاهر)'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">سقف عهدة COD:</span>
                  <span className="font-black text-amber-700">{fmtEGP(agency.cod_ceiling)}</span>
                </div>
              </div>
              {agency.notes && (
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-[11px] text-slate-600">
                  {agency.notes}
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2.5">
              <h3 className="font-black text-slate-900 flex items-center gap-1.5">
                <Store className="w-4 h-4 text-indigo-600" /> نطاق المتاجر المرتبطة
              </h3>
              {agency.is_store_scoped ? (
                <div className="flex flex-wrap gap-1.5">
                  {(agency.assigned_restaurants || []).map((r: any) => (
                    <span
                      key={r.id}
                      className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold text-[11px]"
                    >
                      {r.name}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                  هذا المكتب عام ويعمل على جميع متاجر منصة ناولني.
                </p>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2">
              <h3 className="font-black text-slate-900">الرحلات الجارية الآن ({activeTrips.length})</h3>
              {activeTrips.length === 0 ? (
                <p className="text-[11px] text-slate-400">لا توجد رحلات جارية حالياً.</p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {activeTrips.map((t: any) => (
                    <div key={t.id} className="p-2 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-black text-slate-900">#{t.order_number}</span>
                        <span className="block text-[10px] text-slate-500">{t.driver_name} • {t.restaurant_name}</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">
                        {t.status_display}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Captains Roster + Create New Captain + Searchable Assign Free Captain */}
      {tab === 'drivers' && (
        <div className="space-y-4">
          {canEdit && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
              <h3 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-primary" /> إنشاء كابتن جديد وتفعيله مباشرة لهذا المكتب
              </h3>
              <form onSubmit={handleCreateDriver} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 text-xs">
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="اسم الكابتن"
                  className="px-3 py-2 rounded-xl border border-slate-200"
                />
                <input
                  required
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="رقم الهاتف *"
                  className="px-3 py-2 rounded-xl border border-slate-200"
                />
                <input
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  placeholder="كلمة مرور (تلقائية لو فارغة)"
                  className="px-3 py-2 rounded-xl border border-slate-200"
                />
                <select
                  value={newVehicle}
                  onChange={(e) => setNewVehicle(e.target.value as any)}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
                >
                  <option value="MOTORCYCLE">دراجة نارية</option>
                  <option value="CAR">سيارة</option>
                  <option value="BICYCLE">دراجة هوائية</option>
                </select>
                <input
                  value={newPlate}
                  onChange={(e) => setNewPlate(e.target.value)}
                  disabled={newVehicle === 'BICYCLE'}
                  placeholder="رقم اللوحة"
                  className="px-3 py-2 rounded-xl border border-slate-200 disabled:bg-slate-50"
                />
                <button
                  type="submit"
                  disabled={creatingDriver}
                  className="px-4 py-2 rounded-xl bg-primary hover:bg-pink-700 text-white font-black cursor-pointer disabled:opacity-50"
                >
                  {creatingDriver ? 'جاري الإنشاء...' : '+ إنشاء وتفعيل'}
                </button>
              </form>

              {createdCreds && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div className="text-emerald-900 font-bold" dir="ltr">
                    User: {createdCreds.username} | Phone: {createdCreds.phone_number}
                    {createdCreds.password ? ` | Pass: ${createdCreds.password}` : ''}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const txt = `بيانات دخول كابتن ناولني:\nالمستخدم: ${createdCreds.username}\nالهاتف: ${createdCreds.phone_number}${createdCreds.password ? `\nكلمة المرور: ${createdCreds.password}` : ''}`;
                      navigator.clipboard?.writeText(txt);
                      onNotify('تم نسخ بيانات الدخول', 'success');
                    }}
                    className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" /> نسخ البيانات
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Agency Drivers List */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 font-black text-xs text-slate-900">
              كباتن المكتب الحاليون ({drivers.length})
            </div>
            {drivers.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400 font-bold">لا يوجد كباتن مربوطون بهذا المكتب حالياً.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {drivers.map((d: any) => (
                  <div key={d.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-slate-900">{d.name}</span>
                        <span className="text-[11px] font-mono text-slate-400">@{d.username}</span>
                        {d.is_suspended ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                            <ShieldAlert className="w-3 h-3" /> موقوف
                          </span>
                        ) : d.is_busy || (d.active_trips_count || 0) > 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">
                            في توصيلة ({d.active_trips_count || 1})
                          </span>
                        ) : d.is_online ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">متصل ومتاح</span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold">غير متصل</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                        <span>{d.phone_number}</span>
                        <span>• {d.total_delivered_orders} رحلة مكتملة</span>
                        <span>• عهدة: {fmtEGP(d.cash_in_hand || 0)}</span>
                        <span>• {formatRelativeTimeAr(d.last_seen_at)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {onSelectDriver && (
                        <button
                          type="button"
                          onClick={() => onSelectDriver(d.user_id)}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <UserCheck className="w-3.5 h-3.5" /> ملف الكابتن
                        </button>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => void handleAssignDriver(d.id, 'remove')}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <UserMinus className="w-3.5 h-3.5" /> فصل
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Searchable Assign Free Driver */}
          {canEdit && availableDrivers.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-black text-slate-900">ربط كابتن حر مسجّل مسبقاً بالمكتب ({availableDrivers.length} متاح)</h3>
                <div className="relative w-full sm:w-72">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={freeSearch}
                    onChange={(e) => setFreeSearch(e.target.value)}
                    placeholder="ابحث بالاسم أو الهاتف..."
                    className="w-full pr-8 pl-3 py-1.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2 max-h-44 overflow-y-auto">
                {filteredAvailableDrivers.map((d: any) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => void handleAssignDriver(d.id, 'assign')}
                    className="px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-primary/10 hover:text-primary border border-slate-200 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{d.name}</span>
                    <span className="text-slate-400 font-mono">({d.phone_number})</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Trips & Orders */}
      {tab === 'trips' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold">
              {(
                [
                  { id: 'all', label: `الكل (${recentTrips.length})` },
                  { id: 'active', label: `جارية (${activeTrips.length})` },
                  { id: 'unsettled', label: 'مكتملة غير مسوّاة' },
                  { id: 'settled', label: 'مسوّاة' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTripFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg border cursor-pointer ${
                    tripFilter === f.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportTripsCsv}
              className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> تصدير CSV
            </button>
          </div>

          {filteredTrips.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400 font-bold">لا توجد رحلات مطابقة للفلتر المحدد.</div>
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
                  {filteredTrips.map((t: any) => (
                    <tr key={t.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-black text-slate-900">#{t.order_number}</td>
                      <td className="py-2.5 px-4">{t.restaurant_name}</td>
                      <td className="py-2.5 px-4 font-bold">{t.driver_name || '—'}</td>
                      <td className="py-2.5 px-4">{t.payment_method === 'COD' ? 'كاش (COD)' : 'إلكتروني'}</td>
                      <td className="py-2.5 px-4 font-bold">{fmtEGP(t.order_total)}</td>
                      <td className="py-2.5 px-4 font-black text-emerald-700">{fmtEGP(t.agency_payout)}</td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            t.is_settled
                              ? 'bg-emerald-50 text-emerald-700'
                              : t.status === 'COMPLETED'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-blue-50 text-blue-700'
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
      )}

      {/* TAB 4: Financial Settlements + Print Statement + CSV */}
      {tab === 'settlements' && (
        <div className="space-y-4">
          {!canSettle && (
            <div className="px-4 py-2.5 rounded-2xl bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-2">
              <Lock className="w-4 h-4 text-slate-500 shrink-0" />
              <span>تنفيذ التسوية المالية المجمّعة متاح للأدمن ومدير العمليات فقط — يمكنك عرض وطباعة كشف الحساب.</span>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                <History className="w-4 h-4 text-emerald-600" /> سجل التسويات المجمّعة ({settlements.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintStatement}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> طباعة كشف حساب
                </button>
                <button
                  type="button"
                  onClick={handleExportSettlementsCsv}
                  className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> تصدير CSV
                </button>
              </div>
            </div>

            {settlements.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400 font-bold">لم تُنفَّذ أي تسويات مالية لهذا المكتب بعد.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                    <tr>
                      <th className="py-2.5 px-4">الفترة</th>
                      <th className="py-2.5 px-4">الرحلات</th>
                      <th className="py-2.5 px-4">COD محصّل</th>
                      <th className="py-2.5 px-4">مستحق المكتب</th>
                      <th className="py-2.5 px-4">تعديلات</th>
                      <th className="py-2.5 px-4">الصافي</th>
                      <th className="py-2.5 px-4">ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {settlements.map((s: any) => (
                      <tr key={s.id}>
                        <td className="py-2.5 px-4 font-bold">{s.period_label}</td>
                        <td className="py-2.5 px-4">{s.trips_count}</td>
                        <td className="py-2.5 px-4 text-amber-600 font-bold">{fmtEGP(s.cod_collected)}</td>
                        <td className="py-2.5 px-4 text-emerald-600 font-bold">{fmtEGP(s.payout_due)}</td>
                        <td className="py-2.5 px-4">{fmtEGP(s.adjustments)}</td>
                        <td className="py-2.5 px-4 font-black text-slate-900">{fmtEGP(s.net_amount)}</td>
                        <td className="py-2.5 px-4 text-slate-500">{s.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: Contract, Partner Account & Audit Log */}
      {tab === 'contract' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h3 className="font-black text-slate-900 flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-indigo-600" /> حساب مدير المكتب (بوابة الشركاء)
            </h3>
            <div className="space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">اسم المستخدم:</span>
                <span className="font-mono font-black text-indigo-700">{agency.manager_username ? `@${agency.manager_username}` : 'غير مربوط'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">اسم المدير:</span>
                <span className="font-bold">{agency.manager_name || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">هاتف المدير:</span>
                <span className="font-bold" dir="ltr">{agency.manager_phone || '—'}</span>
              </div>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => onEditAgency(agency)}
                className="w-full mt-2 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black cursor-pointer"
              >
                تعديل بيانات المدير أو إعادة تعيين كلمة المرور
              </button>
            )}
          </div>

          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 font-black text-slate-900">
              سجل الإجراءات والتعديلات للمكتب ({auditLogs.length})
            </div>
            {auditLogs.length === 0 ? (
              <div className="p-8 text-center text-slate-400 font-bold">لا توجد إجراءات مسجّلة بعد.</div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {auditLogs.map((log: any) => (
                  <div key={log.id} className="p-3.5 flex items-start justify-between gap-2">
                    <div>
                      <span className="font-black text-slate-800">{log.action_type}</span>
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        بواسطة: {log.actor_name} ({log.actor_role})
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {log.created_at ? new Date(log.created_at).toLocaleString('ar-EG') : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
