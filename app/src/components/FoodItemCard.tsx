import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Platform,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { Image } from 'expo-image';
import { normalizeMediaUrl } from '../utils/media';
import { Plus, Minus, UtensilsCrossed } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { FoodItem } from '../types/models';
import { useCartStore } from '../store/cartStore';
import { useTheme } from '../hooks/use-theme';
import { formatCurrency } from '../constants/config';
import { PRICING_UNIT_LABELS } from '../constants/sectors';
import { formatQuantityDisplay } from '../utils/quantity';

export type FoodItemCardVariant = 'grid' | 'flat' | 'horizontal';

interface FoodItemCardProps {
  item: FoodItem;
  variant?: FoodItemCardVariant;
  containerStyle?: StyleProp<ViewStyle>;
  showRestaurantLink?: boolean;
  showPopularBadge?: boolean;
  showDivider?: boolean;
}

export const FoodItemCard: React.FC<FoodItemCardProps> = React.memo(({
  item,
  variant = 'flat',
  containerStyle,
  showRestaurantLink = true,
  showPopularBadge = false,
  showDivider = false,
}) => {
  const theme = useTheme();
  const router = useRouter();
  const [imageError, setImageError] = useState(false);

  const addItem = useCartStore((state) => state.addItem);
  const removeItem = useCartStore((state) => state.removeItem);
  const cartItems = useCartStore((state) => state.items);
  const cartRestaurantId = useCartStore((state) => state.restaurantId);
  const cartRestaurantName = useCartStore((state) => state.restaurantName);

  useEffect(() => {
    setImageError(false);
  }, [item.image]);

  const matchingCartItems = cartItems.filter((i) => i.id === item.id);
  const quantity = matchingCartItems.reduce((sum, i) => sum + i.quantity, 0);

  const hasRequiredModifiers = Boolean(
    item.has_required_modifiers ||
      item.modifier_groups?.some((g) => g.is_required || g.min_selections > 0)
  );

  const navigateToDetail = () => {
    router.push(`/item/${item.id}` as any);
  };

  const handleSafeAddItem = () => {
    if (hasRequiredModifiers) {
      navigateToDetail();
      return;
    }

    const effectiveCartRestaurantId = cartRestaurantId || cartItems[0]?.restaurantId;
    const isDifferentStore = Boolean(
      cartItems.length > 0 &&
        effectiveCartRestaurantId &&
        item.restaurantId &&
        effectiveCartRestaurantId !== item.restaurantId
    );

    if (!isDifferentStore) {
      addItem(item, item.restaurantId, item.restaurantName);
      return;
    }

    const oldStoreLabel = cartRestaurantName || 'متجر آخر';
    const newStoreLabel = item.restaurantName || 'هذا المتجر';
    const message = `سلتك تحتوي حالياً على منتجات من "${oldStoreLabel}". هل تريد إفراغ السلة الحالية وإضافة "${item.name}" من "${newStoreLabel}"؟`;

    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(message)) {
        addItem(item, item.restaurantId, item.restaurantName);
      }
      return;
    }

    Alert.alert('استبدال محتويات السلة؟', message, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'نعم، استبدال السلة',
        style: 'destructive',
        onPress: () => addItem(item, item.restaurantId, item.restaurantName),
      },
    ]);
  };

  // Hide "/ حبة" (PIECE) by default — only display unit for weight/volume items
  const unitLabel =
    item.pricing_unit && item.pricing_unit !== 'PIECE'
      ? PRICING_UNIT_LABELS[item.pricing_unit] || ` / ${item.pricing_unit}`
      : '';

  const isOutOfStock =
    item.is_available === false ||
    (item.is_stock_tracked && item.stock_quantity !== undefined && item.stock_quantity <= 0);

  const isMaxStockReached = Boolean(
    item.is_stock_tracked &&
      item.stock_quantity !== undefined &&
      quantity >= item.stock_quantity
  );

  const showImage = Boolean(item.image && !imageError);
  const showDiscount = Boolean(
    item.hasDiscount && item.originalPrice && item.originalPrice > item.price
  );
  const discountPercent = Math.round(item.discountPercent || 0);
  const discountLabel = `\u2066-${discountPercent}%\u2069`;

  const showLowStock = Boolean(
    item.is_stock_tracked &&
      item.stock_quantity !== undefined &&
      item.stock_quantity > 0 &&
      item.stock_quantity <= 5
  );

  const renderActionControl = () => {
    if (isOutOfStock) {
      return (
        <View
          style={[
            styles.outOfStockPill,
            { backgroundColor: theme.isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.94)' },
          ]}
        >
          <Text style={[styles.outOfStockText, { color: theme.textSecondary }]}>نفدت</Text>
        </View>
      );
    }

    if (quantity > 0) {
      return (
        <View
          style={[
            styles.qtyPill,
            {
              backgroundColor: theme.primary,
            },
          ]}
        >
          <TouchableOpacity
            onPress={(e) => {
              e?.stopPropagation?.();
              const lastVariant = matchingCartItems[matchingCartItems.length - 1];
              removeItem(lastVariant?.cartKey || item.id);
            }}
            style={styles.qtyBtn}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            activeOpacity={0.8}
          >
            <Minus size={13} color="#FFFFFF" strokeWidth={2.6} />
          </TouchableOpacity>

          <Text style={styles.qtyText}>
            {formatQuantityDisplay(quantity, item.pricing_unit)}
          </Text>

          <TouchableOpacity
            onPress={(e) => {
              e?.stopPropagation?.();
              if (!isMaxStockReached) {
                handleSafeAddItem();
              }
            }}
            disabled={isMaxStockReached}
            style={[styles.qtyBtn, isMaxStockReached && styles.qtyBtnDisabled]}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            activeOpacity={0.8}
          >
            <Plus size={13} color={isMaxStockReached ? 'rgba(255,255,255,0.5)' : '#FFFFFF'} strokeWidth={2.6} />
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <TouchableOpacity
        style={[
          styles.addBtn,
          {
            backgroundColor: theme.isDark ? theme.card : '#FFFFFF',
            borderColor: theme.isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15, 23, 42, 0.08)',
          },
        ]}
        onPress={(e) => {
          e?.stopPropagation?.();
          handleSafeAddItem();
        }}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        activeOpacity={0.85}
      >
        <Plus size={17} color={theme.primary} strokeWidth={2.7} />
      </TouchableOpacity>
    );
  };

  const renderMediaOverlays = () => (
    <>
      {showDiscount && discountPercent > 0 ? (
        <View style={styles.discountBadge}>
          <Text style={styles.discountBadgeText}>{discountLabel}</Text>
        </View>
      ) : null}
      <View style={styles.actionAnchor}>{renderActionControl()}</View>
    </>
  );

  // ── Grid & Horizontal vertical card (Home / Grocery / Deals / Retail) ──
  if (variant === 'grid' || variant === 'horizontal') {
    return (
      <TouchableOpacity
        activeOpacity={0.88}
        onPress={navigateToDetail}
        style={[
          variant === 'horizontal' ? styles.horizontalCard : styles.gridCard,
          containerStyle,
        ]}
      >
        <View
          style={[
            styles.gridImageBox,
            {
              backgroundColor: theme.surfaceSecondary,
              borderColor: theme.isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15, 23, 42, 0.05)',
            },
          ]}
        >
          {showImage ? (
            <Image
              source={{ uri: normalizeMediaUrl(item.image) }}
              placeholder={item.imageBlurhash ? { blurhash: item.imageBlurhash } : undefined}
              style={styles.image}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={item.id}
              transition={160}
              onError={() => setImageError(true)}
            />
          ) : (
            <View style={styles.imagePlaceholder}>
              <UtensilsCrossed size={28} color={theme.textMuted} strokeWidth={1.4} />
            </View>
          )}
          {renderMediaOverlays()}
        </View>

        <View style={styles.gridInfo}>
          {/* Price first (visual hero) */}
          <View style={styles.priceRow}>
            <Text style={[styles.gridPrice, { color: theme.text }]} numberOfLines={1}>
              {formatCurrency(item.price)}
              {unitLabel ? (
                <Text style={[styles.unitLabel, { color: theme.textSecondary }]}>{unitLabel}</Text>
              ) : null}
            </Text>
            {showDiscount ? (
              <Text style={[styles.originalPriceText, { color: theme.textMuted }]} numberOfLines={1}>
                {formatCurrency(item.originalPrice!)}
              </Text>
            ) : null}
          </View>

          {/* Name (max 2 lines) */}
          <Text style={[styles.gridName, { color: theme.text }]} numberOfLines={2}>
            {item.name}
          </Text>

          {/* Subtle single-line store name (no heavy gray pill) */}
          {showRestaurantLink && item.restaurantName && item.restaurantId ? (
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={(e) => {
                e?.stopPropagation?.();
                router.push(`/restaurant/${item.restaurantId}` as any);
              }}
            >
              <Text style={[styles.subtleStoreText, { color: theme.textSecondary }]} numberOfLines={1}>
                {item.restaurantName}
              </Text>
            </TouchableOpacity>
          ) : showLowStock ? (
            <Text style={styles.lowStockText} numberOfLines={1}>
              متبقي {item.stock_quantity} فقط
            </Text>
          ) : null}
        </View>
      </TouchableOpacity>
    );
  }

  // ── Flat horizontal row (Restaurant menu / Search results / Favorites) ──
  return (
    <TouchableOpacity
      activeOpacity={0.86}
      onPress={navigateToDetail}
      style={[
        styles.flatRow,
        {
          backgroundColor: theme.card,
          borderBottomColor: theme.borderSubtle,
          borderBottomWidth: showDivider ? StyleSheet.hairlineWidth : 0,
        },
        containerStyle,
      ]}
    >
      <View style={styles.flatContent}>
        {showPopularBadge && item.is_popular ? (
          <Text style={[styles.popularTextLabel, { color: theme.primary }]}>الأكثر طلباً</Text>
        ) : null}

        <Text style={[styles.flatName, { color: theme.text }]} numberOfLines={2}>
          {item.name}
        </Text>

        {item.description ? (
          <Text style={[styles.flatDescription, { color: theme.textSecondary }]} numberOfLines={2}>
            {item.description}
          </Text>
        ) : null}

        <View style={styles.priceRow}>
          <Text style={[styles.flatPrice, { color: theme.text }]}>
            {formatCurrency(item.price)}
            {unitLabel ? (
              <Text style={[styles.unitLabel, { color: theme.textSecondary }]}>{unitLabel}</Text>
            ) : null}
          </Text>
          {showDiscount ? (
            <Text style={[styles.originalPriceText, { color: theme.textMuted }]}>
              {formatCurrency(item.originalPrice!)}
            </Text>
          ) : null}
          {showLowStock ? (
            <Text style={styles.lowStockText}>• متبقي {item.stock_quantity}</Text>
          ) : null}
        </View>

        {showRestaurantLink && item.restaurantName && item.restaurantId ? (
          <TouchableOpacity
            activeOpacity={0.7}
            style={styles.flatStoreWrap}
            onPress={(e) => {
              e?.stopPropagation?.();
              router.push(`/restaurant/${item.restaurantId}` as any);
            }}
          >
            <Text style={[styles.subtleStoreText, { color: theme.textMuted }]} numberOfLines={1}>
              {item.restaurantName}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View
        style={[
          styles.flatImageBox,
          {
            backgroundColor: theme.surfaceSecondary,
            borderColor: theme.isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15, 23, 42, 0.05)',
          },
        ]}
      >
        {showImage ? (
          <Image
            source={{ uri: normalizeMediaUrl(item.image) }}
            placeholder={item.imageBlurhash ? { blurhash: item.imageBlurhash } : undefined}
            style={styles.image}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={item.id}
            transition={160}
            onError={() => setImageError(true)}
          />
        ) : (
          <View style={styles.imagePlaceholder}>
            <UtensilsCrossed size={24} color={theme.textMuted} strokeWidth={1.4} />
          </View>
        )}
        {renderMediaOverlays()}
      </View>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  // ── Shared media elements ──
  image: {
    width: '100%',
    height: '100%',
  },
  imagePlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discountBadge: {
    position: 'absolute',
    top: 7,
    end: 7,
    backgroundColor: '#D70F64',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    zIndex: 4,
  },
  discountBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: 'Tajawal_700Bold',
    writingDirection: 'ltr',
    includeFontPadding: false,
  },
  actionAnchor: {
    position: 'absolute',
    bottom: 7,
    start: 7,
    zIndex: 5,
  },
  addBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 4,
    elevation: 3,
  },
  qtyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 30,
    borderRadius: 15,
    paddingHorizontal: 3,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 4,
    elevation: 3,
  },
  qtyBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  qtyBtnDisabled: {
    opacity: 0.5,
  },
  qtyText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontFamily: 'Tajawal_700Bold',
    minWidth: 18,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  outOfStockPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  outOfStockText: {
    fontSize: 10,
    fontFamily: 'Tajawal_700Bold',
  },

  // ── Grid / Horizontal card ──
  gridCard: {
    flex: 1,
    minWidth: 0,
  },
  horizontalCard: {
    width: 156,
  },
  gridImageBox: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
    marginBottom: 8,
  },
  gridInfo: {
    alignItems: 'flex-start',
    gap: 2,
  },
  gridPrice: {
    fontSize: 14.5,
    fontFamily: 'Tajawal_700Bold',
    fontVariant: ['tabular-nums'],
  },
  gridName: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_500Medium',
    lineHeight: 19,
    textAlign: 'left',
  },

  // ── Flat restaurant / search row ──
  flatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 14,
  },
  flatContent: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
  },
  popularTextLabel: {
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
    marginBottom: 2,
  },
  flatName: {
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
    lineHeight: 21,
    textAlign: 'left',
    marginBottom: 3,
  },
  flatDescription: {
    fontSize: 12.5,
    fontFamily: 'Tajawal_400Regular',
    lineHeight: 17.5,
    textAlign: 'left',
    marginBottom: 6,
  },
  flatStoreWrap: {
    marginTop: 4,
  },
  flatImageBox: {
    width: 96,
    height: 96,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
    flexShrink: 0,
  },

  // ── Shared typography ──
  priceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  flatPrice: {
    fontSize: 14.5,
    fontFamily: 'Tajawal_700Bold',
    fontVariant: ['tabular-nums'],
  },
  unitLabel: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_400Regular',
  },
  originalPriceText: {
    fontSize: 12,
    fontFamily: 'Tajawal_400Regular',
    textDecorationLine: 'line-through',
    fontVariant: ['tabular-nums'],
  },
  subtleStoreText: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_400Regular',
    textAlign: 'left',
  },
  lowStockText: {
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
    color: '#DC2626',
  },
});
