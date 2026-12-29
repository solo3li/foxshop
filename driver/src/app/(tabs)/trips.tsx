import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTripStore, DeliveryTrip } from '../../store/tripStore';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { PendingLockedFeatureView } from '../../components/PendingLockedFeatureView';
import { ColorPalette, Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import { formatDistanceKm, formatEGP } from '../../utils/currency';
import { normalizeMediaUrl } from '../../utils/media';
import { Store, User, ChevronLeft, MapPin, Package, Clock, ArrowRight } from 'lucide-react-native';
import { TripsListSkeleton } from '../../components/Skeleton';

type TripFilterKey = 'ALL' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

const FILTERS: ReadonlyArray<{ key: TripFilterKey; label: string }> = [
  { key: 'ALL', label: 'الكل' },
  { key: 'ACTIVE', label: 'النشطة' },
  { key: 'COMPLETED', label: 'المكتملة' },
  { key: 'CANCELLED', label: 'الملغاة' },
];

function getStatusBadge(status: DeliveryTrip['status'], colors: ColorPalette) {
  switch (status) {
    case 'COMPLETED':
      return { label: 'مكتمل', bg: colors.successLight, text: colors.success };
    case 'CANCELLED':
      return { label: 'ملغي', bg: colors.dangerLight, text: colors.danger };
    case 'OFFERED':
      return { label: 'معروض', bg: colors.warningLight, text: colors.warning };
    default:
      return { label: 'قيد التوصيل', bg: colors.primaryLight, text: colors.primary };
  }
}

function formatTripTimestamp(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleDateString('ar-EG', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return date.toLocaleString('ar-EG');
  }
}

interface TripCardItemProps {
  item: DeliveryTrip;
  colors: ColorPalette;
  onPress: (id: string) => void;
}

const TripCardItem = React.memo<TripCardItemProps>(({ item, colors, onPress }) => {
  const logoUrl = useMemo(() => normalizeMediaUrl(item.restaurant?.logo), [item.restaurant?.logo]);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setLogoFailed(false);
  }, [logoUrl]);

  const badge = getStatusBadge(item.status, colors);
  const formattedTime = useMemo(
    () => formatTripTimestamp(item.completed_at || item.offered_at),
    [item.completed_at, item.offered_at]
  );
  const customerName = item.customer
    ? `${item.customer.first_name || ''} ${item.customer.last_name || ''}`.trim() || 'العميل'
    : 'العميل';

  return (
    <TouchableOpacity
      onPress={() => onPress(item.id)}
      activeOpacity={0.8}
      style={[
        styles.tripCard,
        Shadows.soft,
        { backgroundColor: colors.card, borderColor: colors.borderLight },
      ]}
    >
      {/* Top Card Row */}
      <View style={styles.cardHeader}>
        <Text style={[styles.orderNumber, { color: colors.text, fontFamily: Fonts.bold }]}>
          طلب #{item.order_number}
        </Text>
        <View style={[styles.badge, { backgroundColor: badge.bg }]}>
          <Text style={[styles.badgeText, { color: badge.text, fontFamily: Fonts.bold }]}>
            {badge.label}
          </Text>
        </View>
      </View>

      {/* Mid Card Row: Store Logo + Restaurant & Customer */}
      <View style={styles.storeRow}>
        <View
          style={[
            styles.logoContainer,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {logoUrl && !logoFailed ? (
            <Image
              source={{ uri: logoUrl }}
              style={styles.logoImage}
              contentFit="cover"
              cachePolicy="memory-disk"
              onError={() => setLogoFailed(true)}
            />
          ) : (
            <Store size={18} color={colors.textSecondary} />
          )}
        </View>

        <View style={styles.storeTextCol}>
          <Text numberOfLines={1} style={[styles.storeName, { color: colors.text, fontFamily: Fonts.bold }]}>
            {item.restaurant?.name || 'المطعم'}
          </Text>
          <View style={styles.customerRow}>
            <User size={13} color={colors.textMuted} />
            <Text
              numberOfLines={1}
              style={[styles.customerName, { color: colors.textSecondary, fontFamily: Fonts.regular }]}
            >
              {customerName}
            </Text>
          </View>
        </View>
      </View>

      {/* Meta Row: Date/Time & Distance */}
      <View style={styles.metaRow}>
        <View style={styles.metaChip}>
          <Clock size={13} color={colors.textMuted} />
          <Text style={[styles.metaText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
            {formattedTime || '-'}
          </Text>
        </View>
        <View style={styles.metaChip}>
          <MapPin size={13} color={colors.primary} />
          <Text style={[styles.metaText, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            {formatDistanceKm(item.distance_km)}
          </Text>
        </View>
      </View>

      <View style={[styles.divider, { backgroundColor: colors.borderLight }]} />

      {/* Footer: Earnings & Details Arrow */}
      <View style={styles.cardFooter}>
        <View style={styles.earningsContainer}>
          <Text style={[styles.earningsLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
            {item.hide_payout ? 'نظام التسوية:' : 'أرباح الرحلة:'}
          </Text>
          <Text style={[styles.earningsValue, { color: colors.primary, fontFamily: Fonts.bold }]}>
            {item.hide_payout ? 'حساب المكتب' : formatEGP(item.driver_earnings)}
          </Text>
        </View>

        <View style={styles.viewDetailsRow}>
          <Text style={[styles.viewDetailsText, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            تفاصيل
          </Text>
          <ChevronLeft size={16} color={colors.textSecondary} />
        </View>
      </View>
    </TouchableOpacity>
  );
});

const ListSeparator = () => <View style={styles.separator} />;

export default function DriverTripsScreen() {
  const isPendingApproval = useAuthStore((s) => s.isPendingApproval);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  if (isPendingApproval && !isAuthenticated) {
    return (
      <PendingLockedFeatureView
        title="مشاويري وسجل الرحلات"
        description="ستظهر جميع رحلاتك وسجل الطلبات المكتملة هنا تلقائياً فور اعتماد وتفعيل حسابك من الإدارة أو المشرف."
      />
    );
  }
  return <ActiveDriverTripsScreen />;
}

function ActiveDriverTripsScreen() {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const tripsHistory = useTripStore((s) => s.tripsHistory);
  const isLoadingHistory = useTripStore((s) => s.isLoadingHistory);
  const hasMoreHistory = useTripStore((s) => s.hasMoreHistory);
  const isLoadingMoreHistory = useTripStore((s) => s.isLoadingMoreHistory);
  const fetchTripsHistory = useTripStore((s) => s.fetchTripsHistory);
  const loadMoreTripsHistory = useTripStore((s) => s.loadMoreTripsHistory);
  const hydrateFromCache = useTripStore((s) => s.hydrateFromCache);

  const [selectedFilter, setSelectedFilter] = useState<TripFilterKey>('ALL');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    void hydrateFromCache();
  }, [hydrateFromCache]);

  useEffect(() => {
    void fetchTripsHistory(selectedFilter);
  }, [selectedFilter, fetchTripsHistory]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchTripsHistory(selectedFilter);
    setRefreshing(false);
  }, [fetchTripsHistory, selectedFilter]);

  const handleOpenTrip = useCallback(
    (tripId: string) => {
      router.push(`/trip/${tripId}` as any);
    },
    [router]
  );

  const handleEndReached = useCallback(() => {
    if (hasMoreHistory && !isLoadingMoreHistory) {
      void loadMoreTripsHistory();
    }
  }, [hasMoreHistory, isLoadingMoreHistory, loadMoreTripsHistory]);

  const renderTripCard = useCallback(
    ({ item }: { item: DeliveryTrip }) => (
      <TripCardItem item={item} colors={colors} onPress={handleOpenTrip} />
    ),
    [colors, handleOpenTrip]
  );

  const keyExtractor = useCallback((item: DeliveryTrip) => String(item.id), []);

  const listFooter = useMemo(() => {
    if (!isLoadingMoreHistory) return null;
    return (
      <View style={styles.footerLoader}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }, [isLoadingMoreHistory, colors.primary]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Symmetrical Centered Header */}
      <View
        style={[
          styles.screenHeader,
          Shadows.soft,
          { backgroundColor: colors.card, borderBottomColor: colors.borderLight },
        ]}
      >
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'))}
          activeOpacity={0.8}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
          accessibilityLabel="العودة للإعدادات"
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
          سجل الرحلات والمشاوير
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      {/* Horizontally Scrollable Filter Chips */}
      <View style={styles.filtersWrapper}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filtersContainer}
        >
          {FILTERS.map((f) => {
            const isSelected = selectedFilter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                onPress={() => setSelectedFilter(f.key)}
                activeOpacity={0.8}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: isSelected ? colors.primary : colors.card,
                    borderColor: isSelected ? colors.primary : colors.border,
                  },
                  !isSelected && Shadows.soft,
                ]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    {
                      color: isSelected ? colors.white : colors.textSecondary,
                      fontFamily: isSelected ? Fonts.bold : Fonts.medium,
                    },
                  ]}
                >
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Trips FlashList */}
      <FlashList
        data={tripsHistory}
        keyExtractor={keyExtractor}
        renderItem={renderTripCard}
        ItemSeparatorComponent={ListSeparator}
        contentContainerStyle={styles.listContent}
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.4}
        ListFooterComponent={listFooter}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
            progressBackgroundColor={colors.card}
          />
        }
        ListEmptyComponent={
          isLoadingHistory ? (
            <TripsListSkeleton />
          ) : (
            <View style={styles.emptyContainer}>
              <View style={[styles.emptyIconCircle, { backgroundColor: colors.surface }]}>
                <Package size={38} color={colors.textMuted} />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                لا توجد مشاوير في هذا القسم
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                عندما تبدأ في استقبال الرحلات وإنهاء التوصيل ستظهر هنا بالتفصيل
              </Text>
            </View>
          )
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  screenHeader: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSpacer: {
    width: 40,
    height: 40,
  },
  screenTitle: {
    fontSize: 18,
    textAlign: 'center',
  },
  filtersWrapper: {
    paddingVertical: Spacing.sm,
  },
  filtersContainer: {
    flexDirection: 'row-reverse',
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
    alignItems: 'center',
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterChipText: {
    fontSize: 13,
  },
  listContent: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xxl,
  },
  separator: {
    height: Spacing.md,
  },
  tripCard: {
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    gap: Spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardHeader: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  badgeText: {
    fontSize: 11,
  },
  orderNumber: {
    fontSize: 15,
  },
  storeRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: 2,
  },
  logoContainer: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImage: {
    width: '100%',
    height: '100%',
  },
  storeTextCol: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 3,
  },
  storeName: {
    fontSize: 14,
    textAlign: 'right',
  },
  customerRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
  customerName: {
    fontSize: 12,
    textAlign: 'right',
  },
  metaRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  metaChip: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
  metaText: {
    fontSize: 12,
  },
  divider: {
    height: 1,
    marginVertical: 4,
  },
  cardFooter: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  earningsContainer: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  earningsLabel: {
    fontSize: 12,
  },
  earningsValue: {
    fontSize: 15,
  },
  viewDetailsRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 2,
  },
  viewDetailsText: {
    fontSize: 12,
  },
  footerLoader: {
    paddingVertical: Spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 72,
    paddingHorizontal: Spacing.xl,
    gap: Spacing.sm,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  emptyTitle: {
    fontSize: 16,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 280,
  },
});
