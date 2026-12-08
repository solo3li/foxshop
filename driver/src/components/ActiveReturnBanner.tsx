import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  TextInput,
  ActivityIndicator,
  Image,
  Alert,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RotateCcw, Camera, X, ShieldCheck, Store, User } from 'lucide-react-native';
import { api } from '../services/api';
import { centrifugo } from '../services/centrifugo';
import { useThemeStore } from '../store/themeStore';
import { useAuthStore } from '../store/authStore';
import { Fonts, Radius, Shadows, Spacing } from '../constants/theme';
import { capturePhotoCrossPlatform, appendMediaToFormData, PickedMedia } from '../utils/mediaPicker';

interface DriverReturnTask {
  id: string;
  order_number: string;
  restaurant_name: string;
  restaurant_address?: string;
  customer_name: string;
  customer_phone?: string;
  status: 'ASSIGNED' | 'PICKED_UP_FROM_CUSTOMER';
  status_display: string;
  refund_amount: string;
  reason?: string;
  return_pickup_otp?: string | null;
  pickup_photo_url?: string | null;
}

export const ActiveReturnBanner: React.FC = () => {
  const { colors } = useThemeStore();
  const { user, isAuthenticated } = useAuthStore();
  const [returns, setReturns] = useState<DriverReturnTask[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [pickupPhoto, setPickupPhoto] = useState<PickedMedia | null>(null);
  const [dropoffPhoto, setDropoffPhoto] = useState<PickedMedia | null>(null);
  const [storeOtp, setStoreOtp] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchReturns = useCallback(async () => {
    if (!isAuthenticated) return;
    const res = await api.get<{ returns: DriverReturnTask[] }>('/api/v1/driver/returns/');
    if (res.data?.returns) {
      setReturns(res.data.returns);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    fetchReturns();
    if (!user?.id) return;
    const unsub1 = centrifugo.subscribe(`driver_${user.id}`, (data: any) => {
      if (data?.return_id) fetchReturns();
    });
    return () => {
      unsub1();
    };
  }, [user?.id, fetchReturns]);

  if (!returns.length) return null;
  const task = returns[0];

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
      await fetchReturns();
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
      setErrorText('يجب تصوير المرتجع عند تسليمه للمتجر');
      return;
    }
    if (storeOtp.trim().length < 4) {
      setErrorText('يرجى إدخال رمز استلام المتجر (4 أرقام)');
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
      setPickupPhoto(null);
      setStoreOtp('');
      setModalVisible(false);
      await fetchReturns();
      Alert.alert('تم الإرجاع', res.data.message || 'تم تسليم المرتجع للمتجر بنجاح');
    } else {
      setErrorText(res.error || 'تعذر إتمام تسليم المرتجع للمتجر');
    }
  };

  return (
    <>
      <TouchableOpacity
        onPress={() => {
          fetchReturns();
          setModalVisible(true);
        }}
        activeOpacity={0.88}
        style={[styles.floatingBanner, Shadows.floating, { backgroundColor: '#EA580C' }]}
      >
        <RotateCcw size={18} color="#FFFFFF" />
        <Text style={[styles.bannerText, { fontFamily: Fonts.bold }]}>
          مهمة إرجاع #{task.order_number}
        </Text>
      </TouchableOpacity>

      <Modal visible={modalVisible} transparent animationType="slide" onRequestClose={() => setModalVisible(false)}>
        <View style={styles.overlay}>
          <SafeAreaView edges={['top', 'bottom']} style={[styles.modalCard, { backgroundColor: colors.card }]}>
            <View style={styles.header}>
              <TouchableOpacity onPress={() => setModalVisible(false)} style={[styles.closeBtn, { backgroundColor: colors.surface }]}>
                <X size={18} color={colors.text} />
              </TouchableOpacity>
              <Text style={[styles.title, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                مهمة إرجاع #{task.order_number}
              </Text>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.md }}>
              <View style={[styles.infoBox, { backgroundColor: colors.surface }]}>
                <View style={styles.rowRight}>
                  <User size={16} color={colors.primary} />
                  <Text style={[styles.infoText, { color: colors.text, fontFamily: Fonts.bold }]}>
                    العميل: {task.customer_name} {task.customer_phone ? `(${task.customer_phone})` : ''}
                  </Text>
                </View>
                <View style={styles.rowRight}>
                  <Store size={16} color={colors.secondary} />
                  <Text style={[styles.infoText, { color: colors.text, fontFamily: Fonts.bold }]}>
                    المتجر: {task.restaurant_name}
                  </Text>
                </View>
                <Text style={[styles.subText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                  الحالة: {task.status_display}
                </Text>
              </View>

              {task.status === 'ASSIGNED' && (
                <View style={[styles.otpCard, { backgroundColor: colors.surface, borderColor: colors.primary }]}>
                  <ShieldCheck size={22} color={colors.primary} />
                  <Text style={[styles.otpLabel, { color: colors.text, fontFamily: Fonts.bold }]}>
                    رمز تأكيد استلام المرتجع من العميل (OTP)
                  </Text>
                  <Text style={[styles.otpCode, { color: colors.primary, fontFamily: Fonts.extraBold }]}>
                    {task.return_pickup_otp || '----'}
                  </Text>
                  <Text style={[styles.subText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                    أعطِ هذا الرمز للعميل ليدخله في تطبيقه لتأكيد تسليم المرتجع لك
                  </Text>

                  <TouchableOpacity
                    onPress={handleUploadPickupPhoto}
                    disabled={isSubmitting}
                    style={[styles.photoBtn, { borderColor: pickupPhoto || task.pickup_photo_url ? colors.success : colors.primary }]}
                  >
                    {pickupPhoto ? (
                      <Image source={{ uri: pickupPhoto.uri }} style={styles.previewImg} />
                    ) : (
                      <>
                        <Camera size={22} color={colors.primary} />
                        <Text style={[styles.photoBtnText, { color: colors.text, fontFamily: Fonts.bold }]}>
                          {task.pickup_photo_url ? 'تم تصوير المرتجع ✓ (إعادة التصوير)' : 'تصوير المرتجع عند الاستلام من العميل'}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              )}

              {task.status === 'PICKED_UP_FROM_CUSTOMER' && (
                <View style={{ gap: Spacing.md }}>
                  <TouchableOpacity
                    onPress={handleCaptureDropoffPhoto}
                    style={[styles.photoBtn, { borderColor: dropoffPhoto ? colors.success : colors.primary }]}
                  >
                    {dropoffPhoto ? (
                      <Image source={{ uri: dropoffPhoto.uri }} style={styles.previewImg} />
                    ) : (
                      <>
                        <Camera size={22} color={colors.primary} />
                        <Text style={[styles.photoBtnText, { color: colors.text, fontFamily: Fonts.bold }]}>
                          تصوير المرتجع عند تسليمه للمتجر
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <View style={{ alignItems: 'center', gap: 6 }}>
                    <Text style={[styles.otpLabel, { color: colors.text, fontFamily: Fonts.bold }]}>
                      رمز استلام المتجر للمرتجع (من التاجر)
                    </Text>
                    <TextInput
                      value={storeOtp}
                      onChangeText={(t) => {
                        setStoreOtp(t);
                        setErrorText(null);
                      }}
                      placeholder="----"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="number-pad"
                      maxLength={4}
                      textAlign="center"
                      style={[
                        styles.otpInput,
                        { backgroundColor: colors.surface, color: colors.text, borderColor: colors.border, fontFamily: Fonts.extraBold },
                      ]}
                    />
                  </View>

                  <TouchableOpacity
                    onPress={handleCompleteStore}
                    disabled={isSubmitting}
                    style={[styles.submitBtn, { backgroundColor: colors.success }]}
                  >
                    {isSubmitting ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text style={[styles.submitText, { fontFamily: Fonts.bold }]}>
                        تأكيد تسليم المرتجع للمتجر وإنهاء المهمة
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}

              {errorText && (
                <Text style={{ color: colors.danger, textAlign: 'center', fontSize: 12, fontFamily: Fonts.medium }}>
                  {errorText}
                </Text>
              )}
            </ScrollView>
          </SafeAreaView>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  floatingBanner: {
    position: 'absolute',
    top: 120,
    left: 16,
    zIndex: 40,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Radius.full,
  },
  bannerText: {
    color: '#FFFFFF',
    fontSize: 13,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    maxHeight: '85%',
  },
  header: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  title: { fontSize: 16 },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBox: {
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: 6,
  },
  rowRight: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  infoText: { fontSize: 13, textAlign: 'right' },
  subText: { fontSize: 12, textAlign: 'center' },
  otpCard: {
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    padding: Spacing.md,
    alignItems: 'center',
    gap: 8,
  },
  otpLabel: { fontSize: 13, textAlign: 'center' },
  otpCode: { fontSize: 32, letterSpacing: 8 },
  photoBtn: {
    width: '100%',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: Radius.lg,
    padding: Spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  photoBtnText: { fontSize: 13, textAlign: 'center' },
  previewImg: { width: '100%', height: 130, borderRadius: Radius.md, resizeMode: 'cover' },
  otpInput: {
    width: 150,
    height: 48,
    borderRadius: Radius.md,
    borderWidth: 1,
    fontSize: 24,
    letterSpacing: 8,
  },
  submitBtn: {
    height: 48,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { color: '#FFFFFF', fontSize: 14 },
});
