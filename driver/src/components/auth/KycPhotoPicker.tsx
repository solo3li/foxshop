import React, { useEffect } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import Animated, {
  FadeInDown,
  FadeOutUp,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { AlertCircle, Camera, CheckCircle2, ImagePlus, Trash2 } from 'lucide-react-native';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Radius } from '../../constants/theme';
import {
  capturePhotoCrossPlatform,
  pickImageCrossPlatform,
  type PickedMedia,
} from '../../utils/mediaPicker';

interface KycPhotoPickerProps {
  label: string;
  helper?: string;
  required?: boolean;
  value: PickedMedia | null;
  error?: string | null;
  shakeKey?: number;
  onChange: (media: PickedMedia | null) => void;
}

export const KycPhotoPicker: React.FC<KycPhotoPickerProps> = ({
  label,
  helper,
  required = false,
  value,
  error,
  shakeKey = 0,
  onChange,
}) => {
  const colors = useThemeStore((s) => s.colors);
  const shakeX = useSharedValue(0);

  useEffect(() => {
    if (shakeKey > 0 && error) {
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
      shakeX.value = withSequence(
        withTiming(-6, { duration: 45 }),
        withTiming(6, { duration: 45 }),
        withTiming(-4, { duration: 40 }),
        withTiming(4, { duration: 40 }),
        withTiming(0, { duration: 40 })
      );
    }
  }, [shakeKey, error, shakeX]);

  const cardAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.value }],
  }));

  const handleCapture = async () => {
    const media = await capturePhotoCrossPlatform();
    if (media) onChange(media);
  };

  const handleGallery = async () => {
    const media = await pickImageCrossPlatform();
    if (media) onChange(media);
  };

  const borderColor = error
    ? colors.danger
    : value
    ? colors.success
    : colors.border;

  const backgroundColor = error
    ? colors.dangerLight
    : value
    ? colors.card
    : colors.surface;

  return (
    <Animated.View layout={LinearTransition.duration(180)} style={styles.wrap}>
      <View style={styles.labelRow}>
        <Text
          style={[
            styles.label,
            { color: error ? colors.danger : colors.textSecondary, fontFamily: Fonts.bold },
          ]}
        >
          {label}
          {required ? <Text style={{ color: colors.primary }}> *</Text> : null}
        </Text>
        {!required ? (
          <Text style={[styles.optBadge, { color: colors.textMuted, fontFamily: Fonts.regular }]}>
            اختياري
          </Text>
        ) : null}
      </View>

      {helper ? (
        <Text style={[styles.helper, { color: colors.textMuted, fontFamily: Fonts.regular }]}>
          {helper}
        </Text>
      ) : null}

      <Animated.View
        style={[
          styles.card,
          cardAnimStyle,
          {
            borderColor,
            backgroundColor,
            borderStyle: value ? 'solid' : 'dashed',
          },
        ]}
      >
        {value ? (
          <View style={styles.previewWrap}>
            <ExpoImage source={{ uri: value.uri }} style={styles.previewImg} contentFit="cover" />
            <View style={styles.previewFooter}>
              <View style={[styles.okBadge, { backgroundColor: colors.successLight }]}>
                <CheckCircle2 size={14} color={colors.success} />
                <Text style={[styles.okText, { color: colors.success, fontFamily: Fonts.bold }]}>
                  تم إرفاق الصورة
                </Text>
              </View>
              <View style={styles.previewActions}>
                <TouchableOpacity
                  onPress={handleGallery}
                  style={[styles.miniBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
                >
                  <ImagePlus size={14} color={colors.primary} />
                  <Text style={[styles.miniBtnText, { color: colors.primary, fontFamily: Fonts.bold }]}>
                    تغيير
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => onChange(null)}
                  style={[styles.miniBtn, { backgroundColor: colors.dangerLight, borderColor: colors.danger }]}
                >
                  <Trash2 size={14} color={colors.danger} />
                </TouchableOpacity>
              </View>
            </View>
          </View>
        ) : (
          <View style={styles.emptyActions}>
            <TouchableOpacity
              onPress={handleCapture}
              activeOpacity={0.8}
              style={[styles.pickBtn, { backgroundColor: colors.primaryLight, borderColor: colors.primary }]}
            >
              <Camera size={18} color={colors.primary} />
              <Text style={[styles.pickBtnText, { color: colors.primary, fontFamily: Fonts.bold }]}>
                التقاط صورة
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleGallery}
              activeOpacity={0.8}
              style={[styles.pickBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <ImagePlus size={18} color={colors.text} />
              <Text style={[styles.pickBtnText, { color: colors.text, fontFamily: Fonts.bold }]}>
                من المعرض
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </Animated.View>

      {error ? (
        <Animated.View
          entering={FadeInDown.duration(160)}
          exiting={FadeOutUp.duration(130)}
          style={styles.errorRow}
        >
          <AlertCircle size={13} color={colors.danger} />
          <Text style={[styles.errorText, { color: colors.danger, fontFamily: Fonts.medium }]}>
            {error}
          </Text>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: {
    fontSize: 13,
    textAlign: 'right',
  },
  optBadge: {
    fontSize: 11,
  },
  helper: {
    fontSize: 11.5,
    textAlign: 'right',
    lineHeight: 16,
  },
  card: {
    borderWidth: 1.5,
    borderRadius: Radius.lg,
    overflow: 'hidden',
  },
  emptyActions: {
    flexDirection: 'row-reverse',
    padding: 12,
    gap: 10,
  },
  pickBtn: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 13,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  pickBtnText: {
    fontSize: 12.5,
  },
  previewWrap: {
    width: '100%',
  },
  previewImg: {
    width: '100%',
    height: 150,
  },
  previewFooter: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  okBadge: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  okText: {
    fontSize: 11.5,
  },
  previewActions: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  miniBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  miniBtnText: {
    fontSize: 11.5,
  },
  errorRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    textAlign: 'right',
  },
});
