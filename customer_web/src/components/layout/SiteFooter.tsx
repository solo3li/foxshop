'use client';

import React from 'react';
import Link from 'next/link';
import { useT } from '@/store/uiStore';

export function SiteFooter() {
  const { t, locale } = useT();

  return (
    <footer className="hidden md:block bg-surface border-t border-subtle mt-14">
      <div className="max-w-7xl mx-auto px-4 py-12 grid grid-cols-1 md:grid-cols-4 gap-8">
        <div className="md:col-span-2 space-y-3">
          <div className="flex items-center gap-2.5">
            <img
              src="/nawlny-logo.png"
              alt="Nawlny"
              className="w-10 h-10 rounded-xl object-cover"
            />
            <span className="font-extrabold text-xl text-brand">
              {t('brand')} · Nawlny
            </span>
          </div>
          <p className="text-sm text-sub max-w-md leading-relaxed">{t('footerDesc')}</p>
        </div>

        <div className="space-y-2.5">
          <h3 className="font-bold text-sm text-main">{t('links')}</h3>
          <ul className="space-y-2 text-sm text-sub">
            <li><Link href="/stores" className="hover:text-brand">{t('stores')}</Link></li>
            <li><Link href="/search" className="hover:text-brand">{t('search')}</Link></li>
            <li><Link href="/vouchers" className="hover:text-brand">{t('vouchers')}</Link></li>
            <li><Link href="/support" className="hover:text-brand">{t('support')}</Link></li>
          </ul>
        </div>

        <div className="space-y-2.5">
          <h3 className="font-bold text-sm text-main">{t('partnerLinks')}</h3>
          <ul className="space-y-2 text-sm text-sub">
            <li><Link href="/partner" className="hover:text-brand">{t('applyStore')}</Link></li>
            <li><Link href="/partner?tab=captain" className="hover:text-brand">{t('applyCaptain')}</Link></li>
            <li><Link href="/privacy-policy" className="hover:text-brand">{t('privacyPolicy')}</Link></li>
            <li><Link href="/account-deletion" className="hover:text-brand">{t('accountDeletion')}</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-subtle py-4 text-center text-xs text-muted">
        © {new Date().getFullYear()} {locale === 'ar' ? 'ناولني (Nawlny) — جميع الحقوق محفوظة' : 'Nawlny — All rights reserved'}
      </div>
    </footer>
  );
}
