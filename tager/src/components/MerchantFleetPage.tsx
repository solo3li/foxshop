import React, { useCallback, useEffect, useState } from 'react';
import {
  Bike,
  Car,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Package,
  Power,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  Truck,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../api/client';
import type { PartnerCaptain } from '../types';

export const MerchantFleetPage: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [captains, setCaptains] = useState<PartnerCaptain[]>([]);
  const [activeOrders, setActiveOrders] = useState<
    Array<{
      id: string;
      order_number: string;
      status: string;
      total_amount: number;
      assigned_driver_id: string | null;
      assigned_driver_name: string;
    }>
  >([]);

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

  const [assigningOrderId, setAssigningOrderId] = useState<string | null>(null);
  const [selectedCaptainByOrder, setSelectedCaptainByOrder] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadFleet = useCallback(async () => {
    setLoading(true);
    const res = await api.getMerchantFleet();
    if (res.data) {
      setCaptains(res.data.captains || []);
      setActiveOrders(res.data.active_orders || []);
    } else if (res.error) {
      toast.error(res.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadFleet();
  }, [loadFleet]);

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

  const handleAssignOrder = async (orderId: string) => {
    const driverProfileId = selectedCaptainByOrder[orderId];
    if (!driverProfileId) return toast.error('اختر كابتن من أسطولك أولاً.');
    setAssigningOrderId(orderId);
    const res = await api.assignOrderToOwnCaptain(orderId, driverProfileId);
    setAssigningOrderId(null);
    if (res.error) return toast.error(res.error);
    toast.success(res.data?.message || 'تم إسناد الطلب للكابتن');
    void loadFleet();
  };

  const handleRequestOverflow = async (orderId: string) => {
    setAssigningOrderId(orderId);
    const res = await api.requestPlatformDriver(orderId);
    setAssigningOrderId(null);
    if (res.error) return toast.error(res.error);
    toast.success(res.data?.message || 'تم تحويل الطلب لأسطول ناولني');
    void loadFleet();
  };

  const onlineCount = captains.filter((c) => c.is_active && c.is_online).length;
  const busyCount = captains.filter((c) => c.is_active && c.is_busy).length;
  const activeCaptains = captains.filter((c) => c.is_active && !c.is_suspended);

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto w-full space-y-5 overflow-y-auto" dir="rtl">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
            <Truck className="w-5 h-5 text-primary" />
            <span>إدارة أسطول المتجر الخاص</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            أضف سائقيك الخاصين، أسند لهم الطلبات مباشرة لتتبع حي + OTP على تطبيق كابتن ناولني، أو حوّل أي طلب وقت الزحمة لأسطول المنصة (Overflow).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadFleet()}
          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث</span>
        </button>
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
          <div className="text-2xl font-black text-primary mt-1">{activeOrders.length}</div>
        </div>
      </div>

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

      {/* Active Orders Direct Dispatch to Own Captains */}
      {activeOrders.length > 0 && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <Package className="w-4 h-4 text-indigo-600" />
            <span>إسناد الطلبات النشطة لأسطولك (أو تحويلها للمنصة)</span>
          </h3>
          <div className="divide-y divide-slate-100">
            {activeOrders.map((ord) => (
              <div key={ord.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-black text-slate-900">#{ord.order_number}</span>
                  <span className="mx-2 text-slate-400">•</span>
                  <span className="font-bold text-slate-700">{ord.total_amount.toFixed(0)} ج.م</span>
                  {ord.assigned_driver_name && (
                    <span className="mr-2 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold text-[11px]">
                      مسند إلى: {ord.assigned_driver_name}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedCaptainByOrder[ord.id] || ''}
                    onChange={(e) =>
                      setSelectedCaptainByOrder((p) => ({ ...p, [ord.id]: e.target.value }))
                    }
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                  >
                    <option value="">اختر كابتن من أسطولك...</option>
                    {activeCaptains.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.is_online ? 'متصل' : 'غير متصل'})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={assigningOrderId === ord.id}
                    onClick={() => void handleAssignOrder(ord.id)}
                    className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>إسناد</span>
                  </button>
                  <button
                    type="button"
                    disabled={assigningOrderId === ord.id}
                    onClick={() => void handleRequestOverflow(ord.id)}
                    className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold cursor-pointer disabled:opacity-50"
                  >
                    طلب كابتن ناولني (Overflow)
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Captains Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-900">كباتن أسطولك ({captains.length})</h3>
        </div>
        {loading ? (
          <div className="p-10 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        ) : captains.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400 font-bold">
            لا يوجد كباتن في أسطولك حالياً — أضف أول كابتن من النموذج أعلاه.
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
                    <div className="flex items-center gap-2">
                      <span className="font-black text-sm text-slate-900">{c.name}</span>
                      <span className="text-[11px] text-slate-400 font-mono">@{c.username}</span>
                      {c.is_suspended ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                          <ShieldAlert className="w-3 h-3" /> موقوف من الإدارة
                        </span>
                      ) : !c.is_active ? (
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold">
                          معطّل
                        </span>
                      ) : c.is_busy ? (
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">
                          في توصيلة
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
                      {c.license_plate ? ` • لوحة: ${c.license_plate}` : ''} • {c.total_delivered_orders} توصيلة مكتملة
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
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
  );
};
