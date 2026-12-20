import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Search,
  RefreshCw,
  Eye,
  RotateCcw,
  X,
  User,
  Mail,
  Phone,
  Store,
  Bike,
  MapPin,
  Package,
  Clock,
  CheckCircle2,
  AlertCircle,
  Filter,
} from 'lucide-react';
import { api } from '../api/client';
import type { DriverRadarItem } from '../types';
import { formatPaymentMethodAr, formatPaymentStatusAr } from '../utils/format';

const PAGE_SIZE = 25;

interface OrderSummary {
  id: string;
  order_number: string;
  status: string;
  status_display: string;
  payment_method: string;
  payment_status: string;
  subtotal: string;
  delivery_fee: string;
  total_amount: string;
  items_count: number;
  created_at: string;
  customer: {
    id: string;
    username: string;
    email: string;
    name: string;
    phone: string;
  } | null;
  restaurant: {
    id: string;
    name: string;
  } | null;
  driver: {
    id: string;
    name: string;
    phone: string;
  } | null;
  active_return: {
    id: string;
    status: string;
    status_display: string;
    refund_amount: string;
    driver_id: string | null;
    driver_name: string | null;
  } | null;
}

const STATUS_BADGE: Record<string, string> = {
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  CONFIRMED: 'bg-sky-50 text-sky-700 border-sky-200',
  PREPARING: 'bg-orange-50 text-orange-700 border-orange-200',
  READY_FOR_PICKUP: 'bg-purple-50 text-purple-700 border-purple-200',
  ON_THE_WAY: 'bg-blue-50 text-blue-700 border-blue-200',
  DELIVERED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CANCELLED: 'bg-rose-50 text-rose-700 border-rose-200',
};

interface OrdersManagementProps {
  radarDrivers?: DriverRadarItem[];
  initialSearch?: string | null;
  onSelectDriver?: (driverId: string) => void;
}

