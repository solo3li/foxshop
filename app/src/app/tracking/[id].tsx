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
  ScrollView,
  TextInput,
  useWindowDimensions,
} from 'react-native';
import polyline from '@mapbox/polyline';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertCircle,
  Bike,
  Check,
  Clock,
  ExternalLink,
  HelpCircle,
  MapPin,
  Receipt,
  ShieldCheck,
  Store,
} from 'lucide-react-native';
import { orderService, OrderResponse } from '../../services/orderService';
import { centrifugo } from '../../services/centrifugo';
import { OrderTrackingMap, computeRouteProgress } from '../../components/OrderTrackingMap';
import { useLiveMapConfig } from '../../utils/leafletLoader';
import { useTheme } from '../../hooks/use-theme';
import { formatCurrency } from '../../constants/config';
import {
  PhoneCallSvg,
  WhatsAppSvg,
  BackArrowSvg,
  MapRadarSvg,
} from '../../components/TrackingIcons';

const TIMELINE_STEPS = [
  { key: 'PENDING', label: 'تم استلام الطلب', sub: 'بانتظار تأكيد المتجر' },
  { key: 'PREPARING', label: 'جاري التجهيز', sub: 'المتجر يحضّر طلبك الآن' },
  { key: 'ON_THE_WAY', label: 'الكابتن في الطريق إليك', sub: 'طلبك في طريقه لباب بيتك' },
  { key: 'DELIVERED', label: 'تم التسليم بنجاح', sub: 'بالهناء والشفاء!' },
];

