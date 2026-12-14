import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  StyleSheet,
  Platform,
} from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { X, Camera, CheckCircle2 } from 'lucide-react-native';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import { PickedMedia, pickImageCrossPlatform } from '../../utils/mediaPicker';

const DEFAULT_CONTACTLESS_NOTE = 'تم ترك الطلب بأمان عند باب العميل';

async function capturePodPhotoWithFallback(): Promise<PickedMedia | null> {
  if (Platform.OS === 'web') {
    return pickImageCrossPlatform();
  }
  try {
    const camPerm = await ImagePicker.requestCameraPermissionsAsync();
    if (camPerm.granted) {
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.8,
      });
      if (!res.canceled && res.assets?.length) {
        const asset = res.assets[0];
        return {
          uri: asset.uri,
          name: asset.fileName || `pod_${Date.now()}.jpg`,
          type: asset.mimeType || 'image/jpeg',
          file: (asset as any).file,
        };
      }
      if (res.canceled) return null;
    }
  } catch {
    // Fall back to image library if camera is unavailable
  }
  return pickImageCrossPlatform();
}

interface ContactlessPodModalProps {
  visible: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (photo: PickedMedia, note: string) => Promise<void>;
}

export const ContactlessPodModal: React.FC<ContactlessPodModalProps> = React.memo(
  ({ visible, isSubmitting, onClose, onConfirm }) => {
    const colors = useThemeStore((s) => s.colors);
    const [note, setNote] = useState(DEFAULT_CONTACTLESS_NOTE);
    const [photo, setPhoto] = useState<PickedMedia | null>(null);
    const [photoError, setPhotoError] = useState<string | null>(null);

    useEffect(() => {
      if (visible) {
        setNote(DEFAULT_CONTACTLESS_NOTE);
        setPhoto(null);
        setPhotoError(null);
      }
    }, [visible]);

    const handleCapture = async () => {
      const media = await capturePodPhotoWithFallback();
      if (!media) {
        return;
      }
      setPhoto(media);
      setPhotoError(null);
    };

    const handleSubmit = async () => {
      if (!photo) {
        setPhotoError('يرجى التقاط صورة إثبات التسليم عند الباب أولاً');
        return;
      }
      setPhotoError(null);
      await onConfirm(photo, note.trim() || DEFAULT_CONTACTLESS_NOTE);
    };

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
                accessibilityLabel="إغلاق نافذة التسليم بدون تواصل"
              >
                <X size={18} color={colors.textSecondary} />
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                تسليم بدون تواصل (POD)
              </Text>
            </View>

            <Text style={[styles.modalSubtitle, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              يرجى التقاط صورة حقيقية تثبت وضع الطلب بأمان عند باب العميل أو في مكان التسليم
            </Text>

            <TouchableOpacity
              onPress={handleCapture}
              style={[
                styles.photoBox,
                {
                  backgroundColor: photo ? colors.successLight : colors.surface,
                  borderColor: photo ? colors.success : photoError ? colors.danger : colors.border,
                },
              ]}
              activeOpacity={0.8}
            >
              {photo ? (
                <View style={styles.capturedPreviewWrap}>
                  <Image
                    source={{ uri: photo.uri }}
                    style={styles.capturedPreviewImg}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                  <View style={styles.capturedLabelRow}>
                    <CheckCircle2 size={16} color={colors.success} />
                    <Text style={[styles.photoBoxSub, { color: colors.success, fontFamily: Fonts.bold }]}>
                      تم التقاط صورة إثبات التسليم (اضغط لإعادة التصوير)
                    </Text>
                  </View>
                </View>
              ) : (
                <>
                  <Camera size={32} color={colors.primary} />
                  <Text style={[styles.photoBoxText, { color: colors.text, fontFamily: Fonts.bold }]}>
                    اضغط لالتقاط صورة للطلب عند الباب
                  </Text>
                  <Text style={[styles.photoBoxSub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                    صورة الإثبات تُرفع وتُحفظ مع تفاصيل الرحلة
                  </Text>
                </>
              )}
            </TouchableOpacity>

            {photoError ? (
              <Text style={[styles.errorText, { color: colors.danger, fontFamily: Fonts.medium }]}>
                {photoError}
              </Text>
            ) : null}

            <View style={styles.modalInputBlock}>
              <Text style={[styles.modalInputLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                ملاحظة إضافية (اختياري):
              </Text>
              <TextInput
                style={[
                  styles.modalTextInput,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.border,
                    color: colors.text,
                    fontFamily: Fonts.regular,
                  },
                ]}
                value={note}
                onChangeText={setNote}
                placeholder="مثال: تم ترك الطلب على الطاولة أمام الباب"
                placeholderTextColor={colors.textMuted}
                multiline
                textAlign="right"
              />
            </View>

            <TouchableOpacity
              onPress={handleSubmit}
              disabled={isSubmitting}
              style={[
                styles.primaryActionBtn,
                { backgroundColor: photo ? colors.success : colors.textMuted, marginTop: Spacing.xs },
              ]}
            >
              {isSubmitting ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={[styles.primaryActionBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                  تأكيد إنهاء الطلب بدون تواصل
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    );
  }
);
ContactlessPodModal.displayName = 'ContactlessPodModal';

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
  photoBox: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: Radius.lg,
    padding: Spacing.md,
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
  },
  capturedLabelRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  errorText: {
    fontSize: 12,
    textAlign: 'right',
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
    borderWidth: 1,
    padding: Spacing.md,
    fontSize: 14,
    minHeight: 70,
    textAlignVertical: 'top',
  },
  primaryActionBtn: {
    paddingVertical: 14,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionBtnText: {
    fontSize: 15,
  },
});
