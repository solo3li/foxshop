import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Image,
  Alert,
  ScrollView,
  Linking,
} from 'react-native';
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
} from 'lucide-react-native';
import { api } from '../services/api';
import { useThemeStore } from '../store/themeStore';
import { Fonts, Radius } from '../constants/theme';
import { capturePhotoCrossPlatform, appendMediaToFormData, PickedMedia } from '../utils/mediaPicker';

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
  restaurant_name: string;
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

export const ActiveReturnCard: React.FC<ActiveReturnCardProps> = ({
  task,
  onRefresh,
  onCompleted,
  onClose,
}) => {
  const { colors } = useThemeStore();
  const insets = useSafeAreaInsets();
  const [pickupPhoto, setPickupPhoto] = useState<PickedMedia | null>(null);
  const [dropoffPhoto, setDropoffPhoto] = useState<PickedMedia | null>(null);
  const [storeOtp, setStoreOtp] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isToCustomer = task.status === 'ASSIGNED';
  const items = task.items || [];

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
    if (!storeOtp.trim()) {
      setErrorText('يرجى إدخال رمز استلام المتجر (OTP)');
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
      Alert.alert('تم بنجاح ✅', 'تم تسليم المرتجع للمتجر وإضافة أرباحك لمحفظتك');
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
        {onClose ? (
          <TouchableOpacity
            onPress={onClose}
            style={[styles.closeBtn, { backgroundColor: colors.surface }]}
            accessibilityLabel="إغلاق التفاصيل"
          >
            <X size={18} color={colors.text} />
          </TouchableOpacity>
        ) : (
          <View style={{ width: 32 }} />
        )}

        <View style={styles.headerTitleBox}>
          <View style={styles.returnPill}>
            <RotateCcw size={12} color="#EA580C" />
            <Text style={{ color: '#EA580C', fontFamily: Fonts.bold, fontSize: 11 }}>
              رحلة إرجاع طلب
            </Text>
          </View>
          <Text style={[styles.orderNum, { color: colors.text, fontFamily: Fonts.extraBold }]}>
            #{task.order_number}
          </Text>
        </View>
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
            <Navigation size={17} color={isToCustomer ? '#2563EB' : '#EA580C'} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: isToCustomer ? '#1E40AF' : '#9A3412', fontFamily: Fonts.bold, fontSize: 13, textAlign: 'right' }}>
                {isToCustomer ? 'الخطوة 1/2: التوجه للعميل لاستلام المرتجع' : 'الخطوة 2/2: التوجه للمتجر لتسليم المرتجع'}
              </Text>
              <Text style={{ color: colors.textSecondary, fontFamily: Fonts.regular, fontSize: 11, textAlign: 'right', marginTop: 2 }}>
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
            {activePhone ? (
              <TouchableOpacity
                onPress={() => Linking.openURL(`tel:${activePhone}`)}
                style={[styles.callBtn, { backgroundColor: colors.primaryLight }]}
              >
                <Phone size={15} color={colors.primary} />
                <Text style={{ color: colors.primary, fontFamily: Fonts.bold, fontSize: 12 }}>اتصال</Text>
              </TouchableOpacity>
            ) : null}

            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 5 }}>
                {isToCustomer ? <User size={14} color="#2563EB" /> : <Store size={14} color="#EA580C" />}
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

          {isToCustomer ? (
            <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 6, marginTop: 10 }}>
              <Store size={13} color={colors.textSecondary} />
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
            <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 4 }}>
              <Banknote size={14} color={colors.primary} />
              <Text style={{ color: colors.textSecondary, fontFamily: Fonts.medium, fontSize: 11 }}>أرباحك</Text>
            </View>
            <Text style={{ color: colors.primary, fontFamily: Fonts.extraBold, fontSize: 16 }}>
              {task.driver_earnings || '15.00'} ج.م
            </Text>
          </View>

          <View style={[styles.verticalHairline, { backgroundColor: colors.border }]} />

          <View style={styles.statCol}>
            <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 4 }}>
              <RotateCcw size={14} color="#EA580C" />
              <Text style={{ color: colors.textSecondary, fontFamily: Fonts.medium, fontSize: 11 }}>قيمة المرتجع</Text>
            </View>
            <Text style={{ color: '#EA580C', fontFamily: Fonts.extraBold, fontSize: 16 }}>
              {task.refund_amount} ج.م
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
                <View key={item.id}>
                  <View style={styles.itemRow}>
                    <Text style={{ color: colors.textSecondary, fontFamily: Fonts.bold, fontSize: 12 }}>
                      {item.total_price} ج.م
                    </Text>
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
                  </View>
                  {idx < items.length - 1 ? <View style={[styles.hairline, { backgroundColor: colors.border, marginTop: 8 }]} /> : null}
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

        {/* Action Section */}
        <View style={styles.section}>
          {isToCustomer ? (
            <>
              <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 13, textAlign: 'right' }}>
                تأكيد الاستلام من العميل
              </Text>

              {task.return_pickup_otp ? (
                <View style={[styles.otpBox, { backgroundColor: '#EFF6FF' }]}>
                  <ShieldCheck size={18} color="#2563EB" />
                  <View style={{ flex: 1, alignItems: 'flex-end' }}>
                    <Text style={{ color: '#1E40AF', fontFamily: Fonts.medium, fontSize: 11 }}>
                      أعطِ هذا الكود للعميل ليدخله في تطبيقه:
                    </Text>
                    <Text style={{ color: '#1D4ED8', fontFamily: Fonts.extraBold, fontSize: 26, letterSpacing: 6, marginTop: 2 }}>
                      {task.return_pickup_otp}
                    </Text>
                  </View>
                </View>
              ) : null}

              <TouchableOpacity
                onPress={handleUploadPickupPhoto}
                disabled={isSubmitting}
                style={[styles.photoBtn, { borderColor: '#EA580C', backgroundColor: '#FFF7ED' }]}
              >
                {isSubmitting ? (
                  <ActivityIndicator color="#EA580C" />
                ) : (
                  <>
                    <Camera size={18} color="#EA580C" />
                    <Text style={{ color: '#EA580C', fontFamily: Fonts.bold, fontSize: 13 }}>
                      {task.pickup_photo_url || pickupPhoto ? 'تحديث صورة المرتجع ✓' : 'تصوير المرتجع عند الاستلام 📸'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>

              {(pickupPhoto?.uri || task.pickup_photo_url) ? (
                <Image
                  source={{ uri: pickupPhoto?.uri || task.pickup_photo_url! }}
                  style={styles.previewImg}
                  resizeMode="cover"
                />
              ) : null}
            </>
          ) : (
            <>
              <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <CheckCircle2 size={16} color="#16A34A" />
                <Text style={{ color: '#15803D', fontFamily: Fonts.bold, fontSize: 13 }}>
                  تم استلام المرتجع من العميل — سلّمه للمتجر الآن
                </Text>
              </View>

              <TouchableOpacity
                onPress={handleCaptureDropoffPhoto}
                style={[styles.photoBtn, { borderColor: '#EA580C', backgroundColor: '#FFF7ED' }]}
              >
                <Camera size={18} color="#EA580C" />
                <Text style={{ color: '#EA580C', fontFamily: Fonts.bold, fontSize: 13 }}>
                  {dropoffPhoto ? 'تم التقاط صورة التسليم ✓' : 'تصوير المرتجع في المتجر 📸'}
                </Text>
              </TouchableOpacity>

              {dropoffPhoto?.uri ? (
                <Image source={{ uri: dropoffPhoto.uri }} style={styles.previewImg} resizeMode="cover" />
              ) : null}

              <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 12, textAlign: 'right', marginTop: 12 }}>
                رمز استلام المتجر (من شاشة التاجر)
              </Text>
              <TextInput
                value={storeOtp}
                onChangeText={(t) => {
                  setStoreOtp(t);
                  setErrorText(null);
                }}
                placeholder="أدخل الرمز المكون من 4 أرقام"
                placeholderTextColor={colors.textSecondary}
                keyboardType="number-pad"
                maxLength={6}
                style={[
                  styles.otpInput,
                  {
                    color: colors.text,
                    borderColor: colors.border,
                    backgroundColor: colors.surface,
                    fontFamily: Fonts.extraBold,
                  },
                ]}
              />

              <TouchableOpacity
                onPress={handleCompleteStore}
                disabled={isSubmitting}
                style={[styles.submitBtn, { backgroundColor: '#16A34A' }]}
              >
                {isSubmitting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={{ color: '#FFFFFF', fontFamily: Fonts.bold, fontSize: 14 }}>
                    تأكيد تسليم المرتجع وإنهاء الرحلة ✅
                  </Text>
                )}
              </TouchableOpacity>
            </>
          )}

          {errorText ? (
            <Text style={{ color: colors.danger, fontFamily: Fonts.bold, fontSize: 12, textAlign: 'right', marginTop: 8 }}>
              {errorText}
            </Text>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  callBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: Radius.full,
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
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