export default function OrderLiveTrackingScreen() {
  const router = useRouter();
  const theme = useTheme();
  const mapConfig = useLiveMapConfig();
  const { width } = useWindowDimensions();
  const isWide = width >= 900;
  const { id } = useLocalSearchParams<{ id: string }>();

  const [order, setOrder] = useState<OrderResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [returnOtp, setReturnOtp] = useState('');
  const [returnOtpError, setReturnOtpError] = useState<string | null>(null);
  const [isConfirmingReturn, setIsConfirmingReturn] = useState(false);

  const [liveDriverLoc, setLiveDriverLoc] = useState<{
    latitude: number;
    longitude: number;
    heading: number;
    speed?: number;
  } | null>(null);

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

  useEffect(() => {
    if (!id) return;
    centrifugo.connect();
    const channel = `orders:order_${id}`;
    const unsubscribe = centrifugo.subscribe(channel, (data) => {
      if (data?.latitude != null && data?.longitude != null && !data?.location_hidden) {
        setLiveDriverLoc({
          latitude: Number(data.latitude),
          longitude: Number(data.longitude),
          heading: Number(data.heading || 0),
          speed: Number(data.speed || 0),
        });
      }
      if (data?.event !== 'DRIVER_LOCATION' && (data?.status || data?.trip_status || data?.event)) {
        fetchOrder();
      }
    });
    return () => unsubscribe();
  }, [id, fetchOrder]);

  const handleCall = (phoneNumber?: string) => {
    if (!phoneNumber) {
      if (Platform.OS === 'web') window.alert('رقم الهاتف غير متاح حالياً');
      else Alert.alert('تنبيه', 'رقم الهاتف غير متاح حالياً');
      return;
    }
    Linking.openURL(`tel:${phoneNumber}`);
  };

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
      if (order.active_return.status === 'COMPLETED' || order.active_return.status === 'RETURNED_TO_STORE') {
        return 'تم إرجاع الطلب للمتجر ورد المبلغ لمحفظتك';
      }
      return `مرتجع: ${order.active_return.status_display}`;
    }
    if (isDelivered) return 'تم تسليم الطلب بنجاح';
    if (isCancelled) return 'تم إلغاء هذا الطلب';
    if (order.status === 'ON_THE_WAY') return 'الكابتن في الطريق لتسليم طلبك';
    if (order.status === 'READY_FOR_PICKUP') return 'الطلب جاهز وبانتظار استلام الكابتن';
    if (order.status === 'PREPARING') return 'المطعم يقوم بتجهيز طلبك الآن';
    return order.status_display || 'بانتظار موافقة المتجر';
  }, [order?.status, order?.active_return?.status, order?.active_return?.status_display, isDelivered, isCancelled, order?.status_display]);

  const activeStepIdx = useMemo(() => {
    const s = order?.status || 'PENDING';
    if (s === 'DELIVERED') return 3;
    if (s === 'ON_THE_WAY') return 2;
    if (s === 'CONFIRMED' || s === 'PREPARING' || s === 'READY_FOR_PICKUP') return 1;
    return 0;
  }, [order?.status]);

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
          جارٍ تحميل التتبع المباشر للطلب...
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
      </SafeAreaView>
    );
  }

  const mapSection = showInAppMap ? (
    <View style={[styles.mapCard, { borderColor: theme.borderSubtle, height: isWide ? 440 : 310 }]}>
      <OrderTrackingMap
        restaurantLocation={restLoc}
        customerLocation={custLoc}
        driverLocation={liveDriverLoc}
        assistants={order.delivery_info?.assistants || []}
        routePolyline={order.delivery_info?.route_polyline}
        orderStatus={order.delivery_info?.status || order.status}
        isDark={theme.isDark}
      />
      {showExternalGmapsBtn && externalGoogleMapsUrl ? (
        <TouchableOpacity
          onPress={handleOpenExternalGoogleMaps}
          activeOpacity={0.85}
          style={[styles.floatingGmapsPill, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}
        >
          <ExternalLink size={14} color="#2563EB" />
          <Text style={[styles.floatingGmapsText, { color: theme.text }]}>خرائط Google</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  ) : showExternalGmapsBtn && externalGoogleMapsUrl ? (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
      <View style={styles.externalFallbackRow}>
        <View style={[styles.iconBox, { backgroundColor: theme.primaryLight }]}>
          <MapPin size={20} color={theme.primary} />
        </View>
        <Text style={[styles.externalFallbackText, { color: theme.textSecondary }]}>
          افتح المسار الحي لطلبك مباشرة عبر خرائط Google
        </Text>
        <TouchableOpacity
          onPress={handleOpenExternalGoogleMaps}
          style={[styles.externalFallbackBtn, { backgroundColor: theme.surfaceSecondary, borderColor: theme.borderSubtle }]}
        >
          <ExternalLink size={14} color="#2563EB" />
          <Text style={[styles.externalFallbackBtnText, { color: theme.text }]}>فتح</Text>
        </TouchableOpacity>
      </View>
    </View>
  ) : null;

  const detailsSection = (
    <View style={styles.detailsStack}>
      {/* Live Route Progress Bar */}
      {routeProgress.totalKm > 0 && (
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
          <View style={styles.progressHeaderRow}>
            <Text style={[styles.progressDir, { color: theme.primary }]}>
              {order.delivery_info?.status === 'PICKED_UP' || order.status === 'ON_THE_WAY'
                ? 'الكابتن متجه إليك'
                : 'الكابتن متجه للمتجر'}
            </Text>
            <Text style={[styles.progressDist, { color: theme.textSecondary }]}>
              متبقي {routeProgress.remainingKm.toFixed(1)} كم ({routeProgress.progressPct}%)
            </Text>
          </View>
          <View style={[styles.progressTrack, { backgroundColor: theme.surfaceSecondary }]}>
            <View
              style={[
                styles.progressFill,
                { backgroundColor: theme.primary, width: `${routeProgress.progressPct}%` },
              ]}
            />
          </View>
        </View>
      )}

      {/* Delivery OTP Security Card */}
      {order.delivery_info?.delivery_otp && !isDelivered && !isCancelled && (
        <View
          style={[
            styles.otpCard,
            { backgroundColor: `${theme.primary}10`, borderColor: `${theme.primary}30` },
          ]}
        >
          <View style={[styles.otpBadge, { backgroundColor: theme.primary }]}>
            <Text style={styles.otpBadgeText}>{order.delivery_info.delivery_otp}</Text>
          </View>
          <View style={styles.otpTextCol}>
            <Text style={[styles.otpTitle, { color: theme.primary }]}>رمز تسليم الطلب (OTP)</Text>
            <Text style={[styles.otpSub, { color: theme.textSecondary }]}>
              أعطه للكابتن فقط عند استلام طلبك.
            </Text>
          </View>
          <ShieldCheck size={20} color={theme.primary} />
        </View>
      )}

      {/* Active Return Handover OTP */}
      {order.active_return && (
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: '#FDBA74' }]}>
          <View style={styles.progressHeaderRow}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>
              مرتجع ({order.active_return.refund_amount} ج.م)
            </Text>
            <Text style={{ fontSize: 12, fontFamily: 'Tajawal_700Bold', color: '#EA580C' }}>
              {order.active_return.status_display}
            </Text>
          </View>
          {order.active_return.status === 'ASSIGNED' && (
            <View style={{ gap: 8, marginTop: 8 }}>
              <Text style={[styles.helperText, { color: theme.textSecondary }]}>
                اطلب رمز تأكيد المرتجع (4 أرقام) من الكابتن ({order.active_return.driver_name || 'المندوب'}) وأدخله هنا:
              </Text>
              <View style={styles.returnOtpRow}>
                <TextInput
                  value={returnOtp}
                  onChangeText={(t) => {
                    setReturnOtp(t);
                    setReturnOtpError(null);
                  }}
                  placeholder="----"
                  placeholderTextColor={theme.textMuted}
                  keyboardType="number-pad"
                  maxLength={6}
                  style={[
                    styles.returnOtpInput,
                    {
                      borderColor: returnOtpError ? theme.error : theme.borderSubtle,
                      backgroundColor: theme.surfaceSecondary,
                      color: theme.text,
                    },
                  ]}
                />
                <TouchableOpacity
                  onPress={handleConfirmReturnHandover}
                  disabled={isConfirmingReturn}
                  style={styles.returnOtpBtn}
                >
                  {isConfirmingReturn ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={styles.returnOtpBtnText}>تأكيد التسليم</Text>
                  )}
                </TouchableOpacity>
              </View>
              {returnOtpError ? (
                <Text style={{ fontSize: 12, color: theme.error, textAlign: 'right' }}>
                  {returnOtpError}
                </Text>
              ) : null}
            </View>
          )}
        </View>
      )}

      {/* Privacy-safe batch delivery notice */}
      {Boolean(order.delivery_info?.stops_ahead && order.delivery_info.stops_ahead > 0) && (
        <View style={styles.batchBanner}>
          <Bike size={16} color="#B45309" />
          <Text style={styles.batchBannerText}>
            {order.delivery_info?.batch_delivery_message ||
              'الكابتن في طريقه لتسليم طلب قريب أولاً ثم سيتجه إليك مباشرة.'}
          </Text>
        </View>
      )}

      {/* Connected 4-Step Vertical Progress Timeline */}
      {!isCancelled && (
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
          <View style={styles.statusBannerRow}>
            <MapRadarSvg size={17} color={theme.primary} />
            <Text style={[styles.cardTitle, { color: theme.text }]}>{statusLabel}</Text>
          </View>

          <View style={styles.timeline}>
            {TIMELINE_STEPS.map((st, idx) => {
              const done = idx < activeStepIdx || isDelivered;
              const current = idx === activeStepIdx && !isDelivered;
              const isLast = idx === TIMELINE_STEPS.length - 1;
              return (
                <View key={st.key} style={styles.stepRow}>
                  <View style={styles.stepRail}>
                    {done ? (
                      <View style={styles.stepNodeDone}>
                        <Check size={12} color="#FFFFFF" strokeWidth={3} />
                      </View>
                    ) : current ? (
                      <View style={[styles.stepNodeActiveOuter, { backgroundColor: `${theme.primary}20` }]}>
                        <View style={[styles.stepNodeActiveInner, { backgroundColor: theme.primary }]} />
                      </View>
                    ) : (
                      <View
                        style={[
                          styles.stepNodePending,
                          { borderColor: theme.borderSubtle, backgroundColor: theme.card },
                        ]}
                      />
                    )}
                    {!isLast && (
                      <View
                        style={[
                          styles.stepLine,
                          { backgroundColor: done ? '#10B981' : theme.borderSubtle },
                        ]}
                      />
                    )}
                  </View>
                  <View style={[styles.stepBody, isLast && { paddingBottom: 0 }]}>
                    <Text
                      style={[
                        styles.stepLabel,
                        { color: done || current ? theme.text : theme.textMuted },
                      ]}
                    >
                      {st.label}
                    </Text>
                    {(current || (done && isLast)) && (
                      <Text style={[styles.stepSub, { color: theme.textSecondary }]}>{st.sub}</Text>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      )}

      {/* Captain Contact Card */}
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
        {order.delivery_info?.driver_name ? (
          <View style={styles.driverRow}>
            <View style={styles.driverActions}>
              <TouchableOpacity
                onPress={() => handleCall(order.delivery_info?.driver_phone)}
                style={[styles.callBtn, { backgroundColor: theme.primary }]}
              >
                <PhoneCallSvg size={15} color="#FFFFFF" />
                <Text style={styles.callBtnText}>اتصال</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => handleWhatsApp(order.delivery_info?.driver_phone)}
                style={styles.waBtn}
              >
                <WhatsAppSvg size={16} color="#059669" />
              </TouchableOpacity>
            </View>
            <View style={styles.driverInfo}>
              <Text style={[styles.driverRole, { color: theme.textMuted }]}>كابتن التوصيل</Text>
              <Text style={[styles.driverName, { color: theme.text }]} numberOfLines={1}>
                {order.delivery_info.driver_name}
              </Text>
            </View>
            <View style={[styles.iconBox, { backgroundColor: theme.primaryLight }]}>
              <Bike size={20} color={theme.primary} />
            </View>
          </View>
        ) : (
          <View style={styles.driverRow}>
            <View style={styles.driverInfo}>
              <Text style={[styles.driverName, { color: theme.text }]}>كابتن التوصيل</Text>
              <Text style={[styles.driverRole, { color: theme.textSecondary }]}>
                جارٍ إسناد الطلب لأقرب كابتن متاح...
              </Text>
            </View>
            <View style={[styles.iconBox, { backgroundColor: theme.surfaceSecondary }]}>
              <Clock size={20} color={theme.primary} />
            </View>
          </View>
        )}
      </View>

      {/* Store + Address + Total Quick Card */}
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.borderSubtle, gap: 10 }]}>
        <View style={styles.metaLine}>
          <Text style={[styles.metaStoreName, { color: theme.text }]}>{order.restaurant_name}</Text>
          <Store size={16} color={theme.primary} />
        </View>
        {order.delivery_address_snapshot?.street ? (
          <View style={styles.metaLine}>
            <Text style={[styles.metaAddr, { color: theme.textSecondary }]} numberOfLines={2}>
              {order.delivery_address_snapshot.street}
            </Text>
            <MapPin size={15} color="#059669" />
          </View>
        ) : null}
        <View style={[styles.totalDivider, { borderTopColor: theme.borderSubtle }]}>
          <Text style={[styles.totalVal, { color: theme.primary }]}>
            {formatCurrency(order.total_amount)}
          </Text>
          <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>الإجمالي النهائي</Text>
        </View>
      </View>

      {/* Bottom Action Row: Full Invoice + Support */}
      <View style={styles.bottomActionsRow}>
        <TouchableOpacity
          onPress={() => router.push(`/order/${order.id}` as any)}
          style={[styles.outlineActionBtn, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}
        >
          <Receipt size={16} color={theme.primary} />
          <Text style={[styles.outlineActionText, { color: theme.text }]}>الفاتورة الكاملة</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => router.push('/help' as any)}
          style={[styles.outlineActionBtn, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}
        >
          <HelpCircle size={16} color={theme.textSecondary} />
          <Text style={[styles.outlineActionText, { color: theme.text }]}>الدعم الفني</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top', 'bottom']}>
      {/* Compact Clean Header */}
      <View style={[styles.header, { backgroundColor: theme.card, borderBottomColor: theme.borderSubtle }]}>
        <View
          style={[
            styles.liveChip,
            {
              backgroundColor: isDelivered
                ? theme.isDark
                  ? '#064E3B'
                  : '#ECFDF5'
                : theme.isDark
                ? '#831843'
                : theme.primaryLight,
            },
          ]}
        >
          <View
            style={[
              styles.liveDot,
              { backgroundColor: isDelivered ? '#10B981' : theme.primary },
            ]}
          />
          <Text
            style={[
              styles.liveChipText,
              { color: isDelivered ? '#10B981' : theme.primary },
            ]}
          >
            {isDelivered ? 'مكتمل' : liveDriverLoc ? 'مباشر' : 'متصل'}
          </Text>
        </View>

        <View style={styles.headerTitles}>
          <Text style={[styles.headerTitle, { color: theme.text }]} numberOfLines={1}>
            تتبع الطلب المباشر
          </Text>
          <Text style={[styles.headerSub, { color: theme.textSecondary }]} numberOfLines={1}>
            {order.restaurant_name} · #{order.order_number}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace(`/order/${order.id}` as any))}
          style={[styles.backBtn, { backgroundColor: theme.surfaceSecondary }]}
          accessibilityLabel="رجوع"
        >
          <BackArrowSvg size={20} color={theme.text} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, isWide && styles.scrollContentWide]}
        showsVerticalScrollIndicator={false}
      >
        {isWide ? (
          <View style={styles.wideGrid}>
            <View style={styles.wideMapCol}>{mapSection}</View>
            <View style={styles.wideDetailsCol}>{detailsSection}</View>
          </View>
        ) : (
          <View style={styles.mobileStack}>
            {mapSection}
            {detailsSection}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  centeredScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  loadingText: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_500Medium',
  },
  errorIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorTitle: {
    fontSize: 18,
    fontFamily: 'Tajawal_800ExtraBold',
  },
  errorSub: {
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'center',
  },
  retryBtn: {
    paddingHorizontal: 24,
    paddingVertical: 11,
    borderRadius: 12,
    marginTop: 6,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitles: {
    flex: 1,
    alignItems: 'flex-end',
  },
  headerTitle: {
    fontSize: 16,
    fontFamily: 'Tajawal_800ExtraBold',
  },
  headerSub: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_500Medium',
    marginTop: 1,
  },
  liveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  liveChipText: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_700Bold',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  scrollContentWide: {
    maxWidth: 1100,
    width: '100%',
    alignSelf: 'center',
    padding: 24,
  },
  mobileStack: {
    gap: 14,
  },
  wideGrid: {
    flexDirection: 'row-reverse',
    gap: 20,
    alignItems: 'flex-start',
  },
  wideMapCol: {
    flex: 7,
  },
  wideDetailsCol: {
    flex: 5,
  },
  detailsStack: {
    gap: 12,
  },
  mapCard: {
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
    position: 'relative',
  },
  floatingGmapsPill: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    zIndex: 1000,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 10,
  },
  floatingGmapsText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 15,
  },
  cardTitle: {
    fontSize: 14,
    fontFamily: 'Tajawal_800ExtraBold',
    textAlign: 'right',
    flexShrink: 1,
  },
  externalFallbackRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
  },
  externalFallbackText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  externalFallbackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
  },
  externalFallbackBtnText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  progressHeaderRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  progressDir: {
    fontSize: 13,
    fontFamily: 'Tajawal_800ExtraBold',
  },
  progressDist: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_700Bold',
  },
  progressTrack: {
    height: 7,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  otpCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
  },
  otpBadge: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 12,
  },
  otpBadgeText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: 'Tajawal_800ExtraBold',
    letterSpacing: 3,
  },
  otpTextCol: {
    flex: 1,
    alignItems: 'flex-end',
  },
  otpTitle: {
    fontSize: 13,
    fontFamily: 'Tajawal_800ExtraBold',
  },
  otpSub: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_500Medium',
    marginTop: 2,
    textAlign: 'right',
  },
  helperText: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
    lineHeight: 18,
  },
  returnOtpRow: {
    flexDirection: 'row-reverse',
    gap: 8,
    alignItems: 'center',
  },
  returnOtpInput: {
    width: 108,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    textAlign: 'center',
    fontSize: 16,
    fontFamily: 'Tajawal_800ExtraBold',
    letterSpacing: 4,
  },
  returnOtpBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#EA580C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  returnOtpBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontFamily: 'Tajawal_700Bold',
  },
  batchBanner: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.28)',
  },
  batchBannerText: {
    flex: 1,
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
    color: '#92400E',
    textAlign: 'right',
    lineHeight: 18,
  },
  statusBannerRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  timeline: {
    gap: 0,
  },
  stepRow: {
    flexDirection: 'row-reverse',
    alignItems: 'stretch',
    gap: 12,
  },
  stepRail: {
    width: 22,
    alignItems: 'center',
  },
  stepNodeDone: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepNodeActiveOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNodeActiveInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  stepNodePending: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    marginTop: 2,
  },
  stepLine: {
    width: 1.5,
    flex: 1,
    minHeight: 20,
    marginVertical: 4,
  },
  stepBody: {
    flex: 1,
    paddingBottom: 16,
    alignItems: 'flex-end',
  },
  stepLabel: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'right',
  },
  stepSub: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_400Regular',
    marginTop: 2,
    textAlign: 'right',
  },
  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverInfo: {
    flex: 1,
    alignItems: 'flex-end',
  },
  driverRole: {
    fontSize: 11,
    fontFamily: 'Tajawal_500Medium',
  },
  driverName: {
    fontSize: 14,
    fontFamily: 'Tajawal_800ExtraBold',
  },
  driverActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  callBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 10,
  },
  callBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  waBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(5, 150, 105, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  metaStoreName: {
    fontSize: 14,
    fontFamily: 'Tajawal_800ExtraBold',
  },
  metaAddr: {
    flex: 1,
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  totalDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  totalLabel: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
  },
  totalVal: {
    fontSize: 16,
    fontFamily: 'Tajawal_800ExtraBold',
  },
  bottomActionsRow: {
    flexDirection: 'row-reverse',
    gap: 10,
  },
  outlineActionBtn: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  outlineActionText: {
    fontSize: 12.5,
    fontFamily: 'Tajawal_700Bold',
  },
});
