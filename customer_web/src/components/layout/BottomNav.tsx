'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, ReceiptText, ShoppingBag, User } from 'lucide-react';
import { useT } from '@/store/uiStore';
import { useCartStore, getCartDisplayCount } from '@/store/cartStore';

export function BottomNav() {
  const pathname = usePathname();
  const { t } = useT();
  const cartCount = useCartStore((s) => getCartDisplayCount(s.items));

  if (
    pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/partner')
  ) {
    return null;
  }

  const tabs = [
    { href: '/', label: t('home'), icon: Home, match: (p: string) => p === '/' },
    {
      href: '/orders',
      label: t('orders'),
      icon: ReceiptText,
      match: (p: string) => p.startsWith('/orders'),
    },
    {
      href: '/cart',
      label: t('cart'),
      icon: ShoppingBag,
      badge: cartCount,
      match: (p: string) => p.startsWith('/cart'),
    },
    {
      href: '/account',
      label: t('account'),
      icon: User,
      match: (p: string) =>
        p.startsWith('/account') || p.startsWith('/login') || p.startsWith('/register'),
    },
  ];

  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-card border-t border-subtle shadow-[0_-4px_16px_rgba(0,0,0,0.04)] pb-[env(safe-area-inset-bottom)]">
      <div className="grid grid-cols-4 h-16">
        {tabs.map((tab) => {
          const active = tab.match(pathname);
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active ? 'text-brand' : 'text-muted hover:text-sub'
              }`}
            >
              <div className="relative">
                <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 1.9} />
                {Boolean(tab.badge && tab.badge > 0) && (
                  <span className="absolute -top-1.5 -end-2.5 min-w-[16px] h-4 px-1 rounded-full bg-brand text-white text-[9px] font-bold flex items-center justify-center">
                    {tab.badge! > 9 ? '+9' : tab.badge}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-bold">{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
