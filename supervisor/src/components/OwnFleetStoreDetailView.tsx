import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Download,
  FileText,
  Loader2,
  Package,
  Phone,
  Radar,
  RefreshCw,
  ShieldAlert,
  Store,
  Truck,
  UserCheck,
  Users,
} from 'lucide-react';
import { api } from '../api/client';
import { EntityFleetMiniMap, formatRelativeTimeAr } from './EntityFleetMiniMap';

interface Props {
  storeId: string;
  onBack: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onSelectDriver?: (driverId: string) => void;
}

type StoreDetailTab = 'overview' | 'captains' | 'orders' | 'audit';

const fmtEGP = (val: number) => `${Number(val || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;

export const OwnFleetStoreDetailView: React.FC<Props> = ({
  storeId,
  onBack,
  onNotify,
  onSelectDriver,
}) => {
  const location = useLocation();
  const navigate = useNavigate();

  const tab: StoreDetailTab = useMemo(() => {
    const segs = location.pathname.replace(/^\/agencies\/own-fleet\/?/, '').replace(/\/+$/, '').split('/');
    const maybeTab = segs[1];
    if (maybeTab && ['overview', 'captains', 'orders', 'audit'].includes(maybeTab)) {
      return maybeTab as StoreDetailTab;
    }
    return 'overview';
  }, [location.pathname]);

  const setTab = useCallback(
    (next: StoreDetailTab) => {
      navigate(next === 'overview' ? `/agencies/own-fleet/${storeId}` : `/agencies/own-fleet/${storeId}/${next}`);
    },
    [navigate, storeId]
  );

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getOwnFleetStoreDetail>>['data']>(null);
  const [orderFilter, setOrderFilter] = useState<'all' | 'active' | 'own' | 'overflow'>('all');
  const [switchingMode, setSwitchingMode] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    const res = await api.getOwnFleetStoreDetail(storeId);
    if (res.data) {
      setData(res.data);
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
    setLoading(false);
  }, [storeId, onNotify]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const store = data?.store;
  const kpis = data?.kpis;
  const captains = data?.captains || [];
  const activeOrders = data?.active_orders || [];
  const recentOrders = data?.recent_orders || [];
  const auditLogs = data?.audit_logs || [];

  const filteredOrders = useMemo(() => {
    if (orderFilter === 'active') {
      return recentOrders.filter((o: any) => !['DELIVERED', 'CANCELLED'].includes(o.status));
    }
    if (orderFilter === 'own') {
      return recentOrders.filter((o: any) => !o.is_platform_overflow);
    }
    if (orderFilter === 'overflow') {
      return recentOrders.filter((o: any) => Boolean(o.is_platform_overflow));
    }
    return recentOrders;
  }, [recentOrders, orderFilter]);

  const handleExportCsv = () => {
    if (!store) return;
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['رقم الطلب', 'العميل', 'الكابتن', 'النوع', 'الدفع', 'المنتجات', 'التوصيل', 'الإجمالي', 'عمولة المنصة', 'الحالة'];
    const rows = filteredOrders.map((o: any) => [
      `#${o.order_number}`,
      o.customer_name,
      o.driver_name || '—',
      o.is_platform_overflow ? 'Overflow للمنصة' : 'أسطول المتجر',
      o.payment_method,
      o.subtotal,
      o.delivery_fee,
      o.total_amount,
      o.platform_commission_amount,
      o.status_display,
    ]);
    const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `own-fleet-${store.name}-orders.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSwitchBackToPlatform = async () => {
    if (!store) return;
    if (!window.confirm(`هل تريد تحويل «${store.name}» إلى أسطول منصة ناولني؟`)) return;
    setSwitchingMode(true);
    const res = await api.decideStoreDeliveryMode(store.id, { action: 'set', delivery_mode: 'PLATFORM_MANAGED' });
    setSwitchingMode(false);
    if (res.error) return onNotify(res.error, 'error');
    onNotify(res.data?.message || 'تم تحويل المتجر لأسطول المنصة', 'success');
    onBack();
  };

  if (loading && !data) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-16 flex justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-primary" />
      </div>
    );
  }

  if (!store) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
        <p className="text-sm font-black text-slate-700">تعذر تحميل تفاصيل المتجر.</p>
        <button type="button" onClick={onBack} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer">
          العودة للقائمة
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5" dir="rtl">
      {/* Top Header */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={onBack}
              className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer shrink-0"
              title="رجوع"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black text-slate-900">{store.name}</h2>
                <span className="text-[11px] font-black px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  أسطول المتجر الخاص
                </span>
                <span
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                    !store.is_active ? 'bg-rose-50 text-rose-700' : store.is_busy ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {!store.is_active ? 'مغلق' : store.is_busy ? 'مشغول مؤقتاً' : 'مفتوح'}
                </span>
              </div>
              <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                {store.zone_names?.length > 0 && <span>المنطقة: {store.zone_names.join('، ')}</span>}
                {store.owner_name && <span>• المالك: {store.owner_name}</span>}
                {store.owner_phone && (
                  <a href={`tel:${store.owner_phone}`} className="text-primary font-bold inline-flex items-center gap-1" dir="ltr">
                    <Phone className="w-3 h-3" /> {store.owner_phone}
                  </a>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadDetail()}
              className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              disabled={switchingMode}
              onClick={() => void handleSwitchBackToPlatform()}
              className="px-3.5 py-2 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-black cursor-pointer disabled:opacity-50"
            >
              تحويل إلى أسطول المنصة
            </button>
          </div>
        </div>

        {/* 5 KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
            <span className="text-[11px] font-bold text-slate-500">كباتن المتجر</span>
            <div className="text-xl font-black text-emerald-700 mt-1">
              {kpis?.online_captains_count ?? 0}
              <span className="text-xs font-bold text-slate-400"> / {kpis?.captains_count ?? 0}</span>
            </div>
            <div className="text-[10px] font-bold text-blue-600 mt-0.5">في توصيلة: {kpis?.busy_captains_count ?? 0}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
            <span className="text-[11px] font-bold text-slate-500">طلبات اليوم / الأسبوع</span>
            <div className="text-xl font-black text-slate-900 mt-1">{kpis?.orders_today ?? 0} اليوم</div>
            <div className="text-[10px] font-bold text-slate-500 mt-0.5">الأسبوع: {kpis?.orders_week ?? 0} • المكتملة: {kpis?.delivered_total ?? 0}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
            <span className="text-[11px] font-bold text-slate-500">طلبات نشطة حالياً</span>
            <div className="text-xl font-black text-indigo-600 mt-1">{kpis?.active_orders_count ?? 0}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
            <span className="text-[11px] font-bold text-amber-800">طلبات Overflow للمنصة</span>
            <div className="text-xl font-black text-amber-700 mt-1">{kpis?.overflow_orders_count ?? 0}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-900 text-white">
            <span className="text-[11px] font-bold text-slate-300">عمولة المنصة الصافية</span>
            <div className="text-xl font-black mt-1">{store.effective_commission_rate}%</div>
            <div className="text-[10px] text-slate-400 mt-0.5">على الإجمالي • 0 تكلفة توصيل</div>
          </div>
        </div>
      </div>

      {/* 4 Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
        {(
          [
            { id: 'overview', label: 'نظرة عامة والرادار الحي', icon: Radar },
            { id: 'captains', label: `كباتن المتجر (${captains.length})`, icon: Users },
            { id: 'orders', label: `الطلبات والـ Overflow (${recentOrders.length})`, icon: Package },
            { id: 'audit', label: `سجل التغييرات (${auditLogs.length})`, icon: FileText },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer ${
                tab === t.id ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Overview + Live Radar */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8">
            <EntityFleetMiniMap
              drivers={captains}
              trackingChannel={data?.tracking_channel}
              storePin={{ name: store.name, latitude: store.latitude, longitude: store.longitude }}
              orderPins={activeOrders.map((o: any) => ({
                id: o.id,
                order_number: o.order_number,
                dropoff_lat: o.dropoff_lat,
                dropoff_lng: o.dropoff_lng,
                assigned_driver_name: o.assigned_driver_name,
              }))}
              onSelectDriverProfile={onSelectDriver}
              heightClass="h-[420px]"
            />
          </div>
          <div className="lg:col-span-4 space-y-4 text-xs">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2.5">
              <h3 className="font-black text-slate-900 flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-emerald-600" /> سياسة التسعير للأسطول الخاص
              </h3>
              <div className="flex justify-between">
                <span className="text-slate-500">تسعير العميل:</span>
                <span className="font-black">
                  {store.own_fleet_customer_pricing_mode === 'FIXED'
                    ? `سعر ثابت (${fmtEGP(store.delivery_fee)})`
                    : 'معادلة المنصة (بدون دعم)'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">أجر الطيار الداخلي:</span>
                <span className="font-bold">
                  {store.own_fleet_driver_payout_mode === 'FIXED'
                    ? `ثابت (${fmtEGP(store.own_fleet_driver_fixed_payout)})`
                    : store.own_fleet_driver_payout_mode === 'PLATFORM_FORMULA'
                      ? 'معادلة المنصة'
                      : 'نفس رسوم العميل'}
                </span>
              </div>
              {store.address_text && (
                <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 flex items-start gap-1">
                  <Store className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{store.address_text}</span>
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2">
              <h3 className="font-black text-slate-900">الطلبات النشطة حالياً ({activeOrders.length})</h3>
              {activeOrders.length === 0 ? (
                <p className="text-[11px] text-slate-400">لا توجد طلبات نشطة حالياً.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {activeOrders.map((o: any) => (
                    <div key={o.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-black text-slate-900">#{o.order_number}</span>
                        <span className="block text-[10px] text-slate-500">
                          {o.assigned_driver_name || 'غير مسند'} • {fmtEGP(o.total_amount)}
                        </span>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${o.is_platform_overflow ? 'bg-amber-100 text-amber-800' : 'bg-blue-50 text-blue-700'}`}>
                        {o.is_platform_overflow ? 'Overflow' : o.status_display}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Captains */}
      {tab === 'captains' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 font-black text-xs text-slate-900">
            كباتن متجر «{store.name}» ({captains.length})
          </div>
          {captains.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400 font-bold">لم يضف المتجر كباتن خاصين بعد.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {captains.map((cap: any) => (
                <div key={cap.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-slate-900">{cap.name}</span>
                      {cap.is_suspended ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                          <ShieldAlert className="w-3 h-3" /> موقوف
                        </span>
                      ) : cap.is_busy || (cap.active_trips_count || 0) > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">
                          في توصيلة ({cap.active_trips_count || 1})
                        </span>
                      ) : cap.is_online ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">متصل</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold">غير متصل</span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {cap.phone_number} • {cap.total_delivered_orders} توصيلة • {formatRelativeTimeAr(cap.last_seen_at)}
                    </div>
                  </div>
                  {onSelectDriver && (
                    <button
                      type="button"
                      onClick={() => onSelectDriver(cap.user_id)}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5" /> ملف الكابتن
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Orders & Overflow */}
      {tab === 'orders' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold">
              {(
                [
                  { id: 'all', label: `الكل (${recentOrders.length})` },
                  { id: 'active', label: `نشطة (${activeOrders.length})` },
                  { id: 'own', label: 'أسطول المتجر' },
                  { id: 'overflow', label: 'Overflow للمنصة' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setOrderFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg border cursor-pointer ${
                    orderFilter === f.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> تصدير CSV
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="py-2.5 px-4">الطلب</th>
                  <th className="py-2.5 px-4">العميل</th>
                  <th className="py-2.5 px-4">الكابتن</th>
                  <th className="py-2.5 px-4">الأسطول</th>
                  <th className="py-2.5 px-4">الإجمالي</th>
                  <th className="py-2.5 px-4">عمولة المنصة</th>
                  <th className="py-2.5 px-4">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map((o: any) => (
                  <tr key={o.id}>
                    <td className="py-2.5 px-4 font-black">#{o.order_number}</td>
                    <td className="py-2.5 px-4">{o.customer_name}</td>
                    <td className="py-2.5 px-4 font-bold">{o.driver_name || '—'}</td>
                    <td className="py-2.5 px-4">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${o.is_platform_overflow ? 'bg-amber-100 text-amber-800' : 'bg-indigo-50 text-indigo-700'}`}>
                        {o.is_platform_overflow ? 'Overflow للمنصة' : 'أسطول المتجر'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-bold">{fmtEGP(o.total_amount)}</td>
                    <td className="py-2.5 px-4 font-black text-emerald-700">{fmtEGP(o.platform_commission_amount)}</td>
                    <td className="py-2.5 px-4">{o.status_display}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: Audit Log */}
      {tab === 'audit' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden text-xs">
          <div className="px-5 py-3.5 border-b border-slate-100 font-black text-slate-900">
            سجل الإجراءات والتغييرات للمتجر ({auditLogs.length})
          </div>
          {auditLogs.length === 0 ? (
            <div className="p-10 text-center text-slate-400 font-bold">لا توجد إجراءات مسجّلة بعد.</div>
          ) : (
            <div className="divide-y divide-slate-100">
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
      )}
    </div>
  );
};
