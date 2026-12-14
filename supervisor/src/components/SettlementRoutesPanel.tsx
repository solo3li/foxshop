import React, { useCallback, useEffect, useState } from 'react';
import { Store, Navigation, RefreshCw, CheckCircle2, Clock, Bike, Check } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../api/client';
import { formatEGP, formatDateEG } from '../utils/format';

interface SettlementRoutesPanelProps {
  onTrackDriverOnRadar: (driverId: string) => void;
  refreshTrigger?: number;
}

export const SettlementRoutesPanel: React.FC<SettlementRoutesPanelProps> = ({
  onTrackDriverOnRadar,
  refreshTrigger = 0,
}) => {
  const [activeRoutes, setActiveRoutes] = useState<any[]>([]);
  const [recentSettlements, setRecentSettlements] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    const res = await api.getSettlementRoutes();
    setIsLoading(false);
    if (res.data) {
      setActiveRoutes(res.data.active_routes || []);
      setRecentSettlements(res.data.recent_settlements || []);
    } else if (res.error) {
      toast.error(res.error || 'تعذر تحميل مسارات تصفية العهد');
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, refreshTrigger]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-black text-slate-900">رحلات تصفية العهد المباشرة</h3>
          <p className="text-xs text-slate-500">متابعة الكباتن في وضع تصفية العهد المتجهين للمتاجر لتسوية المبالغ بالـ OTP</p>
        </div>
        <button
          onClick={loadData}
          disabled={isLoading}
          className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {/* Active Settlement Routes */}
      {activeRoutes.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500 text-sm">
          لا توجد رحلات تصفية عهد نشطة حالياً
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {activeRoutes.map((route) => (
            <div key={route.driver_id} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${route.is_settling_custody ? 'bg-orange-100 text-orange-600' : 'bg-slate-100 text-slate-600'}`}>
                    <Bike className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-black text-slate-900 text-sm">{route.driver_name}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${route.is_settling_custody ? 'bg-orange-100 text-orange-700' : 'bg-amber-100 text-amber-800'}`}>
                        {route.is_settling_custody ? 'في رحلة تصفية عهد' : 'عليه عهدة متاجر'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      العهدة: <strong className="text-slate-900">{formatEGP(route.cash_in_hand)}</strong> • {route.stops_count} متاجر • {route.total_distance_km} كم (~{route.duration_mins} د)
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => onTrackDriverOnRadar(route.driver_id)}
                  className="px-3 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  تتبع على الرادار
                </button>
              </div>

              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {(route.settled_stops || []).map((st: any) => (
                  <div key={`done-${st.restaurant_id}`} className="flex items-center justify-between bg-emerald-50/80 rounded-xl px-3 py-2 text-xs border border-emerald-200">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                        <Check className="w-3 h-3" />
                      </span>
                      <Store className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="font-bold text-emerald-900">{st.restaurant_name}</span>
                    </div>
                    <div className="text-emerald-700 font-bold">
                      {formatEGP(st.total_goods_amount)} (تمت التسوية)
                    </div>
                  </div>
                ))}
                {(route.stops || []).map((st: any) => (
                  <div key={st.restaurant_id} className="flex items-center justify-between bg-slate-50 rounded-xl px-3 py-2 text-xs border border-slate-100">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-orange-500 text-white text-[10px] font-black flex items-center justify-center">
                        {st.stop_order}
                      </span>
                      <Store className="w-3.5 h-3.5 text-slate-500" />
                      <span className="font-bold text-slate-800">{st.restaurant_name}</span>
                    </div>
                    <div className="text-slate-600 font-bold">
                      {formatEGP(st.total_goods_amount)} ({st.orders_count} طلب)
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Recent Shift Settlements */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 font-black text-sm text-slate-900">
          سجل تسويات شفتات المتاجر الأخيرة
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="py-2.5 px-4">الكابتن</th>
                <th className="py-2.5 px-4">المتجر</th>
                <th className="py-2.5 px-4">الطلبات</th>
                <th className="py-2.5 px-4">المبلغ</th>
                <th className="py-2.5 px-4">الحالة</th>
                <th className="py-2.5 px-4">التاريخ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentSettlements.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-slate-400">
                    لا توجد تسويات مسجلة مؤخراً
                  </td>
                </tr>
              ) : (
                recentSettlements.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-bold text-slate-900">{s.driver_name}</td>
                    <td className="py-2.5 px-4 text-slate-700">{s.restaurant_name}</td>
                    <td className="py-2.5 px-4">{s.orders_count}</td>
                    <td className="py-2.5 px-4 font-bold">{formatEGP(s.total_goods_amount)}</td>
                    <td className="py-2.5 px-4">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        s.status === 'COMPLETED' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                      }`}>
                        {s.status === 'COMPLETED' ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                        {s.status_display}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-400">
                      {formatDateEG(s.settled_at || s.created_at)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
