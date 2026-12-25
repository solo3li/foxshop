'use client';

import React, { useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Heart } from 'lucide-react';
import { toast } from 'sonner';
import { formatCurrency } from '@/lib/config';
import { getUnitShortSuffix } from '@/lib/quantity';
import { useT } from '@/store/uiStore';
import { useCartStore } from '@/store/cartStore';
import { useFavoriteStore } from '@/store/favoriteStore';
import { ProgressiveImage } from '@/components/ui/ProgressiveImage';
import type { FoodItem } from '@/types/models';

export function FoodItemCard({
  item,
  restaurantId,
  restaurantName,
  onSelectModifiers,
  compact = false,
  priority = false,
}: {
  item: FoodItem;
  restaurantId?: string;
  restaurantName?: string;
  onSelectModifiers?: (item: FoodItem) => void;
  compact?: boolean;
  priority?: boolean;
}) {
  const { t, locale } = useT();
  const router = useRouter();
  const addItem = useCartStore((s) => s.addItem);
  const currentResId = useCartStore((s) => s.restaurantId);
  const isFav = useFavoriteStore((s) => s.items.some((x) => x.id === item.id));
  const toggleItem = useFavoriteStore((s) => s.toggleItem);

  const handlePrefetch = useCallback(() => {
    router.prefetch(`/item/${item.id}`);
  }, [router, item.id]);

  const unitSuffix = getUnitShortSuffix(item.pricing_unit, locale);
  const targetResId = restaurantId || item.restaurantId;
  const targetResName = restaurantName || item.restaurantName;

  const handleAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!item.is_available) return;
    if (item.has_required_modifiers && item.modifier_groups?.length) {
      onSelectModifiers?.(item);
      return;
    }
    if (currentResId && targetResId && currentResId !== targetResId) {
      const ok = window.confirm(
        locale === 'ar'
          ? 'سلتك تحتوي على منتجات من متجر آخر. هل تريد استبدالها بهذا المنتج؟'
          : 'Your cart has items from another store. Replace cart with this item?'
      );
      if (!ok) return;
    }
    addItem(item, targetResId, targetResName);
    toast.success(t('addedToCart'), { description: item.name });
  };

  return (
    <div
      onMouseEnter={handlePrefetch}
      onFocus={handlePrefetch}
      onTouchStart={handlePrefetch}
      className={`group relative bg-card rounded-2xl border border-subtle overflow-hidden hover:shadow-md transition-all flex ${
        compact ? 'flex-col' : 'flex-row gap-3 p-3'
      }`}
    >
      <Link
        href={`/item/${item.id}`}
        className={`relative bg-surface overflow-hidden shrink-0 ${
          compact ? 'aspect-[4/3] w-full' : 'w-24 h-24 sm:w-28 sm:h-28 rounded-xl'
        }`}
      >
        <ProgressiveImage
          src={item.image}
          alt={item.name}
          blurhash={item.imageBlurhash}
          priority={priority}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
        {item.hasDiscount && (item.discountPercent || 0) > 0 && (
          <span className="absolute top-2 start-2 px-2 py-0.5 rounded-full bg-brand text-white text-[10px] font-extrabold">
            -{item.discountPercent}%
          </span>
        )}
        {!item.is_available && (
          <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
            <span className="text-white text-[11px] font-bold">{t('outOfStock')}</span>
          </div>
        )}
      </Link>

      <div className={`flex-1 min-w-0 flex flex-col ${compact ? 'p-3' : ''}`}>
        <div className="flex items-start justify-between gap-2">
          <Link href={`/item/${item.id}`} className="min-w-0 flex-1">
            <h3 className="font-bold text-sm text-main line-clamp-2 group-hover:text-brand transition-colors">
              {item.name}
            </h3>
          </Link>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              toggleItem(item);
            }}
            aria-label={t('favorites')}
            className="p-1 text-muted hover:text-brand shrink-0"
          >
            <Heart className={`w-4 h-4 ${isFav ? 'fill-[#D70F64] text-[#D70F64]' : ''}`} />
          </button>
        </div>

        {!compact && item.description && (
          <p className="text-xs text-sub line-clamp-2 mt-1">{item.description}</p>
        )}

        {compact && item.restaurantName && (
          <p className="text-[11px] text-muted truncate mt-0.5">{item.restaurantName}</p>
        )}

        <div className="mt-auto pt-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-main">
              {formatCurrency(item.price, locale)}
              {unitSuffix && (
                <span className="text-[11px] font-medium text-muted"> / {unitSuffix}</span>
              )}
            </div>
            {item.hasDiscount && item.originalPrice && (
              <div className="text-[11px] text-muted line-through">
                {formatCurrency(item.originalPrice, locale)}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!item.is_available}
            onClick={handleAdd}
            className="w-9 h-9 rounded-xl bg-brand hover:opacity-90 disabled:opacity-40 text-white flex items-center justify-center shrink-0 shadow-sm transition-all active:scale-95"
            aria-label={t('addToCart')}
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
