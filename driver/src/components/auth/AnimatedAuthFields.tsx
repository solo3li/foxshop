import React, { forwardRef, useEffect, useState } from 'react';
import {
  Platform,
  Text,
  TextInput,
  TextInputProps,
  TouchableOpacity,
  StyleSheet,
  View,
  ActivityIndicator,
} from 'react-native';
import Animated, {
  FadeInDown,
  FadeOutUp,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react-native';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Radius, Shadows } from '../../constants/theme';
import { getPasswordStrength } from '../../utils/authValidation';

interface AnimatedAuthInputProps extends TextInputProps {
  label: string;
  required?: boolean;
  error?: string | null;
  isValid?: boolean;
  hint?: string;
  leadingIcon?: React.ReactNode;
  isPassword?: boolean;
  shakeKey?: number;
  containerStyle?: any;
}

export const AnimatedAuthInput = forwardRef<TextInput, AnimatedAuthInputProps>(
  (
    {
      label,
      required,
      error,
      isValid,
      hint,
      leadingIcon,
      isPassword = false,
      shakeKey = 0,
      containerStyle,
      onFocus,
      onBlur,
      ...inputProps
    },
    ref
  ) => {
    const colors = useThemeStore((s) => s.colors);
    const [focused, setFocused] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    const shakeX = useSharedValue(0);

    useEffect(() => {
      if (shakeKey > 0 && error) {
        if (Platform.OS !== 'web') {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        }
        shakeX.value = withSequence(
          withTiming(-6, { duration: 45 }),
          withTiming(6, { duration: 45 }),
          withTiming(-5, { duration: 40 }),
          withTiming(5, { duration: 40 }),
          withTiming(0, { duration: 40 })
        );
      }
    }, [shakeKey, error, shakeX]);

    const boxAnimatedStyle = useAnimatedStyle(() => ({
      transform: [{ translateX: shakeX.value }],
    }));

    const borderColor = error
      ? colors.danger
      : focused
      ? colors.primary
      : isValid
      ? colors.success
      : colors.border;

    const backgroundColor = error
      ? colors.dangerLight
      : focused
      ? colors.card
      : colors.surface;

    return (
      <Animated.View
        layout={LinearTransition.duration(180)}
        style={[styles.fieldWrap, containerStyle]}
      >
        <View style={styles.labelRow}>
          <Text
            style={[
              styles.label,
              {
                color: error ? colors.danger : focused ? colors.primary : colors.textSecondary,
                fontFamily: Fonts.medium,
              },
            ]}
          >
            {label}
            {required ? <Text style={{ color: colors.primary }}> *</Text> : null}
          </Text>
          {hint && !error ? (
            <Text style={[styles.hintText, { color: colors.textMuted, fontFamily: Fonts.regular }]}>
              {hint}
            </Text>
          ) : null}
        </View>

        <Animated.View
          style={[
            styles.inputBox,
            boxAnimatedStyle,
            {
              backgroundColor,
              borderColor,
              borderWidth: focused || error ? 1.5 : 1,
            },
          ]}
        >
          {leadingIcon ? <View style={styles.leadingIcon}>{leadingIcon}</View> : null}

          <TextInput
            ref={ref}
            placeholderTextColor={colors.textMuted}
            textAlign="right"
            {...inputProps}
            secureTextEntry={isPassword ? !showPassword : inputProps.secureTextEntry}
            autoCapitalize={isPassword ? 'none' : inputProps.autoCapitalize}
            autoCorrect={isPassword ? false : inputProps.autoCorrect}
            onFocus={(e) => {
              setFocused(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setFocused(false);
              onBlur?.(e);
            }}
            style={[
              styles.input,
              { color: colors.text, fontFamily: Fonts.regular },
              inputProps.style,
            ]}
          />

          {isValid && !error && !isPassword ? (
            <CheckCircle2 size={17} color={colors.success} strokeWidth={2.2} />
          ) : null}

          {isPassword ? (
            <TouchableOpacity
              onPress={() => setShowPassword((prev) => !prev)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.eyeBtn}
              accessibilityLabel={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
            >
              {showPassword ? (
                <EyeOff size={19} color={focused ? colors.primary : colors.textSecondary} />
              ) : (
                <Eye size={19} color={focused ? colors.primary : colors.textSecondary} />
              )}
            </TouchableOpacity>
          ) : null}
        </Animated.View>

        {error ? (
          <Animated.View
            entering={FadeInDown.duration(180)}
            exiting={FadeOutUp.duration(140)}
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
  }
);

AnimatedAuthInput.displayName = 'AnimatedAuthInput';

export function PasswordStrengthMeter({ password }: { password: string }) {
  const colors = useThemeStore((s) => s.colors);
  const strength = getPasswordStrength(password);
  const barRatio = useSharedValue(0);

  useEffect(() => {
    barRatio.value = withTiming(strength.score / 4, { duration: 220 });
  }, [strength.score, barRatio]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${Math.round(barRatio.value * 100)}%`,
  }));

  if (!password) return null;

  const activeColor =
    strength.level === 'strong'
      ? colors.success
      : strength.level === 'medium'
      ? colors.warning
      : colors.danger;

  return (
    <Animated.View
      entering={FadeInDown.duration(180)}
      exiting={FadeOutUp.duration(140)}
      style={[styles.strengthCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.strengthHeader}>
        <Text style={[styles.strengthTitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
          قوة كلمة المرور
        </Text>
        <Text style={[styles.strengthBadge, { color: activeColor, fontFamily: Fonts.bold }]}>
          {strength.label}
        </Text>
      </View>

      <View style={[styles.strengthTrack, { backgroundColor: colors.border }]}>
        <Animated.View style={[styles.strengthFill, fillStyle, { backgroundColor: activeColor }]} />
      </View>

      <View style={styles.rulesRow}>
        <RulePill ok={strength.checks.minLength} text="6 أحرف فأكثر" colors={colors} />
        <RulePill ok={strength.checks.hasLetter && strength.checks.hasNumber} text="حروف وأرقام" colors={colors} />
      </View>
    </Animated.View>
  );
}

function RulePill({ ok, text, colors }: { ok: boolean; text: string; colors: any }) {
  return (
    <View
      style={[
        styles.rulePill,
        { backgroundColor: ok ? colors.successLight : colors.card },
      ]}
    >
      <CheckCircle2 size={12} color={ok ? colors.success : colors.textMuted} />
      <Text
        style={[
          styles.ruleText,
          { color: ok ? colors.success : colors.textMuted, fontFamily: Fonts.medium },
        ]}
      >
        {text}
      </Text>
    </View>
  );
}

export function AnimatedSubmitButton({
  title,
  loading,
  dimmed,
  onPress,
}: {
  title: string;
  loading?: boolean;
  dimmed?: boolean;
  onPress: () => void;
}) {
  const colors = useThemeStore((s) => s.colors);
  const scale = useSharedValue(1);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={animStyle}>
      <TouchableOpacity
        activeOpacity={0.9}
        disabled={loading}
        onPressIn={() => {
          scale.value = withSpring(0.97, { damping: 16, stiffness: 280 });
        }}
        onPressOut={() => {
          scale.value = withSpring(1, { damping: 16, stiffness: 280 });
        }}
        onPress={onPress}
        style={[
          styles.submitBtn,
          Shadows.brand,
          { backgroundColor: colors.primary },
          (dimmed || loading) && { opacity: loading ? 0.8 : 0.75 },
        ]}
      >
        {loading ? (
          <ActivityIndicator color={colors.white} />
        ) : (
          <Text style={[styles.submitBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
            {title}
          </Text>
        )}
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fieldWrap: {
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
  hintText: {
    fontSize: 11,
  },
  inputBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderRadius: Radius.lg,
    height: 50,
    gap: 10,
  },
  leadingIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    fontSize: 14.5,
    height: '100%',
  },
  eyeBtn: {
    padding: 4,
  },
  errorRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 2,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    textAlign: 'right',
  },
  strengthCard: {
    borderRadius: Radius.md,
    borderWidth: 1,
    padding: 10,
  },
  strengthHeader: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  strengthTitle: {
    fontSize: 11.5,
  },
  strengthBadge: {
    fontSize: 11.5,
  },
  strengthTrack: {
    height: 5,
    borderRadius: 99,
    overflow: 'hidden',
    marginBottom: 8,
  },
  strengthFill: {
    height: '100%',
    borderRadius: 99,
  },
  rulesRow: {
    flexDirection: 'row-reverse',
    gap: 8,
    flexWrap: 'wrap',
  },
  rulePill: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  ruleText: {
    fontSize: 11,
  },
  submitBtn: {
    height: 52,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  submitBtnText: {
    fontSize: 16,
  },
});
