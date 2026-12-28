import React, { useRef, useState, useMemo, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Animated,
  Platform,
  RefreshControl,
  Alert,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { InteractionManager } from 'react-native';
import { notificationService } from '../../services/notificationService';
import { CategoryItem } from '../../components/CategoryItem';
import { HomeSkeleton } from '../../components/Skeleton';
import { RestaurantCard } from '../../components/RestaurantCard';
import { FoodItemCard } from '../../components/FoodItemCard';
import {
  restaurantService,
  mapBackendRestaurantToModel,
  mapBackendMenuItemToFoodItem,
  BackendStoreSector,
  HomeFeedResponse,
} from '../../services/restaurantService';
import { storage } from '../../services/storage';
import { useRouter } from 'expo-router';
import { ChevronLeft, ChevronDown, MapPin, Search, RotateCcw } from 'lucide-react-native';
import { useTheme } from '../../hooks/use-theme';
import { Restaurant, FoodCategory, FoodItem, PromoBanner } from '../../types/models';
import { normalizeMediaUrl } from '../../utils/media';
import { SECTORS, SectorKey } from '../../constants/sectors';
import { useAuthStore } from '../../store/authStore';
import { useAddressStore } from '../../store/addressStore';
import { MandatoryAddressGate } from '../../components/MandatoryAddressGate';
import { orderService, OrderResponse } from '../../services/orderService';
import { NotificationBellSvg } from '../../components/DiscoveryIcons';

const HOME_CACHE_PREFIX = 'foxshop_home_feed_v1:';
const memoryHomeCache: Record<string, HomeFeedResponse> = {};
const INITIAL_VISIBLE_STORES = 6;

const CATEGORY_TO_SECTOR: Record<string, SectorKey> = {
  all_1: 'RESTAURANT',
  all_2: 'SUPERMARKET',
  all_3: 'PHARMACY',
  all_4: 'BUTCHERY_VEG',
  all_5: 'FLOWERS_GIFTS',
  all_6: 'GENERAL_RETAIL',
};

const STATIC_CATEGORIES: FoodCategory[] = [
  { id: '1', name: 'بيتزا', image: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?q=80&w=300&auto=format&fit=crop' },
  { id: '2', name: 'برجر', image: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?q=80&w=300&auto=format&fit=crop' },
  { id: '3', name: 'سوشي', image: 'https://images.unsplash.com/photo-1579871494447-9811cf80d66c?q=80&w=300&auto=format&fit=crop' },
  { id: '4', name: 'صحي', image: 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?q=80&w=300&auto=format&fit=crop' },
  { id: '5', name: 'قهوة', image: 'https://images.unsplash.com/photo-1497935586351-b67a49e012bf?q=80&w=300&auto=format&fit=crop' },
  { id: '6', name: 'حلويات', image: 'https://images.unsplash.com/photo-1563729784474-d77dbb933a9e?q=80&w=300&auto=format&fit=crop' },
];

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const [selectedSector, setSelectedSector] = useState<string>('ALL');
  const [visibleStoreCount, setVisibleStoreCount] = useState<number>(INITIAL_VISIBLE_STORES);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(0);
  const [activeOrder, setActiveOrder] = useState<OrderResponse | null>(null);
  const [persistedFeed, setPersistedFeed] = useState<HomeFeedResponse | undefined>(undefined);

  const currentSectorDef = SECTORS[selectedSector as SectorKey] || SECTORS.ALL;

  const { isAuthenticated } = useAuthStore();
  const { selectedAddress, fetchAddresses, isInitialized: addressInitialized } = useAddressStore();

  const hasCoords =
    addressInitialized &&
    selectedAddress !== null &&
    selectedAddress.latitude !== undefined &&
    selectedAddress.longitude !== undefined;

  const geoGrid = hasCoords
    ? `${Number(selectedAddress!.latitude).toFixed(2)}:${Number(selectedAddress!.longitude).toFixed(2)}`
    : 'nogeo';

  // Reset progressive list count when switching sector
  useEffect(() => {
    setVisibleStoreCount(INITIAL_VISIBLE_STORES);
  }, [selectedSector, geoGrid]);

  // Hydrate persisted Home snapshot immediately from local storage (0ms Stale-While-Revalidate)
  useEffect(() => {
    if (!hasCoords) return;
    if (memoryHomeCache[geoGrid]) {
      setPersistedFeed(memoryHomeCache[geoGrid]);
      return;
    }
    let active = true;
    storage
      .getItem(`${HOME_CACHE_PREFIX}${geoGrid}`)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw) as HomeFeedResponse;
        if (parsed && Array.isArray(parsed.stores)) {
          memoryHomeCache[geoGrid] = parsed;
          setPersistedFeed(parsed);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [hasCoords, geoGrid]);

  // Independent fast sectors query (~20ms, zero GPS dependency) so categories appear immediately
  const { data: sectorsRes, isLoading: sectorsQueryLoading } = useQuery<BackendStoreSector[]>({
    queryKey: ['customer-sectors'],
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    queryFn: async () => {
      const res = await restaurantService.getSectors();
      return res.data?.sectors || [];
    },
  });

  // Unified React Query Home Feed (1 Redis-cached request instead of 3 waterfall requests)
  const {
    data: homeFeed,
    isLoading: feedLoading,
    isRefetching,
    refetch: refetchHomeFeed,
  } = useQuery<HomeFeedResponse>({
    queryKey: ['customer-home-feed', geoGrid],
    enabled: hasCoords,
    staleTime: 2 * 60_000,
    gcTime: 30 * 60_000,
    placeholderData: persistedFeed || memoryHomeCache[geoGrid],
    queryFn: async () => {
      const res = await restaurantService.getHomeFeed({
        lat: selectedAddress!.latitude,
        lng: selectedAddress!.longitude,
      });
      if (!res.data) {
        throw new Error(res.error || 'تعذر تحميل الصفحة الرئيسية');
      }
      memoryHomeCache[geoGrid] = res.data;
      storage
        .setItem(`${HOME_CACHE_PREFIX}${geoGrid}`, JSON.stringify(res.data))
        .catch(() => {});
      return res.data;
    },
  });

  const activeFeed = homeFeed || persistedFeed || memoryHomeCache[geoGrid];
  const dynamicSectors: BackendStoreSector[] =
    (activeFeed?.sectors && activeFeed.sectors.length > 0 ? activeFeed.sectors : sectorsRes) || [];
  const sectorsLoading = dynamicSectors.length === 0 && (sectorsQueryLoading || feedLoading);
  const isLoading = !activeFeed && (feedLoading || !addressInitialized);

  const restaurantList: Restaurant[] = useMemo(() => {
    if (!activeFeed?.stores) return [];
    return activeFeed.stores.map(mapBackendRestaurantToModel);
  }, [activeFeed?.stores]);

  const allQuickProducts: FoodItem[] = useMemo(() => {
    if (!activeFeed?.quick_products) return [];
    return activeFeed.quick_products
      .filter((p) => p.id && p.restaurant_id && p.is_available !== false)
      .map((p) => mapBackendMenuItemToFoodItem(p, p.restaurant_id, p.restaurant_name));
  }, [activeFeed?.quick_products]);

  const homeBanners: PromoBanner[] = useMemo(() => {
    return Array.isArray(activeFeed?.banners) ? activeFeed!.banners! : [];
  }, [activeFeed?.banners]);

  const allDealProducts: FoodItem[] = useMemo(() => {
    if (!activeFeed?.deals) return [];
    return activeFeed.deals
      .filter((p) => p.id && p.restaurant_id && p.is_available !== false)
      .map((p) => mapBackendMenuItemToFoodItem(p, p.restaurant_id, p.restaurant_name));
  }, [activeFeed?.deals]);

  const sectorFilterCategories = useMemo(() => {
    return dynamicSectors.map((sec) => ({
      id: sec.code,
      name: sec.short_title || sec.name,
      image: sec.image || 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=300&q=80',
      imageBlurhash: sec.image_blurhash || undefined,
      searchPlaceholder: sec.search_placeholder,
    }));
  }, [dynamicSectors]);

  const activePlaceholder = useMemo(() => {
    const matched = sectorFilterCategories.find((c) => c.id === selectedSector);
    return matched?.searchPlaceholder || currentSectorDef.searchPlaceholder;
  }, [sectorFilterCategories, selectedSector, currentSectorDef]);

  useEffect(() => {
    // Hydrate cached address immediately & refresh in background
    fetchAddresses();

    if (!isAuthenticated) {
      setUnreadNotificationsCount(0);
      setActiveOrder(null);
      return;
    }

    // Defer non-critical calls so visible categories, stores & images get full bandwidth first
    let cancelled = false;
    const timer = setTimeout(() => {
      InteractionManager.runAfterInteractions(() => {
        if (cancelled) return;
        notificationService
          .getNotifications()
          .then((res) => {
            if (!cancelled && res.data) {
              setUnreadNotificationsCount(res.data.unread_count || 0);
            }
          })
          .catch(() => {});

        orderService
          .getOrderHistory()
          .then((res) => {
            if (cancelled) return;
            if (res.data && res.data.length > 0) {
              const ongoing = res.data.find(
                (o) =>
                  o.status === 'PENDING' ||
                  o.status === 'CONFIRMED' ||
                  o.status === 'PREPARING' ||
                  o.status === 'READY_FOR_PICKUP' ||
                  o.status === 'ON_THE_WAY'
              );
              setActiveOrder(ongoing || null);
            } else {
              setActiveOrder(null);
            }
          })
          .catch(() => {});
      });
    }, 600);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isAuthenticated, fetchAddresses]);

  // 0ms instant in-memory filtering when user taps any sector circle!
  const filteredRestaurants = useMemo(() => {
    if (selectedSector === 'ALL') return restaurantList;
    return restaurantList.filter((r) => (r.store_type || 'RESTAURANT') === selectedSector);
  }, [restaurantList, selectedSector]);

  const quickProducts = useMemo(() => {
    if (selectedSector === 'ALL') return allQuickProducts.slice(0, 4);
    const matching = allQuickProducts.filter(
      (p) => (p.storeType || 'RESTAURANT') === selectedSector
    );
    return matching.slice(0, 4);
  }, [allQuickProducts, selectedSector]);

  const dealProducts = useMemo(() => {
    if (selectedSector === 'ALL') return allDealProducts.slice(0, 10);
    return allDealProducts
      .filter((p) => (p.storeType || 'RESTAURANT') === selectedSector)
      .slice(0, 10);
  }, [allDealProducts, selectedSector]);

  const handleBannerPress = (banner: PromoBanner) => {
    if (banner.target_type === 'STORE' && banner.target_restaurant) {
      router.push(`/restaurant/${banner.target_restaurant}` as any);
      return;
    }
    if (banner.target_type === 'SECTOR' && banner.target_sector_code) {
      setSelectedSector(banner.target_sector_code);
      return;
    }
    if (banner.target_type === 'COUPON' && banner.coupon_code) {
      const msg = `استخدم كود الكوبون: ${banner.coupon_code} في السلة للاستفادة من العرض.`;
      if (Platform.OS === 'web') {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          navigator.clipboard.writeText(banner.coupon_code).catch(() => {});
        }
        window.alert(msg);
      } else {
        Alert.alert('كود الخصم', msg, [
          { text: 'حسناً', style: 'cancel' },
          { text: 'الذهاب للسلة', onPress: () => router.push('/(tabs)/carts' as any) },
        ]);
      }
    }
  };

  const visibleStores = useMemo(
    () => filteredRestaurants.slice(0, visibleStoreCount),
    [filteredRestaurants, visibleStoreCount]
  );

  const handleRefresh = useCallback(() => {
    refetchHomeFeed();
  }, [refetchHomeFeed]);

  const hasActiveFilters = selectedSector !== 'ALL';

  const resetAllFilters = () => {
    setSelectedSector('ALL');
  };

  // Animation value for scrolling
  const scrollY = useRef(new Animated.Value(0)).current;

  // Animate opacity of promo text and location based on scroll position
  const promoOpacity = scrollY.interpolate({
    inputRange: [0, 60],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  if (addressInitialized && !selectedAddress) {
    return <MandatoryAddressGate />;
  }

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: Platform.OS === 'web' ? (theme.isDark ? theme.background : '#F3F4F6') : theme.background }}>
      <View style={[styles.container, { backgroundColor: theme.background }]}>

      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={[1]} // Make SearchBar sticky!
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={handleRefresh}
            tintColor={theme.primary}
            colors={[theme.primary]}
          />
        }
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: false } // useNativeDriver: false is safer for web sticky headers
        )}
        scrollEventThrottle={16}
      >
        
        {/* 0. Top Bar (Location + Active Order Tracker) */}
        <Animated.View style={{ opacity: promoOpacity }}>
          <View style={[styles.locationRow, { backgroundColor: theme.background }]}>
            <TouchableOpacity
              style={styles.locationContainer}
              onPress={() => router.push('/addresses' as any)}
              activeOpacity={0.8}
            >
              <MapPin size={20} color={theme.primary} strokeWidth={2.2} />
              <Text style={[styles.locationTitle, { color: theme.text }]} numberOfLines={1}>
                {selectedAddress
                  ? `${selectedAddress.title} - ${selectedAddress.street}`
                  : 'حدد موقع التوصيل'}
              </Text>
              <ChevronDown size={16} color={theme.textSecondary} strokeWidth={2} style={{ marginRight: 2 }} />
            </TouchableOpacity>

            <View style={styles.headerIconsRow}>
              <TouchableOpacity
                onPress={() => router.push('/notifications' as any)}
                activeOpacity={0.7}
                style={[
                  styles.headerIconBtn,
                  { backgroundColor: theme.isDark ? theme.surfaceSecondary : '#F9FAFB' },
                ]}
              >
                <NotificationBellSvg size={20} color={theme.text} hasUnread={unreadNotificationsCount > 0} />
              </TouchableOpacity>
            </View>
          </View>
        </Animated.View>

        {/* 1. Sticky Soft Floating Pill Search Bar */}
        <View style={[styles.searchWrapper, { backgroundColor: theme.background }]}>
          <TouchableOpacity
            style={[
              styles.searchContainer,
              {
                backgroundColor: theme.isDark ? theme.surfaceSecondary : '#F8FAFC',
              },
            ]}
            onPress={() =>
              router.push(
                selectedSector !== 'ALL'
                  ? ({ pathname: '/search', params: { sector: selectedSector } } as any)
                  : '/search'
              )
            }
            activeOpacity={0.88}
          >
            <Search size={20} color={theme.primary} style={styles.searchIcon} strokeWidth={2} />
            <Text style={[styles.searchPlaceholderText, { color: theme.textSecondary }]}>
              {activePlaceholder}
            </Text>
          </TouchableOpacity>
        </View>

        {/* 2. Fluid Body Content */}
        <View style={[styles.bodyContainer, { backgroundColor: theme.background }]}>

          {/* Dynamic Store Categories / Sectors Filter Row */}
          {sectorFilterCategories.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.categoriesList} contentContainerStyle={{ paddingHorizontal: 16 }}>
              {sectorFilterCategories.map((cat, index) => {
                const isSelected = selectedSector === cat.id;
                return (
                  <CategoryItem
                    key={cat.id}
                    category={{ id: cat.id, name: cat.name, image: cat.image, imageBlurhash: cat.imageBlurhash }}
                    isSelected={isSelected}
                    onPress={() => setSelectedSector(isSelected ? 'ALL' : cat.id)}
                    index={index}
                  />
                );
              })}
            </ScrollView>
          )}
          {!sectorsLoading && sectorFilterCategories.length === 0 && (
            <View style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
              <Text style={{ fontSize: 12, color: theme.textSecondary, textAlign: 'right' }}>
                لا توجد أقسام
              </Text>
            </View>
          )}

          {/* Active Filter Bar if filtered */}
          {hasActiveFilters && (
            <View style={styles.activeFilterNotice}>
              <TouchableOpacity onPress={resetAllFilters} style={styles.resetFilterBtn}>
                <RotateCcw size={14} color="#EF4444" />
                <Text style={styles.resetFilterText}>إلغاء الفلاتر</Text>
              </TouchableOpacity>
              <Text style={styles.activeFilterCountText}>
                تم العثور على ({filteredRestaurants.length}) {currentSectorDef.storeUnit}
              </Text>
            </View>
          )}

          {/* Promo Banners (Restrained Horizontal Strip) */}
          {homeBanners.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.promoBannersList}
              style={{ marginBottom: 18 }}
            >
              {homeBanners.map((banner, bannerIdx) => {
                const bannerImg = banner.image ? normalizeMediaUrl(banner.image) : '';
                return (
                  <TouchableOpacity
                    key={banner.id}
                    activeOpacity={0.88}
                    onPress={() => handleBannerPress(banner)}
                    style={[
                      styles.promoBannerCard,
                      {
                        backgroundColor: theme.surfaceSecondary,
                        borderColor: theme.borderSubtle,
                      },
                    ]}
                  >
                    {bannerImg ? (
                      <ExpoImage
                        source={{ uri: bannerImg }}
                        placeholder={banner.image_blurhash ? { blurhash: banner.image_blurhash } : undefined}
                        style={styles.promoBannerImage}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        priority={bannerIdx === 0 ? 'high' : 'normal'}
                        recyclingKey={banner.id}
                        transition={180}
                      />
                    ) : null}
                    <View
                      style={[
                        styles.promoBannerContent,
                        bannerImg
                          ? { backgroundColor: 'rgba(15, 23, 42, 0.56)' }
                          : { backgroundColor: 'transparent' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.promoBannerTitle,
                          { color: bannerImg ? '#FFFFFF' : theme.text },
                        ]}
                        numberOfLines={1}
                      >
                        {banner.title}
                      </Text>
                      {banner.subtitle ? (
                        <Text
                          style={[
                            styles.promoBannerSubtitle,
                            { color: bannerImg ? 'rgba(255,255,255,0.88)' : theme.textSecondary },
                          ]}
                          numberOfLines={2}
                        >
                          {banner.subtitle}
                        </Text>
                      ) : null}
                      {banner.target_type === 'COUPON' && banner.coupon_code ? (
                        <View style={styles.promoBannerCodePill}>
                          <Text style={styles.promoBannerCodeText}>كود: {banner.coupon_code}</Text>
                        </View>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          {/* Section: Popular Stores */}
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>{currentSectorDef.popularTitle}</Text>
            <View style={styles.chevronBtn}>
              <ChevronLeft size={20} color={theme.text} />
            </View>
          </View>
          {isLoading ? (
            <HomeSkeleton />
          ) : filteredRestaurants.length === 0 ? (
            <View style={styles.noFilterResultsBox}>
              <Text style={styles.emptyText}>
                {hasActiveFilters
                  ? currentSectorDef.emptyMessage
                  : selectedSector === 'ALL'
                  ? 'لا توجد متاجر متاحة في منطقتك حالياً'
                  : currentSectorDef.emptyMessage}
              </Text>
              {hasActiveFilters ? (
                <TouchableOpacity style={styles.resetFilterPill} onPress={resetAllFilters}>
                  <Text style={styles.resetFilterPillText}>
                    عرض جميع {currentSectorDef.storeUnit === 'مطعم' ? 'المطاعم' : 'المتاجر'}
                  </Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity style={styles.resetFilterPill} onPress={() => router.push('/addresses' as any)}>
                  <Text style={styles.resetFilterPillText}>تغيير العنوان</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16 }}>
              {filteredRestaurants.slice(0, 3).map((restaurant, index) => (
                <RestaurantCard key={restaurant.id} restaurant={restaurant} horizontal index={index} />
              ))}
            </ScrollView>
          )}

          {/* Section: Active Deals Near You */}
          {dealProducts.length > 0 && (
            <View style={{ marginBottom: 20 }}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>
                  أقوى العروض القريبة منك
                </Text>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
              >
                {dealProducts.map((item) => (
                  <FoodItemCard
                    key={item.id}
                    item={item}
                    variant="horizontal"
                  />
                ))}
              </ScrollView>
            </View>
          )}

          {/* Section: All / Local Favorite Stores */}
          {(isLoading || filteredRestaurants.length > 0) && (
            <>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>{currentSectorDef.localTitle}</Text>
                <TouchableOpacity style={styles.chevronBtn}>
                  <ChevronLeft size={20} color={theme.text} />
                </TouchableOpacity>
              </View>
              {isLoading ? null : (
                <View style={{ paddingHorizontal: 16 }}>
                  {visibleStores.map((restaurant, index) => (
                    <RestaurantCard key={restaurant.id} restaurant={restaurant} index={index} />
                  ))}
                  {filteredRestaurants.length > visibleStoreCount && (
                    <TouchableOpacity
                      style={[
                        styles.loadMoreBtn,
                        {
                          backgroundColor: theme.surfaceSecondary,
                          borderColor: theme.borderSubtle,
                        },
                      ]}
                      activeOpacity={0.8}
                      onPress={() => setVisibleStoreCount((prev) => prev + 10)}
                    >
                      <Text style={[styles.loadMoreText, { color: theme.text }]}>
                        عرض المزيد من المتاجر ({filteredRestaurants.length - visibleStoreCount} متبقية)
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </>
          )}

          {/* Section: Available Products in Zone (after Stores) */}
          {quickProducts.length > 0 && (
            <View style={styles.quickAddSection}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>
                  {selectedSector === 'SUPERMARKET'
                    ? 'مقاضي سريعة الإضافة'
                    : selectedSector === 'PHARMACY'
                    ? 'مستلزمات طبية سريعة الإضافة'
                    : selectedSector === 'CAFE'
                    ? 'مشروبات طازجة سريعة الإضافة'
                    : selectedSector === 'SWEETS'
                    ? 'حلويات ومخبوزات مميزة'
                    : selectedSector === 'BUTCHERY_VEG'
                    ? 'طازج وسريع الإضافة'
                    : selectedSector === 'FLOWERS_GIFTS'
                    ? 'هدايا وباقات سريعة الإضافة'
                    : selectedSector === 'GENERAL_RETAIL'
                    ? 'منتجات تجزئة سريعة الإضافة'
                    : 'منتجات متوفرة في منطقتك'}
                </Text>
              </View>
              <View style={{ paddingHorizontal: 16, gap: 16, marginBottom: 18 }}>
                {Array.from({ length: Math.ceil(quickProducts.length / 2) }, (_, rowIdx) => {
                  const pair = quickProducts.slice(rowIdx * 2, rowIdx * 2 + 2);
                  return (
                    <View key={`qp-row-${rowIdx}`} style={{ flexDirection: 'row', gap: 12 }}>
                      {pair.map((item) => (
                        <FoodItemCard key={item.id} item={item} variant="grid" />
                      ))}
                      {pair.length === 1 ? <View style={{ flex: 1 }} /> : null}
                    </View>
                  );
                })}
              </View>
            </View>
          )}

        </View>
      </Animated.ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    maxWidth: 800,
    alignSelf: 'center',
    backgroundColor: '#FFFFFF', 
  },
  locationRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    backgroundColor: 'transparent',
    zIndex: 1,
  },
  locationContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    marginRight: 12,
  },
  locationTitle: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  searchWrapper: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 16,
    zIndex: 10, // Ensure sticky header stays above body
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 26,
    height: 52,
    paddingHorizontal: 18,
    borderWidth: 0,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  searchIcon: {
    marginRight: 12,
  },
  searchPlaceholderText: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
    color: '#6B7280',
    textAlign: 'right',
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: '#1F2937',
  },
  bodyContainer: {
    backgroundColor: '#FFFFFF',
    paddingTop: 8,
    paddingBottom: 32,
    marginTop: 0,
    zIndex: 2,
  },
  categoriesList: {
    flexGrow: 0,
    marginBottom: 14,
  },
  bannersList: {
    marginBottom: 12,
  },
  bannerCard: {
    width: 280,
    height: 140,
    borderRadius: 20,
    marginRight: 16,
    overflow: 'hidden',
    position: 'relative',
  },
  bannerImage: {
    width: '100%',
    height: '100%',
  },
  bannerOverlay: {
    position: 'absolute',
    bottom: 16,
    left: 16,
  },
  bannerTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontFamily: 'Tajawal_700Bold',
    marginBottom: 4,
  },
  bannerBadge: {
    backgroundColor: '#D70F64',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  bannerBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 18,
  },
  sectionTitle: {
    fontSize: 20,
    fontFamily: 'Tajawal_700Bold',
    color: '#1F2937',
  },
  couponsSectionContainer: {
    marginBottom: 34,
  },
  sectionTitleWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  viewAllCouponsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  viewAllCouponsText: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
    color: '#D70F64',
  },
  homeCouponCard: {
    width: 230,
    backgroundColor: '#FFFFFF',
    borderWidth: 0,
    borderRadius: 20,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  couponTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  couponCodePill: {
    backgroundColor: '#FCE7F3',
    borderWidth: 0,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  couponCodeText: {
    fontFamily: 'Tajawal_700Bold',
    fontSize: 13,
    color: '#D70F64',
    letterSpacing: 0.5,
  },
  copyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  copyPillText: {
    fontSize: 11,
    fontFamily: 'Tajawal_500Medium',
    color: '#D70F64',
  },
  copiedPillText: {
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
    color: '#15803D',
  },
  homeCouponDiscountText: {
    fontSize: 16,
    fontFamily: 'Tajawal_700Bold',
    color: '#1F2937',
    marginBottom: 4,
  },
  homeCouponSubtext: {
    fontSize: 12,
    fontFamily: 'Tajawal_400Regular',
    color: '#6B7280',
  },
  chevronBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 0,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,
    fontFamily: 'Tajawal_400Regular',
    color: '#9CA3AF',
    textAlign: 'center',
    marginVertical: 20,
    paddingHorizontal: 16,
  },
  headerIconsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeFilterNotice: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFF1F5',
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginHorizontal: 16,
    borderRadius: 14,
    marginBottom: 16,
    borderWidth: 0,
  },
  resetFilterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  resetFilterText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
    color: '#EF4444',
  },
  activeFilterCountText: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    color: '#991B1B',
  },
  noFilterResultsBox: {
    alignItems: 'center',
    paddingVertical: 30,
    paddingHorizontal: 20,
  },
  resetFilterPill: {
    backgroundColor: '#D70F64',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    marginTop: 10,
  },
  resetFilterPillText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
  },
  quickAddSection: {
    marginBottom: 28,
  },
  bannerDotsRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    marginBottom: 28,
  },
  bannerDot: {
    height: 5,
    borderRadius: 3,
  },
  bannerDotActive: {
    width: 16,
  },
  bannerDotInactive: {
    width: 6,
  },
  loadMoreBtn: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  loadMoreText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  promoBannersList: {
    paddingHorizontal: 16,
    gap: 12,
  },
  promoBannerCard: {
    width: 286,
    height: 124,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'flex-end',
  },
  promoBannerImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  promoBannerContent: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: 14,
  },
  promoBannerTitle: {
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'left',
  },
  promoBannerSubtitle: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    marginTop: 2,
    textAlign: 'left',
  },
  promoBannerCodePill: {
    alignSelf: 'flex-start',
    marginTop: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  promoBannerCodeText: {
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
    color: '#D70F64',
  },
});
