import React, { useState } from 'react';
import {
  Clock,
  User,
  MapPin,
  Check,
  X,
  Package,
  Bike,
  Truck,
  FileText,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import type { Order } from '../types';
import { useOrderStore, type MerchantOrderActionStatus } from '../store/orderStore';
import { OrderEmergencyModal } from './OrderEmergencyModal';
import { formatEGP } from '../utils/format';

interface OrderCardProps {
  order: Order;
  nowMs: number;
  onViewDetails: (order: Order) => void;
  onNavigateToSupport?: () => void;
}

const OrderCardComponent: React.FC<OrderCardProps> = ({
  order,
  nowMs,
  onViewDetails,
  onNavigateToSupport,
}) => {
  const updateOrderStatus = useOrderStore((state) => state.updateOrderStatus);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isEmergencyOpen, setIsEmergencyOpen] = useState(false);
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false);

  const createdMs = new Date(order.created_at).getTime();
  const elapsed = Number.isNaN(createdMs) ? 0 : Math.max(0, Math.floor((nowMs - createdMs) / 60_000));

  const handleAction = async (newStatus: MerchantOrderActionStatus) => {
    setIsUpdating(true);
    await updateOrderStatus(order.id, newStatus);
    setIsUpdating(false);
  };

  const handleConfirmCancel = async () => {
    setIsCancelConfirmOpen(false);
    await handleAction('CANCELLED');
  };

  const isTransit =
    order.status === 'ASSIGNED' ||
    order.status === 'PICKED_UP' ||
    order.status === 'ON_THE_WAY' ||
    order.status === 'OUT_FOR_DELIVERY';

  const isUrgent = elapsed > 15 && order.status !== 'READY_FOR_PICKUP' && !isTransit;

  return (
    <>
      <div
        className={`
          bg-white rounded-2xl border p-4 shadow-sm transition-all hover:shadow-md flex flex-col justify-between gap-3
          ${
            order.status === 'CONFIRMED' || order.status === 'PENDING'
              ? 'border-pink-300 ring-2 ring-pink-100'
              : 'border-slate-200'
          }
          ${isUrgent ? 'border-amber-400 bg-amber-50/20' : ''}
        `}
      >
        {/* Top Header: Order ID + Timer */}
        <div>
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-base text-slate-800 tracking-wider">
                #{order.order_number || order.id.slice(0, 6).toUpperCase()}
              </span>
              {order.pickup_code && (
                <span className="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-extrabold border border-indigo-200">
                  كود: {order.pickup_code}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 text-xs font-bold text-slate-500">
              <Clock size={13} className={isUrgent ? 'text-amber-600' : 'text-slate-400'} />
              <span className={isUrgent ? 'text-amber-600 font-extrabold' : ''}>
                منذ {elapsed} د
              </span>
            </div>
          </div>

          {/* Customer & Location */}
          <div className="py-2.5 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-800 flex items-center gap-1.5 truncate">
                <User size={13} className="text-slate-400 shrink-0" />
                <span className="truncate">{order.customer_name || 'عميل ناولني'}</span>
              </span>
              <span className="font-extrabold text-primary shrink-0">
                {formatEGP(order.total_amount)}
              </span>
            </div>

            {order.delivery_address_display && (
              <div className="text-slate-500 flex items-center gap-1.5 text-[11px] truncate">
                <MapPin size={13} className="text-slate-400 shrink-0" />
                <span className="truncate">{order.delivery_address_display}</span>
              </div>
            )}
          </div>

          {/* Items Summary List */}
          <div className="py-2 border-t border-slate-100 space-y-1">
            {order.items.slice(0, 3).map((item, idx) => (
              <div key={item.id || idx} className="flex items-start justify-between text-xs text-slate-700">
                <span className="truncate font-semibold">
                  <strong className="text-primary font-black ml-1">x{item.quantity}</strong>
                  {item.item_name || item.menu_item_name}
                </span>
              </div>
            ))}
            {order.items.length > 3 && (
              <span className="text-[11px] text-slate-400 font-bold block pt-0.5">
                +{order.items.length - 3} أصناف إضافية...
              </span>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
          {order.status === 'CONFIRMED' || order.status === 'PENDING' ? (
            <>
              <button
                type="button"
                onClick={() => handleAction('PREPARING')}
                disabled={isUpdating}
                className="flex-1 py-2.5 px-3 rounded-xl bg-primary hover:bg-pink-700 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
              >
                {isUpdating ? <RefreshCw size={14} className="animate-spin" /> : <Package size={15} />}
                <span>قبول وبدء التجهيز</span>
              </button>
              <button
                type="button"
                onClick={() => setIsCancelConfirmOpen(true)}
                disabled={isUpdating}
                className="p-2.5 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                title="إلغاء الطلب"
              >
                <X size={15} />
              </button>
            </>
          ) : order.status === 'PREPARING' ? (
            <button
              type="button"
              onClick={() => handleAction('READY_FOR_PICKUP')}
              disabled={isUpdating}
              className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
            >
              {isUpdating ? <RefreshCw size={14} className="animate-spin" /> : <Check size={15} />}
              <span>جاهز للاستلام والتسليم</span>
            </button>
          ) : order.status === 'READY_FOR_PICKUP' && order.restaurant_delivery_mode === 'STORE_OWN_FLEET' ? (
            <button
              type="button"
              onClick={() => handleAction('ON_THE_WAY')}
              disabled={isUpdating}
              className="w-full py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
            >
              {isUpdating ? <RefreshCw size={14} className="animate-spin" /> : <Truck size={15} />}
              <span>خروج للتوصيل</span>
            </button>
          ) : isTransit && order.restaurant_delivery_mode === 'STORE_OWN_FLEET' ? (
            <button
              type="button"
              onClick={() => handleAction('DELIVERED')}
              disabled={isUpdating}
              className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
            >
              {isUpdating ? <RefreshCw size={14} className="animate-spin" /> : <CheckCircle2 size={15} />}
              <span>تأكيد التسليم للعميل</span>
            </button>
          ) : isTransit ? (
            <div className="w-full py-2 px-3 rounded-xl bg-indigo-50 text-indigo-700 text-center font-bold text-xs flex items-center justify-center gap-1.5">
              <Bike size={15} className="text-indigo-600 shrink-0" />
              <span className="truncate">
                {order.delivery_info?.driver_name
                  ? `مع الكابتن: ${order.delivery_info.driver_name}`
                  : 'في الطريق للعميل'}
              </span>
            </div>
          ) : (
            <div className="w-full py-2 px-3 rounded-xl bg-slate-100 text-slate-700 text-center font-bold text-xs flex items-center justify-center gap-1.5">
              <Bike size={15} className="text-slate-500 shrink-0" />
              <span>بانتظار وصول الكابتن</span>
            </div>
          )}

          {/* Details Page Trigger */}
          <button
            type="button"
            onClick={() => onViewDetails(order)}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors shrink-0"
            title="تفاصيل الفاتورة الكاملة"
          >
            <FileText size={16} />
          </button>

          {/* Emergency Support Button */}
          <button
            type="button"
            onClick={() => setIsEmergencyOpen(true)}
            className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 transition-colors border border-rose-200 shrink-0"
            title="طوارئ ومساعدة في هذا الطلب"
          >
            <AlertTriangle size={16} />
          </button>
        </div>
      </div>

      {/* Cancel Order Confirmation Modal */}
      {isCancelConfirmOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 mx-auto flex items-center justify-center">
              <AlertTriangle size={24} />
            </div>
            <div>
              <h4 className="font-extrabold text-slate-800 text-base">تأكيد إلغاء الطلب</h4>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                هل أنت متأكد من إلغاء الطلب{' '}
                <strong>#{order.order_number || order.id.slice(0, 6).toUpperCase()}</strong> للعميل{' '}
                <strong>{order.customer_name}</strong>؟ سيتم إشعار العميل فوراً ولا يمكن التراجع عن الإلغاء.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsCancelConfirmOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={handleConfirmCancel}
                disabled={isUpdating}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all flex items-center gap-1.5"
              >
                {isUpdating && <RefreshCw size={14} className="animate-spin" />}
                <span>نعم، إلغاء الطلب</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Emergency Modal */}
      <OrderEmergencyModal
        order={order}
        isOpen={isEmergencyOpen}
        onClose={() => setIsEmergencyOpen(false)}
        onOpenTicket={() => {
          if (onNavigateToSupport) onNavigateToSupport();
        }}
      />
    </>
  );
};

export const OrderCard = React.memo(OrderCardComponent);
