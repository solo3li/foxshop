import React, { useCallback, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  DollarSign,
  AlertTriangle,
  CheckCircle2,
  Receipt,
  Search,
  CreditCard,
  X,
  History,
  Phone,
  ArrowDownLeft,
  ArrowUpRight,
  Wallet,
  Eye,
  Clock,
} from 'lucide-react';
import { toast } from 'sonner';
import type { CashReconciliationData } from '../types';
import { CashTransactionDetails, type CashDetailItem } from './CashTransactionDetails';
import { formatDateEG, formatEGP, formatVehicleType } from '../utils/format';

interface CashManagementProps {
  data: CashReconciliationData | null;
  isLoading?: boolean;
  onSettle: (
    driver_id: string,
    amount?: number | string,
    notes?: string
  ) => Promise<{ success: boolean; message: string }>;
  onDecideSettlement?: (
    settlementId: string,
    action: 'approve' | 'reject',
    reason?: string
  ) => Promise<{ success: boolean; message: string }>;
  onDecidePayout?: (
    payoutId: string,
    action: 'approve' | 'reject',
    reason?: string
  ) => Promise<{ success: boolean; message: string }>;
  onRefresh: () => void;
  onSelectDriver?: (driverId: string) => void;
}

export const CashManagement: React.FC<CashManagementProps> = ({
  data,
  isLoading = false,
  onSettle,
  onDecideSettlement,
  onDecidePayout,
  onRefresh,
  onSelectDriver,
}) => {
  const { tab: routeTab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const activeTab: 'drivers' | 'history' | 'payouts' =
    routeTab === 'history' || routeTab === 'payouts' ? routeTab : 'drivers';
  const setActiveTab = useCallback(
    (next: 'drivers' | 'history' | 'payouts') => {
      navigate(next === 'drivers' ? '/cash' : `/cash/${next}`);
    },
    [navigate]
  );

  const [filterMode, setFilterMode] = useState<'all' | 'over_debt' | 'has_cash'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDetail, setSelectedDetail] = useState<CashDetailItem | null>(null);

  // Settle modal state
  const [selectedDriver, setSelectedDriver] = useState<CashReconciliationData['drivers'][number] | null>(null);
  const [settleAmount, setSettleAmount] = useState<string>('');
  const [settleNotes, setSettleNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const filteredDrivers = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.drivers.filter((driver) => {
      if (filterMode === 'over_debt' && !driver.is_over_limit) return false;
      if (filterMode === 'has_cash' && driver.cash_in_hand <= 0) return false;
      if (q) {
        return (
          driver.name.toLowerCase().includes(q) ||
          driver.username.toLowerCase().includes(q) ||
          (driver.phone_number || '').includes(q)
        );
      }
      return true;
    });
  }, [data, filterMode, searchQuery]);

  if (!data || isLoading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
              <div className="h-3 w-32 bg-slate-200 rounded" />
              <div className="h-8 w-28 bg-slate-200 rounded-lg" />
              <div className="h-3 w-44 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
        <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
          <div className="h-9 w-80 max-w-full bg-slate-100 rounded-xl" />
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-12 bg-slate-50 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (selectedDetail) {
    return (
      <CashTransactionDetails
        item={selectedDetail}
        onBack={() => {
          setSelectedDetail(null);
          onRefresh();
        }}
        onDecideSettlement={onDecideSettlement}
        onDecidePayout={onDecidePayout}
      />
    );
  }

  const {
    cod_max_ceiling,
    total_market_cash,
    total_wallet_balances = 0,
    pending_approvals_count = 0,
    pending_payouts_count = 0,
    pending_payouts_amount = 0,
    over_limit_count,
    drivers,
    recent_settlements,
    payout_requests = [],
  } = data;

  const openSettleModal = (driver: CashReconciliationData['drivers'][number]) => {
    setSelectedDriver(driver);
    setSettleAmount(String(driver.cash_in_hand));
    setSettleNotes(`توريد كاش نقدي - ${new Date().toLocaleDateString('ar-EG')}`);
    setActionError(null);
  };

  const closeSettleModal = () => {
    setSelectedDriver(null);
    setSettleAmount('');
    setSettleNotes('');
    setActionError(null);
  };

  const parsedSettleAmount = parseFloat(settleAmount);
  const amountValidationError = selectedDriver
    ? !settleAmount || Number.isNaN(parsedSettleAmount) || parsedSettleAmount <= 0
      ? 'يرجى إدخال مبلغ صحيح أكبر من صفر'
      : parsedSettleAmount > selectedDriver.cash_in_hand + 0.001
      ? `لا يمكن أن يتجاوز المبلغ عهدة الكابتن الحالية (${formatEGP(selectedDriver.cash_in_hand)})`
      : null
    : null;

  const handleExecuteSettlement = async () => {
    if (!selectedDriver || amountValidationError) {
      if (amountValidationError) setActionError(amountValidationError);
      return;
    }

    setIsSubmitting(true);
    setActionError(null);

    const res = await onSettle(selectedDriver.id, parsedSettleAmount, settleNotes);

    setIsSubmitting(false);

    if (res.success) {
      toast.success(res.message || 'تم تسجيل التوريد النقدي بنجاح');
      closeSettleModal();
    } else {
      setActionError(res.message);
      toast.error(res.message);
    }
  };

  return (
    <div className="space-y-6">
      {/* Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold text-slate-500">إجمالي كاش السوق المحصل</span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100 shrink-0">
              <DollarSign className="w-5 h-5" />
            </div>
          </div>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold text-amber-600">
              {formatEGP(total_market_cash, { showCurrency: false })}
            </span>
            <span className="text-sm font-bold text-slate-500">ج.م</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            مبالغ الطلبات النقدية (COD) المحصلة بعهدة الكباتن حالياً
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold text-slate-500">عمليات بانتظار المراجعة</span>
            <div className="w-9 h-9 rounded-xl bg-primary-50 text-primary flex items-center justify-center border border-primary-100 shrink-0">
              <Clock className="w-5 h-5" />
            </div>
          </div>
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="text-2xl sm:text-3xl font-extrabold text-primary">
              {pending_approvals_count + pending_payouts_count}
            </span>
            <span className="text-xs font-bold text-slate-500">
              ({pending_approvals_count} توريد • {pending_payouts_count} سحب)
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            سحوبات معلقة: {formatEGP(pending_payouts_amount)} | محافظ الكباتن: {formatEGP(total_wallet_balances)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold text-slate-500">سقف المديونية المسموح به</span>
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100 shrink-0">
              <CreditCard className="w-5 h-5" />
            </div>
          </div>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">
              {formatEGP(cod_max_ceiling, { showCurrency: false })}
            </span>
            <span className="text-sm font-bold text-slate-500">ج.م / كابتن</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            يتم حجب التعيين التلقائي عن أي كابتن يتجاوز هذا السقف حتى التوريد
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold text-slate-500">تجاوزات سقف المديونية</span>
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${
                over_limit_count > 0
                  ? 'bg-rose-50 text-rose-600 border-rose-200'
                  : 'bg-emerald-50 text-emerald-600 border-emerald-200'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
          </div>
          <div className="flex flex-wrap items-baseline gap-2">
            <span
              className={`text-2xl sm:text-3xl font-extrabold ${
                over_limit_count > 0 ? 'text-rose-600' : 'text-emerald-600'
              }`}
            >
              {over_limit_count}
            </span>
            <span className="text-sm text-slate-500">كابتن محظور</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            {over_limit_count > 0
              ? 'مطلوب تحصيل الكاش فوراً لإعادة إتاحتهم على الخريطة'
              : 'جميع الكباتن ملتزمون بالسقف المحدد'}
          </p>
        </div>
      </div>

      {/* Main Sub-tabs & Controls */}
      <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-5 border-b border-slate-100 pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('drivers')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 whitespace-nowrap ${
                activeTab === 'drivers'
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <DollarSign className="w-4 h-4" />
              <span>أرصدة الكباتن والتحصيل ({drivers.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 whitespace-nowrap ${
                activeTab === 'history'
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <History className="w-4 h-4" />
              <span>سجل التوريدات الحديثة ({recent_settlements.length})</span>
              {pending_approvals_count > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-amber-500 text-white font-extrabold">
                  {pending_approvals_count}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('payouts')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 whitespace-nowrap ${
                activeTab === 'payouts'
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>طلبات السحب ({payout_requests.length})</span>
              {pending_payouts_count > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-primary-dark text-white font-extrabold">
                  {pending_payouts_count}
                </span>
              )}
            </button>
          </div>

          {activeTab === 'drivers' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <input
                  type="text"
                  placeholder="ابحث باسم الكابتن أو الهاتف..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-3 pr-8 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-primary w-full shadow-sm"
                />
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5" />
              </div>

              <div className="flex flex-wrap items-center gap-1 max-w-full bg-slate-100 p-1 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                    filterMode === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  الكل
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('over_debt')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                    filterMode === 'over_debt' ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-600 hover:text-rose-600'
                  }`}
                >
                  متجاوزين للسقف
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('has_cash')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                    filterMode === 'has_cash' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-600 hover:text-amber-600'
                  }`}
                >
                  عليهم مديونية
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Tab 1: Drivers Cash Reconciliation Table */}
        {activeTab === 'drivers' ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 bg-slate-50/50 whitespace-nowrap">
                  <th className="py-3 px-3 font-bold">الكابتن</th>
                  <th className="py-3 px-3 font-bold">المركبة</th>
                  <th className="py-3 px-3 font-bold">الكاش بيده</th>
                  <th className="py-3 px-3 font-bold">رصيد المحفظة</th>
                  <th className="py-3 px-3 font-bold w-44">نسبة سقف المديونية</th>
                  <th className="py-3 px-3 font-bold">الطلبات المنجزة</th>
                  <th className="py-3 px-3 font-bold">آخر توريد معتمد</th>
                  <th className="py-3 px-3 font-bold text-center">إجراء التحصيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDrivers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      لا يوجد كباتن مطابقين للبحث
                    </td>
                  </tr>
                ) : (
                  filteredDrivers.map((driver) => {
                    const pct = Math.min(driver.limit_percent, 100);
                    return (
                      <tr key={driver.id} className="hover:bg-slate-50 transition">
                        <td className="py-3.5 px-3">
                          {onSelectDriver ? (
                            <button
                              type="button"
                              onClick={() => onSelectDriver(driver.id)}
                              className="font-bold text-slate-900 hover:text-primary text-sm text-right transition"
                            >
                              {driver.name}
                            </button>
                          ) : (
                            <div className="font-bold text-slate-900 text-sm">{driver.name}</div>
                          )}
                          <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                            <Phone className="w-3 h-3 text-sky-600" />
                            <span>{driver.phone_number || '—'}</span>
                          </div>
                        </td>

                        <td className="py-3.5 px-3 text-slate-700 font-medium">
                          {formatVehicleType(driver.vehicle_type)}
                        </td>

                        <td className="py-3.5 px-3">
                          <div
                            className={`text-sm font-extrabold ${
                              driver.is_over_limit
                                ? 'text-rose-600'
                                : driver.cash_in_hand > 0
                                ? 'text-amber-600'
                                : 'text-emerald-600'
                            }`}
                          >
                            {formatEGP(driver.cash_in_hand, { decimals: 2 })}
                          </div>
                          {driver.is_over_limit && (
                            <span className="text-[10px] text-rose-600 font-bold flex items-center gap-1 mt-0.5">
                              <AlertTriangle className="w-3 h-3" /> تجاوز سقف {formatEGP(cod_max_ceiling)}
                            </span>
                          )}
                          {(driver.pending_deposits_count ?? 0) > 0 && (
                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                              {driver.pending_deposits_count} توريد معلق
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-3">
                          <div className="text-sm font-extrabold text-primary flex items-center gap-1">
                            <Wallet className="w-3.5 h-3.5 text-primary/70" />
                            <span>{formatEGP(driver.wallet_balance ?? 0, { decimals: 2 })}</span>
                          </div>
                          {(driver.pending_payouts_count ?? 0) > 0 && (
                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-primary-50 text-primary border border-primary-200 text-[10px] font-bold">
                              {driver.pending_payouts_count} طلب سحب معلق
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-3">
                          <div className="flex items-center justify-between text-[11px] mb-1 font-mono">
                            <span className="text-slate-600 font-bold">{driver.limit_percent}%</span>
                            <span className="text-slate-400">من {formatEGP(cod_max_ceiling)}</span>
                          </div>
                          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                driver.is_over_limit
                                  ? 'bg-rose-500'
                                  : pct > 60
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>

                        <td className="py-3.5 px-3 text-slate-800 font-bold">
                          {driver.total_delivered_orders} طلب
                        </td>

                        <td className="py-3.5 px-3 text-slate-500">
                          {driver.last_settlement ? (
                            <div>
                              <div className="text-slate-800 font-bold">
                                {formatEGP(driver.last_settlement.amount)}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {formatDateEG(driver.last_settlement.date)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">لا يوجد سابقاً</span>
                          )}
                        </td>

                        <td className="py-3.5 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => openSettleModal(driver)}
                            disabled={driver.cash_in_hand <= 0}
                            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 mx-auto ${
                              driver.is_over_limit
                                ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-sm'
                                : driver.cash_in_hand > 0
                                ? 'bg-primary hover:bg-primary-dark text-white shadow-sm'
                                : 'bg-slate-100 text-slate-400 cursor-not-allowed opacity-50'
                            }`}
                          >
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                            <span>تسجيل توريد</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : activeTab === 'history' ? (
          /* Tab 2: Recent Settlements Audit Trail */
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 bg-slate-50/50 whitespace-nowrap">
                  <th className="py-3 px-3 font-bold">تاريخ وساعة التوريد</th>
                  <th className="py-3 px-3 font-bold">الكابتن</th>
                  <th className="py-3 px-3 font-bold">المبلغ المورد</th>
                  <th className="py-3 px-3 font-bold">الحالة</th>
                  <th className="py-3 px-3 font-bold">الرصيد قبل / بعد</th>
                  <th className="py-3 px-3 font-bold">المرجع / الملاحظات</th>
                  <th className="py-3 px-3 font-bold text-center">التفاصيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recent_settlements.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      لا توجد سندات توريد مسجلة حتى الآن
                    </td>
                  </tr>
                ) : (
                  recent_settlements.map((record) => {
                    const isPending = record.status === 'PENDING_APPROVAL';
                    const isRejected = record.status === 'REJECTED';
                    return (
                      <tr
                        key={record.id}
                        onClick={() => setSelectedDetail({ kind: 'settlement', record })}
                        className="hover:bg-slate-50 transition cursor-pointer"
                      >
                        <td className="py-3 px-3 text-slate-500 font-mono">
                          {formatDateEG(record.created_at)}
                        </td>

                        <td className="py-3 px-3">
                          {onSelectDriver ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectDriver(record.driver_id);
                              }}
                              className="font-bold text-slate-900 hover:text-primary text-right transition"
                            >
                              {record.driver_name}
                            </button>
                          ) : (
                            <div className="font-bold text-slate-900">{record.driver_name}</div>
                          )}
                          <div className="text-[10px] text-slate-400">{record.driver_phone}</div>
                        </td>

                        <td className="py-3 px-3 font-extrabold text-emerald-600 text-sm">
                          +{formatEGP(record.amount, { decimals: 2 })}
                        </td>

                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                              isPending
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : isRejected
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            }`}
                          >
                            {record.status_display || record.status || 'معتمد'}
                          </span>
                        </td>

                        <td className="py-3 px-3 text-slate-600 font-mono text-[11px]">
                          {formatEGP(record.balance_before, { decimals: 2, showCurrency: false })} ←{' '}
                          <span className="font-bold text-slate-900">
                            {formatEGP(record.balance_after, { decimals: 2 })}
                          </span>
                        </td>

                        <td className="py-3 px-3 text-slate-500 text-[11px] max-w-[200px] truncate">
                          {record.reference_number ? `[${record.reference_number}] ` : ''}
                          {record.notes || '—'}
                        </td>

                        <td className="py-3 px-3 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDetail({ kind: 'settlement', record });
                            }}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 transition ${
                              isPending
                                ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-sm'
                                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                            }`}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{isPending ? 'مراجعة واعتماد' : 'التفاصيل'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          /* Tab 3: Driver Payout Requests */
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 bg-slate-50/50 whitespace-nowrap">
                  <th className="py-3 px-3 font-bold">تاريخ الطلب</th>
                  <th className="py-3 px-3 font-bold">الكابتن</th>
                  <th className="py-3 px-3 font-bold">مبلغ السحب</th>
                  <th className="py-3 px-3 font-bold">الحالة</th>
                  <th className="py-3 px-3 font-bold">المرجع</th>
                  <th className="py-3 px-3 font-bold">تفاصيل الحساب / الملاحظات</th>
                  <th className="py-3 px-3 font-bold text-center">التفاصيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payout_requests.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      لا توجد طلبات سحب أرباح مسجلة حتى الآن
                    </td>
                  </tr>
                ) : (
                  payout_requests.map((pr) => {
                    const isPending = pr.status === 'PENDING';
                    const isRejected = pr.status === 'REJECTED';
                    return (
                      <tr
                        key={pr.id}
                        onClick={() => setSelectedDetail({ kind: 'payout', record: pr })}
                        className="hover:bg-slate-50 transition cursor-pointer"
                      >
                        <td className="py-3 px-3 text-slate-500 font-mono">{formatDateEG(pr.created_at)}</td>

                        <td className="py-3 px-3">
                          {onSelectDriver ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectDriver(pr.driver_id);
                              }}
                              className="font-bold text-slate-900 hover:text-primary text-right transition"
                            >
                              {pr.driver_name}
                            </button>
                          ) : (
                            <div className="font-bold text-slate-900">{pr.driver_name}</div>
                          )}
                          <div className="text-[10px] text-slate-400">{pr.driver_phone}</div>
                        </td>

                        <td className="py-3 px-3 font-extrabold text-primary text-sm">
                          -{formatEGP(pr.amount, { decimals: 2 })}
                        </td>

                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                              isPending
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : isRejected
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            }`}
                          >
                            {pr.status_display}
                          </span>
                        </td>

                        <td className="py-3 px-3 text-slate-600 font-mono text-[11px]">
                          {pr.reference_number || '—'}
                        </td>

                        <td className="py-3 px-3 text-slate-600 text-[11px] max-w-[220px] truncate">
                          {pr.notes || '—'}
                        </td>

                        <td className="py-3 px-3 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDetail({ kind: 'payout', record: pr });
                            }}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 transition ${
                              isPending
                                ? 'bg-primary hover:bg-primary-dark text-white shadow-sm'
                                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                            }`}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{isPending ? 'مراجعة وتحويل' : 'التفاصيل'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Settle Cash Modal */}
      {selectedDriver && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={closeSettleModal}
        >
          <div
            className="bg-white border border-slate-200 rounded-3xl w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl transition-all"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 p-4 sm:p-5 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-primary-50 text-primary flex items-center justify-center border border-primary-100 shrink-0">
                  <Receipt className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">تسجيل توريد كاش نقدي</h3>
                  <p className="text-xs text-slate-500 truncate">{selectedDriver.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeSettleModal}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 transition shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 flex-1 min-h-0 overflow-y-auto">
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs text-slate-500">المديونية الحالية بعهدة الكابتن</div>
                  <div className="text-xl font-extrabold text-amber-600 mt-0.5">
                    {formatEGP(selectedDriver.cash_in_hand, { decimals: 2 })}
                  </div>
                </div>
                <div className="text-left text-xs">
                  <span className="text-slate-400">سقف المديونية: </span>
                  <span className="font-bold text-slate-800">{formatEGP(cod_max_ceiling)}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  المبلغ المراد تحصيله وتوريده (ج.م):
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max={selectedDriver.cash_in_hand}
                    value={settleAmount}
                    onChange={(e) => {
                      setSettleAmount(e.target.value);
                      setActionError(null);
                    }}
                    className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-extrabold text-slate-900 focus:outline-none focus:border-primary shadow-sm transition"
                  />
                  <span className="absolute left-3 top-3 text-xs text-slate-400 font-bold">ج.م</span>
                </div>

                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSettleAmount(String(selectedDriver.cash_in_hand));
                      setActionError(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-primary-50 hover:bg-primary-100 text-[11px] font-bold text-primary border border-primary-200 transition"
                  >
                    كامل الرصيد ({formatEGP(selectedDriver.cash_in_hand)})
                  </button>
                  {selectedDriver.cash_in_hand >= 100 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSettleAmount(String(Math.floor(selectedDriver.cash_in_hand / 2)));
                        setActionError(null);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 border border-slate-200 transition"
                    >
                      النصف ({formatEGP(Math.floor(selectedDriver.cash_in_hand / 2))})
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  رقم السند / ملاحظات التوريد:
                </label>
                <input
                  type="text"
                  value={settleNotes}
                  onChange={(e) => setSettleNotes(e.target.value)}
                  placeholder="مثال: سند استلام نقدي #4821 أو تحويل بنكي"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-primary shadow-sm transition"
                />
              </div>

              {(actionError || amountValidationError) && (
                <div className="p-3 rounded-xl text-xs font-bold bg-rose-50 text-rose-800 border border-rose-200">
                  {actionError || amountValidationError}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 p-4 sm:p-5 border-t border-slate-100 bg-slate-50/50 shrink-0">
              <button
                type="button"
                onClick={closeSettleModal}
                className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleExecuteSettlement}
                disabled={isSubmitting || Boolean(amountValidationError)}
                className="px-6 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition flex items-center gap-2 shadow-sm"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isSubmitting ? 'جاري التسجيل...' : 'تأكيد وحفظ التوريد'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CashManagement;
