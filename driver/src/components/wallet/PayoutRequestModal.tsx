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
import { Building, Smartphone, X, Zap } from 'lucide-react-native';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import { api } from '../../services/api';
import { formatEGP } from '../../utils/currency';

type PayoutMethod = 'INSTAPAY' | 'VODAFONE_CASH' | 'BANK';

interface PayoutRequestModalProps {
  visible: boolean;
  walletBalance: string;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

const PAYOUT_METHODS: ReadonlyArray<{
  id: PayoutMethod;
  label: string;
  icon: typeof Zap;
}> = [
  { id: 'INSTAPAY', label: 'انستاباي', icon: Zap },
  { id: 'VODAFONE_CASH', label: 'فودافون كاش', icon: Smartphone },
  { id: 'BANK', label: 'تحويل بنكي', icon: Building },
];

export const PayoutRequestModal: React.FC<PayoutRequestModalProps> = ({
  visible,
  walletBalance,
  onClose,
  onSuccess,
}) => {
  const colors = useThemeStore((s) => s.colors);
  const [payoutMethod, setPayoutMethod] = useState<PayoutMethod>('INSTAPAY');
  const [payoutIdentifier, setPayoutIdentifier] = useState('');
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!visible) {
      setPayoutError(null);
    }
  }, [visible]);

  const handleRequestPayout = async () => {
    setPayoutError(null);
    const amountNum = parseFloat(payoutAmount);
    if (!payoutAmount || Number.isNaN(amountNum) || amountNum <= 0) {
      setPayoutError('يرجى إدخال مبلغ صحيح لسحبه');
      return;
    }
    if (amountNum < 50) {
      setPayoutError('الحد الأدنى لسحب الأرباح هو 50 ج.م');
      return;
    }
    if (!payoutIdentifier.trim()) {
      setPayoutError('يرجى إدخال تفاصيل حساب التحويل (رقم المحفظة أو عنوان InstaPay)');
      return;
    }

    setIsSubmitting(true);
    const methodLabel =
      payoutMethod === 'INSTAPAY'
        ? 'انستاباي'
        : payoutMethod === 'VODAFONE_CASH'
        ? 'فودافون كاش'
        : 'تحويل بنكي';

    const res = await api.post('/api/v1/driver/wallet/payout-request/', {
      amount: amountNum.toFixed(2),
      note: `${methodLabel}: ${payoutIdentifier.trim()}`,
    });

    setIsSubmitting(false);

    if (res.data) {
      const successMsg =
        res.data.message ||
        `تم رفع طلب سحب مبلغ ${formatEGP(amountNum)} بنجاح، وسيتم إيداعها بحسابك خلال ساعتين.`;
      setPayoutAmount('');
      setPayoutIdentifier('');
      setPayoutError(null);
      onClose();
      onSuccess(successMsg);
    } else {
      setPayoutError(res.error || 'حدث خطأ أثناء إرسال طلب السحب');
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
                طلب سحب أرباحك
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
              الرصيد المتاح للسحب: {formatEGP(walletBalance, { forceDecimals: true })} — اختر طريقة السحب وأدخل المبلغ (الحد الأدنى 50 ج.م):
            </Text>

            {payoutError ? (
              <View style={[styles.errorBox, { backgroundColor: colors.dangerLight }]}>
                <Text style={[styles.errorText, { color: colors.danger, fontFamily: Fonts.bold }]}>
                  {payoutError}
                </Text>
              </View>
            ) : null}

            {/* Method Selector */}
            <View style={styles.methodSelectorRow}>
              {PAYOUT_METHODS.map((m) => {
                const IconComponent = m.icon;
                const isSelected = payoutMethod === m.id;
                return (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => setPayoutMethod(m.id)}
                    activeOpacity={0.8}
                    style={[
                      styles.methodOption,
                      {
                        backgroundColor: isSelected ? colors.primaryLight : colors.surface,
                        borderColor: isSelected ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <IconComponent size={20} color={isSelected ? colors.primary : colors.textSecondary} />
                    <Text
                      style={[
                        styles.methodLabel,
                        {
                          color: isSelected ? colors.primary : colors.text,
                          fontFamily: isSelected ? Fonts.bold : Fonts.medium,
                        },
                      ]}
                    >
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Identifier Input */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                {payoutMethod === 'INSTAPAY'
                  ? 'عنوان الدفع اللحظي (IPA) أو رقم الهاتف:'
                  : payoutMethod === 'VODAFONE_CASH'
                  ? 'رقم محفظة فودافون كاش:'
                  : 'رقم الآيبان البنكي (IBAN):'}
              </Text>
              <TextInput
                style={[
                  styles.textInput,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.border,
                    color: colors.text,
                    fontFamily: Fonts.medium,
                  },
                ]}
                placeholder={
                  payoutMethod === 'INSTAPAY'
                    ? 'user@instapay أو 01012345678'
                    : payoutMethod === 'VODAFONE_CASH'
                    ? '010XXXXXXXX'
                    : 'EG0000000000000000000000000'
                }
                placeholderTextColor={colors.textMuted}
                value={payoutIdentifier}
                onChangeText={setPayoutIdentifier}
                textAlign="right"
              />
            </View>

            {/* Amount Input */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                المبلغ المراد سحبه (ج.م):
              </Text>
              <TextInput
                style={[
                  styles.textInput,
                  styles.amountInput,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.border,
                    color: colors.text,
                    fontFamily: Fonts.extraBold,
                  },
                ]}
                placeholder="100"
                placeholderTextColor={colors.textMuted}
                keyboardType="decimal-pad"
                value={payoutAmount}
                onChangeText={setPayoutAmount}
                textAlign="center"
              />
            </View>

            {/* Submit Payout Button */}
            <TouchableOpacity
              onPress={handleRequestPayout}
              disabled={isSubmitting}
              activeOpacity={0.85}
              style={[
                styles.modalSubmitBtn,
                { backgroundColor: colors.primary, opacity: isSubmitting ? 0.7 : 1 },
              ]}
            >
              {isSubmitting ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={[styles.modalSubmitBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                  تأكيد وإرسال طلب السحب
                </Text>
              )}
            </TouchableOpacity>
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
  methodSelectorRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.sm,
  },
  methodOption: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
    gap: 6,
  },
  methodLabel: {
    fontSize: 12,
  },
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    fontSize: 13,
    textAlign: 'right',
  },
  textInput: {
    borderRadius: Radius.md,
    borderWidth: 1,
    padding: Spacing.md,
    fontSize: 14,
  },
  amountInput: {
    fontSize: 18,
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
