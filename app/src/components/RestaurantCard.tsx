import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Image } from 'expo-image';
import { normalizeMediaUrl } from '../utils/media';
import { Star, Heart, Bike, Clock } from 'lucide-react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Restaurant } from '../types/models';
import { useRouter } from 'expo-router';
import { useTheme } from '../hooks/use-theme';
import { useFavoriteStore } from '../store/favoriteStore';
import { CURRENCY, roundDeliveryFee } from '../constants/config';
import { STORE_TYPE_LABELS } from '../constants/sectors';

interface RestaurantCardProps {
  restaurant: Restaurant;
  horizontal?: boolean;
}

export const RestaurantCard: React.FC<RestaurantCardProps & { index?: number }> = React.memo(({
  restaurant,
  horizontal,
  index = 0,
}) => {
  const isAboveFold = index < 4;
  const router = useRouter();
  const theme = useTheme();

  const isFavorite = useFavoriteStore((state) => state.isRestaurantFavorite(restaurant.id));
  const toggleRestaurant = useFavoriteStore((state) => state.toggleRestaurant);

  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const feeRounded = roundDeliveryFee(restaurant.deliveryFee);
  const isFreeDelivery = feeRounded === 0;
  const deliveryFeeDisplay = isFreeDelivery
    ? 'توصيل مجاني'
    : `توصيل ${feeRounded} ${CURRENCY}`;
  const logoUri = restaurant.logo ? normalizeMediaUrl(restaurant.logo) : '';
  const hasOffer = Boolean(restaurant.hasActiveOffers && (restaurant.maxDiscountPercent || 0) > 0);
  const isClosed = Boolean(restaurant.isBusy);

  const sectorLabel = restaurant.store_type
    ? STORE_TYPE_LABELS[restaurant.store_type] || ''
    : '';
  const isHomeBased = restaurant.businessKind === 'HOME_BASED';
  const subtitleParts = [
    sectorLabel,
    isHomeBased ? 'مشروع منزلي' : '',
  ].filter(Boolean);

  return (
    <Pressable
      style={StyleSheet.flatten([styles.card, horizontal && styles.cardHorizontal])}
      onPress={() => router.push(`/restaurant/${restaurant.id}` as any)}
      onPressIn={() => (scale.value = withSpring(0.985))}
      onPressOut={() => (scale.value = withSpring(1))}
    >
      <Animated.View style={[styles.container, animatedStyle]}>
        <View style={[styles.imageContainer, { backgroundColor: theme.surfaceSecondary }]}>
          <Image
            source={{ uri: normalizeMediaUrl(restaurant.image) }}
            placeholder={restaurant.coverBlurhash ? { blurhash: restaurant.coverBlurhash } : undefined}
            style={[styles.image, isClosed && styles.imageDimmed]}
            contentFit="cover"
            cachePolicy="memory-disk"
            priority={isAboveFold ? 'high' : 'normal'}
            recyclingKey={restaurant.id}
            transition={180}
          />

          {/* Closed / Busy overlay */}
          {isClosed ? (
            <View style={styles.closedOverlay}>
              <View style={styles.closedPill}>
                <Text style={styles.closedPillText}>مغلق حالياً</Text>
              </View>
            </View>
          ) : null}

          {/* Badge 1 on image: Heart */}
          <Pressable
            style={[
              styles.heartBtn,
              {
                backgroundColor: theme.isDark
                  ? 'rgba(15, 23, 42, 0.78)'
                  : 'rgba(255, 255, 255, 0.94)',
              },
            ]}
            hitSlop={8}
            onPress={(e) => {
              e?.preventDefault?.();
              e?.stopPropagation?.();
              toggleRestaurant(restaurant);
            }}
          >
            <Heart
              size={15}
              color={isFavorite ? theme.primary : theme.textSecondary}
              fill={isFavorite ? theme.primary : 'none'}
              strokeWidth={1.9}
            />
          </Pressable>

          {/* Badge 2 on image: Discount offer (max 2 badges total on cover photo) */}
          {hasOffer && !isClosed ? (
            <View style={styles.offerTagPill}>
              <Text style={styles.offerTagText}>
                خصم حتى {`\u2066${Math.round(restaurant.maxDiscountPercent!)}%\u2069`}
              </Text>
            </View>
          ) : null}

          {/* Store brand logo anchored cleanly in bottom-end corner */}
          {logoUri ? (
            <View
              style={[
                styles.storeLogoBadge,
                {
                  backgroundColor: theme.card,
                  borderColor: theme.card,
                },
              ]}
            >
              <Image
                source={{ uri: logoUri }}
                placeholder={restaurant.logoBlurhash ? { blurhash: restaurant.logoBlurhash } : undefined}
                style={styles.storeLogoImg}
                contentFit="cover"
                cachePolicy="memory-disk"
                priority={isAboveFold ? 'high' : 'normal'}
                recyclingKey={`${restaurant.id}-logo`}
                transition={120}
              />
            </View>
          ) : null}
        </View>

        <View style={styles.infoContainer}>
          {/* Row 1: Name + Rating */}
          <View style={styles.headerRow}>
            <Text style={[styles.name, { color: theme.text }]} numberOfLines={1}>
              {restaurant.name}
            </Text>
            {(restaurant.ratingCount || 0) > 0 ? (
              <View
                style={[
                  styles.ratingBadge,
                  { backgroundColor: theme.isDark ? 'rgba(245, 158, 11, 0.14)' : '#FEF3C7' },
                ]}
              >
                <Star size={12} color="#D97706" fill="#D97706" />
                <Text style={[styles.rating, { color: theme.isDark ? '#FBBF24' : '#92400E' }]}>
                  {restaurant.rating.toFixed(1)}
                </Text>
              </View>
            ) : (
              <View
                style={[
                  styles.ratingBadge,
                  { backgroundColor: theme.isDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5' },
                ]}
              >
                <Text style={[styles.rating, { color: theme.isDark ? '#34D399' : '#059669' }]}>
                  جديد
                </Text>
              </View>
            )}
          </View>

          {/* Row 2: Category / Store type + subtle Home-based tag */}
          {subtitleParts.length > 0 ? (
            <View style={styles.subtitleRow}>
              <Text style={[styles.subtitleText, { color: theme.textSecondary }]} numberOfLines={1}>
                {subtitleParts.join(' • ')}
              </Text>
              {restaurant.ratingCount != null && restaurant.ratingCount > 0 ? (
                <Text style={[styles.ratingCount, { color: theme.textMuted }]}>
                  ({restaurant.ratingCount > 999 ? '1k+' : restaurant.ratingCount} تقييم)
                </Text>
              ) : null}
            </View>
          ) : null}

          {/* Row 3: Time • Distance • Delivery Fee (Free delivery highlighted) */}
          <View style={styles.metaInfoRow}>
            <View style={styles.metaItem}>
              <Clock size={12.5} color={theme.textMuted} />
              <Text style={[styles.metaText, { color: theme.textSecondary }]}>
                {restaurant.deliveryTime}
              </Text>
            </View>

            {restaurant.distanceKm != null ? (
              <>
                <Text style={[styles.metaDot, { color: theme.textMuted }]}>•</Text>
                <Text style={[styles.metaText, { color: theme.textSecondary }]}>
                  {Number(restaurant.distanceKm).toFixed(1)} كم
                </Text>
              </>
            ) : null}

            <Text style={[styles.metaDot, { color: theme.textMuted }]}>•</Text>
            <View style={styles.metaItem}>
              <Bike
                size={12.5}
                color={isFreeDelivery ? (theme.isDark ? '#34D399' : '#059669') : theme.textMuted}
              />
              <Text
                style={[
                  styles.metaText,
                  isFreeDelivery
                    ? {
                        color: theme.isDark ? '#34D399' : '#059669',
                        fontFamily: 'Tajawal_700Bold',
                      }
                    : { color: theme.textSecondary },
                ]}
              >
                {deliveryFeeDisplay}
              </Text>
            </View>
          </View>
        </View>
      </Animated.View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    marginBottom: 20,
    width: '100%',
  },
  cardHorizontal: {
    width: 268,
    marginEnd: 12,
    marginBottom: 0,
  },
  container: {
    overflow: 'visible',
  },
  imageContainer: {
    position: 'relative',
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 16,
    overflow: 'hidden',
    marginBottom: 10,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  imageDimmed: {
    opacity: 0.55,
  },
  closedOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 4,
  },
  closedPill: {
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
  closedPillText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontFamily: 'Tajawal_700Bold',
  },
  heartBtn: {
    position: 'absolute',
    top: 10,
    end: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 2,
  },
  offerTagPill: {
    position: 'absolute',
    top: 10,
    start: 10,
    backgroundColor: '#D70F64',
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 8,
    zIndex: 5,
  },
  offerTagText: {
    fontSize: 10.5,
    fontFamily: 'Tajawal_700Bold',
    color: '#FFFFFF',
    includeFontPadding: false,
  },
  storeLogoBadge: {
    position: 'absolute',
    bottom: 10,
    start: 10,
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 2,
    overflow: 'hidden',
    zIndex: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 4,
    elevation: 2,
  },
  storeLogoImg: {
    width: '100%',
    height: '100%',
  },
  infoContainer: {
    paddingHorizontal: 2,
    gap: 3,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  name: {
    fontSize: 16,
    fontFamily: 'Tajawal_700Bold',
    flex: 1,
    textAlign: 'left',
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    flexShrink: 0,
  },
  rating: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  subtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  subtitleText: {
    fontSize: 12.5,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'left',
    flexShrink: 1,
  },
  ratingCount: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_400Regular',
  },
  metaInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 1,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    fontVariant: ['tabular-nums'],
  },
  metaDot: {
    fontSize: 10,
  },
});
