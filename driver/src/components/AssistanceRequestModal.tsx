import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  Image,
  ScrollView,
} from 'react-native';
import { Camera, X, Users, Send } from 'lucide-react-native';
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

export const AssistanceRequestModal: React.FC<AssistanceRequestModalProps> = ({
  visible,
  isSubmitting = false,
  isReturn = false,
  onClose,
  onSubmit,
}) => {
  const { colors } = useThemeStore();
  const quickReasons = isReturn ? QUICK_REASONS_RETURN : QUICK_REASONS_DELIVERY;
  const [selectedQuick, setSelectedQuick] = useState(quickReasons[0]);
  const [customReason, setCustomReason] = useState('');
  const [count, setCount] = useState<number>(1);
  const [photo, setPhoto] = useState<PickedMedia | null>(null);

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
      <View style={styles.overlay}>
        <View style={[styles.sheet, { backgroundColor: colors.card }]}>
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={20} color={colors.textSecondary} />
            </TouchableOpacity>
            <Text style={[styles.title, { color: colors.text, fontFamily: Fonts.extraBold }]}>
              🤝 طلب مساعدة طيار من المشرف
            </Text>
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
                        backgroundColor: active ? '#EFF6FF' : colors.surface,
                        borderColor: active ? '#2563EB' : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? '#1D4ED8' : colors.textSecondary,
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
                  backgroundColor: colors.surface,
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
                    <Users size={15} color={active ? '#FFFFFF' : colors.textSecondary} />
                    <Text
                      style={{
                        color: active ? '#FFFFFF' : colors.text,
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
              style={[styles.photoBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
            >
              <Camera size={18} color={colors.primary} />
              <Text style={{ color: colors.text, fontFamily: Fonts.bold, fontSize: 12 }}>
                {photo ? 'تم إرفاق صورة الشحنة ✓ (اضغط للتغيير)' : 'إرفاق صورة للطلب/الأكياس (اختياري) 📸'}
              </Text>
            </TouchableOpacity>

            {photo?.uri ? (
              <Image source={{ uri: photo.uri }} style={styles.previewImg} resizeMode="cover" />
            ) : null}

            <TouchableOpacity
              disabled={isSubmitting}
              onPress={handleSend}
              style={[styles.submitBtn, { backgroundColor: '#2563EB' }]}
            >
              {isSubmitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Send size={16} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontFamily: Fonts.bold, fontSize: 14 }}>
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
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '88%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  closeBtn: {
    padding: 4,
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
