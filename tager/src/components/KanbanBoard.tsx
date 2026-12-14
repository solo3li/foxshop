import React, { useState, useEffect, useMemo } from 'react';
import { Package, CheckCircle2, AlertCircle, Truck, Inbox } from 'lucide-react';
import type { Order } from '../types';
import { useAuthStore } from '../store/authStore';
import { OrderCard } from './OrderCard';

interface KanbanBoardProps {
  orders: Order[];
  onNavigateToSupport?: () => void;
  onSelectOrder: (orderId: string) => void;
}

const TRANSIT_STATUSES = new Set(['ASSIGNED', 'PICKED_UP', 'ON_THE_WAY', 'OUT_FOR_DELIVERY']);

export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  orders,
  onNavigateToSupport,
  onSelectOrder,
}) => {
  const deliveryMode = useAuthStore((s) => s.restaurant?.delivery_mode);
  const [mobileTab, setMobileTab] = useState<'new' | 'preparing' | 'ready' | 'transit'>('new');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Single 60s ticker shared by all OrderCard timers
  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => clearInterval(interval);
  }, []);

  const { newOrders, preparingOrders, readyOrders, transitOrders } = useMemo(() => {
    const nextNew: Order[] = [];
    const nextPrep: Order[] = [];
    const nextReady: Order[] = [];
    const nextTransit: Order[] = [];

    for (const o of orders) {
      if (o.status === 'CONFIRMED' || o.status === 'PENDING') {
        nextNew.push(o);
      } else if (o.status === 'PREPARING') {
        nextPrep.push(o);
      } else if (o.status === 'READY_FOR_PICKUP') {
        nextReady.push(o);
      } else if (TRANSIT_STATUSES.has(o.status)) {
        nextTransit.push(o);
      }
    }

    return {
      newOrders: nextNew,
      preparingOrders: nextPrep,
      readyOrders: nextReady,
      transitOrders: nextTransit,
    };
  }, [orders]);

  const showTransitColumn = deliveryMode === 'STORE_OWN_FLEET' || transitOrders.length > 0;

  const columns = useMemo(() => {
    const base: Array<{ id: 'new' | 'preparing' | 'ready' | 'transit'; title: string; icon: typeof Truck; badgeColor: string; headerBorder: string; orders: Order[] }> = [
      {
        id: 'new' as const,
        title: 'طلبات جديدة',
        icon: AlertCircle,
        badgeColor: 'bg-pink-100 text-primary border-pink-200',
        headerBorder: 'border-primary',
        orders: newOrders,
      },
      {
        id: 'preparing' as const,
        title: 'قيد التجهيز',
        icon: Package,
        badgeColor: 'bg-amber-100 text-amber-700 border-amber-200',
        headerBorder: 'border-amber-500',
        orders: preparingOrders,
      },
      {
        id: 'ready' as const,
        title: 'جاهز للاستلام',
        icon: CheckCircle2,
        badgeColor: 'bg-emerald-100 text-emerald-700 border-emerald-200',
        headerBorder: 'border-emerald-500',
        orders: readyOrders,
      },
    ];

    if (showTransitColumn) {
      base.push({
        id: 'transit' as const,
        title: 'في الطريق للتوصيل',
        icon: Truck,
        badgeColor: 'bg-indigo-100 text-indigo-700 border-indigo-200',
        headerBorder: 'border-indigo-500',
        orders: transitOrders,
      });
    }

    return base;
  }, [newOrders, preparingOrders, readyOrders, transitOrders, showTransitColumn]);

  return (
    <div className="flex-1 flex flex-col p-4 md:p-6 overflow-hidden">
      {/* Mobile Status Switcher Tabs */}
      <div className="flex items-center gap-2 mb-4 md:hidden overflow-x-auto pb-1">
        {columns.map((col) => (
          <button
            type="button"
            key={col.id}
            onClick={() => setMobileTab(col.id)}
            className={`
              shrink-0 flex-1 min-w-[96px] py-2 px-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 border
              ${
                mobileTab === col.id
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }
            `}
          >
            <span className="truncate">{col.title}</span>
            <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-extrabold ${col.badgeColor}`}>
              {col.orders.length}
            </span>
          </button>
        ))}
      </div>

      {/* Kanban Columns Grid */}
      <div
        className={`flex-1 grid grid-cols-1 gap-5 overflow-y-auto md:overflow-hidden ${
          showTransitColumn ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-3'
        }`}
      >
        {columns.map((col) => {
          const Icon = col.icon;
          const isVisibleOnMobile = mobileTab === col.id;

          return (
            <div
              key={col.id}
              className={`
                bg-slate-100/70 rounded-2xl border border-slate-200/80 flex flex-col overflow-hidden max-h-full
                ${!isVisibleOnMobile ? 'hidden md:flex' : 'flex'}
              `}
            >
              {/* Column Header */}
              <div className={`p-4 border-b-2 bg-white flex items-center justify-between ${col.headerBorder}`}>
                <div className="flex items-center gap-2">
                  <Icon size={18} className="text-slate-600" />
                  <h3 className="font-extrabold text-sm text-slate-800">{col.title}</h3>
                </div>
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold border ${col.badgeColor}`}>
                  {col.orders.length} طلب
                </span>
              </div>

              {/* Cards Container */}
              <div className="flex-1 p-3.5 space-y-3.5 overflow-y-auto">
                {col.orders.length > 0 ? (
                  col.orders.map((order) => (
                    <OrderCard
                      key={order.id}
                      order={order}
                      nowMs={nowMs}
                      onViewDetails={(ord) => onSelectOrder(ord.id)}
                      onNavigateToSupport={onNavigateToSupport}
                    />
                  ))
                ) : (
                  <div className="h-44 flex flex-col items-center justify-center text-center p-4 text-slate-400">
                    <div className="w-11 h-11 rounded-2xl bg-white border border-slate-200 flex items-center justify-center mb-2.5 text-slate-300">
                      <Inbox size={22} />
                    </div>
                    <p className="font-bold text-xs">لا توجد طلبات في هذا العمود حالياً</p>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
