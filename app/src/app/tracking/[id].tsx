import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  Platform,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  TextInput,
} from 'react-native';
import polyline from '@mapbox/polyline';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Bike, Clock, AlertCircle, ChevronLeft, ShieldCheck, Package, X, ExternalLink, MapPin } from 'lucide-react-native';
import { orderService, OrderResponse } from '../../services/orderService';
import { centrifugo } from '../../services/centrifugo';
import { OrderTrackingMap, computeRouteProgress } from '../../components/OrderTrackingMap';
import { useLiveMapConfig } from '../../utils/leafletLoader';
import { useTheme } from '../../hooks/use-theme';
import {
  PhoneCallSvg,
  WhatsAppSvg,
  BackArrowSvg,
  MapRadarSvg,
} from '../../components/TrackingIcons';

export default function OrderLiveTrackingScreen() {
  const router = useRouter();
  const theme = useTheme();
  const mapConfig = useLiveMapConfig();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [order, setOrder] = useState<OrderResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [returnOtp, setReturnOtp] = useState('');
  const [returnOtpError, setReturnOtpError] = useState<string | null>(null);
  const [isConfirmingReturn, setIsConfirmingReturn] = useState(false);

  // Real-time live driver coordinates
  const [liveDriverLoc, setLiveDriverLoc] = useState<{
    latitude: number;
    longitude: number;
    heading: number;
    speed?: number;
  } | null>(null);

  // 1. Fetch Order Details
  const fetchOrder = useCallback(async () => {
    if (!id) return;
    try {
      const res = await orderService.getOrderDetails(id);
      if (res.data) {
        setOrder(res.data);
        const dInfo = res.data.delivery_info;
        if (
          dInfo?.driver_latitude !== undefined &&
          dInfo?.driver_latitude !== null &&
          dInfo?.driver_longitude !== undefined &&
          dInfo?.driver_longitude !== null
        ) {
          setLiveDriverLoc({
            latitude: Number(dInfo.driver_latitude),
            longitude: Number(dInfo.driver_longitude),
            heading: Number(dInfo.driver_heading || 0),
            speed: Number(dInfo.driver_speed || 0),
          });
        }
      } else {
        setError(res.error || 'تعذر جلب تفاصيل التتبع');
      }
    } catch (err: any) {
      setError(err?.message || 'حدث خطأ أثناء تحميل بيانات التتبع');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchOrder();
  }, [fetchOrder]);

  // 2. Real-time Subscription via Centrifugo for live driver location
  useEffect(() => {
    if (!id) return;

    centrifugo.connect();
    const channel = `orders:order_${id}`;
    const unsubscribe = centrifugo.subscribe(channel, (data) => {
      // Driver GPS move event (only apply coords when not privacy-masked for a queued batch stop)
      if (data?.latitude != null && data?.longitude != null && !data?.location_hidden) {
        setLiveDriverLoc({
          latitude: Number(data.latitude),
          longitude: Number(data.longitude),
          heading: Number(data.heading || 0),
          speed: Number(data.speed || 0),
        });
      }

      // Only refetch full order on actual status/trip/return events — never on every GPS ping
      if (data?.event !== 'DRIVER_LOCATION' && (data?.status || data?.trip_status || data?.event)) {
        fetchOrder();
      }
    });

    return () => {
      unsubscribe();
    };
  }, [id, fetchOrder]);

  // Handle Phone Call
  const handleCall = (phoneNumber?: string) => {
    if (!phoneNumber) {
      if (Platform.OS === 'web') window.alert('رقم الهاتف غير متاح حالياً');
      else Alert.alert('تنبيه', 'رقم الهاتف غير متاح حالياً');
      return;
    }
    Linking.openURL(`tel:${phoneNumber}`);
  };

  // Handle WhatsApp
  const handleWhatsApp = (phoneNumber?: string) => {
    if (!phoneNumber) {
      if (Platform.OS === 'web') window.alert('رقم الواتساب غير متاح حالياً');
      else Alert.alert('تنبيه', 'رقم الواتساب غير متاح حالياً');
      return;
    }
    const clean = phoneNumber.replace(/[^0-9]/g, '');
    Linking.openURL(`https://wa.me/${clean}?text=مرحباً، بخصوص الطلب رقم #${order?.order_number}`);
  };

  const handleConfirmReturnHandover = async () => {
    if (!order?.active_return) return;
    const code = returnOtp.trim();
    if (code.length < 4) {
      setReturnOtpError('يرجى إدخال رمز تأكيد المرتجع (4 أرقام) الظاهر لدى الكابتن');
      return;
    }
    setIsConfirmingReturn(true);
    setReturnOtpError(null);
    const res = await orderService.confirmReturnHandover(order.active_return.id, code);
    setIsConfirmingReturn(false);
    if (res.data) {
      setReturnOtp('');
      await fetchOrder();
      if (Platform.OS === 'web') window.alert(res.data.message || 'تم تأكيد تسليم المرتجع للكابتن بنجاح');
      else Alert.alert('تم التأكيد', res.data.message || 'تم تأكيد تسليم المرتجع للكابتن بنجاح');
    } else {
      setReturnOtpError(res.error || 'رمز التحقق غير صحيح');
    }
  };

  const isDelivered = order?.status === 'DELIVERED';
  const isCancelled = order?.status === 'CANCELLED';

  const statusLabel = useMemo(() => {
    if (!order) return '';
    if (order.active_return) {
      if (order.active_return.status === 'ASSIGNED') return 'كابتن الإرجاع في الطريق لاستلام المرتجع منك';
      if (order.active_return.status === 'PICKED_UP_FROM_CUSTOMER') return 'تم استلام المرتجع وجارٍ إرجاعه للمتجر';
      if (order.active_return.status === 'COMPLETED' || order.active_return.status === 'RETURNED_TO_STORE') return 'تم إرجاع الطلب للمتجر ورد المبلغ لمحفظتك';
      return `مرتجع: ${order.active_return.status_display}`;
    }
    if (isDelivered) return 'تم تسليم الطلب بنجاح';
    if (isCancelled) return 'تم إلغاء هذا الطلب';
    if (order.status === 'ON_THE_WAY') return 'الكابتن في الطريق لتسليم طلبك';
    if (order.status === 'READY_FOR_PICKUP') return 'الكابتن في طريقه للمطعم لاستلام الطلب';
    if (order.status === 'PREPARING') return 'المطعم يقوم بتجهيز وجبتك';
    return order.status_display || 'جارٍ متابعة مسار الطلب';
  }, [order?.status, order?.active_return?.status, order?.active_return?.status_display, isDelivered, isCancelled, order?.status_display]);

  const decodedRouteCoords = useMemo(() => {
    const raw = order?.delivery_info?.route_polyline;
    if (!raw || !raw.trim()) return [];
    try {
      return polyline.decode(raw) as [number, number][];
    } catch {
      return [];
    }
  }, [order?.delivery_info?.route_polyline]);

  const routeProgress = useMemo(
    () => computeRouteProgress(decodedRouteCoords, liveDriverLoc?.latitude, liveDriverLoc?.longitude),
    [decodedRouteCoords, liveDriverLoc?.latitude, liveDriverLoc?.longitude]
  );

  // Map markers locations (kept above early returns to satisfy Rules of Hooks)
  const restLoc =
    order?.restaurant_latitude && order?.restaurant_longitude
      ? {
          latitude: Number(order.restaurant_latitude),
          longitude: Number(order.restaurant_longitude),
          name: order.restaurant_name,
        }
      : null;

  const custLoc =
    order?.delivery_address_snapshot?.latitude && order?.delivery_address_snapshot?.longitude
      ? {
          latitude: Number(order.delivery_address_snapshot.latitude),
          longitude: Number(order.delivery_address_snapshot.longitude),
          address: order.delivery_address_snapshot.street,
        }
      : null;

  const showInAppMap = mapConfig.customer_show_in_app_map !== false;
  const showExternalGmapsBtn =
    mapConfig.customer_show_external_google_maps_btn !== false && !isDelivered && !isCancelled;

  const externalGoogleMapsUrl = useMemo(() => {
    if (!order || (!custLoc && !restLoc)) return null;
    const rawStage = String(order.delivery_info?.status || order.status || '').toUpperCase();
    const isAfterPickup =
      rawStage === 'PICKED_UP' ||
      rawStage === 'ARRIVED_AT_CUSTOMER' ||
      rawStage === 'ON_THE_WAY';

    const params: string[] = ['api=1', 'travelmode=driving'];
    if (liveDriverLoc?.latitude && liveDriverLoc?.longitude) {
      params.push(`origin=${liveDriverLoc.latitude},${liveDriverLoc.longitude}`);
      if (!isAfterPickup && restLoc) {
        params.push(`waypoints=${restLoc.latitude},${restLoc.longitude}`);
      }
    } else if (!isAfterPickup && restLoc) {
      params.push(`origin=${restLoc.latitude},${restLoc.longitude}`);
    }

    if (custLoc) {
      params.push(`destination=${custLoc.latitude},${custLoc.longitude}`);
    } else if (restLoc) {
      params.push(`destination=${restLoc.latitude},${restLoc.longitude}`);
    } else {
      return null;
    }

    return `https://www.google.com/maps/dir/?${params.join('&')}`;
  }, [
    order?.delivery_info?.status,
    order?.status,
    liveDriverLoc?.latitude,
    liveDriverLoc?.longitude,
    restLoc?.latitude,
    restLoc?.longitude,
    custLoc?.latitude,
    custLoc?.longitude,
  ]);

  const handleOpenExternalGoogleMaps = useCallback(() => {
    if (!externalGoogleMapsUrl) return;
    Linking.openURL(externalGoogleMapsUrl).catch(() => {
      if (Platform.OS === 'web') window.alert('تعذر فتح خرائط Google');
      else Alert.alert('تنبيه', 'تعذر فتح خرائط Google');
    });
  }, [externalGoogleMapsUrl]);

  if (loading) {
    return (
      <SafeAreaView style={[styles.centeredScreen, { backgroundColor: theme.background }]}>
        <ActivityIndicator size="large" color={theme.primary} />
        <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
          جارٍ فتح الخريطة والاتصال بنظام التتبع المباشر...
        </Text>
      </SafeAreaView>
    );
  }

  if (error || !order) {
    return (
      <SafeAreaView style={[styles.centeredScreen, { backgroundColor: theme.background }]}>
        <View style={[styles.errorIconCircle, { backgroundColor: theme.surfaceSecondary }]}>
          <AlertCircle size={40} color={theme.error} strokeWidth={1.8} />
        </View>
        <Text style={[styles.errorTitle, { color: theme.text }]}>تعذر فتح التتبع</Text>
        <Text style={[styles.errorSub, { color: theme.textSecondary }]}>{error || 'الطلب غير موجود'}</Text>
        <TouchableOpacity style={[styles.retryBtn, { backgroundColor: theme.primary }]} onPress={fetchOrder}>
          <Text style={styles.retryBtnText}>إعادة المحاولة</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.backHomeBtn} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}>
          <Text style={[styles.backHomeBtnText, { color: theme.textSecondary }]}>العودة للطلب</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const glassBg = theme.isDark ? 'rgba(21, 29, 47, 0.92)' : 'rgba(255, 255, 255, 0.94)';

  const renderDetailsBody = () => (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.drawerScrollContent}>
      {/* Route Progress */}
      {routeProgress.totalKm > 0 && (
        <>
          <View style={styles.drawerSection}>
            <View style={styles.drawerStatsRow}>
              <Text style={[styles.drawerDirLabel, { color: theme.primary }]}>
                {order.delivery_info?.status === 'PICKED_UP' || order.status === 'ON_THE_WAY'
                  ? 'الكابتن متجه إليك'
                  : 'الكابتن متجه إلى المطعم'}
              </Text>
              <Text style={[styles.drawerDistLabel, { color: theme.textSecondary }]}>
                انقطع {routeProgress.coveredKm.toFixed(1)} كم ({routeProgress.progressPct}%) · متبقي {routeProgress.remainingKm.toFixed(1)} كم
              </Text>
            </View>
            <View style={[styles.drawerProgressTrack, { backgroundColor: theme.surfaceSecondary }]}>
              <View style={[styles.drawerProgressFill, { backgroundColor: theme.primary, width: `${routeProgress.progressPct}%` }]} />
            </View>
          </View>
          <View style={[styles.hairlineDivider, { backgroundColor: theme.border }]} />
        </>
      )}

      {/* Trip Status */}
      <View style={styles.drawerSection}>
        <View style={styles.statusBannerRow}>
          <MapRadarSvg size={18} color={theme.primary} />
          <Text style={[styles.statusBannerText, { color: theme.text }]}>{statusLabel}</Text>
        </View>
        {showExternalGmapsBtn && externalGoogleMapsUrl ? (
          <View style={styles.drawerGmapsWrap}>
            <TouchableOpacity
              onPress={handleOpenExternalGoogleMaps}
              activeOpacity={0.85}
              style={styles.externalGmapsPrimaryBtn}
            >
              <ExternalLink size={16} color="#FFFFFF" />
              <Text style={styles.externalGmapsPrimaryText}>فتح المسار في خرائط Google</Text>
            </TouchableOpacity>
            <Text style={[styles.snapshotNote, { color: theme.textSecondary }]}>
              تعرض خرائط Google لقطة لموقع الكابتن لحظة الضغط، بينما يستمر التتبع المباشر داخل التطبيق.
            </Text>
          </View>
        ) : null}
      </View>

      {/* Delivery OTP */}
      {order.delivery_info?.delivery_otp && !isDelivered && !isCancelled && (
        <>
          <View style={[styles.hairlineDivider, { backgroundColor: theme.border }]} />
          <View style={styles.drawerSection}>
            <View style={styles.otpInlineRow}>
              <View style={[styles.otpCodeBadge, { backgroundColor: theme.primary }]}>
                <Text style={styles.otpCodeText}>{order.delivery_info.delivery_otp}</Text>
              </View>
              <View style={styles.otpTextCol}>
                <Text style={[styles.otpTitle, { color: theme.text }]}>رمز تأكيد الاستلام (OTP)</Text>
                <Text style={[styles.otpSubtitle, { color: theme.textSecondary }]}>أعطه للكابتن فقط عند وصول الوجبة إليك</Text>
              </View>
              <ShieldCheck size={20} color={theme.primary} />
            </View>
          </View>
        </>
      )}

      {/* Active Return & Customer Handover OTP */}
      {order.active_return && (
        <>
          <View style={[styles.hairlineDivider, { backgroundColor: theme.border }]} />
          <View style={styles.drawerSection}>
            <View style={{ backgroundColor: theme.surfaceSecondary, borderRadius: 12, padding: 12, gap: 8 }}>
              <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: theme.text }}>
                  طلب إرجاع / استرداد ({order.active_return.refund_amount} ج.م)
                </Text>
                <Text style={{ fontSize: 11, fontWeight: '700', color: theme.primary }}>
                  {order.active_return.status_display}
                </Text>
              </View>
              {order.active_return.status === 'ASSIGNED' && (
                <View style={{ gap: 8, marginTop: 4 }}>
                  <Text style={{ fontSize: 12, color: theme.textSecondary, textAlign: 'right' }}>
                    عند وصول الكابتن ({order.active_return.driver_name || 'المندوب'}) لاستلام المرتجع، اطلب منه رمز التأكيد (4 أرقام) وأدخله هنا:
                  </Text>
                  <View style={{ flexDirection: 'row-reverse', gap: 8, alignItems: 'center' }}>
                    <TextInput
                      value={returnOtp}
                      onChangeText={(t) => {
                        setReturnOtp(t);
                        setReturnOtpError(null);
                      }}
                      placeholder="----"
                      placeholderTextColor={theme.textSecondary}
                      keyboardType="number-pad"
                      maxLength={4}
                      style={{
                        width: 105,
                        height: 42,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: returnOtpError ? '#EF4444' : theme.border,
                        backgroundColor: theme.surface,
                        color: theme.text,
                        textAlign: 'center',
                        fontSize: 18,
                        fontWeight: '800',
                        letterSpacing: 4,
                      }}
                    />
                    <TouchableOpacity
                      onPress={handleConfirmReturnHandover}
                      disabled={isConfirmingReturn}
                      style={{
                        flex: 1,
                        height: 42,
                        borderRadius: 10,
                        backgroundColor: theme.primary,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {isConfirmingReturn ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 12 }}>
                          تأكيد تسليم المرتجع للكابتن
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                  {returnOtpError ? (
                    <Text style={{ color: '#EF4444', fontSize: 11, textAlign: 'right' }}>{returnOtpError}</Text>
                  ) : null}
                </View>
              )}
            </View>
          </View>
        </>
      )}

      <View style={[styles.hairlineDivider, { backgroundColor: theme.border }]} />

      {/* Driver Info & Actions */}
      <View style={styles.drawerSection}>
        {Number((order.delivery_info as any)?.stops_ahead || 0) > 0 && (
          <View style={{ backgroundColor: '#FEF3C7', borderColor: '#F59E0B', borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 10 }}>
            <Text style={{ color: '#92400E', fontSize: 12, fontWeight: '700', textAlign: 'right' }}>
              {(order.delivery_info as any)?.batch_delivery_message ||
                'الكابتن في طريقه لتسليم طلب قريب أولاً ثم سيتجه إليك مباشرة.'}
            </Text>
          </View>
        )}
        {order.delivery_info?.driver_name ? (
          <View style={{ gap: 12 }}>
            <View style={styles.driverInfoRow}>
              <View style={[styles.driverAvatar, { backgroundColor: theme.surfaceSecondary }]}>
                <Bike size={20} color={theme.primary} />
              </View>
              <View style={styles.driverDetailsCol}>
                <Text style={[styles.driverRole, { color: theme.textSecondary }]}>
                  {order.delivery_info.is_large_order ? 'قائد فريق التوصيل' : 'كابتن التوصيل'}
                </Text>
                <Text style={[styles.driverName, { color: theme.text }]}>{order.delivery_info.driver_name}</Text>
                {liveDriverLoc?.speed ? (
                  <Text style={styles.driverSpeedText}>
                    السرعة الحالية: {Math.round(liveDriverLoc.speed * 3.6)} كم/ساعة
                  </Text>
                ) : null}
              </View>
            </View>

            {Array.isArray(order.delivery_info.assistants) && order.delivery_info.assistants.length > 0 && (
              <View style={{ gap: 6, padding: 10, borderRadius: 10, backgroundColor: theme.surfaceSecondary }}>
                <Text style={[styles.driverRole, { color: theme.textSecondary }]}>المساعدون في التوصيل</Text>
                {order.delivery_info.assistants.map((a: any) => (
                  <View key={a.id} style={{ flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ color: theme.text, fontWeight: '700', fontSize: 13 }}>{a.driver_name}</Text>
                    <Text style={{ color: '#2563EB', fontSize: 11, fontWeight: '600' }}>{a.status_display}</Text>
                  </View>
                ))}
              </View>
            )}

            <View style={styles.driverActionsGroup}>
              <TouchableOpacity
                style={[styles.hudActionBtn, styles.whatsappActionBtn, { flex: 1, justifyContent: 'center' }]}
                onPress={() => handleWhatsApp(order.delivery_info?.driver_phone)}
                activeOpacity={0.8}
              >
                <WhatsAppSvg size={18} color="#FFFFFF" />
                <Text style={styles.hudActionBtnText}>واتساب</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.hudActionBtn, styles.callActionBtn, { flex: 1, justifyContent: 'center' }]}
                onPress={() => handleCall(order.delivery_info?.driver_phone)}
                activeOpacity={0.8}
              >
                <PhoneCallSvg size={18} color="#FFFFFF" />
                <Text style={styles.hudActionBtnText}>اتصال</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.pendingDriverBox}>
            <Clock size={18} color={theme.primary} />
            <View style={styles.pendingDriverTextCol}>
              <Text style={[styles.pendingDriverTitle, { color: theme.text }]}>جارٍ تخصيص كابتن التوصيل</Text>
              <Text style={[styles.pendingDriverSub, { color: theme.textSecondary }]}>
                سيظهر موقع الكابتن وبياناته هنا فور قبول المهمة
              </Text>
            </View>
          </View>
        )}
      </View>

      <View style={[styles.hairlineDivider, { backgroundColor: theme.border }]} />

      {/* Full Order Details Link */}
      <TouchableOpacity
        style={styles.orderDetailsLink}
        onPress={() => {
          setIsDrawerOpen(false);
          router.canGoBack() ? router.back() : router.replace('/(tabs)');
        }}
        activeOpacity={0.8}
      >
        <View style={styles.orderDetailsLinkContent}>
          <Text style={[styles.orderDetailsLinkText, { color: theme.primary }]}>عرض الفاتورة وتفاصيل الطلب الكاملة</Text>
          <ChevronLeft size={16} color={theme.primary} />
        </View>
      </TouchableOpacity>
    </ScrollView>
  );

  // Full-page inline view when in-app map is remotely disabled (no side drawer, no floating buttons)
  if (!showInAppMap) {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={[styles.container, { backgroundColor: theme.card }]}>
        <View style={[styles.drawerHeader, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border }]}>
          <View style={styles.drawerHeaderRight}>
            <TouchableOpacity
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
              style={styles.drawerCloseBtn}
              accessibilityLabel="رجوع"
            >
              <BackArrowSvg size={20} color={theme.text} />
            </TouchableOpacity>
            <View style={[styles.liveChip, { backgroundColor: isDelivered ? (theme.isDark ? '#064E3B' : '#ECFDF5') : (theme.isDark ? '#831843' : theme.primaryLight) }]}>
              <View style={[styles.livePulseDot, { backgroundColor: isDelivered ? '#10B981' : theme.primary }]} />
              <Text style={[styles.liveChipText, { color: isDelivered ? '#10B981' : theme.primary }]}>
                {isDelivered ? 'مكتمل' : liveDriverLoc ? 'مباشر' : 'متصل'}
              </Text>
            </View>
            <View style={styles.drawerTitleCol}>
              <Text style={[styles.headerOrderNum, { color: theme.text }]} numberOfLines={1} ellipsizeMode="middle">
                #{order.order_number}
              </Text>
              <Text style={[styles.headerRestaurantName, { color: theme.textSecondary }]} numberOfLines={1}>
                {order.restaurant_name}
              </Text>
            </View>
          </View>
        </View>

        {renderDetailsBody()}
      </SafeAreaView>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* ── 1. Full-Screen Interactive Live Map ── */}
      <View style={styles.mapLayer}>
        <OrderTrackingMap
          restaurantLocation={restLoc}
          customerLocation={custLoc}
          driverLocation={liveDriverLoc}
          assistants={order.delivery_info?.assistants || []}
          routePolyline={order.delivery_info?.route_polyline}
          orderStatus={order.delivery_info?.status || order.status}
          isDark={theme.isDark}
        />
      </View>

      {/* ── 2. Minimal Floating Back Button (Top Right) ── */}
      <SafeAreaView edges={['top']} style={styles.floatingBackWrap} pointerEvents="box-none">
        <TouchableOpacity
          style={[styles.floatingBackBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          activeOpacity={0.85}
          accessibilityLabel="رجوع"
        >
          <BackArrowSvg size={20} color={theme.text} />
        </TouchableOpacity>
      </SafeAreaView>

      {/* ── 3. Floating InstaShop-style External Google Maps Button (Bottom Left) ── */}
      {showExternalGmapsBtn && externalGoogleMapsUrl && !isDrawerOpen ? (
        <TouchableOpacity
          onPress={handleOpenExternalGoogleMaps}
          activeOpacity={0.88}
          style={[
            styles.floatingGmapsBtn,
            { backgroundColor: theme.card, borderColor: theme.border },
          ]}
          accessibilityLabel="فتح المسار في خرائط Google"
        >
          <ExternalLink size={16} color="#1A73E8" />
          <Text style={[styles.floatingGmapsText, { color: theme.text }]}>
            خرائط Google
          </Text>
        </TouchableOpacity>
      ) : null}

      {/* ── 4. Floating Box Icon Button to Open Side Drawer (Bottom Right) ── */}
      {!isDrawerOpen && (
        <TouchableOpacity
          onPress={() => setIsDrawerOpen(true)}
          activeOpacity={0.85}
          style={[styles.floatingBoxBtn, { backgroundColor: theme.primary }]}
          accessibilityLabel="فتح تفاصيل الطلب"
        >
          <Package size={22} color="#FFFFFF" />
        </TouchableOpacity>
      )}

      {/* ── 5. Seamless Side Drawer with Thin Hairline Dividers ── */}
      <Modal
        visible={isDrawerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsDrawerOpen(false)}
      >
        <View style={styles.drawerOverlay}>
          <Pressable style={styles.drawerBackdrop} onPress={() => setIsDrawerOpen(false)} />
          <SafeAreaView edges={['top', 'bottom']} style={[styles.sideDrawer, { backgroundColor: theme.card }]}>
            {/* Drawer Header */}
            <View style={[styles.drawerHeader, { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border }]}>
              <View style={styles.drawerHeaderRight}>
                <View style={[styles.liveChip, { backgroundColor: isDelivered ? (theme.isDark ? '#064E3B' : '#ECFDF5') : (theme.isDark ? '#831843' : theme.primaryLight) }]}>
                  <View style={[styles.livePulseDot, { backgroundColor: isDelivered ? '#10B981' : theme.primary }]} />
                  <Text style={[styles.liveChipText, { color: isDelivered ? '#10B981' : theme.primary }]}>
                    {isDelivered ? 'مكتمل' : liveDriverLoc ? 'مباشر' : 'متصل'}
                  </Text>
                </View>
                <View style={styles.drawerTitleCol}>
                  <Text style={[styles.headerOrderNum, { color: theme.text }]} numberOfLines={1} ellipsizeMode="middle">
                    #{order.order_number}
                  </Text>
                  <Text style={[styles.headerRestaurantName, { color: theme.textSecondary }]} numberOfLines={1}>
                    {order.restaurant_name}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => setIsDrawerOpen(false)}
                style={styles.drawerCloseBtn}
                accessibilityLabel="إغلاق"
              >
                <X size={20} color={theme.text} />
              </TouchableOpacity>
            </View>

            {renderDetailsBody()}
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  mapLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  floatingBackWrap: {
    position: 'absolute',
    top: 12,
    right: 16,
    zIndex: 60,
  },
  floatingBackBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 5,
  },
  floatingBoxBtn: {
    position: 'absolute',
    bottom: 24,
    right: 16,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 60,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 6,
  },
  floatingGmapsBtn: {
    position: 'absolute',
    bottom: 24,
    left: 16,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    zIndex: 60,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 7,
    elevation: 5,
  },
  floatingGmapsText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  drawerGmapsWrap: {
    gap: 6,
    marginTop: 4,
  },
  externalGmapsPrimaryBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#1A73E8',
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  externalGmapsPrimaryText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
  },
  snapshotNote: {
    fontSize: 10.5,
    fontFamily: 'Tajawal_400Regular',
    textAlign: 'right',
    lineHeight: 16,
  },
  mapDisabledFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  mapDisabledCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  mapDisabledIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapDisabledTitle: {
    fontSize: 16,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'center',
  },
  mapDisabledSub: {
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'center',
  },
  drawerOverlay: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
  },
  drawerBackdrop: {
    flex: 1,
  },
  sideDrawer: {
    width: '86%',
    maxWidth: 380,
    height: '100%',
  },
  drawerHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 10,
  },
  drawerHeaderRight: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
  },
  drawerTitleCol: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-end',
  },
  drawerCloseBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  drawerScrollContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 28,
  },
  drawerSection: {
    gap: 6,
  },
  drawerStatsRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  drawerDirLabel: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
  },
  drawerDistLabel: {
    fontSize: 11,
    fontFamily: 'Tajawal_500Medium',
  },
  drawerProgressTrack: {
    height: 3,
    width: '100%',
    borderRadius: 2,
    overflow: 'hidden',
  },
  drawerProgressFill: {
    height: '100%',
    borderRadius: 2,
  },
  hairlineDivider: {
    height: StyleSheet.hairlineWidth,
    width: '100%',
  },
  otpInlineRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
  },
  centeredScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 14,
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'center',
  },
  errorIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  errorTitle: {
    fontSize: 18,
    fontFamily: 'Tajawal_700Bold',
  },
  errorSub: {
    fontSize: 13,
    fontFamily: 'Tajawal_400Regular',
    marginTop: 6,
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 18,
    paddingVertical: 10,
    paddingHorizontal: 24,
    borderRadius: 12,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  backHomeBtn: {
    marginTop: 10,
    paddingVertical: 8,
    paddingHorizontal: 20,
  },
  backHomeBtnText: {
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
  },

  // ── Top Floating Glass Header ──
  topHeaderWrapper: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 30,
    pointerEvents: 'box-none',
  },
  topHeader: {
    marginHorizontal: 16,
    marginTop: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 20,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    borderWidth: 0,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
  },
  headerInfoCol: {
    flex: 1,
    alignItems: 'flex-end',
    marginHorizontal: 12,
  },
  headerTitleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  headerOrderNum: {
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
  },
  headerRestaurantName: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    marginTop: 2,
  },
  liveChip: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 0,
  },
  livePulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  liveChipText: {
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
  },

  // ── Bottom Floating Glass HUD ──
  bottomHudWrapper: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 30,
    pointerEvents: 'box-none',
  },
  hudCard: {
    marginHorizontal: 16,
    marginBottom: 14,
    padding: 18,
    borderRadius: 24,
    elevation: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    borderWidth: 0,
  },

  // OTP Banner
  otpBanner: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    padding: 10,
    borderRadius: 14,
    marginBottom: 14,
    gap: 10,
    borderWidth: 0,
  },
  otpIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpTextCol: {
    flex: 1,
    alignItems: 'flex-end',
  },
  otpTitle: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  otpSubtitle: {
    fontSize: 10,
    fontFamily: 'Tajawal_400Regular',
    marginTop: 1,
  },
  otpCodeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  otpCodeText: {
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
    color: '#FFFFFF',
    letterSpacing: 2,
  },

  // Status Banner
  statusBannerRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 12,
    marginBottom: 12,
    borderBottomWidth: 0,
  },
  statusBannerText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },

  // Driver Section
  driverSection: {
    marginBottom: 12,
  },
  driverInfoRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
  },
  driverAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverDetailsCol: {
    flex: 1,
    alignItems: 'flex-end',
  },
  driverRole: {
    fontSize: 11,
    fontFamily: 'Tajawal_400Regular',
  },
  driverName: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    marginTop: 2,
  },
  driverSpeedText: {
    fontSize: 10,
    fontFamily: 'Tajawal_500Medium',
    color: '#0284C7',
    marginTop: 2,
  },
  driverActionsGroup: {
    flexDirection: 'row-reverse',
    gap: 8,
  },
  hudActionBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 0,
  },
  callActionBtn: {
    backgroundColor: '#0284C7',
  },
  whatsappActionBtn: {
    backgroundColor: '#16A34A',
  },
  hudActionBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },

  // Pending Driver
  pendingDriverBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    marginBottom: 10,
  },
  pendingDriverIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingDriverTextCol: {
    flex: 1,
    alignItems: 'flex-end',
  },
  pendingDriverTitle: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
  },
  pendingDriverSub: {
    fontSize: 11,
    fontFamily: 'Tajawal_400Regular',
    marginTop: 2,
  },

  // Order details link
  orderDetailsLink: {
    alignItems: 'center',
    paddingTop: 8,
  },
  orderDetailsLinkContent: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
  },
  orderDetailsLinkText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
});
