import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { X, Send } from 'lucide-react-native';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Radius, Shadows, Spacing } from '../../constants/theme';

const CANNED_MESSAGES = [
  'أنا في الطريق إليك الآن بالطلب',
  'وصلت لعنوانك وبانتظارك بالأسفل',
  'أرجو تجهيز رمز الاستلام (OTP)',
  'الرجاء الرد على الهاتف لتسليم وجبتك',
] as const;

interface QuickChatModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectMessage: (msg: string) => void;
}

export const QuickChatModal: React.FC<QuickChatModalProps> = React.memo(
  ({ visible, onClose, onSelectMessage }) => {
    const colors = useThemeStore((s) => s.colors);

    return (
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={onClose}
      >
        <View style={[styles.modalOverlay, { backgroundColor: colors.overlay }]}>
          <View style={[styles.modalCard, Shadows.floating, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={onClose}
                hitSlop={8}
                style={[styles.modalCloseBtn, { backgroundColor: colors.surface }]}
                accessibilityLabel="إغلاق الرسائل السريعة"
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
              {CANNED_MESSAGES.map((msg) => (
                <TouchableOpacity
                  key={msg}
                  onPress={() => onSelectMessage(msg)}
                  activeOpacity={0.75}
                  style={[styles.cannedItem, { backgroundColor: colors.surface }]}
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
    );
  }
);
QuickChatModal.displayName = 'QuickChatModal';

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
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
    width: 40,
    height: 40,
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
});
