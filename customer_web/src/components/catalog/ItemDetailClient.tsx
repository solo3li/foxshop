'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Plus, Minus, Heart, Store, ShoppingBag } from 'lucide-react';
import { toast } from 'sonner';
import { formatCurrency } from '@/lib/config';
import {
  computeLineTotal,
  formatQuantityDisplay,
  getMinOrderQuantity,
  getQuantityStep,
  getUnitShortSuffix,
  roundQty,
} from '@/lib/quantity';
import { useT } from '@/store/uiStore';
import { useCartStore } from '@/store/cartStore';
import { useFavoriteStore } from '@/store/favoriteStore';
import { ReviewsSection } from '@/components/reviews/ReviewsSection';
import type { FoodItem, SelectedModifier } from '@/types/models';

export function ItemDetailClient({ item }: { item: FoodItem }) {
  const { t, locale } = useT();
  const addItem = useCartStore((s) => s.addItem);
  const isFav = useFavoriteStore((s) => s.items.some((x) => x.id === item.id));
  const toggleItem = useFavoriteStore((s) => s.toggleItem);

  const step = getQuantityStep(item);
  const minQty = getMinOrderQuantity(item);
  const [qty, setQty] = useState(minQty);
  const [selectedMods, setSelectedMods] = useState<Record<string, SelectedModifier[]>>({});

  const modsDelta = Object.values(selectedMods)
    .flat()
    .reduce((s, m) => s + (Number(m.price_delta) || 0), 0);
  const totalPrice = computeLineTotal(item.price, modsDelta, qty, item.pricing_unit);
  const unitSuffix = getUnitShortSuffix(item.pricing_unit, locale);

  const toggleMod = (groupId: string, max: number, mod: SelectedModifier) => {
    setSelectedMods((prev) => {
      const current = prev[groupId] || [];
      if (current.some((m) => m.id === mod.id)) {
        return { ...prev, [groupId]: current.filter((m) => m.id !== mod.id) };
      }
      if (max <= 1) return { ...prev, [groupId]: [mod] };
      if (current.length >= max) return prev;
      return { ...prev, [groupId]: [...current, mod] };
    });
  };

  const handleAdd = () => {
    for (const g of item.modifier_groups || []) {
      const c = (selectedMods[g.id] || []).length;
      if (g.is_required && c < Math.max(1, g.min_selections || 1)) {
        toast.error(
          locale === 'ar' ? `يرجى اختيار من "${g.name}"` : `Please select from "${g.name}"`
        );
        return;
      }
    }
    addItem(item, item.restaurantId, item.restaurantName, Object.values(selectedMods).flat(), qty);
    toast.success(t('addedToCart'), { description: item.name });
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 md:py-10 space-y-8">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-10">
        <div className="relative rounded-3xl overflow-hidden bg-surface aspect-square">
          <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
          {item.hasDiscount && item.discountPercent ? (
            <span className="absolute top-4 start-4 px-3 py-1 rounded-full bg-brand text-white text-xs font-extrabold">
              -{item.discountPercent}%
            </span>
          ) : null}
          <button
            onClick={() => toggleItem(item)}
            className="absolute top-4 end-4 w-10 h-10 rounded-full bg-white/90 dark:bg-zinc-900/90 flex items-center justify-center shadow"
          >
            <Heart className={`w-5 h-5 ${isFav ? 'fill-[#D70F64] text-[#D70F64]' : ''}`} />
          </button>
        </div>

        <div className="flex flex-col space-y-5">
          {item.restaurantId && (
            <Link
              href={`/store/${item.restaurantId}`}
              className="inline-flex items-center gap-2 text-xs font-bold text-brand hover:underline w-fit"
            >
              <Store className="w-4 h-4" />
              {item.restaurantName || (locale === 'ar' ? 'زيارة المتجر' : 'Visit store')}
            </Link>
          )}
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-main">{item.name}</h1>
            {item.description && (
              <p className="text-sm text-sub leading-relaxed mt-2">{item.description}</p>
            )}
          </div>

          <div className="flex items-baseline gap-3">
            <span className="text-2xl font-extrabold text-brand">
              {formatCurrency(item.price, locale)}
              {unitSuffix ? ` / ${unitSuffix}` : ''}
            </span>
            {item.hasDiscount && item.originalPrice && (
              <span className="text-base text-muted line-through">
                {formatCurrency(item.originalPrice, locale)}
              </span>
            )}
          </div>

          {(item.modifier_groups || []).map((g) => (
            <div key={g.id} className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-main">{g.name}</h3>
                {g.is_required && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-brand-soft text-brand">
                    {locale === 'ar' ? 'إلزامي' : 'Required'}
                  </span>
                )}
              </div>
              <div className="space-y-1.5">
                {g.modifiers.map((m) => {
                  const checked = (selectedMods[g.id] || []).some((x) => x.id === m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleMod(g.id, g.max_selections, m)}
                      className={`w-full p-3 rounded-xl border text-sm flex items-center justify-between ${
                        checked
                          ? 'border-[#D70F64] bg-brand-soft font-bold'
                          : 'border-subtle bg-surface'
                      }`}
                    >
                      <span>{m.name}</span>
                      {m.price_delta > 0 && (
                        <span className="text-xs font-bold text-brand">
                          +{formatCurrency(m.price_delta, locale)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          <div className="pt-2 flex items-center gap-3 mt-auto">
            <div className="flex items-center gap-2 bg-surface rounded-2xl p-1.5">
              <button
                onClick={() => setQty((q) => Math.max(minQty, roundQty(q - step)))}
                className="w-10 h-10 rounded-xl hover:bg-surface-2 flex items-center justify-center"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="min-w-[44px] text-center font-extrabold text-sm">
                {formatQuantityDisplay(qty, item.pricing_unit, locale)}
              </span>
              <button
                onClick={() => setQty((q) => roundQty(q + step))}
                className="w-10 h-10 rounded-xl hover:bg-surface-2 flex items-center justify-center"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <button
              disabled={!item.is_available}
              onClick={handleAdd}
              className="flex-1 h-12 rounded-2xl bg-brand disabled:opacity-50 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>{t('addToCart')}</span>
              <span>· {formatCurrency(totalPrice, locale)}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Product Reviews & Q&A */}
      <div className="pt-6 border-t border-subtle">
        <ReviewsSection targetType="item" targetId={item.id} />
      </div>
    </div>
  );
}
