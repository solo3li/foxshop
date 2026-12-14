import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
} from 'react-native';
import { CheckCircle, X } from 'lucide-react-native';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import { api } from '../../services/api';
import { formatEGP } from '../../utils/currency';

interface PendingStoreSettlement {
  id: string;
  restaurant_id?: string;
  restaurant?: string;
  restaurant_name: string;
  restaurant_address?: string;
  orders_count: number;
  total_goods_amount: string | number;
}

interface StoreSettlementOtpModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess: (title: string, message: string) => void;
}

export const StoreSettlementOtpModal: React.FC<StoreSettlementOtpModalProps> = ({
  visible,
  onClose,
  onSuccess,
}) => {
  const colors = useThemeStore((s) => s.colors);
  const [pendingStores, setPendingStores] = useState<PendingStoreSettlement[]>([]);
  const [isLoadingPending, setIsLoadingPending] = useState(false);
  const [selectedStoreId, setSelectedStoreId] = useState<string>('');
  const [otpCode, setOtpCode] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  useEffect(() => {
    if (!visible) {
      setErrorMsg(null);
      return;
    }

    let cancelled = false;
    const loadPending = async () => {
      setIsLoadingPending(true);
      setErrorMsg(null);
      const res = await api.get('/api/v1/driver/settlement/pending/');
      if (cancelled) return;

      const list: PendingStoreSettlement[] = Array.isArray(res.data)
        ? res.data
        : Array.isArray(res.data?.settlements)
        ? res.data.settlements
        : [];
      setPendingStores(list);
      if (list.length > 0) {
        const first = list[0];
        const firstKey = first.restaurant_id || first.restaurant || first.id;
        setSelectedStoreId((prev) => {
          const exists = list.some(
            (s) => (s.restaurant_id || s.restaurant || s.id) === prev
          );
          return exists ? prev : firstKey;
        });
      } else {
        setSelectedStoreId('');
      }
      setIsLoadingPending(false);
    };

    void loadPending();
    return () => {
      cancelled = true;
    };
  }, [visible]);

  const handleVerifyStoreOtp = async () => {
    setErrorMsg(null);
    if (!selectedStoreId) {
      setErrorMsg('يرجى اختيار المتجر المراد تسليم النقدية له');
      return;
    }
    const cleanOtp = otpCode.trim();
    if (!cleanOtp || cleanOtp.length !== 6) {
      setErrorMsg('يرجى إدخال رمز التحقق OTP المكون من 6 أرقام والمقدم من المتجر');
      return;
    }

    setIsVerifying(true);
    const targetSettlement = pendingStores.find(
      (s) =>
        s.restaurant_id === selectedStoreId ||
        s.restaurant === selectedStoreId ||
        s.id === selectedStoreId
    );

    const res = await api.post('/api/v1/driver/settlement/verify-otp/', {
      settlement_id: targetSettlement?.id,
      restaurant_id:
        targetSettlement?.restaurant_id || targetSettlement?.restaurant || selectedStoreId,
      otp_code: cleanOtp,
    });

    setIsVerifying(false);

    if (res.data) {
      const settled = res.data.settlement;
      const remainingCash = res.data.remaining_cash_in_hand;
      const goodsAmount = parseFloat(String(settled?.total_goods_amount || '0')) || 0;

      setOtpCode('');
      setErrorMsg(null);
      onClose();
      onSuccess(
        'تم إخلاء العهدة بنجاح',
        `تم تأكيد تسليم الكاش للمتجر بمبلغ ${formatEGP(goodsAmount, { forceDecimals: true })} وإخلاء عهدتك.\nالمتبقي في عهدتك: ${formatEGP(remainingCash ?? 0, { forceDecimals: true })}`
      );
    } else {
      setErrorMsg(res.error || 'رمز OTP غير صحيح أو منتهي الصلاحية');
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={[styles.modalOverlay, { backgroundColor: colors.overlay }]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollCenter}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={[styles.modalCard, Shadows.floating, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                تسليم كاش المتجر (OTP)
              </Text>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.modalCloseBtn, { backgroundColor: colors.surface }]}
                accessibilityLabel="إغلاق"
              >
                <X size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.modalSubtitle, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              اختر المتجر لتوريد مبالغ طلبات الكاش المسلمة، واستلم رمز الـ OTP المكون من 6 أرقام من المتجر لإخلاء عهدتك فوراً:
            </Text>

            {errorMsg ? (
              <View style={[styles.errorBox, { backgroundColor: colors.dangerLight }]}>
                <Text style={[styles.errorText, { color: colors.danger, fontFamily: Fonts.bold }]}>
                  {errorMsg}
                </Text>
              </View>
            ) : null}

            {isLoadingPending ? (
              <View style={styles.loadingState}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={[styles.loadingText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                  جاري فحص المتاجر المعلقة...
                </Text>
              </View>
            ) : pendingStores.length === 0 ? (
              <View style={[styles.emptyBox, { backgroundColor: colors.surface }]}>
                <CheckCircle size={32} color={colors.success} />
                <Text style={[styles.emptyTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                  لا توجد عهدة كاش مستحقة للمتاجر
                </Text>
                <Text style={[styles.emptySub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                  لقد قمت بتسوية جميع مبالغ الطلبات النقدية المسلمة بنجاح
                </Text>
              </View>
            ) : (
              <View style={styles.formContent}>
                <Text style={[styles.inputLabel, { color: colors.text, fontFamily: Fonts.bold }]}>
                  اختر المتجر:
                </Text>
                {pendingStores.map((store) => {
                  const storeKey = store.restaurant_id || store.restaurant || store.id;
                  const isSelected = selectedStoreId === storeKey;
                  return (
                    <TouchableOpacity
                      key={storeKey}
                      onPress={() => setSelectedStoreId(storeKey)}
                      activeOpacity={0.8}
                      style={[
                        styles.storeSelectRow,
                        {
                          backgroundColor: isSelected ? colors.primaryLight : colors.surface,
                          borderColor: isSelected ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <View style={styles.storeInfoCol}>
                        <Text style={[styles.storeName, { color: colors.text, fontFamily: Fonts.bold }]}>
                          {store.restaurant_name}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={[styles.storeSub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}
                        >
                          {store.orders_count} طلبات كاش
                          {store.restaurant_address ? ` • ${store.restaurant_address}` : ''}
                        </Text>
                      </View>
                      <View style={styles.storeAmountCol}>
                        <Text style={[styles.storeAmount, { color: colors.primary, fontFamily: Fonts.extraBold }]}>
                          {formatEGP(store.total_goods_amount, { forceDecimals: true })}
                        </Text>
                        <Text style={[styles.storeAmountHint, { color: colors.textMuted, fontFamily: Fonts.regular }]}>
                          قيمة البضاعة 100%
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}

                {/* OTP Input */}
                <View style={styles.inputGroup}>
                  <Text style={[styles.inputLabel, { color: colors.textSecondary, fontFamily: Fonts.bold }]}>
                    رمز التحقق (OTP) المستلم من التاجر:
                  </Text>
                  <TextInput
                    style={[
                      styles.textInput,
                      styles.otpTextInput,
                      {
                        backgroundColor: colors.inputBg,
                        borderColor: colors.border,
                        color: colors.text,
                        fontFamily: Fonts.extraBold,
                      },
                    ]}
                    placeholder="••••••"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={6}
                    value={otpCode}
                    onChangeText={(val) => {
                      setOtpCode(val.replace(/[^0-9]/g, ''));
                      if (errorMsg) setErrorMsg(null);
                    }}
                    textAlign="center"
                  />
                  <Text style={[styles.otpHint, { color: colors.textMuted, fontFamily: Fonts.regular }]}>
                    * اطلب من صاحب المتجر إعطائك رمز الـ OTP بعد تسليمه المبلغ كاملاً.
                  </Text>
                </View>

                {/* Verify OTP Button */}
                <TouchableOpacity
                  onPress={handleVerifyStoreOtp}
                  disabled={isVerifying}
                  activeOpacity={0.85}
                  style={[
                    styles.modalSubmitBtn,
                    { backgroundColor: colors.primary, opacity: isVerifying ? 0.7 : 1 },
                  ]}
                >
                  {isVerifying ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={[styles.modalSubmitBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                      تأكيد تسليم الكاش وإخلاء العهدة
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
  },
  scrollCenter: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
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
    fontSize: 18,
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSubtitle: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'right',
  },
  errorBox: {
    padding: 10,
    borderRadius: Radius.md,
  },
  errorText: {
    fontSize: 12,
    textAlign: 'right',
  },
  loadingState: {
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  loadingText: {
    fontSize: 12,
  },
  emptyBox: {
    borderRadius: Radius.md,
    padding: Spacing.lg,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  formContent: {
    gap: Spacing.sm,
  },
  inputGroup: {
    gap: 6,
    marginTop: 4,
  },
  inputLabel: {
    fontSize: 13,
    textAlign: 'right',
  },
  storeSelectRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.sm,
  },
  storeInfoCol: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 2,
  },
  storeName: {
    fontSize: 13,
    textAlign: 'right',
  },
  storeSub: {
    fontSize: 11,
    textAlign: 'right',
  },
  storeAmountCol: {
    alignItems: 'flex-start',
  },
  storeAmount: {
    fontSize: 14,
  },
  storeAmountHint: {
    fontSize: 10,
  },
  textInput: {
    borderRadius: Radius.md,
    borderWidth: 1,
    padding: Spacing.md,
  },
  otpTextInput: {
    fontSize: 26,
    letterSpacing: 8,
  },
  otpHint: {
    fontSize: 11,
    textAlign: 'right',
  },
  modalSubmitBtn: {
    paddingVertical: 14,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.xs,
  },
  modalSubmitBtnText: {
    fontSize: 15,
  },
});
