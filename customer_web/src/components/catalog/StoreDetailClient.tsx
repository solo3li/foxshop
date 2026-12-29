'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Star,
  Clock,
  Bike,
  MapPin,
  Heart,
  X,
  Plus,
  Minus,
  ShoppingBag,
  Home,
  MessageSquare,
  UtensilsCrossed,
} from 'lucide-react';
import { toast } from 'sonner';
import { useGsapOverlay } from '@/lib/animations';
import { formatCurrency } from '@/lib/config';
import { getSectorLabel } from '@/lib/sectors';
import { useT } from '@/store/uiStore';
import { useCartStore } from '@/store/cartStore';
import { useFavoriteStore } from '@/store/favoriteStore';
import { FoodItemCard } from '@/components/catalog/FoodItemCard';
import { ReviewsSection } from '@/components/reviews/ReviewsSection';
import type { FoodItem, MenuCategory, Restaurant, SelectedModifier } from '@/types/models';

export function StoreDetailClient({
  restaurant,
  categories,
}: {
  restaurant: Restaurant;
  categories: MenuCategory[];
}) {
  const { t, locale } = useT();
  const isFav = useFavoriteStore((s) => s.restaurants.some((x) => x.id === restaurant.id));
  const toggleRestaurant = useFavoriteStore((s) => s.toggleRestaurant);
  const addItem = useCartStore((s) => s.addItem);
  const cartItems = useCartStore((s) => s.items);
  const cartResId = useCartStore((s) => s.restaurantId);
  const getTotalPrice = useCartStore((s) => s.getTotalPrice);

  const [activeTab, setActiveTab] = useState<'menu' | 'reviews'>('menu');
  const [liveRatingCount, setLiveRatingCount] = useState<number>(restaurant.ratingCount || 0);
  const [liveRatingAvg, setLiveRatingAvg] = useState<number>(restaurant.rating || 0);
  const tabsSectionRef = useRef<HTMLDivElement | null>(null);
  const [activeCat, setActiveCat] = useState<string>(categories[0]?.id || 'ALL');
  const [modalItem, setModalItem] = useState<FoodItem | null>(null);
  const [selectedMods, setSelectedMods] = useState<Record<string, SelectedModifier[]>>({});
  const [modalQty, setModalQty] = useState(1);

  const openReviewsTab = () => {
    setActiveTab('reviews');
    setTimeout(() => {
      tabsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const storeCartTotal = cartResId === restaurant.id ? getTotalPrice() : 0;
  const storeCartCount =
    cartResId === restaurant.id ? cartItems.reduce((s, i) => s + i.quantity, 0) : 0;

  const visibleCategories = useMemo(() => {
    if (activeCat === 'ALL') return categories;
    return categories.filter((c) => c.id === activeCat);
  }, [categories, activeCat]);

  const openModifierModal = (item: FoodItem) => {
    setModalItem(item);
    setSelectedMods({});
    setModalQty(1);
  };

  const toggleMod = (groupId: string, max: number, mod: SelectedModifier) => {
    setSelectedMods((prev) => {
      const current = prev[groupId] || [];
      const exists = current.some((m) => m.id === mod.id);
      if (exists) return { ...prev, [groupId]: current.filter((m) => m.id !== mod.id) };
      if (max <= 1) return { ...prev, [groupId]: [mod] };
      if (current.length >= max) return prev;
      return { ...prev, [groupId]: [...current, mod] };
    });
  };

  const handleConfirmAdd = () => {
    if (!modalItem) return;
    const flatMods = Object.values(selectedMods).flat();
    for (const g of modalItem.modifier_groups || []) {
      const count = (selectedMods[g.id] || []).length;
      if (g.is_required && count < Math.max(1, g.min_selections || 1)) {
        toast.error(
          locale === 'ar' ? `يرجى اختيار من "${g.name}"` : `Please select from "${g.name}"`
        );
        return;
      }
    }
    addItem(modalItem, restaurant.id, restaurant.name, flatMods, modalQty);
    toast.success(t('addedToCart'), { description: modalItem.name });
    setModalItem(null);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-5 md:py-8">
      {/* Store Hero */}
      <div className="relative rounded-3xl overflow-hidden bg-surface mb-6 shadow-sm">
        <div className="h-48 sm:h-64 md:h-72 relative">
          <img
            src={restaurant.image}
            alt={restaurant.name}
            fetchPriority="high"
            decoding="async"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
          <button
            onClick={() => toggleRestaurant(restaurant)}
            className="absolute top-4 end-4 w-10 h-10 rounded-full bg-white/90 dark:bg-zinc-900/90 flex items-center justify-center shadow"
            aria-label={t('favorites')}
          >
            <Heart className={`w-5 h-5 ${isFav ? 'fill-[#D70F64] text-[#D70F64]' : ''}`} />
          </button>
          <div className="absolute bottom-4 inset-x-4 sm:inset-x-6 flex items-end gap-4">
            {restaurant.logo && (
              <img
                src={restaurant.logo}
                alt={restaurant.name}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover bg-white border-2 border-white shadow-lg shrink-0"
              />
            )}
            <div className="text-white min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="px-2.5 py-0.5 rounded-full bg-white/20 backdrop-blur text-[11px] font-bold">
                  {getSectorLabel(restaurant.store_type, locale)}
                </span>
                {restaurant.businessKind === 'HOME_BASED' && (
                  <span className="px-2.5 py-0.5 rounded-full bg-brand text-[11px] font-bold flex items-center gap-1">
                    <Home className="w-3 h-3" />
                    {locale === 'ar' ? 'مشروع منزلي' : 'Home Made'}
                  </span>
                )}
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold truncate">{restaurant.name}</h1>
              {restaurant.address && (
                <p className="text-xs sm:text-sm text-white/80 flex items-center gap-1 mt-0.5 truncate">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  {restaurant.address}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Metrics Bar */}
        <div className="bg-card px-5 py-3.5 flex flex-wrap items-center gap-4 sm:gap-8 text-sm border-t border-subtle">
          <button
            type="button"
            onClick={openReviewsTab}
            className="flex items-center gap-1.5 font-extrabold px-2.5 py-1 -mx-2 rounded-xl hover:bg-surface transition-colors"
          >
            <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
            <span>
              {liveRatingAvg > 0
                ? liveRatingAvg.toFixed(1)
                : locale === 'ar'
                ? 'جديد'
                : 'New'}
            </span>
            {liveRatingCount > 0 ? (
              <span className="text-xs text-muted font-medium">({liveRatingCount})</span>
            ) : null}
          </button>
          <div className="flex items-center gap-1.5 font-bold text-sub">
            <Clock className="w-4 h-4 text-muted" />
            {restaurant.prepMinutes || 25} {t('min')}
          </div>
          <div className="flex items-center gap-1.5 font-bold text-sub">
            <Bike className="w-4 h-4 text-brand" />
            {restaurant.deliveryFee === 0
              ? t('freeDelivery')
              : formatCurrency(restaurant.deliveryFee, locale)}
          </div>
          {restaurant.minOrderAmount ? (
            <div className="text-xs text-muted font-medium">
              {locale === 'ar' ? 'الحد الأدنى:' : 'Min order:'}{' '}
              {formatCurrency(restaurant.minOrderAmount, locale)}
            </div>
          ) : null}
        </div>
      </div>

      {/* Main layout with sticky desktop cart summary */}
      <div ref={tabsSectionRef} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-6">
          {/* Top Clean Segmented Tabs: Menu | Ratings & Reviews (Talabat / Noon style) */}
          <div className="flex items-center gap-2 border-b border-subtle pb-3">
            <button
              type="button"
              onClick={() => setActiveTab('menu')}
              className={`h-10 px-4 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 transition-colors ${
                activeTab === 'menu'
                  ? 'bg-brand text-white shadow-xs'
                  : 'bg-surface text-sub hover:text-main'
              }`}
            >
              <UtensilsCrossed className="w-4 h-4" />
              <span>{locale === 'ar' ? 'القائمة' : 'Menu'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('reviews')}
              className={`h-10 px-4 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 transition-colors ${
                activeTab === 'reviews'
                  ? 'bg-brand text-white shadow-xs'
                  : 'bg-surface text-sub hover:text-main'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span>
                {locale === 'ar' ? 'التقييمات والتعليقات' : 'Ratings & Reviews'}
                {liveRatingCount > 0 ? ` (${liveRatingCount})` : ''}
              </span>
            </button>
          </div>

          {activeTab === 'reviews' ? (
            <ReviewsSection
              targetType="restaurant"
              targetId={restaurant.id}
              onSummaryLoaded={(s) => {
                if (typeof s.rating === 'number') setLiveRatingAvg(s.rating);
                if (typeof s.rating_count === 'number') setLiveRatingCount(s.rating_count);
              }}
            />
          ) : (
            <>
              {/* Category Pills */}
              {categories.length > 0 && (
                <div className="sticky top-16 md:top-[72px] z-20 bg-app/95 backdrop-blur py-2.5 flex gap-2 overflow-x-auto no-scrollbar border-b border-subtle">
                  <button
                    onClick={() => setActiveCat('ALL')}
                    className={`shrink-0 h-9 px-4 rounded-xl text-xs font-bold ${
                      activeCat === 'ALL' ? 'bg-brand text-white' : 'bg-surface text-sub'
                    }`}
                  >
                    {locale === 'ar' ? 'الكل' : 'All'}
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      onClick={() => setActiveCat(cat.id)}
                      className={`shrink-0 h-9 px-4 rounded-xl text-xs font-bold ${
                        activeCat === cat.id ? 'bg-brand text-white' : 'bg-surface text-sub'
                      }`}
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
              )}

              {visibleCategories.length === 0 ? (
                <div className="p-10 rounded-3xl bg-surface text-center text-sub font-bold">
                  {locale === 'ar' ? 'لا توجد منتجات متاحة حالياً' : 'No menu items available yet'}
                </div>
              ) : (
                visibleCategories.map((cat) => (
                  <section key={cat.id} className="space-y-3">
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-extrabold text-main">{cat.name}</h2>
                      {cat.active_discount_percent ? (
                        <span className="px-2 py-0.5 rounded-full bg-brand-soft text-brand text-[11px] font-extrabold">
                          -{cat.active_discount_percent}%
                        </span>
                      ) : null}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {cat.items.map((item) => (
                        <FoodItemCard
                          key={item.id}
                          item={item}
                          restaurantId={restaurant.id}
                          restaurantName={restaurant.name}
                          onSelectModifiers={openModifierModal}
                        />
                      ))}
                    </div>
                  </section>
                ))
              )}
            </>
          )}
        </div>

        {/* Sticky Desktop Cart Summary */}
        <aside className="hidden lg:block lg:col-span-4">
          <div className="sticky top-24 bg-card rounded-3xl border border-subtle p-5 space-y-4">
            <h3 className="font-extrabold text-base text-main flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-brand" />
              {t('cart')}
            </h3>
            {storeCartCount === 0 ? (
              <p className="text-sm text-sub py-6 text-center">{t('emptyCartDesc')}</p>
            ) : (
              <>
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {cartItems.map((ci) => (
                    <div key={ci.cartKey} className="flex justify-between text-sm">
                      <span className="text-sub truncate">
                        {ci.quantity}× {ci.name}
                      </span>
                      <span className="font-bold text-main shrink-0">
                        {formatCurrency(ci.price * ci.quantity, locale)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="pt-3 border-t border-subtle flex justify-between font-extrabold text-main">
                  <span>{t('subtotal')}</span>
                  <span className="text-brand">{formatCurrency(storeCartTotal, locale)}</span>
                </div>
                <Link
                  href="/cart"
                  className="w-full h-11 rounded-2xl bg-brand text-white text-sm font-extrabold flex items-center justify-center"
                >
                  {t('checkout')}
                </Link>
              </>
            )}
          </div>
        </aside>
      </div>

      {/* Modifier Modal */}
      {modalItem && (
        <ModifierModalShell onClose={() => setModalItem(null)}>
              <div className="p-4 border-b border-subtle flex items-center justify-between">
                <h3 className="font-extrabold text-base text-main">{modalItem.name}</h3>
                <button
                  onClick={() => setModalItem(null)}
                  className="w-8 h-8 rounded-xl bg-surface flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                {(modalItem.modifier_groups || []).map((g) => (
                  <div key={g.id} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-sm text-main">{g.name}</h4>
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
                            className={`w-full p-3 rounded-xl border text-sm flex items-center justify-between transition-colors ${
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
              </div>
              <div className="p-4 border-t border-subtle flex items-center gap-3">
                <div className="flex items-center gap-2 bg-surface rounded-xl p-1">
                  <button
                    onClick={() => setModalQty((q) => Math.max(1, q - 1))}
                    className="w-8 h-8 rounded-lg hover:bg-surface-2 flex items-center justify-center"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-6 text-center font-extrabold text-sm">{modalQty}</span>
                  <button
                    onClick={() => setModalQty((q) => q + 1)}
                    className="w-8 h-8 rounded-lg hover:bg-surface-2 flex items-center justify-center"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                <button
                  onClick={handleConfirmAdd}
                  className="flex-1 h-11 rounded-2xl bg-brand text-white font-extrabold text-sm"
                >
                  {t('addToCart')}
                </button>
              </div>
        </ModifierModalShell>
      )}
    </div>
  );
}

function ModifierModalShell({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const { backdropRef, panelRef } = useGsapOverlay<HTMLDivElement>(true, 'y');
  return (
    <>
      <div ref={backdropRef} onClick={onClose} className="fixed inset-0 z-50 bg-black/50" />
      <div
        ref={panelRef}
        className="fixed inset-x-4 bottom-4 md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-full md:max-w-lg max-h-[85vh] z-50 bg-card rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      >
        {children}
      </div>
    </>
  );
}
