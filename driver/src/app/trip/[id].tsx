import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { TripDetailsSkeleton } from '../../components/Skeleton';
import { api } from '../../services/api';
import { DeliveryTrip, useTripStore } from '../../store/tripStore';
import { useThemeStore } from '../../store/themeStore';
import { ColorPalette, Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import { formatDistanceKm, formatEGP } from '../../utils/currency';
import { normalizeMediaUrl } from '../../utils/media';
import { Store, User, Phone, Navigation, Clock, ArrowRight, Package, MapPin } from 'lucide-react-native';
import { openExternalNavigation, NavigationApp } from '../../utils/navigation';
import { useLiveMapConfig } from '../../utils/leafletLoader';

function getStatusBadge(status: DeliveryTrip['status'], colors: ColorPalette, display?: string) {
  switch (status) {
    case 'COMPLETED':
      return { label: display || 'مكتمل', bg: colors.successLight, text: colors.success };
    case 'CANCELLED':
      return { label: display || 'ملغي', bg: colors.dangerLight, text: colors.danger };
    case 'OFFERED':
      return { label: display || 'معروض', bg: colors.warningLight, text: colors.warning };
    default:
      return { label: display || 'قيد التوصيل', bg: colors.primaryLight, text: colors.primary };
  }
}

export default function DriverTripDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const preferredNavApp = useThemeStore((s) => s.preferredNavApp);
  const mapConfig = useLiveMapConfig();
  const resolvedNavApp: NavigationApp =
    preferredNavApp === 'default' ? (mapConfig.driver_default_nav_app || 'google') : preferredNavApp;
  const showExternalNavBtn = mapConfig.driver_show_external_nav_btn !== false;
  const cachedTrip = useTripStore((s) => {
    if (!id) return undefined;
    const targetId = String(id);
    if (s.activeTrip && String(s.activeTrip.id) === targetId) return s.activeTrip;
    return s.tripsHistory.find((t) => String(t.id) === targetId);
  });

  const [logoFailed, setLogoFailed] = useState(false);

  const {
    data: trip,
    isLoading,
    error,
    refetch,
  } = useQuery<DeliveryTrip>({
    queryKey: ['driver-trip', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await api.get<DeliveryTrip>(`/api/v1/driver/trips/${id}/`);
      if (res.data) {
        return res.data;
      }
      throw new Error(res.error || 'تعذر تحميل بيانات الرحلة');
    },
    initialData: cachedTrip,
    initialDataUpdatedAt: cachedTrip ? 0 : undefined,
  });

  const restaurantLogoUrl = useMemo(
    () => normalizeMediaUrl(trip?.restaurant?.logo),
    [trip?.restaurant?.logo]
  );

  useEffect(() => {
    setLogoFailed(false);
  }, [restaurantLogoUrl]);

  const formattedDate = useMemo(() => {
    if (!trip?.offered_at) return '-';
    const d = new Date(trip.offered_at);
    return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString('ar-EG');
  }, [trip?.offered_at]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/trips');
    }
  };

  const handleCall = (phone?: string) => {
    if (phone) {
      void Linking.openURL(`tel:${phone}`);
    }
  };

  const renderHeader = () => (
    <View
      style={[
        styles.header,
        Shadows.soft,
        { backgroundColor: colors.card, borderBottomColor: colors.border },
      ]}
    >
      <TouchableOpacity
        onPress={handleBack}
        activeOpacity={0.8}
        style={[styles.backBtn, { backgroundColor: colors.surface }]}
        accessibilityLabel="العودة لمشاويري"
      >
        <ArrowRight size={20} color={colors.text} />
      </TouchableOpacity>
      <Text style={[styles.headerTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
        تفاصيل الرحلة
      </Text>
      <View style={styles.headerSpacer} />
    </View>
  );

  if (isLoading && !trip) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
        {renderHeader()}
        <ScrollView showsVerticalScrollIndicator={false}>
          <TripDetailsSkeleton />
        </ScrollView>
      </SafeAreaView>
    );
  }

  if ((error && !trip) || !trip) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
        {renderHeader()}
        <View style={styles.centerContainer}>
          <Text style={[styles.errorText, { color: colors.danger, fontFamily: Fonts.bold }]}>
            {error instanceof Error ? error.message : 'الرحلة غير موجودة'}
          </Text>
          <View style={styles.errorActions}>
            <TouchableOpacity
              onPress={() => void refetch()}
              activeOpacity={0.8}
              style={[styles.retryBtn, { backgroundColor: colors.primary }]}
            >
              <Text style={{ color: colors.white, fontFamily: Fonts.bold, fontSize: 13 }}>
                إعادة المحاولة
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleBack} style={styles.backLink}>
              <Text style={{ color: colors.primary, fontFamily: Fonts.medium }}>العودة لمشاويري</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const badge = getStatusBadge(trip.status, colors, trip.status_display);

  const restaurantName = trip.restaurant?.name || (trip as any).restaurant_name || 'المطعم';
  const restaurantAddress =
    trip.restaurant?.address_text || (trip as any).restaurant_address || 'العنوان محدد في الخريطة';
  const restaurantPhone = trip.restaurant?.phone_number || (trip as any).restaurant_phone || '';
  const restaurantLat = trip.restaurant?.latitude ?? Number((trip as any).restaurant_latitude);
  const restaurantLon = trip.restaurant?.longitude ?? Number((trip as any).restaurant_longitude);
  const hasRestaurantCoords = Number.isFinite(restaurantLat) && Number.isFinite(restaurantLon) && Boolean(restaurantLat && restaurantLon);

  const customerName = trip.customer
    ? `${trip.customer.first_name || ''} ${trip.customer.last_name || ''}`.trim() || 'العميل'
    : (trip as any).customer_name || 'العميل';
  const customerPhone = trip.customer?.phone_number || (trip as any).customer_phone || '';
  const customerLat = trip.delivery_address?.latitude ?? Number((trip as any).delivery_address?.latitude);
  const customerLon = trip.delivery_address?.longitude ?? Number((trip as any).delivery_address?.longitude);
  const hasCustomerCoords = Number.isFinite(customerLat) && Number.isFinite(customerLon) && Boolean(customerLat && customerLon);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      {renderHeader()}

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Order Summary Card */}
        <View style={[styles.card, Shadows.soft, { backgroundColor: colors.card }]}>
          <View style={styles.headerTop}>
            <Text style={[styles.orderNumber, { color: colors.text, fontFamily: Fonts.extraBold }]}>
              طلب #{trip.order_number}
            </Text>
            <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
              <Text style={[styles.statusText, { color: badge.text, fontFamily: Fonts.bold }]}>
                {badge.label}
              </Text>
            </View>
          </View>

          <View style={styles.metaRow}>
            <View style={styles.timestampRow}>
              <Clock size={14} color={colors.textSecondary} />
              <Text style={[styles.timestampText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                {formattedDate}
              </Text>
            </View>

            {trip.distance_km !== undefined && trip.distance_km !== null ? (
              <View style={styles.timestampRow}>
                <MapPin size={14} color={colors.primary} />
                <Text style={[styles.timestampText, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                  {formatDistanceKm(trip.distance_km)}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Earnings Summary */}
          <View
            style={[
              styles.earningsBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.earningsLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
              أرباحك عن الرحلة (تُضاف لمحفظتك)
            </Text>
            <Text style={[styles.earningsValue, { color: colors.primary, fontFamily: Fonts.extraBold }]}>
              {formatEGP(trip.driver_earnings)}
            </Text>
          </View>
        </View>

        {/* Restaurant Section */}
        <View style={[styles.card, Shadows.soft, { backgroundColor: colors.card }]}>
          <View style={styles.cardHeader}>
            <View
              style={[
                styles.storeLogoBox,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              {restaurantLogoUrl && !logoFailed ? (
                <Image
                  source={{ uri: restaurantLogoUrl }}
                  style={styles.storeLogoImage}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  onError={() => setLogoFailed(true)}
                />
              ) : (
                <Store size={20} color={colors.textSecondary} />
              )}
            </View>
            <View style={styles.cardHeaderText}>
              <Text style={[styles.sectionSubLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                تفاصيل المطعم
              </Text>
              <Text style={[styles.entityName, { color: colors.text, fontFamily: Fonts.bold }]}>
                {restaurantName}
              </Text>
            </View>
          </View>

          <Text style={[styles.entityAddress, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
            {restaurantAddress}
          </Text>

          <View style={styles.actionButtonsRow}>
            <TouchableOpacity
              onPress={() => handleCall(restaurantPhone)}
              disabled={!restaurantPhone}
              activeOpacity={0.8}
              style={[
                styles.smallActionBtn,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity: restaurantPhone ? 1 : 0.45,
                },
              ]}
            >
              <Phone size={16} color={restaurantPhone ? colors.primary : colors.textMuted} />
              <Text
                style={[
                  styles.smallActionText,
                  { color: restaurantPhone ? colors.primary : colors.textMuted, fontFamily: Fonts.medium },
                ]}
              >
                اتصال
              </Text>
            </TouchableOpacity>

            {showExternalNavBtn ? (
              <TouchableOpacity
                onPress={() => {
                  if (hasRestaurantCoords) {
                    openExternalNavigation(restaurantLat, restaurantLon, restaurantName, resolvedNavApp);
                  }
                }}
                disabled={!hasRestaurantCoords}
                activeOpacity={0.8}
                style={[
                  styles.smallActionBtn,
                  {
                    backgroundColor: hasRestaurantCoords ? colors.primaryLight : colors.surface,
                    borderColor: hasRestaurantCoords ? colors.primary : colors.border,
                    opacity: hasRestaurantCoords ? 1 : 0.45,
                  },
                ]}
              >
                <Navigation size={16} color={hasRestaurantCoords ? colors.primary : colors.textMuted} />
                <Text
                  style={[
                    styles.smallActionText,
                    { color: hasRestaurantCoords ? colors.primary : colors.textMuted, fontFamily: Fonts.medium },
                  ]}
                >
                  ملاحة
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* Customer Section */}
        <View style={[styles.card, Shadows.soft, { backgroundColor: colors.card }]}>
          <View style={styles.cardHeader}>
            <View style={[styles.iconBox, { backgroundColor: colors.secondaryLight }]}>
              <User size={20} color={colors.secondary} />
            </View>
            <View style={styles.cardHeaderText}>
              <Text style={[styles.sectionSubLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                تفاصيل العميل والتسليم
              </Text>
              <Text style={[styles.entityName, { color: colors.text, fontFamily: Fonts.bold }]}>
                {customerName}
              </Text>
            </View>
          </View>

          <Text style={[styles.entityAddress, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
            {trip.delivery_address?.street || 'العنوان محدد في الخريطة'}
            {trip.delivery_address?.building_number ? ` - عمارة ${trip.delivery_address.building_number}` : ''}
            {trip.delivery_address?.floor ? ` - طابق ${trip.delivery_address.floor}` : ''}
            {trip.delivery_address?.apartment_number ? ` - شقة ${trip.delivery_address.apartment_number}` : ''}
          </Text>

          {trip.delivery_address?.delivery_instructions ? (
            <View style={[styles.notesBox, { backgroundColor: colors.surface }]}>
              <Text style={[styles.notesLabel, { color: colors.secondary, fontFamily: Fonts.medium }]}>
                تعليمات التوصيل:
              </Text>
              <Text style={[styles.notesText, { color: colors.text, fontFamily: Fonts.regular }]}>
                {trip.delivery_address.delivery_instructions}
              </Text>
            </View>
          ) : null}

          <View style={styles.actionButtonsRow}>
            <TouchableOpacity
              onPress={() => handleCall(customerPhone)}
              disabled={!customerPhone}
              activeOpacity={0.8}
              style={[
                styles.smallActionBtn,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity: customerPhone ? 1 : 0.45,
                },
              ]}
            >
              <Phone size={16} color={customerPhone ? colors.primary : colors.textMuted} />
              <Text
                style={[
                  styles.smallActionText,
                  { color: customerPhone ? colors.primary : colors.textMuted, fontFamily: Fonts.medium },
                ]}
              >
                اتصال بالعميل
              </Text>
            </TouchableOpacity>

            {showExternalNavBtn ? (
              <TouchableOpacity
                onPress={() => {
                  if (hasCustomerCoords) {
                    openExternalNavigation(customerLat, customerLon, customerName, resolvedNavApp);
                  }
                }}
                disabled={!hasCustomerCoords}
                activeOpacity={0.8}
                style={[
                  styles.smallActionBtn,
                  {
                    backgroundColor: hasCustomerCoords ? colors.primaryLight : colors.surface,
                    borderColor: hasCustomerCoords ? colors.primary : colors.border,
                    opacity: hasCustomerCoords ? 1 : 0.45,
                  },
                ]}
              >
                <Navigation size={16} color={hasCustomerCoords ? colors.primary : colors.textMuted} />
                <Text
                  style={[
                    styles.smallActionText,
                    { color: hasCustomerCoords ? colors.primary : colors.textMuted, fontFamily: Fonts.medium },
                  ]}
                >
                  ملاحة
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* Order Items List */}
        <View style={[styles.card, Shadows.soft, { backgroundColor: colors.card }]}>
          <View style={styles.cardHeader}>
            <View style={[styles.iconBox, { backgroundColor: colors.surface }]}>
              <Package size={20} color={colors.primary} />
            </View>
            <Text style={[styles.sectionTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
              محتويات الطلب ({trip.items?.length || 0} صنف)
            </Text>
          </View>

          <View style={styles.itemsList}>
            {(trip.items || []).map((item, idx) => (
              <View
                key={item.id || idx}
                style={[
                  styles.itemRow,
                  {
                    borderBottomColor: colors.borderLight,
                    borderBottomWidth: idx === (trip.items?.length || 0) - 1 ? 0 : StyleSheet.hairlineWidth,
                  },
                ]}
              >
                <View style={styles.itemInfo}>
                  <Text style={[styles.itemName, { color: colors.text, fontFamily: Fonts.medium }]}>
                    {item.quantity}x {item.name}
                  </Text>
                  {item.modifiers && item.modifiers.length > 0 ? (
                    <Text style={[styles.itemModifiers, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                      {item.modifiers.map((m) => m.name).join('، ')}
                    </Text>
                  ) : null}
                </View>
                <Text style={[styles.itemPrice, { color: colors.text, fontFamily: Fonts.bold }]}>
                  {formatEGP(item.total_price)}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* Payment Summary */}
        <View style={[styles.card, Shadows.soft, { backgroundColor: colors.card }]}>
          <Text style={[styles.sectionTitle, { color: colors.text, fontFamily: Fonts.bold, textAlign: 'right' }]}>
            ملخص الدفع والتحصيل
          </Text>

          <View style={styles.paymentRow}>
            <Text style={[styles.paymentLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              طريقة الدفع:
            </Text>
            <Text style={[styles.paymentValue, { color: colors.text, fontFamily: Fonts.bold }]}>
              {trip.payment_method === 'COD' ? 'دفع عند الاستلام (كاش)' : 'دفع إلكتروني (بطاقة/محفظة)'}
            </Text>
          </View>

          <View style={styles.paymentRow}>
            <Text style={[styles.paymentLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              إجمالي قيمة الطلب:
            </Text>
            <Text style={[styles.paymentValue, { color: colors.text, fontFamily: Fonts.bold }]}>
              {formatEGP(trip.total_amount)}
            </Text>
          </View>

          {trip.payment_method === 'COD' && (
            <View style={[styles.paymentRow, styles.codHighlight, { borderTopColor: colors.dangerLight }]}>
              <Text style={[styles.paymentLabel, { color: colors.danger, fontFamily: Fonts.bold }]}>
                المطلوب تحصيله من العميل (كاش):
              </Text>
              <Text style={[styles.paymentValue, { color: colors.danger, fontFamily: Fonts.extraBold }]}>
                {formatEGP(trip.cash_to_collect || trip.total_amount)}
              </Text>
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 40,
    height: 40,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  errorActions: {
    alignItems: 'center',
    gap: Spacing.sm,
  },
  retryBtn: {
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
  },
  scrollContent: {
    padding: Spacing.lg,
    gap: Spacing.md,
    paddingBottom: 40,
  },
  card: {
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  headerTop: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  statusText: {
    fontSize: 12,
  },
  orderNumber: {
    fontSize: 18,
  },
  metaRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  timestampRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  timestampText: {
    fontSize: 12,
  },
  earningsBox: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.md,
    alignItems: 'center',
    marginTop: Spacing.sm,
    gap: 4,
  },
  earningsLabel: {
    fontSize: 12,
  },
  earningsValue: {
    fontSize: 26,
  },
  cardHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.md,
    marginBottom: 2,
  },
  cardHeaderText: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 2,
  },
  storeLogoBox: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  storeLogoImage: {
    width: '100%',
    height: '100%',
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionSubLabel: {
    fontSize: 11,
    textAlign: 'right',
  },
  sectionTitle: {
    fontSize: 15,
  },
  entityName: {
    fontSize: 15,
    textAlign: 'right',
  },
  entityAddress: {
    fontSize: 13,
    textAlign: 'right',
    lineHeight: 20,
  },
  notesBox: {
    padding: Spacing.sm,
    borderRadius: Radius.md,
    marginTop: 4,
  },
  notesLabel: {
    fontSize: 12,
    textAlign: 'right',
  },
  notesText: {
    fontSize: 12,
    textAlign: 'right',
    marginTop: 2,
    lineHeight: 18,
  },
  actionButtonsRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  smallActionBtn: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
    gap: 6,
  },
  smallActionText: {
    fontSize: 13,
  },
  itemsList: {
    marginTop: Spacing.xs,
  },
  itemRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    gap: Spacing.sm,
  },
  itemPrice: {
    fontSize: 14,
  },
  itemInfo: {
    flex: 1,
    alignItems: 'flex-end',
  },
  itemName: {
    fontSize: 14,
    textAlign: 'right',
  },
  itemModifiers: {
    fontSize: 11,
    marginTop: 2,
    textAlign: 'right',
  },
  paymentRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  paymentLabel: {
    fontSize: 13,
  },
  paymentValue: {
    fontSize: 14,
  },
  codHighlight: {
    paddingTop: 10,
    borderTopWidth: 1,
    marginTop: 4,
  },
  errorText: {
    fontSize: 16,
    textAlign: 'center',
  },
  backLink: {
    padding: Spacing.sm,
  },
});
