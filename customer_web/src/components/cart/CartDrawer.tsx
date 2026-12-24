'use client';

import React from 'react';
import Link from 'next/link';
import { X, Plus, Minus, Trash2, ShoppingBag, ArrowLeft, ArrowRight } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { useUiStore, useT } from '@/store/uiStore';
import { useCartStore } from '@/store/cartStore';
import { formatCurrency } from '@/lib/config';
import { computeLineTotal, formatQuantityDisplay } from '@/lib/quantity';

export function CartDrawer() {
  const open = useUiStore((s) => s.cartDrawerOpen);
  const setOpen = useUiStore((s) => s.setCartDrawerOpen);
  const { t, locale, isRtl } = useT();
  const items = useCartStore((s) => s.items);
  const restaurantName = useCartStore((s) => s.restaurantName);
  const addItem = useCartStore((s) => s.addItem);
  const removeItem = useCartStore((s) => s.removeItem);
  const deleteItem = useCartStore((s) => s.deleteItem);
  const clearCart = useCartStore((s) => s.clearCart);
  const getTotalPrice = useCartStore((s) => s.getTotalPrice);

  const subtotal = getTotalPrice();
  const ArrowIcon = isRtl ? ArrowLeft : ArrowRight;

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]"
          />
          <motion.aside
            initial={{ x: isRtl ? '-100%' : '100%' }}
            animate={{ x: 0 }}
            exit={{ x: isRtl ? '-100%' : '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 280 }}
            className={`fixed top-0 bottom-0 z-50 w-full max-w-md bg-card shadow-2xl flex flex-col ${
              isRtl ? 'left-0' : 'right-0'
            }`}
          >
            <div className="h-16 px-5 border-b border-subtle flex items-center justify-between">
              <div>
                <h2 className="font-extrabold text-base text-main">{t('cart')}</h2>
                {restaurantName && (
                  <p className="text-xs text-muted truncate max-w-[240px]">{restaurantName}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {items.length > 0 && (
                  <button
                    onClick={clearCart}
                    className="text-xs font-bold text-red-500 hover:underline px-2 py-1"
                  >
                    {locale === 'ar' ? 'إفراغ' : 'Clear'}
                  </button>
                )}
                <button
                  onClick={() => setOpen(false)}
                  className="w-9 h-9 rounded-xl bg-surface hover:bg-surface-2 flex items-center justify-center text-sub"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {items.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12">
                  <div className="w-16 h-16 rounded-2xl bg-brand-soft text-brand flex items-center justify-center mb-4">
                    <ShoppingBag className="w-8 h-8" />
                  </div>
                  <h3 className="font-extrabold text-base text-main mb-1">{t('emptyCart')}</h3>
                  <p className="text-sm text-sub mb-5">{t('emptyCartDesc')}</p>
                  <Link
                    href="/stores"
                    onClick={() => setOpen(false)}
                    className="px-5 py-2.5 rounded-xl bg-brand text-white text-sm font-bold"
                  >
                    {t('browseStores')}
                  </Link>
                </div>
              ) : (
                items.map((item) => {
                  const base = item.basePrice ?? item.price;
                  const modsDelta = (item.selectedModifiers || []).reduce(
                    (s, m) => s + (Number(m.price_delta) || 0),
                    0
                  );
                  const lineTotal = computeLineTotal(base, modsDelta, item.quantity, item.pricing_unit);
                  return (
                    <div
                      key={item.cartKey}
                      className="flex gap-3 p-3 rounded-2xl bg-surface"
                    >
                      <img
                        src={item.image}
                        alt={item.name}
                        className="w-16 h-16 rounded-xl object-cover shrink-0 bg-surface-2"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="font-bold text-sm text-main truncate">{item.name}</h4>
                          <button
                            onClick={() => deleteItem(item.cartKey)}
                            className="text-muted hover:text-red-500 p-0.5"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        {item.selectedModifiers && item.selectedModifiers.length > 0 && (
                          <p className="text-[11px] text-muted truncate mt-0.5">
                            {item.selectedModifiers.map((m) => m.name).join('، ')}
                          </p>
                        )}
                        <div className="mt-2 flex items-center justify-between">
                          <span className="font-extrabold text-sm text-brand">
                            {formatCurrency(lineTotal, locale)}
                          </span>
                          <div className="flex items-center gap-2 bg-card rounded-xl px-1.5 py-1 border border-subtle">
                            <button
                              onClick={() => removeItem(item.cartKey)}
                              className="w-6 h-6 rounded-lg hover:bg-surface flex items-center justify-center text-sub"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-xs font-extrabold min-w-[28px] text-center">
                              {formatQuantityDisplay(item.quantity, item.pricing_unit, locale)}
                            </span>
                            <button
                              onClick={() => addItem(item, item.restaurantId, item.restaurantName, item.selectedModifiers)}
                              className="w-6 h-6 rounded-lg bg-brand text-white flex items-center justify-center"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {items.length > 0 && (
              <div className="p-4 border-t border-subtle space-y-3 bg-card">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-sub font-medium">{t('subtotal')}</span>
                  <span className="font-extrabold text-base text-main">
                    {formatCurrency(subtotal, locale)}
                  </span>
                </div>
                <Link
                  href="/cart"
                  onClick={() => setOpen(false)}
                  className="w-full h-12 rounded-2xl bg-brand hover:opacity-95 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-all"
                >
                  <span>{t('checkout')}</span>
                  <ArrowIcon className="w-4 h-4" />
                </Link>
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
