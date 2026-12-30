import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Package,
  ClipboardList,
  ShoppingBag,
  Clock,
  Headphones,
  BarChart3,
  Settings,
  LogOut,
  Store,
  ChevronRight,
  ChevronLeft,
  Receipt,
  Tag,
  FileText,
  MessageSquare,
  Truck,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { useOrderStore } from '../store/orderStore';
import { normalizeMediaUrl } from '../api/client';
import { TAGER_TAB_TO_PATH } from '../routes';
import type { TagerTab } from '../types';

interface SidebarProps {
  activeTab: TagerTab | null;
  setActiveTab: (tab: TagerTab) => void;
  isCollapsed: boolean;
  setIsCollapsed: (collapsed: boolean) => void;
  isMobileOpen: boolean;
  setIsMobileOpen: (open: boolean) => void;
  unreadSupportCount?: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  isCollapsed,
  setIsCollapsed,
  isMobileOpen,
  setIsMobileOpen,
  unreadSupportCount = 0,
}) => {
  const restaurant = useAuthStore((s) => s.restaurant);
  const logout = useAuthStore((s) => s.logout);
  const orders = useOrderStore((s) => s.orders);
  const [logoError, setLogoError] = useState(false);

  const activeOrdersCount = orders.filter(
    (o) => o.status === 'PENDING' || o.status === 'CONFIRMED' || o.status === 'PREPARING'
  ).length;

  const currentStatus: 'OPEN' | 'BUSY' | 'CLOSED' =
    restaurant?.status ||
    (restaurant?.is_active === false ? 'CLOSED' : restaurant?.is_busy ? 'BUSY' : 'OPEN');

  const statusDisplay =
    currentStatus === 'CLOSED'
      ? { dot: 'bg-rose-500', text: 'text-rose-600', label: 'مغلق حالياً' }
      : currentStatus === 'BUSY'
      ? { dot: 'bg-amber-500', text: 'text-amber-600', label: 'مشغول مؤقتاً' }
      : { dot: 'bg-emerald-500', text: 'text-emerald-600', label: 'متاح للطلبات' };

  const navItems: Array<{
    id: TagerTab;
    label: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
    badge: number | null;
    badgeColor?: string;
  }> = [
    {
      id: 'orders',
      label: 'الطلبات الحية',
      icon: Package,
      badge: activeOrdersCount > 0 ? activeOrdersCount : null,
      badgeColor: 'bg-primary text-white',
    },
    {
      id: 'all_orders',
      label: 'سجل الطلبات',
      icon: ClipboardList,
      badge: null,
    },
    {
      id: 'menu',
      label: 'كتالوج المنتجات والأصناف',
      icon: ShoppingBag,
      badge: null,
    },
    ...(restaurant?.delivery_mode === 'STORE_OWN_FLEET'
      ? [
          {
            id: 'fleet' as TagerTab,
            label: 'أسطولي الخاص',
            icon: Truck,
            badge: null,
          },
        ]
      : []),
    {
      id: 'hours',
      label: 'ساعات العمل',
      icon: Clock,
      badge: null,
    },
    {
      id: 'promotions',
      label: 'العروض والكوبونات',
      icon: Tag,
      badge: null,
    },
    {
      id: 'reviews',
      label: 'التقييمات والتعليقات',
      icon: MessageSquare,
      badge: null,
    },
    {
      id: 'settlements',
      label: 'تسوية الكباتن',
      icon: Receipt,
      badge: null,
    },
    {
      id: 'invoices',
      label: 'الفواتير والمحاسبة',
      icon: FileText,
      badge: null,
    },
    {
      id: 'support',
      label: 'الدعم الفني والمساعدة',
      icon: Headphones,
      badge: unreadSupportCount > 0 ? unreadSupportCount : null,
      badgeColor: 'bg-primary text-white',
    },
    {
      id: 'analytics',
      label: 'المبيعات والإحصائيات',
      icon: BarChart3,
      badge: null,
    },
    {
      id: 'settings',
      label: 'إعدادات المتجر',
      icon: Settings,
      badge: null,
    },
  ];

  const logoSrc = normalizeMediaUrl(restaurant?.logo);

  return (
    <>
      {isMobileOpen && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-40 md:hidden"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      <aside
        className={`
          fixed top-0 bottom-0 right-0 z-50 bg-white border-l border-slate-200 flex flex-col transition-all duration-300 ease-in-out
          ${isMobileOpen ? 'translate-x-0 w-64' : 'translate-x-full md:translate-x-0'}
          ${isCollapsed ? 'md:w-20' : 'md:w-64'}
        `}
      >
        {/* Brand Header */}
        <div className="h-16 border-b border-slate-100 flex items-center justify-between px-4">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="w-10 h-10 rounded-xl overflow-hidden shadow-md shadow-primary/20 shrink-0">
              <img src="/nawlny-logo.png" alt="ناولني" className="w-full h-full object-cover" />
            </div>
            {(!isCollapsed || isMobileOpen) && (
              <div className="flex flex-col truncate">
                <span className="font-bold text-slate-800 text-base leading-tight">ناولني</span>
                <span className="text-xs text-primary font-medium truncate">لوحة التاجر</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="hidden md:flex w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 items-center justify-center transition-colors"
            title={isCollapsed ? 'توسيع القائمة' : 'طي القائمة'}
          >
            {isCollapsed ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
          </button>
        </div>

        {/* Restaurant Quick Summary */}
        {restaurant && (!isCollapsed || isMobileOpen) && (
          <div className="p-3 mx-3 my-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
              {logoSrc && !logoError ? (
                <img
                  src={logoSrc}
                  alt={restaurant.name}
                  loading="lazy"
                  decoding="async"
                  onError={() => setLogoError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Store size={20} className="text-slate-400" />
              )}
            </div>
            <div className="flex-1 truncate">
              <h4 className="font-bold text-sm text-slate-800 truncate">{restaurant.name}</h4>
              <div className="flex items-center gap-1.5 text-xs font-semibold mt-0.5">
                <span className={`inline-block w-2 h-2 rounded-full ${statusDisplay.dot}`} />
                <span className={statusDisplay.text}>{statusDisplay.label}</span>
              </div>
            </div>
          </div>
        )}

        {/* Navigation Items */}
        <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <NavLink
                to={TAGER_TAB_TO_PATH[item.id]}
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setIsMobileOpen(false);
                }}
                className={`
                  w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-all relative
                  ${
                    isActive
                      ? 'bg-primary text-white shadow-md shadow-primary/25'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }
                  ${isCollapsed && !isMobileOpen ? 'justify-center' : ''}
                `}
                title={item.label}
              >
                <Icon size={20} className="shrink-0" />
                {(!isCollapsed || isMobileOpen) && (
                  <span className="flex-1 text-right truncate">{item.label}</span>
                )}
                {item.badge !== null && (
                  <span
                    className={`
                      px-2 py-0.5 text-xs rounded-full font-bold
                      ${isActive ? 'bg-white text-primary' : item.badgeColor}
                      ${isCollapsed && !isMobileOpen ? 'absolute -top-1 -right-1 shadow-sm' : ''}
                    `}
                  >
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Footer: Logout */}
        <div className="p-3 border-t border-slate-100">
          <button
            type="button"
            onClick={logout}
            className={`
              w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold text-rose-600 hover:bg-rose-50 transition-colors
              ${isCollapsed && !isMobileOpen ? 'justify-center' : ''}
            `}
            title="تسجيل الخروج"
          >
            <LogOut size={18} className="shrink-0" />
            {(!isCollapsed || isMobileOpen) && <span>تسجيل الخروج</span>}
          </button>
        </div>
      </aside>
    </>
  );
};
