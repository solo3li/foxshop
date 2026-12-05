import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Modal,
  Platform,
  Alert,
} from 'react-native';
import { useShiftStore, ShiftStatus } from '../store/shiftStore';
import { useTripStore } from '../store/tripStore';
import { useThemeStore } from '../store/themeStore';
import { Fonts, Radius, Spacing } from '../constants/theme';
import { Power, Coffee, PowerOff, AlertTriangle } from 'lucide-react-native';

export const ShiftSlider: React.FC = () => {
  const { colors } = useThemeStore();
  const { status, isUpdating, setShiftStatus } = useShiftStore();
  const activeTrip = useTripStore((state) => state.activeTrip);

  const [pendingStatus, setPendingStatus] = useState<ShiftStatus | null>(null);
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);

  const options: Array<{
    key: ShiftStatus;
    label: string;
    color: string;
    icon: any;
    confirmText: string;
  }> = [
    {
      key: 'ONLINE',
      label: 'متصل للعمل',
      color: colors.success,
      icon: Power,
      confirmText: 'هل أنت متأكد من تفعيل حالة (متصل للعمل) لبدء استقبال الطلبات؟',
    },
    {
      key: 'BREAK',
      label: 'استراحة',
      color: colors.warning,
      icon: Coffee,
      confirmText: 'هل أنت متأكد من الدخول في (استراحة) مؤقتة؟ لن تصلك طلبات جديدة خلال الاستراحة.',
    },
    {
      key: 'OFFLINE',
      label: 'غير متصل',
      color: colors.danger,
      icon: PowerOff,
      confirmText: 'هل أنت متأكد من التحويل إلى (غير متصل) وإيقاف استقبال الطلبات؟',
    },
  ];

  const handlePressOption = (nextKey: ShiftStatus) => {
    if (isUpdating || nextKey === status) return;

    if ((nextKey === 'BREAK' || nextKey === 'OFFLINE') && activeTrip) {
      const msg = `لا يمكنك الدخول في استراحة أو إنهاء العمل أثناء وجود طلب نشط (#${activeTrip.order_number}). يرجى إتمام تسليم الطلب أولاً.`;
      if (Platform.OS === 'web') {
        setBlockedMessage(msg);
      } else {
        Alert.alert('تنبيه', msg);
      }
      return;
    }

    setPendingStatus(nextKey);
  };

  const handleConfirmChange = async () => {
    if (!pendingStatus) return;
    const target = pendingStatus;
    setPendingStatus(null);

    const ok = await setShiftStatus(target);
    if (!ok) {
      const err = useShiftStore.getState().shiftError || 'تعذر تغيير حالة العمل، يرجى المحاولة مرة أخرى.';
      if (Platform.OS === 'web') {
        setBlockedMessage(err);
      } else {
        Alert.alert('تنبيه', err);
      }
    }
  };

  const pendingOption = options.find((o) => o.key === pendingStatus) || null;
  const PendingIcon = pendingOption?.icon || Power;

  return (
    <>
      <View style={[styles.container, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {options.map((opt) => {
          const isActive = status === opt.key;
          const IconComponent = opt.icon;

          return (
            <TouchableOpacity
              key={opt.key}
              onPress={() => handlePressOption(opt.key)}
              disabled={isUpdating}
              activeOpacity={0.8}
              style={[
                styles.optionButton,
                isActive && {
                  backgroundColor: opt.color,
                  shadowColor: opt.color,
                  shadowOffset: { width: 0, height: 2 },
                  shadowOpacity: 0.35,
                  shadowRadius: 4,
                  elevation: 3,
                },
              ]}
            >
              {isUpdating && isActive ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <View style={styles.buttonContent}>
                  <IconComponent
                    size={16}
                    color={isActive ? '#FFFFFF' : colors.textSecondary}
                    strokeWidth={2.2}
                  />
                  <Text
                    style={[
                      styles.optionLabel,
                      {
                        color: isActive ? '#FFFFFF' : colors.textSecondary,
                        fontFamily: isActive ? Fonts.bold : Fonts.medium,
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Confirmation Modal */}
      <Modal
        visible={pendingOption !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPendingStatus(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View
              style={[
                styles.modalIconCircle,
                { backgroundColor: (pendingOption?.color || colors.primary) + '20' },
              ]}
            >
              <PendingIcon size={26} color={pendingOption?.color || colors.primary} />
            </View>
            <Text style={[styles.modalTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
              تأكيد تغيير حالة العمل
            </Text>
            <Text style={[styles.modalDesc, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              {pendingOption?.confirmText}
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={() => setPendingStatus(null)}
                activeOpacity={0.8}
                style={[styles.modalBtn, { backgroundColor: colors.surface }]}
              >
                <Text style={[styles.modalBtnText, { color: colors.text, fontFamily: Fonts.bold }]}>
                  إلغاء
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmChange}
                activeOpacity={0.85}
                style={[styles.modalBtn, { backgroundColor: pendingOption?.color || colors.primary }]}
              >
                <Text style={[styles.modalBtnText, { color: '#FFFFFF', fontFamily: Fonts.bold }]}>
                  موافق
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Active Order / Blocked Alert Modal */}
      <Modal
        visible={blockedMessage !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setBlockedMessage(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.modalIconCircle, { backgroundColor: colors.warning + '20' }]}>
              <AlertTriangle size={26} color={colors.warning} />
            </View>
            <Text style={[styles.modalTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
              غير مسموح حالياً
            </Text>
            <Text style={[styles.modalDesc, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              {blockedMessage}
            </Text>
            <TouchableOpacity
              onPress={() => setBlockedMessage(null)}
              activeOpacity={0.85}
              style={[styles.modalBtn, { backgroundColor: colors.primary, width: '100%', flex: 0 }]}
            >
              <Text style={[styles.modalBtnText, { color: '#FFFFFF', fontFamily: Fonts.bold }]}>
                حسناً
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row-reverse',
    padding: 4,
    borderRadius: Radius.full,
    borderWidth: 1,
    marginHorizontal: Spacing.lg,
    marginVertical: Spacing.sm,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  optionButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 2,
  },
  buttonContent: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  optionLabel: {
    fontSize: 13,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
  },
  modalIconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 17,
    textAlign: 'center',
    marginBottom: 8,
  },
  modalDesc: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 20,
  },
  modalActions: {
    flexDirection: 'row-reverse',
    gap: 10,
    width: '100%',
  },
  modalBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBtnText: {
    fontSize: 14,
  },
});
