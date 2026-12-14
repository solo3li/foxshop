import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking, TextInput, ScrollView, ActivityIndicator, Alert, Image } from 'react-native';
import { useRouter } from 'expo-router';
import { DeliveryTrip, useTripStore } from '../store/tripStore';
import { AssistanceRequestModal } from './AssistanceRequestModal';
import { api } from '../services/api';
import { capturePhotoCrossPlatform, PickedMedia } from '../utils/mediaPicker';
import { useSupportStore } from '../store/supportStore';
import { useThemeStore } from '../store/themeStore';
import { Fonts, Radius, Shadows, Spacing } from '../constants/theme';
import {
  Phone,
  MessageCircle,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  PackageCheck,
  Banknote,
  ShieldCheck,
  Headphones,
  X,
  Camera,
  MessageSquare,
  Send,
  Image as ImageIcon,
  Store,
  User,
  Navigation,
  Wallet,
  Receipt,
} from 'lucide-react-native';
import { Modal } from 'react-native';

interface ActiveTripCardProps {
  trip: DeliveryTrip;
  onClose?: () => void;
}

export const ActiveTripCard: React.FC<ActiveTripCardProps> = ({ trip, onClose }) => {
  const router = useRouter();
  const { colors } = useThemeStore();
  const { pickupTrip, verifyOtpAndComplete, completeContactless, fetchCurrentTrip, fetchAnalytics, requestAssistance, updateAssistantStatus, isActionLoading, currentRoute } = useTripStore();
  const { tickets, createTicket } = useSupportStore();
  const [isOpeningSupport, setIsOpeningSupport] = useState(false);

  // New features: Quick Chat & Contactless POD
  const [showQuickChatModal, setShowQuickChatModal] = useState(false);
  const [showContactlessModal, setShowContactlessModal] = useState(false);
  const [showAssistModal, setShowAssistModal] = useState(false);
  const [contactlessNote, setContactlessNote] = useState('تم ترك الطلب بأمان عند باب العميل');
  const [isPhotoAttached, setIsPhotoAttached] = useState(false);

  const CANNED_MESSAGES = [
    'أنا في الطريق إليك الآن بالطلب',
    'وصلت لعنوانك وبانتظارك بالأسفل',
    'أرجو تجهيز رمز الاستلام (OTP)',
    'الرجاء الرد على الهاتف لتسليم وجبتك',
  ];

  const handleSendCannedMessage = (msg: string) => {
    setShowQuickChatModal(false);
    const phone = trip.customer?.phone_number || (trip as any).customer_phone;
    if (phone) {
      const cleanPhone = phone.replace(/[^0-9]/g, '');
      const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
      Linking.openURL(url).catch(() => {
        Linking.openURL(`sms:${phone}?body=${encodeURIComponent(msg)}`);
      });
    }
  };

  const handleConfirmContactless = async () => {
    setShowContactlessModal(false);
    const res = await completeContactless(trip.id, contactlessNote);
    if (!res.success) {
      Alert.alert('تنبيه', res.error || 'تعذر إتمام التسليم بدون تواصل');
    }
  };

  const handleOpenOrderSupport = async () => {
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
  };
  
  // Local state for phase advancement when driver clicks arrived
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
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});
  const [isCollapsed, setIsCollapsed] = useState(false);

  useEffect(() => {
    setPickupPhoto(null);
    setPickupPhotoError(null);
    setDeliveryPhoto(null);
    setOtpInput('');
    setOtpError(null);
  }, [trip.id]);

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

  const toggleItemCheck = (index: number) => {
    setCheckedItems((prev) => ({ ...prev, [index]: !prev[index] }));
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

  // Determine current step badge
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
            <Text style={[styles.badgeText, { fontFamily: Fonts.bold }]} numberOfLines={1}>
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
              style={styles.closeIconBox}
              accessibilityLabel="إغلاق اللوحة الجانبية"
            >
              <X size={20} color={colors.text} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={() => setIsCollapsed((prev) => !prev)}
              style={styles.collapseIconBox}
            >
              {isCollapsed ? (
                <ChevronUp size={18} color={colors.text} />
              ) : (
                <ChevronDown size={18} color={colors.text} />
              )}
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Body content — Full seamless trip & order details separated by thin hairline dividers */}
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
                  {Number(currentRoute?.distance_km ?? trip.distance_km ?? 0).toFixed(1)} كم
                  {currentRoute?.duration_minutes ? ` · ${currentRoute.duration_minutes} د` : ''}
                </Text>
              </View>

              <View style={[styles.verticalHairline, { backgroundColor: colors.border }]} />

              <View style={styles.metricItem}>
                <View style={styles.metricLabelRow}>
                  <Wallet size={13} color={colors.success} />
                  <Text style={[styles.metricLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                    أرباحك
                  </Text>
                </View>
                <Text style={[styles.metricValue, { color: colors.success, fontFamily: Fonts.bold }]}>
                  {trip.driver_earnings || '0'} ج.م
                </Text>
              </View>

              <View style={[styles.verticalHairline, { backgroundColor: colors.border }]} />

              <View style={styles.metricItem}>
                <View style={styles.metricLabelRow}>
                  <Banknote size={13} color={trip.payment_method === 'COD' ? colors.warning : colors.primary} />
                  <Text style={[styles.metricLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                    {trip.payment_method === 'COD' ? 'تحصيل كاش' : 'مدفوع إلكترونياً'}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.metricValue,
                    { color: trip.payment_method === 'COD' ? colors.warning : colors.text, fontFamily: Fonts.bold },
                  ]}
                >
                  {trip.payment_method === 'COD' ? (trip.cash_to_collect || trip.total_amount) : trip.total_amount} ج.م
                </Text>
              </View>
            </View>
          </View>

          <View style={[styles.hairlineDivider, { backgroundColor: colors.border }]} />

          {/* 2. Restaurant (Pickup) Details */}
          <View style={styles.sectionBlock}>
            <View style={styles.infoRow}>
              <View style={styles.infoTextContainer}>
                <View style={styles.sectionHeaderRow}>
                  <Store size={14} color={colors.primary} />
                  <Text style={[styles.targetLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                    نقطة الاستلام · المطعم
                  </Text>
                </View>
                <Text style={[styles.targetName, { color: colors.text, fontFamily: Fonts.bold }]}>
                  {trip.restaurant?.name || (trip as any).restaurant_name || 'المطعم'}
                </Text>
                <Text style={[styles.targetAddress, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                  {trip.restaurant?.address_text || (trip as any).restaurant_address || 'العنوان محدد في الخريطة'}
                </Text>
              </View>

              <View style={styles.quickActions}>
                <TouchableOpacity
                  onPress={() => handleCall(trip.restaurant?.phone_number || (trip as any).restaurant_phone)}
                  style={[styles.circleButton, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}
                  accessibilityLabel="الاتصال بالمطعم"
                >
                  <Phone size={16} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleOpenOrderSupport}
                  disabled={isOpeningSupport}
                  style={[styles.circleButton, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}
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
                <TouchableOpacity
                  onPress={() => setShowQuickChatModal(true)}
                  style={[styles.circleButton, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}
                  accessibilityLabel="رسائل سريعة للعميل"
                >
                  <MessageSquare size={16} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleCall(trip.customer?.phone_number || (trip as any).customer_phone)}
                  style={[styles.circleButton, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}
                  accessibilityLabel="الاتصال بالعميل"
                >
                  <Phone size={16} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleWhatsApp(trip.customer?.phone_number || (trip as any).customer_phone)}
                  style={[styles.circleButton, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}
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
                الإجمالي: {trip.total_amount} ج.م
              </Text>
              <View style={styles.sectionHeaderRow}>
                <Receipt size={14} color={colors.primary} />
                <Text style={[styles.targetLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                  أصناف الطلب ({(trip.items || []).length})
                </Text>
              </View>
            </View>

            {(trip.items || []).map((item, idx) => {
              const isChecked = !!checkedItems[idx];
              return (
                <TouchableOpacity
                  key={idx}
                  onPress={() => toggleItemCheck(idx)}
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
                    {item.total_price} ج.م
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
            <View style={[styles.sectionBlock, { backgroundColor: '#EFF6FF', borderRadius: 12, padding: 12, marginVertical: 8, borderWidth: 1, borderColor: '#BFDBFE' }]}>
              <Text style={{ color: '#1E40AF', fontFamily: Fonts.extraBold, fontSize: 13, textAlign: 'right', marginBottom: 4 }}>
                🤝 أنت مساعد في هذه الرحلة (أوردر كبير)
              </Text>
              <Text style={{ color: '#1E3A8A', fontFamily: Fonts.medium, fontSize: 12, textAlign: 'right', marginBottom: 8 }}>
                قائد الرحلة: {trip.leader?.name || 'القائد'} · أجرك: {trip.assistant_assignment.assistant_fee} ج.م
                {'\n'}القائد فقط مسؤول عن استلام الكاش وإدخال كود التسليم (OTP).
              </Text>
              <View style={{ flexDirection: 'row-reverse', gap: 8, alignItems: 'center' }}>
                {trip.leader?.phone_number ? (
                  <TouchableOpacity
                    onPress={() => handleCall(trip.leader?.phone_number)}
                    style={[styles.circleButton, { borderWidth: 1, borderColor: '#93C5FD', backgroundColor: '#FFFFFF' }]}
                  >
                    <Phone size={16} color="#2563EB" />
                  </TouchableOpacity>
                ) : null}
                {trip.assistant_assignment.status === 'ACCEPTED' && (
                  <TouchableOpacity
                    disabled={isActionLoading}
                    onPress={() => updateAssistantStatus(trip.assistant_assignment!.id, 'ARRIVED_AT_STORE')}
                    style={[styles.primaryActionBtn, { flex: 1, backgroundColor: '#2563EB' }]}
                  >
                    <Text style={[styles.primaryActionBtnText, { fontFamily: Fonts.bold }]}>وصلت إلى المتجر</Text>
                  </TouchableOpacity>
                )}
                {trip.assistant_assignment.status === 'ARRIVED_AT_STORE' && (
                  <TouchableOpacity
                    disabled={isActionLoading}
                    onPress={() => updateAssistantStatus(trip.assistant_assignment!.id, 'PICKED_UP')}
                    style={[styles.primaryActionBtn, { flex: 1, backgroundColor: '#2563EB' }]}
                  >
                    <Text style={[styles.primaryActionBtnText, { fontFamily: Fonts.bold }]}>استلمت جزئي وفي الطريق للعميل</Text>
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
                    <Text style={[styles.primaryActionBtnText, { fontFamily: Fonts.bold }]}>تم تسليم جزئي للعميل</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ) : (
            <>
              {(trip.is_large_order || (trip.assistants && trip.assistants.length > 0) || trip.status === 'ACCEPTED' || trip.status === 'ARRIVED_AT_STORE') && (
                <View style={[styles.sectionBlock, { gap: 8, paddingVertical: 8 }]}>
                  <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 13 }}>
                      {trip.is_large_order ? '👑 أنت قائد فريق الأوردر الكبير' : 'فريق التوصيل والمساعدة'}
                    </Text>
                    {(trip.status === 'ACCEPTED' || trip.status === 'ARRIVED_AT_STORE') &&
                      trip.latest_assistance_request?.status !== 'PENDING' && (
                      <TouchableOpacity
                        disabled={isActionLoading}
                        onPress={() => setShowAssistModal(true)}
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                          borderRadius: 10,
                          backgroundColor: '#EFF6FF',
                          borderWidth: 1,
                          borderColor: '#93C5FD',
                        }}
                      >
                        <Text style={{ color: '#1D4ED8', fontFamily: Fonts.bold, fontSize: 12 }}>
                          🤝 طلب مساعدة طيار
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  {trip.latest_assistance_request && (
                    <View
                      style={{
                        flexDirection: 'row-reverse',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        backgroundColor:
                          trip.latest_assistance_request.status === 'APPROVED'
                            ? '#ECFDF5'
                            : trip.latest_assistance_request.status === 'REJECTED'
                            ? '#FEF2F2'
                            : '#FFFBEB',
                        borderWidth: 1,
                        borderColor:
                          trip.latest_assistance_request.status === 'APPROVED'
                            ? '#A7F3D0'
                            : trip.latest_assistance_request.status === 'REJECTED'
                            ? '#FECACA'
                            : '#FDE68A',
                        borderRadius: 10,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        gap: 8,
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 12, textAlign: 'right' }}>
                          {trip.latest_assistance_request.status_display} ({trip.latest_assistance_request.approved_count ?? trip.latest_assistance_request.requested_count} طيار)
                        </Text>
                        <Text style={{ color: colors.textSecondary, fontFamily: Fonts.regular, fontSize: 11, textAlign: 'right' }} numberOfLines={2}>
                          {trip.latest_assistance_request.reason}
                        </Text>
                      </View>
                      {trip.latest_assistance_request.ticket_id ? (
                        <TouchableOpacity
                          onPress={() => router.push(`/support/${trip.latest_assistance_request!.ticket_id}` as any)}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 8,
                            backgroundColor: '#2563EB',
                          }}
                        >
                          <Text style={{ color: '#FFFFFF', fontFamily: Fonts.bold, fontSize: 11 }}>
                            💬 محادثة المشرف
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
                          style={{
                            flexDirection: 'row-reverse',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            backgroundColor: colors.surface,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            borderRadius: 10,
                          }}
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
                            <TouchableOpacity onPress={() => handleCall(a.phone_number)} style={[styles.circleButton, { borderWidth: 1, borderColor: colors.border }]}>
                              <Phone size={14} color={colors.primary} />
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      ))}
                    </View>
                  ) : trip.needs_manual_assistant_dispatch ? (
                    <Text style={{ color: '#B45309', fontFamily: Fonts.medium, fontSize: 11, textAlign: 'right' }}>
                      ⏳ بانتظار تعيين مساعد من غرفة العمليات...
                    </Text>
                  ) : null}
                </View>
              )}

              {/* 5. Current Phase Action (Leader only) */}
          {localPhase === 'TO_STORE' && (
            <TouchableOpacity
              onPress={() => setLocalPhase('AT_STORE')}
              style={[styles.primaryActionBtn, { backgroundColor: colors.primary }]}
            >
              <Text style={[styles.primaryActionBtnText, { fontFamily: Fonts.bold }]}>
                وصلت إلى المطعم
              </Text>
            </TouchableOpacity>
          )}

          {localPhase === 'AT_STORE' && (
            <View style={styles.phaseContainer}>
              {trip.pending_store_custody?.has_pending_custody ? (
                <View style={{ backgroundColor: '#FFF7ED', borderWidth: 1.5, borderColor: '#EA580C', borderRadius: 12, padding: 12, gap: 8 }}>
                  <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 6 }}>
                    <AlertTriangle size={18} color="#EA580C" />
                    <Text style={{ color: '#9A3412', fontFamily: Fonts.extraBold, fontSize: 13, flex: 1, textAlign: 'right' }}>
                      عليك عهدة سابقة لمتجر {trip.pending_store_custody.restaurant_name} ({trip.pending_store_custody.total_amount} ج.م)
                    </Text>
                  </View>
                  <Text style={{ color: '#9A3412', fontFamily: Fonts.regular, fontSize: 12, textAlign: 'right' }}>
                    سلّم العهدة للتاجر وأدخل رمز التسوية (6 أرقام) هنا قبل استلام الطلب الجديد:
                  </Text>
                  <View style={{ flexDirection: 'row-reverse', gap: 8, alignItems: 'center' }}>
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
                      style={{
                        width: 120,
                        height: 42,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: storeSettleError ? colors.danger : '#FDBA74',
                        backgroundColor: '#FFFFFF',
                        color: colors.text,
                        fontFamily: Fonts.extraBold,
                        fontSize: 16,
                        letterSpacing: 3,
                      }}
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
                      style={{
                        flex: 1,
                        height: 42,
                        borderRadius: 10,
                        backgroundColor: '#EA580C',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {isSettlingStore ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <Text style={{ color: '#FFFFFF', fontFamily: Fonts.bold, fontSize: 12 }}>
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
                    <Image source={{ uri: pickupPhoto.uri }} style={styles.capturedPreviewImg} />
                    <Text style={[styles.photoBoxSub, { color: colors.success, fontFamily: Fonts.bold }]}>
                      تم التقاط صورة الاستلام ✓ (اضغط لإعادة التصوير)
                    </Text>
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
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={[styles.primaryActionBtnText, { fontFamily: Fonts.bold }]}>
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
              <Text style={[styles.primaryActionBtnText, { fontFamily: Fonts.bold }]}>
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
                    <Image source={{ uri: deliveryPhoto.uri }} style={styles.capturedPreviewImg} />
                    <Text style={[styles.photoBoxSub, { color: colors.success, fontFamily: Fonts.bold }]}>
                      تم التقاط صورة التسليم ✓ (اضغط لإعادة التصوير)
                    </Text>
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
                      backgroundColor: colors.surface,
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
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={[styles.primaryActionBtnText, { fontFamily: Fonts.bold }]}>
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

  {/* Quick Chat Canned Messages Modal */}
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
  <Modal
    visible={showQuickChatModal}
    transparent
    animationType="fade"
    onRequestClose={() => setShowQuickChatModal(false)}
  >
    <View style={styles.modalOverlay}>
      <View style={[styles.modalCard, Shadows.floating, { backgroundColor: colors.card }]}>
        <View style={styles.modalHeader}>
          <TouchableOpacity
            onPress={() => setShowQuickChatModal(false)}
            style={[styles.modalCloseBtn, { backgroundColor: colors.surface }]}
          >
            <X size={18} color={colors.textSecondary} />
          </TouchableOpacity>
          <Text style={[styles.modalTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
            رسائل جاهزة وسريعة للعميل
          </Text>
        </View>

        <Text style={[styles.modalSubtitle, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
          اختر رسالة ليتم إرسالها فوراً عبر واتساب أو الرسائل القصيرة:
        </Text>

        <View style={styles.cannedList}>
          {CANNED_MESSAGES.map((msg, index) => (
            <TouchableOpacity
              key={index}
              onPress={() => handleSendCannedMessage(msg)}
              activeOpacity={0.7}
              style={[
                styles.cannedItem,
                { backgroundColor: colors.surface },
              ]}
            >
              <Send size={16} color={colors.primary} />
              <Text style={[styles.cannedText, { color: colors.text, fontFamily: Fonts.medium }]}>
                {msg}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </View>
  </Modal>

  {/* Contactless Proof of Delivery Modal */}
  <Modal
    visible={showContactlessModal}
    transparent
    animationType="fade"
    onRequestClose={() => setShowContactlessModal(false)}
  >
    <View style={styles.modalOverlay}>
      <View style={[styles.modalCard, Shadows.floating, { backgroundColor: colors.card }]}>
        <View style={styles.modalHeader}>
          <TouchableOpacity
            onPress={() => setShowContactlessModal(false)}
            style={[styles.modalCloseBtn, { backgroundColor: colors.surface }]}
          >
            <X size={18} color={colors.textSecondary} />
          </TouchableOpacity>
          <Text style={[styles.modalTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
            تسليم بدون تواصل (POD)
          </Text>
        </View>

        <Text style={[styles.modalSubtitle, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
          يرجى التقاط صورة تثبت وضع الطلب بأمان عند باب العميل أو في مكان التسليم
        </Text>

        {/* Photo Box Simulator */}
        <TouchableOpacity
          onPress={() => setIsPhotoAttached((prev) => !prev)}
          style={[
            styles.photoBox,
            {
              backgroundColor: isPhotoAttached ? colors.successLight : colors.surface,
              borderColor: isPhotoAttached ? colors.success : colors.border,
            },
          ]}
          activeOpacity={0.8}
        >
          {isPhotoAttached ? (
            <>
              <CheckCircle2 size={36} color={colors.success} />
              <Text style={[styles.photoBoxText, { color: colors.success, fontFamily: Fonts.bold }]}>
                تم التقاط صورة إثبات التسليم بنجاح
              </Text>
              <Text style={[styles.photoBoxSub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                انقر لتغيير الصورة
              </Text>
            </>
          ) : (
            <>
              <Camera size={36} color={colors.primary} />
              <Text style={[styles.photoBoxText, { color: colors.text, fontFamily: Fonts.bold }]}>
                انقر لالتقاط صورة للطلب عند الباب
              </Text>
              <Text style={[styles.photoBoxSub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                صورة الإثبات تُحفظ مع تفاصيل الرحلة
              </Text>
            </>
          )}
        </TouchableOpacity>

        {/* Note Input */}
        <View style={styles.modalInputBlock}>
          <Text style={[styles.modalInputLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            ملاحظة إضافية (اختياري):
          </Text>
          <TextInput
            style={[
              styles.modalTextInput,
              {
                backgroundColor: colors.surface,
                color: colors.text,
                fontFamily: Fonts.regular,
              },
            ]}
            value={contactlessNote}
            onChangeText={setContactlessNote}
            placeholder="مثال: تم ترك الطلب على الطاولة أمام الباب"
            placeholderTextColor={colors.textMuted}
            multiline
            textAlign="right"
          />
        </View>

        {/* Confirm Action Button */}
        <TouchableOpacity
          onPress={handleConfirmContactless}
          disabled={isActionLoading}
          style={[styles.primaryActionBtn, { backgroundColor: colors.success, marginTop: Spacing.sm }]}
        >
          {isActionLoading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={[styles.primaryActionBtnText, { fontFamily: Fonts.bold }]}>
              تأكيد إنهاء الطلب بدون تواصل
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  </Modal>
</View>
  );
};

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
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  collapseIconBox: {
    width: 32,
    height: 32,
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
    color: '#FFFFFF',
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
  },
  infoTextContainer: {
    flex: 1,
    alignItems: 'flex-end',
  },
  targetLabel: {
    fontSize: 12,
  },
  targetName: {
    fontSize: 17,
    marginTop: 2,
  },
  targetAddress: {
    fontSize: 13,
    marginTop: 2,
  },
  instructions: {
    fontSize: 12,
    marginTop: 4,
  },
  quickActions: {
    flexDirection: 'row-reverse',
    gap: Spacing.sm,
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
    color: '#FFFFFF',
    fontSize: 16,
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
  },
  itemsList: {
    maxHeight: 220,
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
  },
  strikethrough: {
    textDecorationLine: 'line-through',
    opacity: 0.6,
  },
  paymentBanner: {
    flexDirection: 'row-reverse',
    paddingVertical: Spacing.md,
    alignItems: 'center',
    gap: Spacing.md,
  },
  paymentBannerText: {
    flex: 1,
    alignItems: 'flex-end',
  },
  paymentBannerTitle: {
    fontSize: 13,
  },
  paymentBannerAmount: {
    fontSize: 15,
    marginTop: 2,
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
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: Radius.xl,
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  modalHeader: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 17,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'right',
  },
  cannedList: {
    gap: Spacing.sm,
    marginTop: 4,
  },
  cannedItem: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.lg,
  },
  cannedText: {
    fontSize: 14,
    flex: 1,
    textAlign: 'right',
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
    resizeMode: 'cover',
  },
  modalInputBlock: {
    gap: 6,
  },
  modalInputLabel: {
    fontSize: 13,
    textAlign: 'right',
  },
  modalTextInput: {
    borderRadius: Radius.md,
    padding: Spacing.md,
    fontSize: 14,
    minHeight: 70,
  },
});
