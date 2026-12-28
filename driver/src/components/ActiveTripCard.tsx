import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Linking,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { DeliveryTrip, useTripStore } from '../store/tripStore';
import { AssistanceRequestModal } from './AssistanceRequestModal';
import { QuickChatModal } from './trip/QuickChatModal';
import { ContactlessPodModal } from './trip/ContactlessPodModal';
import { api } from '../services/api';
import {
  appendMediaToFormData,
  capturePhotoCrossPlatform,
  PickedMedia,
} from '../utils/mediaPicker';
import { normalizeMediaUrl } from '../utils/media';
import { formatEGP, formatDistanceKm } from '../utils/currency';
import { useSupportStore } from '../store/supportStore';
import { useThemeStore } from '../store/themeStore';
import { useLiveMapConfig } from '../utils/leafletLoader';
import { openExternalNavigation, openFullRoutePreview, NavigationApp } from '../utils/navigation';
import { Fonts, Radius, Spacing } from '../constants/theme';
import {
  Phone,
  MessageCircle,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  PackageCheck,
  Banknote,
  Headphones,
  X,
  Camera,
  MessageSquare,
  Store,
  User,
  Navigation,
  Wallet,
  Receipt,
  Users,
  Crown,
  Clock,
  Check,
} from 'lucide-react-native';

interface ActiveTripCardProps {
  trip: DeliveryTrip;
  onClose?: () => void;
  fullPage?: boolean;
  driverLocation?: { latitude: number; longitude: number } | null;
}

