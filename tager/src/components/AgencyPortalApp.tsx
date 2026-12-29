import React, { useCallback, useEffect, useState } from 'react';
import {
  Bike,
  Building2,
  Car,
  CheckCircle2,
  Copy,
  Headphones,
  History,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Power,
  RefreshCw,
  ShieldAlert,
  Store,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../api/client';
import { useAuthStore } from '../store/authStore';
import type { AgencyDashboardData, PartnerCaptain } from '../types';
import { SupportCenter } from './SupportCenter';

type AgencyTab = 'overview' | 'captains' | 'trips' | 'support';

const fmt = (n: number) => `${Number(n || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;

export const AgencyPortalApp: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  const [tab, setTab] = useState<AgencyTab>('overview');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AgencyDashboardData | null>(null);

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

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    const res = await api.getAgencyDashboard();
    if (res.data) {
      setData(res.data);
    } else if (res.error) {
      toast.error(res.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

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

  const agency = data?.agency;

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
            { id: 'captains', label: `كباتن المكتب (${data?.captains.length ?? 0})`, icon: Users },
            { id: 'trips', label: 'الرحلات والتسويات', icon: History },
            { id: 'support', label: 'الدعم الفني', icon: Headphones },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-4 py-3.5 text-xs font-extrabold border-b-2 transition flex items-center gap-2 shrink-0 cursor-pointer ${
                active
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6">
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
                <div className={`text-2xl font-black mt-1 ${agency.unsettled_net >= 0 ? 'text-slate-900' : 'text-rose-600'}`}>
                  {fmt(agency.unsettled_net)}
                </div>
                <div className="text-[11px] text-slate-400 font-bold mt-0.5">
                  {agency.unsettled_net >= 0 ? 'مطلوب توريده للمنصة' : 'رصيد لصالح مكتبك'}
                </div>
              </div>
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
            {/* Add Captain Form (Immediate Activation under Agency Responsibility) */}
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
                            {c.license_plate ? ` • لوحة: ${c.license_plate}` : ''} • {c.total_delivered_orders} رحلة مكتملة
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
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
        ) : (
          <div className="space-y-5">
            {/* Recent Trips */}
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
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${t.is_settled ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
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

            {/* Settlements History */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 font-black text-sm text-slate-900">
                سجل التسويات المالية مع المنصة ({data.settlements.length})
              </div>
              {data.settlements.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 font-bold">
                  لا توجد تسويات مالية مسجلة حتى الآن.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                      <tr>
                        <th className="py-2.5 px-4">الفترة</th>
                        <th className="py-2.5 px-4">الرحلات</th>
                        <th className="py-2.5 px-4">COD محصّل</th>
                        <th className="py-2.5 px-4">مستحق المكتب</th>
                        <th className="py-2.5 px-4">الصافي</th>
                        <th className="py-2.5 px-4">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.settlements.map((s) => (
                        <tr key={s.id}>
                          <td className="py-2.5 px-4 font-bold">{s.period_label}</td>
                          <td className="py-2.5 px-4">{s.trips_count}</td>
                          <td className="py-2.5 px-4 text-amber-600 font-bold">{fmt(s.cod_collected)}</td>
                          <td className="py-2.5 px-4 text-emerald-600 font-bold">{fmt(s.payout_due)}</td>
                          <td className="py-2.5 px-4 font-black text-slate-900">{fmt(s.net_amount)}</td>
                          <td className="py-2.5 px-4">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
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
      </main>
    </div>
  );
};
