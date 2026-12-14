import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { Image } from 'expo-image';
import { Camera, X, Users, Send, CheckCircle2 } from 'lucide-react-native';
import { useThemeStore } from '../store/themeStore';
import { Fonts, Radius } from '../constants/theme';
import { capturePhotoCrossPlatform, PickedMedia } from '../utils/mediaPicker';

interface AssistanceRequestModalProps {
  visible: boolean;
  isSubmitting?: boolean;
  isReturn?: boolean;
  onClose: () => void;
  onSubmit: (payload: { reason: string; count: number; photo?: PickedMedia | null }) => Promise<void>;
}

const QUICK_REASONS_DELIVERY = [
  'الطلب ضخم ولا يتسع للمركبة',
  'أصناف كثيرة / ثقيلة الوزن',
  'أصناف حساسة أو قابلة للانسكاب',
  'سبب آخر',
];

const QUICK_REASONS_RETURN = [
  'المرتجع ضخم ولا يتسع للمركبة',
  'أصناف مرتجعة كثيرة / ثقيلة',
  'سبب آخر',
];

export const AssistanceRequestModal: React.FC<AssistanceRequestModalProps> = React.memo(
  ({
    visible,
    isSubmitting = false,
    isReturn = false,
    onClose,
    onSubmit,
  }) => {
    const colors = useThemeStore((s) => s.colors);
    const quickReasons = isReturn ? QUICK_REASONS_RETURN : QUICK_REASONS_DELIVERY;
    const [selectedQuick, setSelectedQuick] = useState(quickReasons[0]);
    const [customReason, setCustomReason] = useState('');
    const [count, setCount] = useState<number>(1);
    const [photo, setPhoto] = useState<PickedMedia | null>(null);

    // Reset form state whenever modal opens or closes or switches mode
    useEffect(() => {
      setSelectedQuick(quickReasons[0]);
      setCustomReason('');
      setCount(1);
      setPhoto(null);
    }, [visible, isReturn]);

    const handlePickPhoto = async () => {
      const picked = await capturePhotoCrossPlatform();
      if (picked) setPhoto(picked);
    };

    const handleSend = async () => {
      const finalReason =
        selectedQuick === 'سبب آخر'
          ? customReason.trim() || 'طلب مساعدة كابتن'
          : customReason.trim()
          ? `${selectedQuick} — ${customReason.trim()}`
          : selectedQuick;
      await onSubmit({ reason: finalReason, count, photo });
    };

    return (
      <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
        <View style={[styles.overlay, { backgroundColor: colors.overlay }]}>
          <View style={[styles.sheet, { backgroundColor: colors.card }]}>
            <View style={[styles.header, { borderBottomColor: colors.border }]}>
              <View style={styles.titleRow}>
                <Users size={18} color={colors.info} />
                <Text style={[styles.title, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                  طلب مساعدة طيار من المشرف
                </Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                hitSlop={6}
                style={[styles.closeBtn, { backgroundColor: colors.surface }]}
                accessibilityLabel="إغلاق نافذة طلب المساعدة"
              >
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
              <Text style={[styles.label, { color: colors.text, fontFamily: Fonts.bold }]}>
                1. سبب طلب المساعدة
              </Text>
              <View style={styles.chipsWrap}>
                {quickReasons.map((r) => {
                  const active = selectedQuick === r;
                  return (
                    <TouchableOpacity
                      key={r}
                      onPress={() => setSelectedQuick(r)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? colors.infoLight : colors.surface,
                          borderColor: active ? colors.info : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? colors.info : colors.textSecondary,
                          fontFamily: active ? Fonts.bold : Fonts.medium,
                          fontSize: 12,
                        }}
                      >
                        {r}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TextInput
                value={customReason}
                onChangeText={setCustomReason}
                placeholder="أضف تفاصيل للمشرف (اختياري)..."
                placeholderTextColor={colors.textMuted}
                multiline
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.border,
                    color: colors.text,
                    fontFamily: Fonts.regular,
                  },
                ]}
              />

              <Text style={[styles.label, { color: colors.text, fontFamily: Fonts.bold }]}>
                2. عدد الطيارين المساعدين المطلوب
              </Text>
              <View style={styles.countRow}>
                {[1, 2, 3].map((n) => {
                  const active = count === n;
                  return (
                    <TouchableOpacity
                      key={n}
                      onPress={() => setCount(n)}
                      style={[
                        styles.countBtn,
                        {
                          backgroundColor: active ? colors.primary : colors.surface,
                          borderColor: active ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Users size={15} color={active ? colors.white : colors.textSecondary} />
                      <Text
                        style={{
                          color: active ? colors.white : colors.text,
                          fontFamily: Fonts.bold,
                          fontSize: 13,
                        }}
                      >
                        {n} {n === 1 ? 'طيار' : 'طيارين'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                onPress={handlePickPhoto}
                style={[
                  styles.photoBtn,
                  {
                    borderColor: photo ? colors.success : colors.border,
                    backgroundColor: photo ? colors.successLight : colors.surface,
                  },
                ]}
              >
                {photo ? (
                  <CheckCircle2 size={18} color={colors.success} />
                ) : (
                  <Camera size={18} color={colors.primary} />
                )}
                <Text
                  style={{
                    color: photo ? colors.success : colors.text,
                    fontFamily: Fonts.bold,
                    fontSize: 12,
                  }}
                >
                  {photo ? 'تم إرفاق صورة الشحنة (اضغط للتغيير)' : 'إرفاق صورة للطلب/الأكياس (اختياري)'}
                </Text>
              </TouchableOpacity>

              {photo?.uri ? (
                <Image
                  source={{ uri: photo.uri }}
                  style={styles.previewImg}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : null}

              <TouchableOpacity
                disabled={isSubmitting}
                onPress={handleSend}
                style={[styles.submitBtn, { backgroundColor: colors.info }]}
              >
                {isSubmitting ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <>
                    <Send size={16} color={colors.white} />
                    <Text style={{ color: colors.white, fontFamily: Fonts.bold, fontSize: 14 }}>
                      إرسال الطلب للمشرف وفتح المحادثة
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    );
  }
);
AssistanceRequestModal.displayName = 'AssistanceRequestModal';

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '88%',
  },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 15,
  },
  body: {
    padding: 16,
    gap: 12,
  },
  label: {
    fontSize: 13,
    textAlign: 'right',
  },
  chipsWrap: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  input: {
    minHeight: 68,
    borderRadius: Radius.md,
    borderWidth: 1,
    padding: 10,
    textAlign: 'right',
    textAlignVertical: 'top',
    fontSize: 13,
  },
  countRow: {
    flexDirection: 'row-reverse',
    gap: 8,
  },
  countBtn: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  photoBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  previewImg: {
    width: '100%',
    height: 130,
    borderRadius: 10,
  },
  submitBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
    marginTop: 4,
  },
});