export const ActiveTripCard: React.FC<ActiveTripCardProps> = React.memo(
  ({ trip, onClose, fullPage = false, driverLocation = null }) => {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const preferredNavApp = useThemeStore((s) => s.preferredNavApp);
  const mapConfig = useLiveMapConfig();
  const resolvedNavApp: NavigationApp =
    preferredNavApp === 'default' ? (mapConfig.driver_default_nav_app || 'google') : preferredNavApp;
  const showExternalNavBtn = mapConfig.driver_show_external_nav_btn !== false;

  const pickupTrip = useTripStore((s) => s.pickupTrip);
  const verifyOtpAndComplete = useTripStore((s) => s.verifyOtpAndComplete);
  const fetchCurrentTrip = useTripStore((s) => s.fetchCurrentTrip);
  const fetchAnalytics = useTripStore((s) => s.fetchAnalytics);
  const requestAssistance = useTripStore((s) => s.requestAssistance);
  const updateAssistantStatus = useTripStore((s) => s.updateAssistantStatus);
  const isActionLoading = useTripStore((s) => s.isActionLoading);
  const currentRoute = useTripStore((s) => s.currentRoute);

  const tickets = useSupportStore((s) => s.tickets);
  const createTicket = useSupportStore((s) => s.createTicket);

  const [isOpeningSupport, setIsOpeningSupport] = useState(false);
  const [showQuickChatModal, setShowQuickChatModal] = useState(false);
  const [showContactlessModal, setShowContactlessModal] = useState(false);
  const [showAssistModal, setShowAssistModal] = useState(false);
  const [isSubmittingContactless, setIsSubmittingContactless] = useState(false);

  const [localPhase, setLocalPhase] = useState<'TO_STORE' | 'AT_STORE' | 'TO_CUST' | 'AT_CUST'>(() => {
    if (trip.status === 'ACCEPTED') return 'TO_STORE';
    if (trip.status === 'ARRIVED_AT_STORE') return 'AT_STORE';
    if (trip.status === 'PICKED_UP') return 'TO_CUST';
    if (trip.status === 'ARRIVED_AT_CUSTOMER') return 'AT_CUST';
    return 'TO_STORE';
  });

  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [pickupPhoto, setPickupPhoto] = useState<PickedMedia | null>(null);
  const [pickupPhotoError, setPickupPhotoError] = useState<string | null>(null);
  const [deliveryPhoto, setDeliveryPhoto] = useState<PickedMedia | null>(null);
  const [storeSettleOtp, setStoreSettleOtp] = useState('');
  const [storeSettleError, setStoreSettleError] = useState<string | null>(null);
  const [isSettlingStore, setIsSettlingStore] = useState(false);
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [isCollapsed, setIsCollapsed] = useState(false);

  useEffect(() => {
    setPickupPhoto(null);
    setPickupPhotoError(null);
    setDeliveryPhoto(null);
    setOtpInput('');
    setOtpError(null);
    setCheckedItems({});
  }, [trip.id]);

  const restaurantLogoUrl = normalizeMediaUrl(
    trip.restaurant?.logo || (trip as any).restaurant_logo
  );

  const handleSendCannedMessage = useCallback(
    (msg: string) => {
      setShowQuickChatModal(false);
      const phone = trip.customer?.phone_number || (trip as any).customer_phone;
      if (phone) {
        const cleanPhone = phone.replace(/[^0-9]/g, '');
        const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
        Linking.openURL(url).catch(() => {
          Linking.openURL(`sms:${phone}?body=${encodeURIComponent(msg)}`);
        });
      }
    },
    [trip.customer?.phone_number, (trip as any).customer_phone]
  );

  const handleConfirmContactless = useCallback(
    async (photo: PickedMedia, note: string) => {
      setIsSubmittingContactless(true);
      try {
        const formData = new FormData();
        formData.append('is_contactless', 'true');
        formData.append('note', note || 'تسليم بدون تواصل مع إثبات بالصورة عند الباب');
        await appendMediaToFormData(formData, 'pod_photo', photo);
        const res = await api.post(`/api/v1/driver/trips/${trip.id}/verify-otp/`, formData);
        if (res.data?.trip || !res.error) {
          setShowContactlessModal(false);
          await Promise.all([fetchCurrentTrip(), fetchAnalytics()]);
        } else {
          Alert.alert('تنبيه', res.error || 'تعذر إتمام التسليم بدون تواصل');
        }
      } catch {
        Alert.alert('تنبيه', 'تعذر إتمام التسليم بدون تواصل');
      } finally {
        setIsSubmittingContactless(false);
      }
    },
    [trip.id, fetchCurrentTrip, fetchAnalytics]
  );

  const handleOpenOrderSupport = useCallback(async () => {
    setIsOpeningSupport(true);
    try {
      const existing = tickets.find(
        (t) =>
          (t.order === trip.order_id || t.order_number === trip.order_number) &&
          (t.status === 'OPEN' || t.status === 'IN_PROGRESS' || t.status === 'WAITING_USER')
      );

      if (existing) {
        setIsOpeningSupport(false);
        router.push(`/support/${existing.id}` as any);
        return;
      }

      const newTicket = await createTicket({
        subject: `مساعدة عاجلة في الطلب #${trip.order_number}`,
        category: 'ORDER_ISSUE',
        order_id: trip.order_id || trip.id,
        initial_message: `مرحباً، أحتاج مساعدة عاجلة من فريق الدعم بخصوص الطلب #${trip.order_number}`,
      });

      setIsOpeningSupport(false);
      if (newTicket) {
        router.push(`/support/${newTicket.id}` as any);
      } else {
        router.push('/support' as any);
      }
    } catch {
      setIsOpeningSupport(false);
      router.push('/support' as any);
    }
  }, [tickets, trip.order_id, trip.order_number, trip.id, createTicket, router]);

  const handleCapturePickupPhoto = async () => {
    const media = await capturePhotoCrossPlatform();
    if (!media) {
      Alert.alert('الكاميرا', 'يرجى السماح بصلاحية الكاميرا لتصوير الطلب قبل الاستلام');
      return;
    }
    setPickupPhoto(media);
    setPickupPhotoError(null);
  };

  const handleCaptureDeliveryPhoto = async () => {
    const media = await capturePhotoCrossPlatform();
    if (!media) {
      Alert.alert('الكاميرا', 'يرجى السماح بصلاحية الكاميرا لتصوير الطلب عند التسليم');
      return;
    }
    setDeliveryPhoto(media);
    setOtpError(null);
  };

  const toggleItemCheck = (key: string) => {
    setCheckedItems((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCall = (phone?: string) => {
    if (phone) {
      Linking.openURL(`tel:${phone}`);
    }
  };

  const handleWhatsApp = (phone?: string) => {
    if (phone) {
      const cleanPhone = phone.replace(/[^0-9]/g, '');
      Linking.openURL(`https://wa.me/${cleanPhone}`);
    }
  };

  const handlePickup = async () => {
    if (!pickupPhoto) {
      setPickupPhotoError('يجب تصوير الطلب من المطعم قبل تأكيد الاستلام');
      return;
    }
    setPickupPhotoError(null);
    const result = await pickupTrip(trip.id, pickupPhoto);
    if (result.success) {
      setLocalPhase('TO_CUST');
    } else {
      setPickupPhotoError(result.error || 'تعذر تأكيد استلام الطلب بالصورة');
    }
  };

  const handleCompleteOtp = async () => {
    if (!deliveryPhoto) {
      setOtpError('يجب تصوير الطلب عند التسليم للعميل أولاً');
      return;
    }
    if (otpInput.length < 4) {
      setOtpError('الرجاء إدخال رمز التحقق المكون من 4 أرقام');
      return;
    }
    setOtpError(null);
    const result = await verifyOtpAndComplete(trip.id, otpInput, deliveryPhoto);
    if (!result.success) {
      setOtpError(result.error || 'رمز التحقق غير صحيح، يرجى سؤال العميل مجدداً');
    }
  };

  const getPhaseBadge = () => {
    switch (localPhase) {
      case 'TO_STORE':
        return { label: 'في الطريق إلى المطعم', color: colors.primary };
      case 'AT_STORE':
        return { label: 'داخل المطعم - استلام الطلب', color: colors.secondary };
      case 'TO_CUST':
        return { label: 'في الطريق إلى العميل', color: colors.primary };
      case 'AT_CUST':
        return { label: 'عند العميل - تأكيد التسليم', color: colors.success };
    }
  };

  const badge = getPhaseBadge();
  const routeDistance = currentRoute?.distance_km ?? trip.distance_km ?? 0;

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.card },
        isCollapsed && styles.cardCollapsed,
      ]}
    >
      {/* Top Status Bar */}
      <View
        style={[
          styles.topBar,
          { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
        ]}
      >
        <View style={styles.topBarRight}>
          <View style={[styles.badge, { backgroundColor: badge.color }]}>
            <Text style={[styles.badgeText, { color: colors.white, fontFamily: Fonts.bold }]} numberOfLines={1}>
              {badge.label}
            </Text>
          </View>
          <Text
            style={[styles.orderNum, { color: colors.text, fontFamily: Fonts.bold }]}
            numberOfLines={1}
            ellipsizeMode="middle"
          >
            #{trip.order_number}
          </Text>
        </View>

        <View style={styles.topBarLeft}>
          {onClose ? (
            <TouchableOpacity
              onPress={onClose}
              hitSlop={6}
              style={[styles.closeIconBox, { backgroundColor: colors.surface }]}
              accessibilityLabel="إغلاق اللوحة الجانبية"
            >
              <X size={20} color={colors.text} />
            </TouchableOpacity>
          ) : !fullPage ? (
            <TouchableOpacity
              onPress={() => setIsCollapsed((prev) => !prev)}
              hitSlop={6}
              style={[styles.collapseIconBox, { backgroundColor: colors.surface }]}
              accessibilityLabel={isCollapsed ? 'توسيع البطاقة' : 'تصغير البطاقة'}
            >
              {isCollapsed ? (
                <ChevronUp size={18} color={colors.text} />
              ) : (
                <ChevronDown size={18} color={colors.text} />
              )}
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Body content */}
      {!isCollapsed && (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          style={styles.scrollBody}
        >
          {/* 1. Trip & Financial Summary */}
          <View style={styles.sectionBlock}>
            <View style={styles.metricsRow}>
              <View style={styles.metricItem}>
                <View style={styles.metricLabelRow}>
                  <Navigation size={13} color={colors.primary} />
                  <Text style={[styles.metricLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                    المسافة
                  </Text>
                </View>
                <Text style={[styles.metricValue, { color: colors.text, fontFamily: Fonts.bold }]}>
                  {formatDistanceKm(routeDistance)}
                  {currentRoute?.duration_minutes ? ` · ${Math.round(currentRoute.duration_minutes)} د` : ''}
                </Text>
              </View>

              <View style={[styles.verticalHairline, { backgroundColor: colors.border }]} />

              <View style={styles.metricItem}>
                <View style={styles.metricLabelRow}>
                  <Wallet size={13} color={colors.success} />
                  <Text style={[styles.metricLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                    {trip.hide_payout ? 'نظام التسوية' : 'أرباحك عن الرحلة (لمحفظتك)'}
                  </Text>
                </View>
                <Text style={[styles.metricValue, { color: colors.success, fontFamily: Fonts.bold }]}>
                  {trip.hide_payout ? 'حساب المكتب' : formatEGP(trip.driver_earnings)}
                </Text>
              </View>

              <View style={[styles.verticalHairline, { backgroundColor: colors.border }]} />

              <View style={styles.metricItem}>
                <View style={styles.metricLabelRow}>
                  <Banknote size={13} color={trip.payment_method === 'COD' ? colors.warning : colors.primary} />
                  <Text style={[styles.metricLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                    {trip.payment_method === 'COD' ? 'المطلوب تحصيله (كاش)' : 'مدفوع إلكترونياً'}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.metricValue,
                    { color: trip.payment_method === 'COD' ? colors.warning : colors.text, fontFamily: Fonts.bold },
                  ]}
                >
                  {formatEGP(
                    trip.payment_method === 'COD'
                      ? (trip.cash_to_collect || trip.total_amount)
                      : trip.total_amount
                  )}
                </Text>
              </View>
            </View>
          </View>

          <View style={[styles.hairlineDivider, { backgroundColor: colors.border }]} />

          {/* 1.5 Full-Page External Navigation CTA Bar (when in-app map is disabled) */}
          {fullPage && showExternalNavBtn && (() => {
            const rLat = Number(trip.restaurant?.latitude ?? (trip as any).restaurant_latitude);
            const rLng = Number(trip.restaurant?.longitude ?? (trip as any).restaurant_longitude);
            const cLat = Number(trip.delivery_address?.latitude ?? (trip as any).delivery_address_latitude);
            const cLng = Number(trip.delivery_address?.longitude ?? (trip as any).delivery_address_longitude);
            const isToStore = localPhase === 'TO_STORE' || localPhase === 'AT_STORE';
            const targetLat = isToStore ? rLat : cLat;
            const targetLng = isToStore ? rLng : cLng;
            const targetLabel = isToStore
              ? trip.restaurant?.name || (trip as any).restaurant_name || 'المطعم'
              : trip.customer
              ? `${trip.customer.first_name || ''} ${trip.customer.last_name || ''}`.trim() || 'العميل'
              : (trip as any).customer_name || 'العميل';
            const hasTarget = Number.isFinite(targetLat) && Number.isFinite(targetLng) && Boolean(targetLat && targetLng);
            const hasBoth =
              Number.isFinite(rLat) && Number.isFinite(rLng) && Boolean(rLat && rLng) &&
              Number.isFinite(cLat) && Number.isFinite(cLng) && Boolean(cLat && cLng);
            if (!hasTarget) return null;
            const appLabel =
              resolvedNavApp === 'waze' ? 'Waze' : resolvedNavApp === 'apple' ? 'Apple Maps' : 'خرائط Google';
            return (
              <>
                <View style={[styles.sectionBlock, { flexDirection: 'row-reverse', gap: 8 }]}>
                  <TouchableOpacity
                    onPress={() => openExternalNavigation(targetLat, targetLng, targetLabel, resolvedNavApp)}
                    activeOpacity={0.85}
                    style={{
                      flex: 1,
                      flexDirection: 'row-reverse',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                      backgroundColor: '#1A73E8',
                      paddingVertical: 11,
                      paddingHorizontal: 14,
                      borderRadius: Radius.lg,
                    }}
                  >
                    <Navigation size={16} color="#FFFFFF" />
                    <Text style={{ color: '#FFFFFF', fontSize: 13, fontFamily: Fonts.bold }}>
                      بدء الملاحة ({appLabel})
                    </Text>
                  </TouchableOpacity>
                  {hasBoth ? (
                    <TouchableOpacity
                      onPress={() =>
                        openFullRoutePreview({
                          origin:
                            driverLocation && Number.isFinite(driverLocation.latitude)
                              ? driverLocation
                              : null,
                          waypoint: isToStore ? { latitude: rLat, longitude: rLng } : null,
                          destination: { latitude: cLat, longitude: cLng },
                        })
                      }
                      activeOpacity={0.85}
                      style={{
                        flexDirection: 'row-reverse',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 5,
                        backgroundColor: colors.surface,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: colors.border,
                        paddingVertical: 11,
                        paddingHorizontal: 12,
                        borderRadius: Radius.lg,
                      }}
                    >
                      <Text style={{ color: colors.text, fontSize: 12, fontFamily: Fonts.bold }}>
                        كامل المسار
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
                <View style={[styles.hairlineDivider, { backgroundColor: colors.border }]} />
              </>
            );
          })()}

          {/* 2. Restaurant (Pickup) Details */}
          <View style={styles.sectionBlock}>
            <View style={styles.infoRow}>
              <View style={styles.storeIdentityRow}>
                {restaurantLogoUrl ? (
                  <Image
                    source={{ uri: restaurantLogoUrl }}
                    style={[styles.storeLogoImg, { borderColor: colors.border, backgroundColor: colors.surface }]}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <View style={[styles.storeLogoFallback, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <Store size={18} color={colors.textSecondary} />
                  </View>
                )}
                <View style={styles.infoTextContainer}>
                  <View style={styles.sectionHeaderRow}>
                    <Store size={14} color={colors.primary} />
                    <Text style={[styles.targetLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                      نقطة الاستلام · المطعم
                    </Text>
                  </View>
                  <Text style={[styles.targetName, { color: colors.text, fontFamily: Fonts.bold }]} numberOfLines={1}>
                    {trip.restaurant?.name || (trip as any).restaurant_name || 'المطعم'}
                  </Text>
                  <Text style={[styles.targetAddress, { color: colors.textSecondary, fontFamily: Fonts.regular }]} numberOfLines={2}>
                    {trip.restaurant?.address_text || (trip as any).restaurant_address || 'العنوان محدد في الخريطة'}
                  </Text>
                </View>
              </View>

              <View style={styles.quickActions}>
                {showExternalNavBtn &&
                Number(trip.restaurant?.latitude ?? (trip as any).restaurant_latitude) &&
                Number(trip.restaurant?.longitude ?? (trip as any).restaurant_longitude) ? (
                  <TouchableOpacity
                    onPress={() => {
                      const lat = Number(trip.restaurant?.latitude ?? (trip as any).restaurant_latitude);
                      const lng = Number(trip.restaurant?.longitude ?? (trip as any).restaurant_longitude);
                      if (Number.isFinite(lat) && Number.isFinite(lng)) {
                        openExternalNavigation(
                          lat,
                          lng,
                          trip.restaurant?.name || (trip as any).restaurant_name || 'المطعم',
                          resolvedNavApp
                        );
                      }
                    }}
                    style={[styles.circleButton, { borderWidth: StyleSheet.hairlineWidth, borderColor: '#1A73E8', backgroundColor: '#EFF6FF' }]}
                    accessibilityLabel="ملاحة إلى المطعم"
                  >
                    <Navigation size={16} color="#1A73E8" />
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  onPress={() => handleCall(trip.restaurant?.phone_number || (trip as any).restaurant_phone)}
                  style={[styles.circleButton, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface }]}
                  accessibilityLabel="الاتصال بالمطعم"
                >
                  <Phone size={16} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleOpenOrderSupport}
                  disabled={isOpeningSupport}
                  style={[styles.circleButton, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface }]}
                  accessibilityLabel="الدعم الفني للطلب"
                >
                  {isOpeningSupport ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Headphones size={16} color={colors.primary} />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>

          <View style={[styles.hairlineDivider, { backgroundColor: colors.border }]} />

          {/* 3. Customer (Dropoff) Details */}
          <View style={styles.sectionBlock}>
            <View style={styles.infoRow}>
              <View style={styles.infoTextContainer}>
                <View style={styles.sectionHeaderRow}>
                  <User size={14} color={colors.secondary} />
                  <Text style={[styles.targetLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                    نقطة التسليم · العميل
                  </Text>
                </View>
                <Text style={[styles.targetName, { color: colors.text, fontFamily: Fonts.bold }]}>
                  {trip.customer
                    ? `${trip.customer.first_name || ''} ${trip.customer.last_name || ''}`.trim() || 'العميل'
                    : ((trip as any).customer_name || 'العميل')}
                </Text>
                <Text style={[styles.targetAddress, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                  {[
                    trip.delivery_address?.title,
                    trip.delivery_address?.street || 'العنوان محدد في الخريطة',
                    trip.delivery_address?.building_number ? `عمارة ${trip.delivery_address.building_number}` : '',
                    trip.delivery_address?.floor ? `طابق ${trip.delivery_address.floor}` : '',
                    trip.delivery_address?.apartment_number ? `شقة ${trip.delivery_address.apartment_number}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                {trip.delivery_address?.delivery_instructions ? (
                  <Text style={[styles.instructions, { color: colors.secondary, fontFamily: Fonts.medium }]}>
                    ملاحظات التوصيل: {trip.delivery_address.delivery_instructions}
                  </Text>
                ) : null}
                {trip.customer_notes ? (
                  <Text style={[styles.instructions, { color: colors.primary, fontFamily: Fonts.medium }]}>
                    ملاحظات الطلب: {trip.customer_notes}
                  </Text>
                ) : null}
              </View>

              <View style={styles.quickActions}>
                {showExternalNavBtn &&
                Number(trip.delivery_address?.latitude ?? (trip as any).delivery_address_latitude) &&
                Number(trip.delivery_address?.longitude ?? (trip as any).delivery_address_longitude) ? (
                  <TouchableOpacity
                    onPress={() => {
                      const lat = Number(trip.delivery_address?.latitude ?? (trip as any).delivery_address_latitude);
                      const lng = Number(trip.delivery_address?.longitude ?? (trip as any).delivery_address_longitude);
                      const cName = trip.customer
                        ? `${trip.customer.first_name || ''} ${trip.customer.last_name || ''}`.trim() || 'العميل'
                        : ((trip as any).customer_name || 'العميل');
                      if (Number.isFinite(lat) && Number.isFinite(lng)) {
                        openExternalNavigation(lat, lng, cName, resolvedNavApp);
                      }
                    }}
                    style={[styles.circleButton, { borderWidth: StyleSheet.hairlineWidth, borderColor: '#1A73E8', backgroundColor: '#EFF6FF' }]}
                    accessibilityLabel="ملاحة إلى العميل"
                  >
                    <Navigation size={16} color="#1A73E8" />
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  onPress={() => setShowQuickChatModal(true)}
                  style={[styles.circleButton, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface }]}
                  accessibilityLabel="رسائل سريعة للعميل"
                >
                  <MessageSquare size={16} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleCall(trip.customer?.phone_number || (trip as any).customer_phone)}
                  style={[styles.circleButton, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface }]}
                  accessibilityLabel="الاتصال بالعميل"
                >
                  <Phone size={16} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleWhatsApp(trip.customer?.phone_number || (trip as any).customer_phone)}
                  style={[styles.circleButton, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface }]}
                  accessibilityLabel="واتساب العميل"
                >
                  <MessageCircle size={16} color={colors.success} />
                </TouchableOpacity>
              </View>
            </View>
          </View>

          <View style={[styles.hairlineDivider, { backgroundColor: colors.border }]} />

          {/* 4. Order Items & Total */}
          <View style={styles.sectionBlock}>
            <View style={[styles.sectionHeaderRow, { justifyContent: 'space-between', marginBottom: 4 }]}>
              <Text style={[styles.totalValue, { color: colors.text, fontFamily: Fonts.bold }]}>
                الإجمالي: {formatEGP(trip.total_amount)}
              </Text>
              <View style={styles.sectionHeaderRow}>
                <Receipt size={14} color={colors.primary} />
                <Text style={[styles.targetLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                  أصناف الطلب ({(trip.items || []).length})
                </Text>
              </View>
            </View>

            {(trip.items || []).map((item, idx) => {
              const itemKey = String(item.id || idx);
              const isChecked = !!checkedItems[itemKey];
              return (
                <TouchableOpacity
                  key={itemKey}
                  onPress={() => toggleItemCheck(itemKey)}
                  activeOpacity={0.7}
                  style={[
                    styles.itemRow,
                    idx < (trip.items || []).length - 1 && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.itemQuantityBadge}>
                    <Text style={[styles.itemQty, { color: colors.primary, fontFamily: Fonts.bold }]}>
                      {item.quantity}x
                    </Text>
                  </View>
                  <View style={styles.itemTextContainer}>
                    <Text
                      style={[
                        styles.itemName,
                        { color: colors.text, fontFamily: Fonts.medium },
                        isChecked && styles.strikethrough,
                      ]}
                    >
                      {item.name}
                    </Text>
                    {item.modifiers && item.modifiers.length > 0 ? (
                      <Text style={[styles.itemSubText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                        {item.modifiers.map((m) => m.name).join('، ')}
                      </Text>
                    ) : null}
                    {item.notes ? (
                      <Text style={[styles.itemSubText, { color: colors.secondary, fontFamily: Fonts.regular }]}>
                        ملاحظة: {item.notes}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={[styles.itemPriceText, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                    {formatEGP(item.total_price)}
                  </Text>
                  <CheckCircle2
                    size={19}
                    color={isChecked ? colors.success : colors.border}
                    fill={isChecked ? colors.successLight : 'transparent'}
                  />
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={[styles.hairlineDivider, { backgroundColor: colors.border }]} />

          {/* 4.5 Team & Assistance Section */}
          {trip.team_role === 'ASSISTANT' && trip.assistant_assignment ? (
            <View
              style={[
                styles.sectionBlock,
                styles.assistantBanner,
                {
                  backgroundColor: colors.infoLight,
                  borderColor: colors.infoBorder,
                },
              ]}
            >
              <View style={styles.inlineIconTitleRow}>
                <Users size={15} color={colors.info} />
                <Text style={{ color: colors.info, fontFamily: Fonts.extraBold, fontSize: 13, textAlign: 'right' }}>
                  أنت مساعد في هذه الرحلة (أوردر كبير)
                </Text>
              </View>
              <Text style={{ color: colors.text, fontFamily: Fonts.medium, fontSize: 12, textAlign: 'right', marginBottom: 8 }}>
                قائد الرحلة: {trip.leader?.name || 'القائد'} · أجرك: {formatEGP(trip.assistant_assignment.assistant_fee)}
                {'\n'}القائد فقط مسؤول عن استلام الكاش وإدخال كود التسليم (OTP).
              </Text>
              <View style={styles.actionRowReverse}>
                {trip.leader?.phone_number ? (
                  <TouchableOpacity
                    onPress={() => handleCall(trip.leader?.phone_number)}
                    style={[
                      styles.circleButton,
                      { borderWidth: 1, borderColor: colors.infoBorder, backgroundColor: colors.card },
                    ]}
                    accessibilityLabel="الاتصال بقائد الرحلة"
                  >
                    <Phone size={16} color={colors.info} />
                  </TouchableOpacity>
                ) : null}
                {trip.assistant_assignment.status === 'ACCEPTED' && (
                  <TouchableOpacity
                    disabled={isActionLoading}
                    onPress={() => updateAssistantStatus(trip.assistant_assignment!.id, 'ARRIVED_AT_STORE')}
                    style={[styles.primaryActionBtn, { flex: 1, backgroundColor: colors.info }]}
                  >
                    <Text style={[styles.primaryActionBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                      وصلت إلى المتجر
                    </Text>
                  </TouchableOpacity>
                )}
                {trip.assistant_assignment.status === 'ARRIVED_AT_STORE' && (
                  <TouchableOpacity
                    disabled={isActionLoading}
                    onPress={() => updateAssistantStatus(trip.assistant_assignment!.id, 'PICKED_UP')}
                    style={[styles.primaryActionBtn, { flex: 1, backgroundColor: colors.info }]}
                  >
                    <Text style={[styles.primaryActionBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                      استلمت جزئي وفي الطريق للعميل
                    </Text>
                  </TouchableOpacity>
                )}
                {trip.assistant_assignment.status === 'PICKED_UP' && (
                  <TouchableOpacity
                    disabled={isActionLoading}
                    onPress={async () => {
                      const res = await updateAssistantStatus(trip.assistant_assignment!.id, 'DELIVERED');
                      if (res.success) {
                        Alert.alert('تم التسليم', 'تم تأكيد تسليم جزئك بنجاح وإضافة أجرك لمحفظتك.');
                      } else if (res.error) {
                        Alert.alert('تنبيه', res.error);
                      }
                    }}
                    style={[styles.primaryActionBtn, { flex: 1, backgroundColor: colors.success }]}
                  >
                    <Text style={[styles.primaryActionBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                      تم تسليم جزئي للعميل
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ) : (
            <>
              {(trip.is_large_order ||
                (trip.assistants && trip.assistants.length > 0) ||
                trip.status === 'ACCEPTED' ||
                trip.status === 'ARRIVED_AT_STORE') && (
                <View style={[styles.sectionBlock, { gap: 8, paddingVertical: 8 }]}>
                  <View style={styles.teamHeaderRow}>
                    <View style={styles.inlineIconTitleRow}>
                      {trip.is_large_order ? (
                        <Crown size={15} color={colors.warning} />
                      ) : (
                        <Users size={15} color={colors.primary} />
                      )}
                      <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 13 }}>
                        {trip.is_large_order ? 'أنت قائد فريق الأوردر الكبير' : 'فريق التوصيل والمساعدة'}
                      </Text>
                    </View>
                    {(trip.status === 'ACCEPTED' || trip.status === 'ARRIVED_AT_STORE') &&
                      trip.latest_assistance_request?.status !== 'PENDING' && (
                        <TouchableOpacity
                          disabled={isActionLoading}
                          onPress={() => setShowAssistModal(true)}
                          style={[
                            styles.assistTriggerBtn,
                            {
                              backgroundColor: colors.infoLight,
                              borderColor: colors.infoBorder,
                            },
                          ]}
                        >
                          <Users size={14} color={colors.info} />
                          <Text style={{ color: colors.info, fontFamily: Fonts.bold, fontSize: 12 }}>
                            طلب مساعدة طيار
                          </Text>
                        </TouchableOpacity>
                      )}
                  </View>

                  {trip.latest_assistance_request && (
                    <View
                      style={[
                        styles.assistStatusCard,
                        {
                          backgroundColor:
                            trip.latest_assistance_request.status === 'APPROVED'
                              ? colors.successLight
                              : trip.latest_assistance_request.status === 'REJECTED'
                              ? colors.dangerLight
                              : colors.warningLight,
                          borderColor:
                            trip.latest_assistance_request.status === 'APPROVED'
                              ? colors.success
                              : trip.latest_assistance_request.status === 'REJECTED'
                              ? colors.danger
                              : colors.warning,
                        },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 12, textAlign: 'right' }}>
                          {trip.latest_assistance_request.status_display} (
                          {trip.latest_assistance_request.approved_count ??
                            trip.latest_assistance_request.requested_count}{' '}
                          طيار)
                        </Text>
                        <Text
                          style={{ color: colors.textSecondary, fontFamily: Fonts.regular, fontSize: 11, textAlign: 'right' }}
                          numberOfLines={2}
                        >
                          {trip.latest_assistance_request.reason}
                        </Text>
                      </View>
                      {trip.latest_assistance_request.ticket_id ? (
                        <TouchableOpacity
                          onPress={() =>
                            router.push(`/support/${trip.latest_assistance_request!.ticket_id}` as any)
                          }
                          style={[styles.supervisorChatBtn, { backgroundColor: colors.info }]}
                        >
                          <MessageCircle size={13} color={colors.white} />
                          <Text style={{ color: colors.white, fontFamily: Fonts.bold, fontSize: 11 }}>
                            محادثة المشرف
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  )}

                  {trip.assistants && trip.assistants.length > 0 ? (
                    <View style={{ gap: 6 }}>
                      {trip.assistants.map((a) => (
                        <View
                          key={a.id}
                          style={[styles.assistantMemberRow, { backgroundColor: colors.surface }]}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 12, textAlign: 'right' }}>
                              مساعد: {a.name}
                            </Text>
                            <Text style={{ color: colors.textSecondary, fontFamily: Fonts.regular, fontSize: 11, textAlign: 'right' }}>
                              {a.status_display}
                            </Text>
                          </View>
                          {a.phone_number ? (
                            <TouchableOpacity
                              onPress={() => handleCall(a.phone_number)}
                              style={[styles.circleButton, { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }]}
                              accessibilityLabel={`الاتصال بالمساعد ${a.name}`}
                            >
                              <Phone size={14} color={colors.primary} />
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      ))}
                    </View>
                  ) : trip.needs_manual_assistant_dispatch ? (
                    <View style={styles.inlineIconTitleRow}>
                      <Clock size={13} color={colors.warning} />
                      <Text style={{ color: colors.warning, fontFamily: Fonts.medium, fontSize: 11, textAlign: 'right' }}>
                        بانتظار تعيين مساعد من غرفة العمليات...
                      </Text>
                    </View>
                  ) : null}
                </View>
              )}

              {/* 5. Current Phase Action (Leader only) */}
              {localPhase === 'TO_STORE' && (
                <TouchableOpacity
                  onPress={() => setLocalPhase('AT_STORE')}
                  style={[styles.primaryActionBtn, { backgroundColor: colors.primary }]}
                >
                  <Text style={[styles.primaryActionBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                    وصلت إلى المطعم
                  </Text>
                </TouchableOpacity>
              )}

              {localPhase === 'AT_STORE' && (
                <View style={styles.phaseContainer}>
                  {trip.pending_store_custody?.has_pending_custody ? (
                    <View
                      style={[
                        styles.custodyWarningBox,
                        {
                          backgroundColor: colors.custodyLight,
                          borderColor: colors.custody,
                        },
                      ]}
                    >
                      <View style={styles.inlineIconTitleRow}>
                        <AlertTriangle size={18} color={colors.custody} />
                        <Text style={{ color: colors.custody, fontFamily: Fonts.extraBold, fontSize: 13, flex: 1, textAlign: 'right' }}>
                          عليك عهدة سابقة لمتجر {trip.pending_store_custody.restaurant_name} ({formatEGP(trip.pending_store_custody.total_amount)})
                        </Text>
                      </View>
                      <Text style={{ color: colors.text, fontFamily: Fonts.regular, fontSize: 12, textAlign: 'right' }}>
                        سلّم العهدة للتاجر وأدخل رمز التسوية (6 أرقام) هنا قبل استلام الطلب الجديد:
                      </Text>
                      <View style={styles.actionRowReverse}>
                        <TextInput
                          value={storeSettleOtp}
                          onChangeText={(t) => {
                            setStoreSettleOtp(t);
                            setStoreSettleError(null);
                          }}
                          placeholder="OTP المتجر"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="number-pad"
                          maxLength={6}
                          textAlign="center"
                          style={[
                            styles.storeSettleInput,
                            {
                              borderColor: storeSettleError ? colors.danger : colors.custodyBorder,
                              backgroundColor: colors.inputBg,
                              color: colors.text,
                              fontFamily: Fonts.extraBold,
                            },
                          ]}
                        />
                        <TouchableOpacity
                          disabled={isSettlingStore}
                          onPress={async () => {
                            if (storeSettleOtp.trim().length < 4) {
                              setStoreSettleError('يرجى إدخال رمز تسوية المتجر');
                              return;
                            }
                            setIsSettlingStore(true);
                            setStoreSettleError(null);
                            const res = await api.post('/api/v1/driver/settlement/verify-otp/', {
                              settlement_id: trip.pending_store_custody?.pending_settlement_id || undefined,
                              restaurant_id: trip.pending_store_custody?.restaurant_id,
                              otp_code: storeSettleOtp.trim(),
                            });
                            setIsSettlingStore(false);
                            if (res.data) {
                              setStoreSettleOtp('');
                              await Promise.all([fetchCurrentTrip(), fetchAnalytics()]);
                              Alert.alert('تمت التسوية', 'تم تسليم العهدة السابقة بنجاح، يمكنك الآن تصوير واستلام الطلب الجديد.');
                            } else {
                              setStoreSettleError(res.error || 'رمز تسوية المتجر غير صحيح');
                            }
                          }}
                          style={[styles.storeSettleBtn, { backgroundColor: colors.custody }]}
                        >
                          {isSettlingStore ? (
                            <ActivityIndicator color={colors.white} />
                          ) : (
                            <Text style={{ color: colors.white, fontFamily: Fonts.bold, fontSize: 12 }}>
                              تأكيد تسليم العهدة
                            </Text>
                          )}
                        </TouchableOpacity>
                      </View>
                      {storeSettleError && (
                        <Text style={{ color: colors.danger, fontFamily: Fonts.medium, fontSize: 11, textAlign: 'right' }}>
                          {storeSettleError}
                        </Text>
                      )}
                    </View>
                  ) : null}

                  <View style={styles.instructionBox}>
                    <PackageCheck size={18} color={colors.primary} />
                    <Text style={[styles.instructionText, { color: colors.text, fontFamily: Fonts.medium }]}>
                      طابق الأصناف أعلاه ورقم الطلب #{trip.order_number} مع فاتورة المطعم ثم صوّر الطلب قبل الاستلام
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={handleCapturePickupPhoto}
                    style={[
                      styles.photoBox,
                      {
                        borderColor: pickupPhoto ? colors.success : pickupPhotoError ? colors.danger : colors.primary,
                        backgroundColor: colors.surface,
                      },
                    ]}
                    activeOpacity={0.8}
                  >
                    {pickupPhoto ? (
                      <View style={styles.capturedPreviewWrap}>
                        <Image
                          source={{ uri: pickupPhoto.uri }}
                          style={styles.capturedPreviewImg}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                        />
                        <View style={styles.capturedLabelRow}>
                          <Check size={15} color={colors.success} />
                          <Text style={[styles.photoBoxSub, { color: colors.success, fontFamily: Fonts.bold }]}>
                            تم التقاط صورة الاستلام (اضغط لإعادة التصوير)
                          </Text>
                        </View>
                      </View>
                    ) : (
                      <>
                        <Camera size={26} color={colors.primary} />
                        <Text style={[styles.photoBoxText, { color: colors.text, fontFamily: Fonts.bold }]}>
                          تصوير الطلب عند الاستلام من المطعم
                        </Text>
                        <Text style={[styles.photoBoxSub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                          صورة إلزامية لإثبات حالة الطلب والفاتورة
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>

                  {pickupPhotoError && (
                    <Text style={[styles.errorText, { color: colors.danger, fontFamily: Fonts.medium, textAlign: 'center' }]}>
                      {pickupPhotoError}
                    </Text>
                  )}

                  <TouchableOpacity
                    onPress={handlePickup}
                    disabled={isActionLoading}
                    style={[
                      styles.primaryActionBtn,
                      { backgroundColor: pickupPhoto ? colors.secondary : colors.textMuted },
                    ]}
                  >
                    {isActionLoading ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <Text style={[styles.primaryActionBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                        استلمت الطلب وبدء التحرك للعميل
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}

              {localPhase === 'TO_CUST' && (
                <TouchableOpacity
                  onPress={() => setLocalPhase('AT_CUST')}
                  style={[styles.primaryActionBtn, { backgroundColor: colors.primary }]}
                >
                  <Text style={[styles.primaryActionBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                    وصلت لموقع العميل
                  </Text>
                </TouchableOpacity>
              )}

              {localPhase === 'AT_CUST' && (
                <View style={styles.phaseContainer}>
                  <TouchableOpacity
                    onPress={handleCaptureDeliveryPhoto}
                    style={[
                      styles.photoBox,
                      {
                        borderColor: deliveryPhoto ? colors.success : colors.primary,
                        backgroundColor: colors.surface,
                      },
                    ]}
                    activeOpacity={0.8}
                  >
                    {deliveryPhoto ? (
                      <View style={styles.capturedPreviewWrap}>
                        <Image
                          source={{ uri: deliveryPhoto.uri }}
                          style={styles.capturedPreviewImg}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                        />
                        <View style={styles.capturedLabelRow}>
                          <Check size={15} color={colors.success} />
                          <Text style={[styles.photoBoxSub, { color: colors.success, fontFamily: Fonts.bold }]}>
                            تم التقاط صورة التسليم (اضغط لإعادة التصوير)
                          </Text>
                        </View>
                      </View>
                    ) : (
                      <>
                        <Camera size={26} color={colors.primary} />
                        <Text style={[styles.photoBoxText, { color: colors.text, fontFamily: Fonts.bold }]}>
                          تصوير الطلب عند التسليم للعميل
                        </Text>
                        <Text style={[styles.photoBoxSub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                          صورة إلزامية مع رمز التأكيد (OTP) لإتمام التسليم
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <View style={styles.otpSection}>
                    <Text style={[styles.otpTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                      رمز تسليم الطلب (OTP)
                    </Text>
                    <Text style={[styles.otpSubtitle, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                      اطلب من العميل إعطائك رمز التأكيد المكون من 4 أرقام
                    </Text>

                    <TextInput
                      style={[
                        styles.otpInput,
                        {
                          backgroundColor: colors.inputBg,
                          borderWidth: otpError ? 1.5 : StyleSheet.hairlineWidth,
                          borderColor: otpError ? colors.danger : colors.border,
                          color: colors.text,
                          fontFamily: Fonts.extraBold,
                        },
                      ]}
                      value={otpInput}
                      onChangeText={(text) => {
                        setOtpInput(text);
                        setOtpError(null);
                      }}
                      placeholder="----"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="number-pad"
                      maxLength={4}
                      textAlign="center"
                    />

                    {otpError && (
                      <Text style={[styles.errorText, { color: colors.danger, fontFamily: Fonts.medium }]}>
                        {otpError}
                      </Text>
                    )}
                  </View>

                  <TouchableOpacity
                    onPress={handleCompleteOtp}
                    disabled={isActionLoading}
                    style={[styles.primaryActionBtn, { backgroundColor: colors.success }]}
                  >
                    {isActionLoading ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <Text style={[styles.primaryActionBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                        تأكيد التسليم وإنهاء الطلب
                      </Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setShowContactlessModal(true)}
                    style={styles.contactlessToggleBtn}
                    activeOpacity={0.7}
                  >
                    <Camera size={16} color={colors.primary} />
                    <Text style={[styles.contactlessToggleText, { color: colors.primary, fontFamily: Fonts.medium }]}>
                      تعذر الحصول على OTP؟ تسليم بدون تواصل بالصورة
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </>
          )}
        </ScrollView>
      )}

      {/* Extracted Modals */}
      <AssistanceRequestModal
        visible={showAssistModal}
        isSubmitting={isActionLoading}
        onClose={() => setShowAssistModal(false)}
        onSubmit={async ({ reason, count, photo }) => {
          const res = await requestAssistance(trip.id, { reason, count, photo });
          setShowAssistModal(false);
          if (res.success && res.ticketId) {
            router.push(`/support/${res.ticketId}` as any);
          } else {
            Alert.alert(res.success ? 'طلب مساعدة' : 'تنبيه', res.message || res.error || '');
          }
        }}
      />

      <QuickChatModal
        visible={showQuickChatModal}
        onClose={() => setShowQuickChatModal(false)}
        onSelectMessage={handleSendCannedMessage}
      />

      <ContactlessPodModal
        visible={showContactlessModal}
        isSubmitting={isActionLoading || isSubmittingContactless}
        onClose={() => setShowContactlessModal(false)}
        onConfirm={handleConfirmContactless}
      />
    </View>
  );
});
ActiveTripCard.displayName = 'ActiveTripCard';

const styles = StyleSheet.create({
  card: {
    flex: 1,
    width: '100%',
  },
  cardCollapsed: {
    flex: 0,
  },
  topBar: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  scrollBody: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.lg,
    gap: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  hairlineDivider: {
    height: StyleSheet.hairlineWidth,
    width: '100%',
  },
  topBarRight: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  topBarLeft: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  sectionBlock: {
    gap: 6,
  },
  sectionHeaderRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  metricsRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  metricItem: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  metricLabelRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
  },
  metricLabel: {
    fontSize: 11,
  },
  metricValue: {
    fontSize: 13,
  },
  verticalHairline: {
    width: StyleSheet.hairlineWidth,
    height: 28,
  },
  totalValue: {
    fontSize: 14,
  },
  itemSubText: {
    fontSize: 11,
    marginTop: 2,
    textAlign: 'right',
  },
  itemPriceText: {
    fontSize: 12,
  },
  closeIconBox: {
    width: 40,
    height: 40,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  collapseIconBox: {
    width: 40,
    height: 40,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: Radius.full,
  },
  badgeText: {
    fontSize: 12,
  },
  orderNum: {
    fontSize: 13,
    flexShrink: 1,
  },
  phaseContainer: {
    gap: Spacing.md,
  },
  infoRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  storeIdentityRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  storeLogoImg: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
  },
  storeLogoFallback: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  infoTextContainer: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-end',
  },
  targetLabel: {
    fontSize: 12,
  },
  targetName: {
    fontSize: 16,
    marginTop: 2,
    textAlign: 'right',
  },
  targetAddress: {
    fontSize: 13,
    marginTop: 2,
    textAlign: 'right',
  },
  instructions: {
    fontSize: 12,
    marginTop: 4,
    textAlign: 'right',
  },
  quickActions: {
    flexDirection: 'row-reverse',
    gap: Spacing.sm,
    flexShrink: 0,
  },
  circleButton: {
    width: 42,
    height: 42,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionBtn: {
    paddingVertical: 14,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionBtnText: {
    fontSize: 15,
  },
  instructionBox: {
    flexDirection: 'row-reverse',
    paddingVertical: Spacing.sm,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  instructionText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'right',
  },
  itemRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 4,
    gap: Spacing.sm,
  },
  itemQuantityBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  itemQty: {
    fontSize: 14,
  },
  itemTextContainer: {
    flex: 1,
    alignItems: 'flex-end',
  },
  itemName: {
    fontSize: 14,
    textAlign: 'right',
  },
  strikethrough: {
    textDecorationLine: 'line-through',
    opacity: 0.6,
  },
  assistantBanner: {
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginVertical: 4,
    borderWidth: 1,
  },
  inlineIconTitleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  actionRowReverse: {
    flexDirection: 'row-reverse',
    gap: 8,
    alignItems: 'center',
  },
  teamHeaderRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  assistTriggerBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  assistStatusCard: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  supervisorChatBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: Radius.xs + 2,
  },
  assistantMemberRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: Radius.sm,
  },
  custodyWarningBox: {
    borderWidth: 1.5,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: 8,
  },
  storeSettleInput: {
    width: 120,
    height: 44,
    borderRadius: Radius.sm,
    borderWidth: 1,
    fontSize: 16,
    letterSpacing: 3,
  },
  storeSettleBtn: {
    flex: 1,
    height: 44,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpSection: {
    paddingVertical: Spacing.md,
    alignItems: 'center',
    gap: 6,
  },
  otpTitle: {
    fontSize: 16,
  },
  otpSubtitle: {
    fontSize: 12,
    textAlign: 'center',
  },
  otpInput: {
    width: 160,
    height: 52,
    borderRadius: Radius.md,
    fontSize: 26,
    letterSpacing: 8,
    marginTop: 8,
  },
  errorText: {
    fontSize: 12,
    marginTop: 4,
  },
  contactlessToggleBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    marginTop: 4,
  },
  contactlessToggleText: {
    fontSize: 13,
  },
  photoBox: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginVertical: 4,
  },
  photoBoxText: {
    fontSize: 14,
    textAlign: 'center',
  },
  photoBoxSub: {
    fontSize: 12,
    textAlign: 'center',
  },
  capturedPreviewWrap: {
    alignItems: 'center',
    gap: 8,
    width: '100%',
  },
  capturedPreviewImg: {
    width: '100%',
    height: 140,
    borderRadius: Radius.md,
  },
  capturedLabelRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
});
