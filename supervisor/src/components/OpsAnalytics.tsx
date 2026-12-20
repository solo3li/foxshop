import React, { useState, useEffect } from 'react';
import {
  BarChart3,
  Award,
  Users,
  MapPin,
  DollarSign,
  Send,
  RefreshCw,
  Plus,
  Clock,
  Activity,
  AlertTriangle,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { OpsAnalyticsData } from '../types';
import { formatEGP, formatDateEG, formatRoleAr } from '../utils/format';

interface OpsAnalyticsProps {
  onNotify?: (message: string, type: 'success' | 'error' | 'info') => void;
}

export function OpsAnalytics({ onNotify }: OpsAnalyticsProps) {
  const [data, setData] = useState<OpsAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isAddZoneOpen, setIsAddZoneOpen] = useState(false);

  // New Zone Form (Cairo / Shorouk defaults)
  const [zoneForm, setZoneForm] = useState({
    name: '',
    code: '',
    city: 'القاهرة',
    center_latitude: 30.12,
    center_longitude: 31.61,
    radius_km: 6.0,
  });
  const [submittingZone, setSubmittingZone] = useState(false);

  const loadAnalytics = async () => {
    setLoading(true);
    setError(null);
    const res = await api.getOpsAnalytics();
    if (res.data) {
      setData(res.data);
    } else {
      const msg = res.error || 'تعذر تحميل المؤشرات التشغيلية';
      setError(msg);
      onNotify?.(msg, 'error');
    }
    setLoading(false);
  };

  useEffect(() => {
    loadAnalytics();
  }, []);

  const handleCreateZone = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingZone(true);
    const res = await api.createDeliveryZone(zoneForm);
    setSubmittingZone(false);

    if (res.data) {
      onNotify?.(res.data.message || 'تم إنشاء المنطقة بنجاح', 'success');
      setIsAddZoneOpen(false);
      setZoneForm({
        name: '',
        code: '',
        city: 'القاهرة',
        center_latitude: 30.12,
        center_longitude: 31.61,
        radius_km: 6.0,
      });
      loadAnalytics();
    } else {
      onNotify?.(res.error || 'فشل إنشاء المنطقة', 'error');
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-primary flex items-center justify-center text-white shadow-md shadow-primary/20 shrink-0">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900 flex flex-wrap items-center gap-2">
              لوحة التحليلات ومؤشرات الأداء التشغيلي
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-primary/10 text-primary font-semibold border border-primary/20">
                لوحة مؤشرات العمليات التنفيذية
              </span>
            </h1>
            <p className="text-sm text-slate-500">
              تقييم كفاءة المشرفين، تدفق الإرسال، الكاش المورد، وتغطية الزونات الجغرافية
            </p>
          </div>
        </div>

        <button
          onClick={() => loadAnalytics()}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث المؤشرات</span>
        </button>
      </div>

      {loading ? (
        <div className="py-20 text-center">
          <RefreshCw className="w-8 h-8 text-primary animate-spin mx-auto mb-3" />
          <p className="text-slate-500 text-sm">جاري حساب المؤشرات التشغيلية...</p>
        </div>
      ) : error || !data ? (
        <div className="bg-white rounded-2xl border border-rose-200 p-10 text-center space-y-3">
          <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
          <p className="text-sm font-bold text-rose-700">{error || 'تعذر تحميل بيانات التحليلات'}</p>
          <button
            onClick={() => loadAnalytics()}
            className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-dark transition"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : (
        <>
          {/* Executive KPI Stats */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-slate-500">
                  فريق المشرفين النشط
                </span>
                <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-slate-900">
                  {data.team.active_supervisors}
                </span>
                <span className="text-xs text-slate-400 font-medium">
                  من إجمالي {data.team.total_supervisors} مشرف
                </span>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-slate-500">
                  الإرسال اليدوي اليوم
                </span>
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Send className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-blue-600">
                  {data.dispatches.manual_dispatches_today}
                </span>
                <span className="text-xs text-slate-400 font-medium">عملية إسناد</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-slate-500">
                  الكاش المورد والمعتمد اليوم
                </span>
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <DollarSign className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-emerald-600">
                  {formatEGP(data.cash.approved_settlements_today)}
                </span>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-slate-500">
                  إجمالي العمليات المنفذة اليوم
                </span>
                <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center">
                  <Activity className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-purple-600">
                  {data.team.actions_today}
                </span>
                <span className="text-xs text-slate-400 font-medium">حركة رقابية</span>
              </div>
            </div>
          </div>

          {/* Supervisor Leaderboard & Recent Events */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Leaderboard (2 cols) */}
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h2 className="font-bold text-slate-900 text-base flex items-center gap-2">
                  <Award className="w-5 h-5 text-amber-500 shrink-0" />
                  <span>لوحة شرف أداء المشرفين اليوم</span>
                </h2>
                <span className="text-xs text-slate-400">مرتبة حسب الفاعلية التشغيلية</span>
              </div>

              {data.leaderboard.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">لا توجد حركات مسجلة للمشرفين اليوم بعد.</p>
              ) : (
                <div className="space-y-3">
                  {data.leaderboard.map((sup, idx) => (
                    <div
                      key={sup.id}
                      className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                            idx === 0
                              ? 'bg-amber-500 text-white shadow-sm'
                              : idx === 1
                              ? 'bg-slate-300 text-slate-800'
                              : idx === 2
                              ? 'bg-amber-700 text-white'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          #{idx + 1}
                        </span>

                        <div>
                          <h4 className="font-bold text-slate-900 text-sm">
                            {sup.name}
                          </h4>
                          <span className="text-[11px] text-slate-400">{formatRoleAr(sup.role)}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-3 text-xs">
                        <div className="text-center">
                          <span className="text-slate-400 block text-[10px]">إسناد طلبات</span>
                          <span className="font-bold text-slate-800">{sup.dispatches}</span>
                        </div>
                        <div className="text-center">
                          <span className="text-slate-400 block text-[10px]">تسويات</span>
                          <span className="font-bold text-emerald-600">{sup.settlements}</span>
                        </div>
                        <div className="text-center">
                          <span className="text-slate-400 block text-[10px]">تفعيل كباتن</span>
                          <span className="font-bold text-blue-600">{sup.approved_drivers}</span>
                        </div>
                        <div className="bg-primary/10 text-primary border border-primary/20 px-2.5 py-1 rounded-lg font-black text-center">
                          {sup.total_actions} حركة
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent Critical Events (1 col) */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h2 className="font-bold text-slate-900 text-base flex items-center gap-2">
                  <Clock className="w-5 h-5 text-primary" />
                  <span>آخر الأحداث اللحظية</span>
                </h2>
              </div>

              {data.recent_events.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">لا توجد أحداث لحظية حديثة.</p>
              ) : (
                <div className="space-y-2.5">
                  {data.recent_events.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-2.5 rounded-xl bg-slate-50 text-xs flex items-start justify-between gap-2 border border-slate-100"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-slate-900 block truncate">
                          {ev.actor_name}
                        </span>
                        <span className="text-slate-500 text-[11px] block truncate">
                          {ev.action_label} • {ev.target_name}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0 mt-0.5">
                        {formatDateEG(ev.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Zones Management Bar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="w-5 h-5 text-primary shrink-0" />
                <h3 className="font-bold text-slate-900 text-base">
                  مناطق التشغيل والزونات
                </h3>
              </div>

              <button
                onClick={() => setIsAddZoneOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary hover:bg-primary-dark text-white font-medium text-xs shadow-sm cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة منطقة جديدة</span>
              </button>
            </div>

            {data.zones.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                لم يتم إعداد زونات مخصصة بعد. يعمل النظام حالياً بالنطاق المركزي الشامل.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {data.zones.map((zone) => (
                  <div
                    key={zone.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 text-sm">
                        {zone.name}
                      </span>
                      <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-slate-200 text-slate-700">
                        {zone.code}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>المدينة: {zone.city}</span>
                      <span>النطاق: {zone.radius_km} كم</span>
                    </div>

                    <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-200">
                      <span className="text-primary font-semibold">
                        {zone.supervisors_count} مشرفين
                      </span>
                      <span className="text-emerald-600 font-semibold">
                        {zone.drivers_count} كباتن
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Add Zone Modal */}
      {isAddZoneOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <MapPin className="w-5 h-5 text-primary" />
                <span>إضافة منطقة تشغيلية (زون)</span>
              </h3>
              <button
                onClick={() => setIsAddZoneOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateZone} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  اسم المنطقة *
                </label>
                <input
                  type="text"
                  required
                  value={zoneForm.name}
                  onChange={(e) => setZoneForm({ ...zoneForm, name: e.target.value })}
                  placeholder="مثال: المعادي ودجلة"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    كود المنطقة *
                  </label>
                  <input
                    type="text"
                    required
                    value={zoneForm.code}
                    onChange={(e) => setZoneForm({ ...zoneForm, code: e.target.value.toUpperCase() })}
                    placeholder="MAADI-01"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    المدينة
                  </label>
                  <input
                    type="text"
                    required
                    value={zoneForm.city}
                    onChange={(e) => setZoneForm({ ...zoneForm, city: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    خط العرض
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    required
                    value={zoneForm.center_latitude}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      setZoneForm({ ...zoneForm, center_latitude: Number.isFinite(v) ? v : 0 });
                    }}
                    className="w-full px-2 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    خط الطول
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    required
                    value={zoneForm.center_longitude}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      setZoneForm({ ...zoneForm, center_longitude: Number.isFinite(v) ? v : 0 });
                    }}
                    className="w-full px-2 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    النطاق (كم)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    required
                    value={zoneForm.radius_km}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      setZoneForm({ ...zoneForm, radius_km: Number.isFinite(v) ? v : 1 });
                    }}
                    className="w-full px-2 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono"
                    dir="ltr"
                  />
                </div>
              </div>

              <div className="pt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddZoneOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-medium"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submittingZone}
                  className="flex-1 py-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold shadow-md shadow-primary/20 transition-all cursor-pointer disabled:opacity-50"
                >
                  حفظ المنطقة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
