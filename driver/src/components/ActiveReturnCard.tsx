import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  ScrollView,
  Linking,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  RotateCcw,
  Camera,
  X,
  ShieldCheck,
  Store,
  User,
  Phone,
  Package,
  Banknote,
  CheckCircle2,
  Navigation,
  Users,
  Crown,
  MessageCircle,
  Check,
} from 'lucide-react-native';
import { api } from '../services/api';
import { useThemeStore } from '../store/themeStore';
import { Fonts, Radius } from '../constants/theme';
import { capturePhotoCrossPlatform, appendMediaToFormData, PickedMedia } from '../utils/mediaPicker';
import { normalizeMediaUrl } from '../utils/media';
import { formatEGP } from '../utils/currency';
import { AssistanceRequestModal } from './AssistanceRequestModal';
import { useRouter } from 'expo-router';

export interface DriverReturnItem {
  id: string;
  name: string;
  quantity: number;
  unit_price: string;
  total_price: string;
  special_instructions?: string;
}

export interface DriverReturnTask {
  id: string;
  order: string;
  order_number: string;
  is_large_order?: boolean;
  team_role?: 'LEADER' | 'ASSISTANT';
  leader?: { id: string; name: string; phone_number?: string } | null;
  assistants?: Array<{
    id: string;
    driver_id: string;
    name: string;
    phone_number?: string;
    status: string;
    status_display: string;
    assistant_fee: string;
  }>;
  assistant_assignment?: {
    id: string;
    status: 'ACCEPTED' | 'ARRIVED_AT_CUSTOMER' | 'PICKED_UP_FROM_CUSTOMER' | 'COMPLETED' | 'CANCELLED';
    status_display: string;
    assistant_fee: string;
  } | null;
  latest_assistance_request?: {
    id: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    status_display: string;
    requested_count: number;
    approved_count?: number | null;
    reason: string;
    ticket_id?: string | null;
    review_note?: string;
  } | null;
  restaurant_name: string;
  restaurant_logo?: string | null;
  logo?: string | null;
  restaurant_address?: string;
  restaurant_phone?: string;
  restaurant_latitude?: number | null;
  restaurant_longitude?: number | null;
  customer_name: string;
  customer_phone?: string;
  customer_address?: string;
  customer_latitude?: number | null;
  customer_longitude?: number | null;
  status: 'OFFERED' | 'ASSIGNED' | 'PICKED_UP_FROM_CUSTOMER';
  status_display: string;
  refund_amount: string;
  driver_earnings?: string;
  reason?: string;
  items?: DriverReturnItem[];
  return_pickup_otp?: string | null;
  pickup_photo_url?: string | null;
}

interface ActiveReturnCardProps {
  task: DriverReturnTask;
  onRefresh: () => Promise<void>;
  onCompleted: () => Promise<void>;
  onClose?: () => void;
}