export const OrdersManagement: React.FC<OrdersManagementProps> = ({
  radarDrivers = [],
  initialSearch,
  onSelectDriver,
}) => {
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [q, setQ] = useState(initialSearch || '');

  useEffect(() => {
    if (initialSearch) {
      setQ(initialSearch);
    }
  }, [initialSearch]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [returnFilter, setReturnFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Order Detail Drawer/Modal
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Assign Return Modal
  const [returnModalOrder, setReturnModalOrder] = useState<OrderSummary | null>(null);
  const drivers = radarDrivers as any[];
  const [page, setPage] = useState(1);
  const fetchSeq = useRef(0);
  const detailSeq = useRef(0);
  const [selectedDriverId, setSelectedDriverId] = useState('');
  const [liability, setLiability] = useState<'PLATFORM' | 'MERCHANT' | 'DRIVER'>('PLATFORM');
  const [refundAmount, setRefundAmount] = useState('');
  const [driverEarnings, setDriverEarnings] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [returnType, setReturnType] = useState<'PHYSICAL_RETURN' | 'REFUND_ONLY'>('PHYSICAL_RETURN');
  const [estimatedReturnEarnings, setEstimatedReturnEarnings] = useState<number>(20);
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [returnModalMsg, setReturnModalMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const fetchOrders = useCallback(async () => {
    const seq = ++fetchSeq.current;
    setLoading(true);
    setError(null);
    const res = await api.getOrders({
      q: q.trim() || undefined,
      status: statusFilter,
      payment_method: paymentFilter,
      has_return: returnFilter,
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined,
    });
    if (seq !== fetchSeq.current) return;
    setLoading(false);
    if (res.data) {
      setOrders(res.data.orders || []);
      setPage(1);
    } else {
      setError(res.error || 'تعذر تحميل الطلبات');
    }
  }, [q, statusFilter, paymentFilter, returnFilter, dateFrom, dateTo]);

  useEffect(() => {
    const t = setTimeout(() => {
      fetchOrders();
    }, 250);
    return () => clearTimeout(t);
  }, [fetchOrders]);

  const openOrderDetail = async (orderId: string) => {
    const seq = ++detailSeq.current;
    setDetailLoading(true);
    setSelectedOrder({ id: orderId });
    const res = await api.getOrderDetail(orderId);
    if (seq !== detailSeq.current) return;
    setDetailLoading(false);
    if (res.data?.order) {
      setSelectedOrder(res.data.order);
    } else {
      setSelectedOrder(null);
    }
  };

  const openReturnModal = (order: OrderSummary) => {
    setReturnModalOrder(order);
    setRefundAmount(order.total_amount);
    setDriverEarnings('');
    setReturnReason(`مرتجع للطلب #${order.order_number}`);
    setSelectedDriverId('');
    setLiability('PLATFORM');
    setReturnType('PHYSICAL_RETURN');
    setEstimatedReturnEarnings(20);
    setReturnModalMsg(null);
    api.getOrderDetail(order.id).then((res) => {
      const est = Number(res.data?.order?.estimated_return_driver_earnings);
      if (Number.isFinite(est) && est > 0) {
        setEstimatedReturnEarnings(est);
      }
    }).catch(() => {});
  };

  const handleCreateOrAssignReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnModalOrder) return;
    setSubmittingReturn(true);
    setReturnModalMsg(null);

    const existingApproved =
      returnModalOrder.active_return &&
      returnModalOrder.active_return.status === 'APPROVED';

    let res: any;
    if (existingApproved && selectedDriverId) {
      res = await api.assignReturnDriver(returnModalOrder.active_return!.id, selectedDriverId);
    } else {
      res = await api.createOrderReturn(returnModalOrder.id, {
        return_type: returnType,
        liability,
        refund_amount: refundAmount || returnModalOrder.total_amount,
        driver_earnings: driverEarnings || undefined,
        reason: returnReason,
        driver_id: returnType === 'PHYSICAL_RETURN' ? (selectedDriverId || undefined) : undefined,
      });
    }

    setSubmittingReturn(false);
    if (res.data) {
      toast.success(res.data.message || 'تم إنشاء / تعيين رحلة الإرجاع بنجاح');
      setReturnModalMsg({
        type: 'ok',
        text: res.data.message || 'تم إنشاء / تعيين رحلة الإرجاع بنجاح',
      });
      fetchOrders();
      if (selectedOrder?.id === returnModalOrder.id) {
        openOrderDetail(returnModalOrder.id);
      }
      setTimeout(() => {
        setReturnModalOrder(null);
      }, 900);
    } else {
      setReturnModalMsg({
        type: 'err',
        text: res.error || 'تعذر تنفيذ طلب الإرجاع',
      });
    }
  };

  const totalPages = Math.max(1, Math.ceil(orders.length / PAGE_SIZE));
  const pagedOrders = useMemo(() => orders.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [orders, page]);

  const resetFilters = () => {
    setQ('');
    setStatusFilter('ALL');
    setPaymentFilter('ALL');
    setReturnFilter('ALL');
    setDateFrom('');
    setDateTo('');
  };

  return (
    <div className="space-y-5" dir="rtl">
      {/* Filters & Search Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <div className="relative w-full sm:flex-1 sm:min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="ابحث برقم الطلب، username العميل، الإيميل، الهاتف، أو المتجر..."
              className="w-full pr-10 pl-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-primary focus:bg-white"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full sm:w-auto px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-primary"
          >
            <option value="ALL">كل الحالات</option>
            <option value="PENDING">بانتظار المتجر</option>
            <option value="CONFIRMED">مؤكد</option>
            <option value="PREPARING">قيد التجهيز</option>
            <option value="READY_FOR_PICKUP">جاهز للاستلام</option>
            <option value="ON_THE_WAY">في الطريق</option>
            <option value="DELIVERED">تم التوصيل</option>
            <option value="CANCELLED">ملغي</option>
          </select>

          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="w-full sm:w-auto px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-primary"
          >
            <option value="ALL">كل طرق الدفع</option>
            <option value="COD">كاش (COD)</option>
            <option value="CARD">بطاقة بنكية</option>
            <option value="WALLET">المحفظة</option>
          </select>

          <select
            value={returnFilter}
            onChange={(e) => setReturnFilter(e.target.value)}
            className="w-full sm:w-auto px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-primary"
          >
            <option value="ALL">كل الطلبات (المرتجعات)</option>
            <option value="true">عليها مرتجع فقط</option>
            <option value="false">بدون مرتجع</option>
          </select>

          <label className="w-full sm:w-auto flex items-center justify-between sm:justify-start gap-1.5 text-xs font-bold text-slate-500">
            من تاريخ
            <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="من تاريخ"
            className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl"
          />
          </label>
          <label className="w-full sm:w-auto flex items-center justify-between sm:justify-start gap-1.5 text-xs font-bold text-slate-500">
            إلى تاريخ
            <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="إلى تاريخ"
            className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl"
          />
          </label>

          <button
            onClick={resetFilters}
            className="px-3 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl flex items-center gap-1.5"
          >
            <Filter className="w-3.5 h-3.5" />
            مسح الفلاتر
          </button>

          <button
            onClick={fetchOrders}
            className="px-3.5 py-2 text-xs font-bold text-white bg-primary hover:bg-primary-dark rounded-xl flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            تحديث ({orders.length})
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl px-4 py-3 text-sm font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4" />
          {error}
        </div>
      )}

      {/* Orders Table */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-extrabold text-slate-500 whitespace-nowrap">
                <th className="py-3.5 px-4">رقم الطلب</th>
                <th className="py-3.5 px-4">العميل (اليوزرنيم والإيميل)</th>
                <th className="py-3.5 px-4">المتجر</th>
                <th className="py-3.5 px-4">الإجمالي والدفع</th>
                <th className="py-3.5 px-4">الحالة</th>
                <th className="py-3.5 px-4">المرتجع</th>
                <th className="py-3.5 px-4">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading && orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 font-semibold">
                    جارٍ تحميل الطلبات...
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 font-semibold">
                    لا توجد طلبات مطابقة لبحثك
                  </td>
                </tr>
              ) : (
                pagedOrders.map((order) => {
                  const ret = order.active_return;
                  const canAssignReturn =
                    !ret ||
                    ret.status === 'APPROVED' ||
                    ret.status === 'REJECTED';
                  return (
                    <tr key={order.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-extrabold text-slate-800">#{order.order_number}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {order.created_at
                            ? new Date(order.created_at).toLocaleString('ar-EG', {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : ''}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        {order.customer ? (
                          <div className="space-y-0.5">
                            <div className="font-bold text-slate-800">{order.customer.name}</div>
                            <div className="text-xs font-mono text-slate-500">@{order.customer.username}</div>
                            {order.customer.email && (
                              <div className="text-[11px] text-slate-500 flex items-center gap-1">
                                <Mail className="w-3 h-3 text-slate-400" />
                                {order.customer.email}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <div className="font-bold text-slate-700">{order.restaurant?.name || '—'}</div>
                        <div className="text-xs text-slate-400 mt-0.5">{order.items_count} أصناف</div>
                        {order.driver && (
                          <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                            <Bike className="w-3 h-3 text-primary shrink-0" />
                            {onSelectDriver ? (
                              <button
                                type="button"
                                onClick={() => onSelectDriver(order.driver!.id)}
                                className="font-bold text-slate-700 hover:text-primary hover:underline text-right"
                              >
                                {order.driver.name}
                              </button>
                            ) : (
                              <span>{order.driver.name}</span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <div className="font-extrabold text-slate-800">{order.total_amount} ج.م</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {formatPaymentMethodAr(order.payment_method)} • {formatPaymentStatusAr(order.payment_status)}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${
                            STATUS_BADGE[order.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {order.status_display}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        {ret ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-orange-50 text-orange-700 border border-orange-200">
                              <RotateCcw className="w-3 h-3" />
                              {ret.status_display}
                            </span>
                            {ret.driver_name && (
                              <div className="text-[11px] text-slate-500">
                                كابتن:{' '}
                                {onSelectDriver && ret.driver_id ? (
                                  <button
                                    type="button"
                                    onClick={() => onSelectDriver(ret.driver_id!)}
                                    className="font-bold text-slate-700 hover:text-primary hover:underline"
                                  >
                                    {ret.driver_name}
                                  </button>
                                ) : (
                                  ret.driver_name
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">لا يوجد</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            onClick={() => openOrderDetail(order.id)}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            التفاصيل
                          </button>
                          {canAssignReturn && (
                            <button
                              onClick={() => openReturnModal(order)}
                              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 flex items-center gap-1"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              {ret?.status === 'APPROVED' ? 'تعيين كابتن' : 'رحلة إرجاع'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {orders.length > PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-100 text-xs font-bold text-slate-600">
            <span>صفحة {page} من {totalPages} ({orders.length} طلب)</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40">السابق</button>
              <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40">التالي</button>
            </div>
          </div>
        )}
      </div>

      {/* Order Details Slide-Over Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex justify-end">
          <div className="bg-white w-full max-w-2xl h-full overflow-y-auto shadow-2xl border-r border-slate-200 flex flex-col">
            <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-4 sm:px-6 py-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                  تفاصيل الطلب {selectedOrder.order_number ? `#${selectedOrder.order_number}` : ''}
                </h3>
                {selectedOrder.status_display && (
                  <span className="text-xs font-bold text-primary">{selectedOrder.status_display}</span>
                )}
              </div>
              <button
                onClick={() => setSelectedOrder(null)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading ? (
              <div className="p-10 text-center text-slate-400 font-bold">جارٍ تحميل تفاصيل الطلب...</div>
            ) : (
              <div className="p-4 sm:p-6 space-y-5 sm:space-y-6">
                {/* Customer & Restaurant */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <div className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5" /> بيانات العميل
                    </div>
                    <div className="font-extrabold text-slate-800">{selectedOrder.customer_name}</div>
                    <div className="text-xs font-mono text-slate-500">@{selectedOrder.customer_username}</div>
                    {selectedOrder.customer_email && (
                      <div className="text-xs text-slate-600 flex items-center gap-1">
                        <Mail className="w-3 h-3" /> {selectedOrder.customer_email}
                      </div>
                    )}
                    {selectedOrder.customer_phone && (
                      <div className="text-xs text-slate-600 flex items-center gap-1">
                        <Phone className="w-3 h-3" /> {selectedOrder.customer_phone}
                      </div>
                    )}
                    {selectedOrder.delivery_address_snapshot?.address_text && (
                      <div className="text-xs text-slate-500 flex items-start gap-1 pt-1">
                        <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-500" />
                        <span>{selectedOrder.delivery_address_snapshot.address_text}</span>
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <div className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                      <Store className="w-3.5 h-3.5" /> المتجر والكابتن
                    </div>
                    <div className="font-extrabold text-slate-800">{selectedOrder.restaurant_name}</div>
                    {selectedOrder.restaurant_address && (
                      <div className="text-xs text-slate-500">{selectedOrder.restaurant_address}</div>
                    )}
                    {selectedOrder.delivery_info?.driver_name && (
                      <div className="pt-2 mt-2 border-t border-slate-200 text-xs text-slate-700 flex items-center gap-1.5">
                        <Bike className="w-3.5 h-3.5 text-primary" />
                        <span>
                          الكابتن:{' '}
                          {onSelectDriver && selectedOrder.delivery_info.driver_id ? (
                            <button
                              type="button"
                              onClick={() => {
                                const did = selectedOrder.delivery_info.driver_id;
                                setSelectedOrder(null);
                                onSelectDriver(did);
                              }}
                              className="font-extrabold text-primary hover:underline"
                            >
                              {selectedOrder.delivery_info.driver_name}
                            </button>
                          ) : (
                            <strong>{selectedOrder.delivery_info.driver_name}</strong>
                          )}{' '}
                          {selectedOrder.delivery_info.is_return ? '(كابتن الإرجاع)' : ''}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Items */}
                <div className="border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 text-xs font-extrabold text-slate-600 flex items-center gap-1.5">
                    <Package className="w-4 h-4" /> محتويات الطلب ({selectedOrder.items?.length || 0})
                  </div>
                  <div className="divide-y divide-slate-100">
                    {(selectedOrder.items || []).map((it: any) => (
                      <div key={it.id} className="px-4 py-3 flex items-center justify-between gap-2 text-sm">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 break-words">
                            {it.quantity} × {it.item_name}
                          </div>
                          {it.notes && <div className="text-xs text-slate-500 break-words">ملاحظة: {it.notes}</div>}
                        </div>
                        <div className="font-extrabold text-slate-700 shrink-0 whitespace-nowrap">{it.total_price} ج.م</div>
                      </div>
                    ))}
                  </div>
                  <div className="bg-slate-50 px-4 py-3 border-t border-slate-200 space-y-1 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>المجموع الفرعي</span>
                      <span>{selectedOrder.subtotal} ج.م</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>رسوم التوصيل</span>
                      <span>{selectedOrder.delivery_fee} ج.م</span>
                    </div>
                    <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-1 border-t border-slate-200">
                      <span>الإجمالي ({formatPaymentMethodAr(selectedOrder.payment_method)})</span>
                      <span>{selectedOrder.total_amount} ج.م</span>
                    </div>
                  </div>
                </div>

                {/* Returns Section */}
                <div className="border border-orange-200 bg-orange-50/40 rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-extrabold text-orange-800 flex items-center gap-1.5">
                      <RotateCcw className="w-4 h-4 shrink-0" /> طلبات الإرجاع المرتبطة
                    </div>
                    {(!selectedOrder.returns ||
                      !selectedOrder.returns.some((r: any) =>
                        ['PENDING_APPROVAL', 'APPROVED', 'OFFERED', 'ASSIGNED', 'PICKED_UP_FROM_CUSTOMER'].includes(r.status)
                      )) && (
                      <button
                        onClick={() =>
                          openReturnModal({
                            id: selectedOrder.id,
                            order_number: selectedOrder.order_number,
                            status: selectedOrder.status,
                            status_display: selectedOrder.status_display,
                            payment_method: selectedOrder.payment_method,
                            payment_status: selectedOrder.payment_status,
                            subtotal: selectedOrder.subtotal,
                            delivery_fee: selectedOrder.delivery_fee,
                            total_amount: selectedOrder.total_amount,
                            items_count: selectedOrder.items?.length || 0,
                            created_at: selectedOrder.created_at,
                            customer: null,
                            restaurant: null,
                            driver: null,
                            active_return: null,
                          })
                        }
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-primary hover:bg-primary-dark text-white"
                      >
                        + تعيين رحلة إرجاع لهذا الطلب
                      </button>
                    )}
                  </div>

                  {(selectedOrder.returns || []).length === 0 ? (
                    <div className="text-xs text-slate-500">لا توجد طلبات إرجاع مسجلة على هذا الطلب.</div>
                  ) : (
                    <div className="space-y-2">
                      {selectedOrder.returns.map((ret: any) => (
                        <div key={ret.id} className="bg-white border border-orange-200 rounded-xl p-3 text-xs space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="font-extrabold text-orange-700">{ret.status_display}</span>
                            <span className="font-bold text-slate-700">الاسترداد: {ret.refund_amount} ج.م</span>
                          </div>
                          <div className="text-slate-600">
                            الكابتن: <strong>{ret.driver_name || 'لم يُعيّن بعد'}</strong> • التحمل: {ret.liability_display}
                          </div>
                          <div className="flex flex-wrap gap-3 pt-1 text-[11px]">
                            {ret.return_pickup_otp && (
                              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-bold">
                                كود استلام العميل: {ret.return_pickup_otp}
                              </span>
                            )}
                            {ret.return_store_otp && (
                              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold">
                                كود تسليم المتجر: {ret.return_store_otp}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Status History */}
                {(selectedOrder.status_history || []).length > 0 && (
                  <div className="border border-slate-200 rounded-2xl p-4 space-y-2">
                    <div className="text-xs font-extrabold text-slate-600">سجل حالات الطلب</div>
                    <div className="space-y-2">
                      {selectedOrder.status_history.map((h: any, idx: number) => (
                        <div key={idx} className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                          <span className="flex items-center gap-1.5 font-bold text-slate-800">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                            {h.status_display || h.status}
                          </span>
                          <span className="text-slate-400">
                            {h.created_at ? new Date(h.created_at).toLocaleString('ar-EG') : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Assign Return Trip Modal */}
      {returnModalOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateOrAssignReturn}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2 min-w-0">
                <RotateCcw className="w-4 h-4 text-orange-600 shrink-0" />
                <span className="truncate">تعيين رحلة إرجاع #{returnModalOrder.order_number}</span>
              </h3>
              <button
                type="button"
                onClick={() => setReturnModalOrder(null)}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">نوع الإرجاع</label>
                <select
                  value={returnType}
                  onChange={(e) => setReturnType(e.target.value as 'PHYSICAL_RETURN' | 'REFUND_ONLY')}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold"
                >
                  <option value="PHYSICAL_RETURN">إرجاع فعلي عبر كابتن</option>
                  <option value="REFUND_ONLY">استرداد مالي بدون إرجاع (Returnless)</option>
                </select>
              </div>

              {returnType === 'PHYSICAL_RETURN' && (() => {
                const effEarn = Number(driverEarnings) > 0 ? Number(driverEarnings) : estimatedReturnEarnings;
                const effAmt = Number(refundAmount || returnModalOrder.total_amount) || 0;
                const threshold = effEarn * 2;
                if (effEarn > 0 && effAmt > 0 && effAmt < threshold) {
                  return (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs space-y-2">
                      <p className="font-bold">
                        تنبيه اقتصادي: قيمة المرتجع ({effAmt.toFixed(2)} ج.م) أقل من ضعف تكلفة مشوار الكابتن ({threshold.toFixed(2)} ج.م). يُنصح بالاسترداد المباشر بدون إرجاع فعلي (Returnless Refund).
                      </p>
                      <button
                        type="button"
                        onClick={() => setReturnType('REFUND_ONLY')}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold"
                      >
                        تحويل إلى استرداد مالي فقط
                      </button>
                    </div>
                  );
                }
                return null;
              })()}

              {returnType === 'PHYSICAL_RETURN' && (
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">اختر الكابتن (لإرسال العرض له)</label>
                <select
                  value={selectedDriverId}
                  onChange={(e) => setSelectedDriverId(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                >
                  <option value="">-- حفظ كمعتمد بدون تعيين كابتن الآن --</option>
                  {drivers.map((d) => (
                    <option key={d.id} value={d.driver_id || d.id}>
                      {d.driver_name || d.name} ({d.is_online ? 'متصل' : 'أوفلاين'})
                    </option>
                  ))}
                </select>
              </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">مبلغ الاسترداد (ج.م)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={refundAmount}
                    onChange={(e) => setRefundAmount(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">أرباح الكابتن (اختياري)</label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="تلقائي"
                    value={driverEarnings}
                    onChange={(e) => setDriverEarnings(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">جهة التحمل</label>
                <select
                  value={liability}
                  onChange={(e) => setLiability(e.target.value as any)}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                >
                  <option value="PLATFORM">على حساب المنصة</option>
                  <option value="MERCHANT">على حساب المتجر</option>
                  <option value="DRIVER">على حساب الكابتن</option>
                </select>
                {liability === 'MERCHANT' && returnType === 'PHYSICAL_RETURN' && (
                  <p className="text-[11px] font-semibold text-emerald-700 mt-1">
                    ستُخصم تكلفة مشوار الإرجاع ({(Number(driverEarnings) > 0 ? Number(driverEarnings) : estimatedReturnEarnings).toFixed(2)} ج.م) تلقائياً في فاتورة التاجر.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">سبب الإرجاع</label>
                <textarea
                  rows={2}
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                />
              </div>
            </div>

            {returnModalMsg && (
              <div
                className={`px-3 py-2 rounded-xl text-xs font-bold ${
                  returnModalMsg.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                }`}
              >
                {returnModalMsg.text}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReturnModalOrder(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submittingReturn}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-primary hover:bg-primary-dark text-white disabled:opacity-50"
              >
                {submittingReturn ? 'جارٍ التنفيذ...' : 'تأكيد وإرسال العرض'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
