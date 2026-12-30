import type { TagerTab } from './types';

export const TAGER_TAB_TO_PATH: Record<TagerTab, string> = {
  orders: '/orders',
  all_orders: '/all-orders',
  menu: '/menu',
  fleet: '/fleet',
  hours: '/hours',
  promotions: '/promotions',
  reviews: '/reviews',
  settlements: '/settlements',
  invoices: '/invoices',
  support: '/support',
  analytics: '/analytics',
  settings: '/settings',
};

export function pathnameToTagerTab(pathname: string): TagerTab | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/orders' || clean.startsWith('/orders/')) return 'orders';
  if (clean === '/all-orders' || clean.startsWith('/all-orders/')) return 'all_orders';
  if (clean === '/menu' || clean.startsWith('/menu/')) return 'menu';
  if (clean === '/fleet' || clean.startsWith('/fleet/')) return 'fleet';
  if (clean === '/hours') return 'hours';
  if (clean === '/promotions') return 'promotions';
  if (clean === '/reviews') return 'reviews';
  if (clean === '/settlements') return 'settlements';
  if (clean === '/invoices' || clean.startsWith('/invoices/')) return 'invoices';
  if (clean === '/support' || clean.startsWith('/support/')) return 'support';
  if (clean === '/analytics') return 'analytics';
  if (clean === '/settings') return 'settings';
  return null;
}