export const ActiveReturnCard: React.FC<ActiveReturnCardProps> = React.memo(
  ({ task, onRefresh, onCompleted, onClose }) => {
    const router = useRouter();
    const colors = useThemeStore((s) => s.colors);
    const insets = useSafeAreaInsets();
    const [showAssistModal, setShowAssistModal] = useState(false);
    const [pickupPhoto, setPickupPhoto] = useState<PickedMedia | null>(null);
    const [dropoffPhoto, setDropoffPhoto] = useState<PickedMedia | null>(null);
    const [storeOtp, setStoreOtp] = useState('');
    const [errorText, setErrorText] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const isToCustomer = task.status === 'ASSIGNED';
    const items = task.items || [];
    const storeLogoUrl = normalizeMediaUrl(task.restaurant_logo || task.logo);
    const remotePickupPhotoUrl = normalizeMediaUrl(task.pickup_photo_url);

    const handleUploadPickupPhoto = async () => {
      const media = await capturePhotoCrossPlatform();
      if (!media) {
        Alert.alert('الكاميرا', 'يرجى السماح بصلاحية الكاميرا');
        return;
      }
      setPickupPhoto(media);
      setIsSubmitting(true);
      setErrorText(null);
      const fd = new FormData();
      await appendMediaToFormData(fd, 'pickup_photo', media);
      const res = await api.post(`/api/v1/driver/returns/${task.id}/pickup-photo/`, fd);
      setIsSubmitting(false);
      if (res.data) {
        await onRefresh();
      } else {
        setErrorText(res.error || 'تعذر رفع صورة المرتجع');
      }
    };

    const handleCaptureDropoffPhoto = async () => {
      const media = await capturePhotoCrossPlatform();
      if (!media) {
        Alert.alert('الكاميرا', 'يرجى السماح بصلاحية الكاميرا');
        return;
      }
      setDropoffPhoto(media);
      setErrorText(null);
    };

    const handleCompleteStore = async () => {
      if (!dropoffPhoto) {
        setErrorText('يجب تصوير المرتجع عند تسليمه للمتجر أولاً');
        return;
      }
      if (storeOtp.trim().length < 4) {
        setErrorText('يرجى إدخال رمز استلام المتجر المكون من 4 أرقام');
        return;
      }
      setIsSubmitting(true);
      setErrorText(null);
      const fd = new FormData();
      fd.append('otp', storeOtp.trim());
      await appendMediaToFormData(fd, 'store_dropoff_photo', dropoffPhoto);
      const res = await api.post(`/api/v1/driver/returns/${task.id}/complete-store/`, fd);
      setIsSubmitting(false);
      if (res.data) {
        setDropoffPhoto(null);
        setStoreOtp('');
        Alert.alert('تم بنجاح', 'تم تسليم المرتجع للمتجر وإضافة أرباحك لمحفظتك');
        await onCompleted();
      } else {
        setErrorText(res.error || 'رمز الاستلام غير صحيح');
      }
    };

    const activePhone = isToCustomer ? task.customer_phone : task.restaurant_phone;
    const activeTargetName = isToCustomer ? task.customer_name : task.restaurant_name;
    const activeTargetAddr = isToCustomer
      ? (task.customer_address || 'موقع العميل محدد على الخريطة')
      : (task.restaurant_address || 'موقع المتجر محدد على الخريطة');

    const previewPickupUri = pickupPhoto?.uri || remotePickupPhotoUrl;

    return (
      <View
        style={[
          styles.container,
          {
            backgroundColor: colors.card,
            paddingTop: Math.max(insets.top, 8),
            paddingBottom: Math.max(insets.bottom, 8),
          },
        ]}
      >
        {/* Top Header */}
        <View style={styles.header}>
          <View style={styles.headerTitleBox}>
            <View style={styles.returnPill}>
              <RotateCcw size={12} color={colors.custody} />
              <Text style={{ color: colors.custody, fontFamily: Fonts.bold, fontSize: 11 }}>
                رحلة إرجاع طلب
              </Text>
            </View>
            <Text style={[styles.orderNum, { color: colors.text, fontFamily: Fonts.extraBold }]}>
              #{task.order_number}
            </Text>
          </View>

          {onClose ? (
            <TouchableOpacity
              onPress={onClose}
              hitSlop={6}
              style={[styles.closeBtn, { backgroundColor: colors.surface }]}
              accessibilityLabel="إغلاق التفاصيل"
            >
              <X size={18} color={colors.text} />
            </TouchableOpacity>
          ) : (
            <View style={{ width: 40 }} />
          )}
        </View>

        <View style={[styles.hairline, { backgroundColor: colors.border }]} />

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Phase Progress */}
          <View style={styles.section}>
            <View style={styles.phaseRow}>
              <Navigation size={17} color={isToCustomer ? colors.info : colors.custody} />
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    color: isToCustomer ? colors.info : colors.custody,
                    fontFamily: Fonts.bold,
                    fontSize: 13,
                    textAlign: 'right',
                  }}
                >
                  {isToCustomer
                    ? 'الخطوة 1/2: التوجه للعميل لاستلام المرتجع'
                    : 'الخطوة 2/2: التوجه للمتجر لتسليم المرتجع'}
                </Text>
                <Text
                  style={{
                    color: colors.textSecondary,
                    fontFamily: Fonts.regular,
                    fontSize: 11,
                    textAlign: 'right',
                    marginTop: 2,
                  }}
                >
                  {isToCustomer
                    ? 'سلّم الرمز للعميل وصوّر الطلب قبل التحرك للمتجر'
                    : 'صوّر المرتجع داخل المتجر وأدخل كود المتجر لإنهاء الرحلة'}
                </Text>
              </View>
            </View>
          </View>

          <View style={[styles.hairline, { backgroundColor: colors.border }]} />

          {/* Active Target Destination */}
          <View style={styles.section}>
            <View style={styles.targetRow}>
              <View style={styles.targetIdentityRow}>
                {!isToCustomer && storeLogoUrl ? (
                  <Image
                    source={{ uri: storeLogoUrl }}
                    style={[styles.storeLogoImg, { borderColor: colors.border, backgroundColor: colors.surface }]}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : !isToCustomer ? (
                  <View style={[styles.storeLogoFallback, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <Store size={18} color={colors.textSecondary} />
                  </View>
                ) : null}

                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <View style={styles.inlineIconRow}>
                    {isToCustomer ? (
                      <User size={14} color={colors.info} />
                    ) : (
                      <Store size={14} color={colors.custody} />
                    )}
                    <Text style={{ color: colors.textSecondary, fontFamily: Fonts.medium, fontSize: 11 }}>
                      {isToCustomer ? 'العميل (نقطة الاستلام الحالية)' : 'المتجر (نقطة التسليم الحالية)'}
                    </Text>
                  </View>
                  <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 15, marginTop: 2, textAlign: 'right' }}>
                    {activeTargetName}
                  </Text>
                  <Text style={{ color: colors.textSecondary, fontFamily: Fonts.regular, fontSize: 12, marginTop: 2, textAlign: 'right' }}>
                    {activeTargetAddr}
                  </Text>
                </View>
              </View>

              {activePhone ? (
                <TouchableOpacity
                  onPress={() => Linking.openURL(`tel:${activePhone}`)}
                  style={[styles.callBtn, { backgroundColor: colors.primaryLight }]}
                >
                  <Phone size={15} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontFamily: Fonts.bold, fontSize: 12 }}>اتصال</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {isToCustomer ? (
              <View style={[styles.inlineIconRow, { marginTop: 10 }]}>
                {storeLogoUrl ? (
                  <Image
                    source={{ uri: storeLogoUrl }}
                    style={[styles.miniStoreLogo, { borderColor: colors.border }]}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <Store size={13} color={colors.textSecondary} />
                )}
                <Text style={{ color: colors.textSecondary, fontFamily: Fonts.medium, fontSize: 11, textAlign: 'right' }}>
                  وجهة الإرجاع التالية: {task.restaurant_name}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={[styles.hairline, { backgroundColor: colors.border }]} />

          {/* Financial Summary */}
          <View style={[styles.section, styles.statsRow]}>
            <View style={styles.statCol}>
              <View style={styles.inlineIconRow}>
                <Banknote size={14} color={colors.primary} />
                <Text style={{ color: colors.textSecondary, fontFamily: Fonts.medium, fontSize: 11 }}>أرباحك</Text>
              </View>
              <Text style={{ color: colors.primary, fontFamily: Fonts.extraBold, fontSize: 16 }}>
                {formatEGP(task.driver_earnings || 15)}
              </Text>
            </View>

            <View style={[styles.verticalHairline, { backgroundColor: colors.border }]} />

            <View style={styles.statCol}>
              <View style={styles.inlineIconRow}>
                <RotateCcw size={14} color={colors.custody} />
                <Text style={{ color: colors.textSecondary, fontFamily: Fonts.medium, fontSize: 11 }}>قيمة المرتجع</Text>
              </View>
              <Text style={{ color: colors.custody, fontFamily: Fonts.extraBold, fontSize: 16 }}>
                {formatEGP(task.refund_amount)}
              </Text>
            </View>
          </View>

          <View style={[styles.hairline, { backgroundColor: colors.border }]} />

          {/* Order Contents / Items */}
          <View style={styles.section}>
            <View style={styles.sectionTitleRow}>
              <Package size={15} color={colors.text} />
              <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 13 }}>
                محتويات الطلب ({items.length})
              </Text>
            </View>

            {items.length > 0 ? (
              <View style={{ gap: 8, marginTop: 10 }}>
                {items.map((item, idx) => (
                  <View key={item.id || idx}>
                    <View style={styles.itemRow}>
                      <View style={{ flex: 1, alignItems: 'flex-end' }}>
                        <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 13, textAlign: 'right' }}>
                          {item.quantity} × {item.name}
                        </Text>
                        {item.special_instructions ? (
                          <Text style={{ color: colors.textSecondary, fontFamily: Fonts.regular, fontSize: 11, textAlign: 'right' }}>
                            ملاحظة: {item.special_instructions}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={{ color: colors.textSecondary, fontFamily: Fonts.bold, fontSize: 12 }}>
                        {formatEGP(item.total_price)}
                      </Text>
                    </View>
                    {idx < items.length - 1 ? (
                      <View style={[styles.hairline, { backgroundColor: colors.border, marginTop: 8 }]} />
                    ) : null}
                  </View>
                ))}
              </View>
            ) : (
              <Text style={{ color: colors.textSecondary, fontFamily: Fonts.regular, fontSize: 12, textAlign: 'right', marginTop: 6 }}>
                لا توجد أصناف مسجلة
              </Text>
            )}

            {task.reason ? (
              <Text style={{ color: colors.textSecondary, fontFamily: Fonts.medium, fontSize: 11, textAlign: 'right', marginTop: 10 }}>
                سبب الإرجاع: {task.reason}
              </Text>
            ) : null}
          </View>

          <View style={[styles.hairline, { backgroundColor: colors.border }]} />

          {/* Return Team / Assistance Section */}
          {task.team_role === 'ASSISTANT' && task.assistant_assignment ? (
            <View
              style={[
                styles.section,
                styles.assistantBanner,
                {
                  backgroundColor: colors.infoLight,
                  borderColor: colors.infoBorder,
                },
              ]}
            >
              <View style={[styles.inlineIconRow, { marginBottom: 4 }]}>
                <Users size={15} color={colors.info} />
                <Text style={{ color: colors.info, fontFamily: Fonts.extraBold, fontSize: 13, textAlign: 'right' }}>
                  أنت مساعد في رحلة الإرجاع
                </Text>
              </View>
              <Text style={{ color: colors.text, fontFamily: Fonts.medium, fontSize: 12, textAlign: 'right', marginBottom: 10 }}>
                القائد: {task.leader?.name || 'القائد'} · أجرك: {formatEGP(task.assistant_assignment.assistant_fee)}
                {'\n'}القائد مسؤول عن كود التحقق وإتمام التسليم النهائي للمتجر.
              </Text>
              <View style={styles.actionRowReverse}>
                {task.assistant_assignment.status === 'ACCEPTED' && (
                  <TouchableOpacity
                    disabled={isSubmitting}
                    onPress={async () => {
                      setIsSubmitting(true);
                      const res = await api.post(
                        `/api/v1/driver/return-assistants/${task.assistant_assignment!.id}/status/`,
                        { status: 'ARRIVED_AT_CUSTOMER' }
                      );
                      setIsSubmitting(false);
                      if (res.data?.return) await onRefresh();
                    }}
                    style={[styles.submitBtn, { flex: 1, backgroundColor: colors.info }]}
                  >
                    <Text style={{ color: colors.white, fontFamily: Fonts.bold, fontSize: 13 }}>وصلت إلى العميل</Text>
                  </TouchableOpacity>
                )}
                {task.assistant_assignment.status === 'ARRIVED_AT_CUSTOMER' && (
                  <TouchableOpacity
                    disabled={isSubmitting}
                    onPress={async () => {
                      setIsSubmitting(true);
                      const res = await api.post(
                        `/api/v1/driver/return-assistants/${task.assistant_assignment!.id}/status/`,
                        { status: 'PICKED_UP_FROM_CUSTOMER' }
                      );
                      setIsSubmitting(false);
                      if (res.data?.return) await onRefresh();
                    }}
                    style={[styles.submitBtn, { flex: 1, backgroundColor: colors.info }]}
                  >
                    <Text style={{ color: colors.white, fontFamily: Fonts.bold, fontSize: 13 }}>
                      استلمت جزئي ومتجه للمتجر
                    </Text>
                  </TouchableOpacity>
                )}
                {task.assistant_assignment.status === 'PICKED_UP_FROM_CUSTOMER' && (
                  <TouchableOpacity
                    disabled={isSubmitting}
                    onPress={async () => {
                      setIsSubmitting(true);
                      const res = await api.post(
                        `/api/v1/driver/return-assistants/${task.assistant_assignment!.id}/status/`,
                        { status: 'COMPLETED' }
                      );
                      setIsSubmitting(false);
                      if (res.data?.return) {
                        Alert.alert('تم التسليم', 'تم تأكيد تسليم جزئك للمتجر وإضافة أجرك لمحفظتك.');
                        await onCompleted();
                      }
                    }}
                    style={[styles.submitBtn, { flex: 1, backgroundColor: colors.success }]}
                  >
                    <Text style={{ color: colors.white, fontFamily: Fonts.bold, fontSize: 13 }}>
                      تم تسليم جزئي للمتجر
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ) : (
            <View style={styles.section}>
              <View style={styles.teamHeaderRow}>
                <View style={styles.inlineIconRow}>
                  {task.is_large_order ? (
                    <Crown size={15} color={colors.warning} />
                  ) : (
                    <Users size={15} color={colors.primary} />
                  )}
                  <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 13 }}>
                    {task.is_large_order ? 'قائد فريق إرجاع الأوردر الكبير' : 'فريق الإرجاع والمساعدة'}
                  </Text>
                </View>
                {task.latest_assistance_request?.status !== 'PENDING' && (
                  <TouchableOpacity
                    disabled={isSubmitting}
                    onPress={() => setShowAssistModal(true)}
                    style={[
                      styles.assistTriggerBtn,
                      { backgroundColor: colors.infoLight, borderColor: colors.infoBorder },
                    ]}
                  >
                    <Users size={13} color={colors.info} />
                    <Text style={{ color: colors.info, fontFamily: Fonts.bold, fontSize: 12 }}>
                      طلب مساعدة طيار
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              {task.latest_assistance_request && (
                <View
                  style={[
                    styles.assistStatusCard,
                    {
                      backgroundColor:
                        task.latest_assistance_request.status === 'APPROVED'
                          ? colors.successLight
                          : task.latest_assistance_request.status === 'REJECTED'
                          ? colors.dangerLight
                          : colors.warningLight,
                      borderColor:
                        task.latest_assistance_request.status === 'APPROVED'
                          ? colors.success
                          : task.latest_assistance_request.status === 'REJECTED'
                          ? colors.danger
                          : colors.warning,
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 12, textAlign: 'right' }}>
                      {task.latest_assistance_request.status_display} (
                      {task.latest_assistance_request.approved_count ??
                        task.latest_assistance_request.requested_count}{' '}
                      طيار)
                    </Text>
                    <Text
                      style={{ color: colors.textSecondary, fontFamily: Fonts.regular, fontSize: 11, textAlign: 'right' }}
                      numberOfLines={2}
                    >
                      {task.latest_assistance_request.reason}
                    </Text>
                  </View>
                  {task.latest_assistance_request.ticket_id ? (
                    <TouchableOpacity
                      onPress={() => router.push(`/support/${task.latest_assistance_request!.ticket_id}` as any)}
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

              {task.assistants && task.assistants.length > 0 && (
                <View style={{ gap: 6, marginBottom: 6 }}>
                  {task.assistants.map((a) => (
                    <View
                      key={a.id}
                      style={[styles.assistantMemberRow, { backgroundColor: colors.surface }]}
                    >
                      <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 12 }}>
                        مساعد: {a.name}
                      </Text>
                      <Text style={{ color: colors.info, fontFamily: Fonts.medium, fontSize: 11 }}>
                        {a.status_display}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* Action Section (Leader only) */}
          {task.team_role !== 'ASSISTANT' && (
            <View style={styles.section}>
              {isToCustomer ? (
                <>
                  <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 13, textAlign: 'right' }}>
                    تأكيد الاستلام من العميل
                  </Text>

                  {task.return_pickup_otp ? (
                    <View
                      style={[
                        styles.otpBox,
                        { backgroundColor: colors.infoLight, borderColor: colors.infoBorder, borderWidth: 1 },
                      ]}
                    >
                      <ShieldCheck size={18} color={colors.info} />
                      <View style={{ flex: 1, alignItems: 'flex-end' }}>
                        <Text style={{ color: colors.text, fontFamily: Fonts.medium, fontSize: 11 }}>
                          أعطِ هذا الكود للعميل ليدخله في تطبيقه:
                        </Text>
                        <Text
                          style={{
                            color: colors.info,
                            fontFamily: Fonts.extraBold,
                            fontSize: 26,
                            letterSpacing: 6,
                            marginTop: 2,
                          }}
                        >
                          {task.return_pickup_otp}
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  <TouchableOpacity
                    onPress={handleUploadPickupPhoto}
                    disabled={isSubmitting}
                    style={[
                      styles.photoBtn,
                      { borderColor: colors.custody, backgroundColor: colors.custodyLight },
                    ]}
                  >
                    {isSubmitting ? (
                      <ActivityIndicator color={colors.custody} />
                    ) : (
                      <>
                        {task.pickup_photo_url || pickupPhoto ? (
                          <Check size={16} color={colors.custody} />
                        ) : (
                          <Camera size={18} color={colors.custody} />
                        )}
                        <Text style={{ color: colors.custody, fontFamily: Fonts.bold, fontSize: 13 }}>
                          {task.pickup_photo_url || pickupPhoto
                            ? 'تحديث صورة المرتجع'
                            : 'تصوير المرتجع عند الاستلام'}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>

                  {previewPickupUri ? (
                    <Image
                      source={{ uri: previewPickupUri }}
                      style={styles.previewImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : null}
                </>
              ) : (
                <>
                  <View style={[styles.inlineIconRow, { marginBottom: 8 }]}>
                    <CheckCircle2 size={16} color={colors.success} />
                    <Text style={{ color: colors.success, fontFamily: Fonts.bold, fontSize: 13 }}>
                      تم استلام المرتجع من العميل — سلّمه للمتجر الآن
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={handleCaptureDropoffPhoto}
                    style={[
                      styles.photoBtn,
                      { borderColor: colors.custody, backgroundColor: colors.custodyLight },
                    ]}
                  >
                    {dropoffPhoto ? (
                      <Check size={16} color={colors.custody} />
                    ) : (
                      <Camera size={18} color={colors.custody} />
                    )}
                    <Text style={{ color: colors.custody, fontFamily: Fonts.bold, fontSize: 13 }}>
                      {dropoffPhoto ? 'تم التقاط صورة التسليم (اضغط للتغيير)' : 'تصوير المرتجع في المتجر'}
                    </Text>
                  </TouchableOpacity>

                  {dropoffPhoto?.uri ? (
                    <Image
                      source={{ uri: dropoffPhoto.uri }}
                      style={styles.previewImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : null}

                  <Text
                    style={{
                      color: colors.text,
                      fontFamily: Fonts.bold,
                      fontSize: 12,
                      textAlign: 'right',
                      marginTop: 12,
                    }}
                  >
                    رمز استلام المتجر (من شاشة التاجر)
                  </Text>
                  <TextInput
                    value={storeOtp}
                    onChangeText={(t) => {
                      setStoreOtp(t);
                      setErrorText(null);
                    }}
                    placeholder="أدخل الرمز المكون من 4 أرقام"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={4}
                    style={[
                      styles.otpInput,
                      {
                        color: colors.text,
                        borderColor: errorText ? colors.danger : colors.border,
                        backgroundColor: colors.inputBg,
                        fontFamily: Fonts.extraBold,
                      },
                    ]}
                  />

                  <TouchableOpacity
                    onPress={handleCompleteStore}
                    disabled={isSubmitting}
                    style={[styles.submitBtn, { backgroundColor: colors.success }]}
                  >
                    {isSubmitting ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <View style={styles.inlineIconRow}>
                        <CheckCircle2 size={17} color={colors.white} />
                        <Text style={{ color: colors.white, fontFamily: Fonts.bold, fontSize: 14 }}>
                          تأكيد تسليم المرتجع وإنهاء الرحلة
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                </>
              )}

              {errorText ? (
                <Text
                  style={{
                    color: colors.danger,
                    fontFamily: Fonts.bold,
                    fontSize: 12,
                    textAlign: 'right',
                    marginTop: 8,
                  }}
                >
                  {errorText}
                </Text>
              ) : null}
            </View>
          )}
        </ScrollView>

        <AssistanceRequestModal
          visible={showAssistModal}
          isReturn
          isSubmitting={isSubmitting}
          onClose={() => setShowAssistModal(false)}
          onSubmit={async ({ reason, count, photo }) => {
            setIsSubmitting(true);
            let body: any = { reason, count };
            if (photo) {
              const fd = new FormData();
              fd.append('reason', reason);
              fd.append('count', String(count));
              await appendMediaToFormData(fd, 'photo', photo);
              body = fd;
            }
            const res = await api.post(`/api/v1/driver/returns/${task.id}/request-assistance/`, body);
            setIsSubmitting(false);
            setShowAssistModal(false);
            if (res.data?.return) await onRefresh();
            if (res.data?.ticket_id) {
              router.push(`/support/${res.data.ticket_id}` as any);
            } else {
              Alert.alert('طلب مساعدة', res.data?.message || res.error || '');
            }
          }}
        />
      </View>
    );
  }
);
ActiveReturnCard.displayName = 'ActiveReturnCard';

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleBox: {
    alignItems: 'flex-end',
    gap: 3,
  },
  returnPill: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
  },
  orderNum: {
    fontSize: 15,
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
    width: '100%',
    opacity: 0.75,
  },
  verticalHairline: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
    opacity: 0.75,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 24,
  },
  section: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  phaseRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
  },
  targetRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  targetIdentityRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
  },
  storeLogoImg: {
    width: 42,
    height: 42,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
  },
  storeLogoFallback: {
    width: 42,
    height: 42,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  miniStoreLogo: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  inlineIconRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
  callBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.full,
    flexShrink: 0,
  },
  statsRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
  },
  statCol: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  sectionTitleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  itemRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  assistantBanner: {
    borderRadius: 12,
    margin: 12,
    padding: 12,
    borderWidth: 1,
  },
  actionRowReverse: {
    flexDirection: 'row-reverse',
    gap: 8,
  },
  teamHeaderRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  assistTriggerBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  assistStatusCard: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 8,
    gap: 8,
  },
  supervisorChatBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  assistantMemberRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  otpBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: Radius.md,
    marginTop: 10,
  },
  photoBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    marginTop: 10,
  },
  previewImg: {
    width: '100%',
    height: 130,
    borderRadius: Radius.md,
    marginTop: 10,
  },
  otpInput: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
    fontSize: 20,
    textAlign: 'center',
    letterSpacing: 6,
    marginTop: 6,
  },
  submitBtn: {
    marginTop: 12,
    paddingVertical: 13,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
