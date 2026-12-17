import React, { forwardRef, useEffect, useState } from 'react';
import {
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
import { AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react-native';
import { useTheme } from '../../hooks/use-theme';
import { getPasswordStrength } from '../../utils/authValidation';

interface AnimatedAuthInputProps extends TextInputProps {
  label: string;
  required?: boolean;
  error?: string | null;
  isValid?: boolean;
  hint?: string;
  leftIcon?: React.ReactNode;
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
      leftIcon,
      isPassword = false,
      shakeKey = 0,
      containerStyle,
      onFocus,
      onBlur,
      ...inputProps
    },
    ref
  ) => {
    const theme = useTheme();
    const [focused, setFocused] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    const shakeX = useSharedValue(0);
    const focusProgress = useSharedValue(0);

    useEffect(() => {
      focusProgress.value = withTiming(focused ? 1 : 0, { duration: 180 });
    }, [focused, focusProgress]);

    useEffect(() => {
      if (shakeKey > 0 && error) {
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
      ? theme.error
      : focused
      ? theme.primary
      : isValid
      ? theme.success
      : theme.borderSubtle;

    const backgroundColor = error
      ? theme.errorLight
      : focused
      ? theme.primaryLight
      : theme.surface;

    return (
      <Animated.View
        layout={LinearTransition.duration(180)}
        style={[styles.fieldWrap, containerStyle]}
      >
        <View style={styles.labelRow}>
          <Text style={[styles.label, { color: error ? theme.error : focused ? theme.primary : theme.text }]}>
            {label}
            {required ? <Text style={{ color: theme.primary }}> *</Text> : null}
          </Text>
          {hint && !error ? (
            <Text style={[styles.hintText, { color: theme.textMuted }]}>{hint}</Text>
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
          {leftIcon ? <View style={styles.leadingIcon}>{leftIcon}</View> : null}

          <TextInput
            ref={ref}
            placeholderTextColor={theme.textMuted}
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
            style={[styles.input, { color: theme.text }, inputProps.style]}
          />

          {isValid && !error && !isPassword ? (
            <CheckCircle2 size={16} color={theme.success} strokeWidth={2.2} style={styles.statusIcon} />
          ) : null}

          {isPassword ? (
            <TouchableOpacity
              onPress={() => setShowPassword((prev) => !prev)}
              style={styles.eyeBtn}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityLabel={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
            >
              {showPassword ? (
                <EyeOff size={18} color={focused ? theme.primary : theme.textMuted} strokeWidth={1.85} />
              ) : (
                <Eye size={18} color={focused ? theme.primary : theme.textMuted} strokeWidth={1.85} />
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
            <AlertCircle size={13} color={theme.error} strokeWidth={2} />
            <Text style={[styles.errorText, { color: theme.error }]}>{error}</Text>
          </Animated.View>
        ) : null}
      </Animated.View>
    );
  }
);

AnimatedAuthInput.displayName = 'AnimatedAuthInput';

export function PasswordStrengthMeter({ password }: { password: string }) {
  const theme = useTheme();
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
      ? theme.success
      : strength.level === 'medium'
      ? theme.warning
      : theme.error;

  return (
    <Animated.View
      entering={FadeInDown.duration(180)}
      exiting={FadeOutUp.duration(140)}
      style={[styles.strengthCard, { backgroundColor: theme.surface, borderColor: theme.borderSubtle }]}
    >
      <View style={styles.strengthHeader}>
        <Text style={[styles.strengthTitle, { color: theme.textSecondary }]}>قوة كلمة المرور</Text>
        <Text style={[styles.strengthBadge, { color: activeColor }]}>{strength.label}</Text>
      </View>

      <View style={[styles.strengthTrack, { backgroundColor: theme.borderSubtle }]}>
        <Animated.View style={[styles.strengthFill, fillStyle, { backgroundColor: activeColor }]} />
      </View>

      <View style={styles.rulesRow}>
        <RulePill ok={strength.checks.minLength} text="6 أحرف فأكثر" theme={theme} />
        <RulePill ok={strength.checks.hasLetter && strength.checks.hasNumber} text="حروف وأرقام" theme={theme} />
      </View>
    </Animated.View>
  );
}

function RulePill({ ok, text, theme }: { ok: boolean; text: string; theme: any }) {
  return (
    <View
      style={[
        styles.rulePill,
        { backgroundColor: ok ? theme.successLight : theme.surfaceSecondary },
      ]}
    >
      <CheckCircle2 size={12} color={ok ? theme.success : theme.textMuted} strokeWidth={2.2} />
      <Text style={[styles.ruleText, { color: ok ? theme.success : theme.textMuted }]}>{text}</Text>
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
  const theme = useTheme();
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
          { backgroundColor: theme.primary },
          (dimmed || loading) && { opacity: loading ? 0.8 : 0.72 },
        ]}
      >
        {loading ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={styles.submitBtnText}>{title}</Text>
        )}
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fieldWrap: {
    marginBottom: 14,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  label: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'right',
  },
  hintText: {
    fontSize: 11,
    fontFamily: 'Tajawal_500Medium',
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 13,
    paddingHorizontal: 14,
    height: 50,
    gap: 10,
  },
  leadingIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
    paddingVertical: 0,
  },
  statusIcon: {
    marginStart: 6,
  },
  eyeBtn: {
    padding: 6,
    marginStart: 2,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 5,
    paddingHorizontal: 2,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  strengthCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    marginTop: -6,
    marginBottom: 14,
  },
  strengthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 7,
  },
  strengthTitle: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_500Medium',
  },
  strengthBadge: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_700Bold',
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
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  rulePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  ruleText: {
    fontSize: 11,
    fontFamily: 'Tajawal_500Medium',
  },
  submitBtn: {
    height: 52,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    shadowColor: '#D70F64',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 4,
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontFamily: 'Tajawal_700Bold',
  },
});
