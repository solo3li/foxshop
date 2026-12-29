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
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { AlertCircle, Check, CheckCircle2, Circle, Eye, EyeOff, X, XCircle } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeStore } from '../../store/themeStore';
import { Fonts } from '../../constants/theme';
import { getPasswordStrength, type LiveRule } from '../../utils/authValidation';
import type { AvailabilityState } from '../../hooks/useUsernameAvailability';

interface AnimatedAuthInputProps extends TextInputProps {
  label: string;
  required?: boolean;
  error?: string | null;
  isValid?: boolean;
  hint?: string;
  /** Live rules rendered under the field while typing (turn green as satisfied). */
  rules?: LiveRule[];
  /** Debounced username availability state. */
  availability?: AvailabilityState;
  /** e.g. national id 7/14 */
  counter?: { current: number; max: number };
  /** Static prefix shown once the label floats, e.g. "+20". */
  prefix?: string;
  /** Deprecated: leading icons were removed for a cleaner look. Accepted for compatibility. */
  leftIcon?: React.ReactNode;
  isPassword?: boolean;
  shakeKey?: number;
  containerStyle?: any;
  onClear?: () => void;
}

export const AnimatedAuthInput = forwardRef<TextInput, AnimatedAuthInputProps>(
  (
    {
      label,
      required,
      error,
      isValid,
      hint,
      rules,
      availability,
      counter,
      prefix,
      leftIcon: _leftIcon,
      isPassword = false,
      shakeKey = 0,
      containerStyle,
      onClear,
      onFocus,
      onBlur,
      ...inputProps
    },
    ref
  ) => {
    const colors = useThemeStore((st) => st.colors);
    const theme = {
      text: colors.text,
      textSecondary: colors.textSecondary,
      textMuted: colors.textMuted,
      card: colors.card,
      border: colors.border,
      primary: colors.primary,
      success: colors.success,
      warning: colors.warning,
      error: colors.danger,
      errorLight: colors.dangerLight,
    };
    const [focused, setFocused] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    const value = typeof inputProps.value === 'string' ? inputProps.value : '';
    const hasValue = value.length > 0;
    const isFloating = focused || hasValue;

    const float = useSharedValue(isFloating ? 1 : 0);
    const shakeX = useSharedValue(0);

    useEffect(() => {
      float.value = withTiming(isFloating ? 1 : 0, { duration: 150 });
    }, [isFloating, float]);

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

    const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shakeX.value }] }));
    const labelStyle = useAnimatedStyle(() => ({
      top: interpolate(float.value, [0, 1], [18, 7]),
      fontSize: interpolate(float.value, [0, 1], [15, 11.5]),
    }));

    const takenByAvailability = availability === 'taken';
    const hasError = Boolean(error) || takenByAvailability;
    const okState = !hasError && (isValid || availability === 'available');

    const borderColor = hasError
      ? theme.error
      : focused
      ? theme.primary
      : okState && hasValue
      ? theme.success
      : theme.border;

    const boxBg = hasError ? theme.errorLight : theme.card;
    const labelColor = hasError ? theme.error : focused ? theme.primary : theme.textSecondary;

    const showRules =
      Boolean(rules && rules.length) && (focused || (hasValue && Boolean(rules?.some((r) => !r.ok))));

    const handleClear = () => {
      if (onClear) onClear();
      else inputProps.onChangeText?.('');
    };

    const renderTrailing = () => {
      if (isPassword) {
        return (
          <TouchableOpacity
            onPress={() => setShowPassword((p) => !p)}
            style={styles.iconBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
          >
            {showPassword ? (
              <EyeOff size={19} color={focused ? theme.primary : theme.textMuted} strokeWidth={1.8} />
            ) : (
              <Eye size={19} color={focused ? theme.primary : theme.textMuted} strokeWidth={1.8} />
            )}
          </TouchableOpacity>
        );
      }
      if (availability === 'checking') {
        return <ActivityIndicator size="small" color={theme.textMuted} style={styles.iconBtn} />;
      }
      if (focused && hasValue) {
        return (
          <TouchableOpacity
            onPress={handleClear}
            style={[styles.clearBtn, { backgroundColor: `${theme.textMuted}33` }]}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel="مسح"
          >
            <X size={12} color={theme.textSecondary} strokeWidth={2.4} />
          </TouchableOpacity>
        );
      }
      if (hasError && hasValue) {
        return <XCircle size={18} color={theme.error} strokeWidth={2} style={styles.iconBtn} />;
      }
      if (okState && hasValue) {
        return <CheckCircle2 size={18} color={theme.success} strokeWidth={2.1} style={styles.iconBtn} />;
      }
      return null;
    };

    const focusRingWeb =
      Platform.OS === 'web' && focused
        ? ({
            boxShadow: hasError
              ? '0 0 0 3px rgba(220, 38, 38, 0.12)'
              : '0 0 0 3px rgba(215, 15, 100, 0.11)',
          } as any)
        : null;

    return (
      <Animated.View layout={LinearTransition.duration(170)} style={[styles.fieldWrap, containerStyle, shakeStyle]}>
        <View
          style={[
            styles.box,
            {
              backgroundColor: boxBg,
              borderColor,
              borderWidth: focused || hasError ? 1.5 : 1,
            },
            focusRingWeb,
          ]}
        >
          {/* Full-width right-aligned floating label (bulletproof RTL on Web + Android + iOS) */}
          <Animated.Text
            pointerEvents="none"
            numberOfLines={1}
            style={[
              styles.label,
              labelStyle,
              {
                color: labelColor,
                fontFamily: isFloating ? Fonts.bold : Fonts.medium,
              },
            ]}
          >
            {label}
            {required ? <Text style={{ color: theme.primary }}> *</Text> : null}
          </Animated.Text>

          <View style={styles.inputRow}>
            {prefix && isFloating ? (
              <Text style={[styles.prefix, { color: theme.textSecondary }]}>{prefix}</Text>
            ) : null}

            <TextInput
              ref={ref}
              placeholderTextColor={theme.textMuted}
              {...inputProps}
              placeholder={focused ? inputProps.placeholder : undefined}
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

            <View style={styles.trailingWrap}>{renderTrailing()}</View>
          </View>
        </View>

        {/* Footer row: Error / Availability / Hint + optional Counter */}
        {(error || availability === 'taken' || availability === 'available' || availability === 'checking' || (hint && !showRules) || counter) ? (
          <View style={styles.metaRow}>
            <View style={styles.metaMsgWrap}>
              {error ? (
                <Animated.View entering={FadeInDown.duration(160)} exiting={FadeOutUp.duration(120)} style={styles.msgRow}>
                  <AlertCircle size={13} color={theme.error} strokeWidth={2} />
                  <Text style={[styles.msgText, { color: theme.error }]}>{error}</Text>
                </Animated.View>
              ) : availability === 'taken' ? (
                <Animated.View entering={FadeInDown.duration(160)} style={styles.msgRow}>
                  <XCircle size={13} color={theme.error} strokeWidth={2} />
                  <Text style={[styles.msgText, { color: theme.error }]}>اسم المستخدم مستخدم بالفعل، جرّب اسماً آخر</Text>
                </Animated.View>
              ) : availability === 'available' ? (
                <Animated.View entering={FadeInDown.duration(160)} style={styles.msgRow}>
                  <CheckCircle2 size={13} color={theme.success} strokeWidth={2.2} />
                  <Text style={[styles.msgText, { color: theme.success }]}>اسم المستخدم متاح</Text>
                </Animated.View>
              ) : availability === 'checking' ? (
                <View style={styles.msgRow}>
                  <Text style={[styles.msgText, { color: theme.textMuted }]}>جارٍ التحقق من التوفر…</Text>
                </View>
              ) : hint && !showRules ? (
                <View style={styles.msgRow}>
                  <Text style={[styles.msgText, { color: theme.textMuted }]}>{hint}</Text>
                </View>
              ) : null}
            </View>

            {counter ? (
              <Text
                style={[
                  styles.counter,
                  { color: counter.current === counter.max ? theme.success : theme.textMuted },
                ]}
              >
                {counter.current}/{counter.max}
              </Text>
            ) : null}
          </View>
        ) : null}

        {showRules ? (
          <Animated.View entering={FadeInDown.duration(150)} exiting={FadeOutUp.duration(110)} style={styles.rulesWrap}>
            {rules!.map((r) => (
              <View key={r.text} style={styles.ruleItem}>
                {r.ok ? (
                  <Check size={13} color={theme.success} strokeWidth={2.6} />
                ) : (
                  <Circle size={11} color={theme.textMuted} strokeWidth={2} />
                )}
                <Text style={[styles.ruleText, { color: r.ok ? theme.success : theme.textMuted }]}>{r.text}</Text>
              </View>
            ))}
          </Animated.View>
        ) : null}
      </Animated.View>
    );
  }
);

AnimatedAuthInput.displayName = 'AnimatedAuthInput';

export function PasswordStrengthMeter({ password }: { password: string }) {
  const colors = useThemeStore((st) => st.colors);
    const theme = {
      text: colors.text,
      textSecondary: colors.textSecondary,
      textMuted: colors.textMuted,
      card: colors.card,
      border: colors.border,
      primary: colors.primary,
      success: colors.success,
      warning: colors.warning,
      error: colors.danger,
      errorLight: colors.dangerLight,
    };
  const strength = getPasswordStrength(password);
  if (!password) return null;

  const activeColor =
    strength.level === 'strong' ? theme.success : strength.level === 'medium' ? theme.warning : theme.error;

  return (
    <Animated.View entering={FadeInDown.duration(150)} exiting={FadeOutUp.duration(110)} style={styles.strengthWrap}>
      <View style={styles.strengthBars}>
        {[1, 2, 3, 4].map((i) => (
          <View
            key={i}
            style={[
              styles.strengthSeg,
              { backgroundColor: strength.score >= i ? activeColor : `${theme.textMuted}33` },
            ]}
          />
        ))}
      </View>
      <Text style={[styles.strengthLabel, { color: activeColor }]}>{strength.label}</Text>
    </Animated.View>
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
  const colors = useThemeStore((st) => st.colors);
    const theme = {
      text: colors.text,
      textSecondary: colors.textSecondary,
      textMuted: colors.textMuted,
      card: colors.card,
      border: colors.border,
      primary: colors.primary,
      success: colors.success,
      warning: colors.warning,
      error: colors.danger,
      errorLight: colors.dangerLight,
    };
  const scale = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Animated.View style={animStyle}>
      <TouchableOpacity
        activeOpacity={0.9}
        disabled={loading}
        onPressIn={() => {
          scale.value = withSpring(0.98, { damping: 16, stiffness: 280 });
        }}
        onPressOut={() => {
          scale.value = withSpring(1, { damping: 16, stiffness: 280 });
        }}
        onPress={onPress}
        style={[
          styles.submitBtn,
          { backgroundColor: theme.primary },
          (dimmed || loading) && { opacity: loading ? 0.8 : 0.55 },
        ]}
      >
        {loading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.submitBtnText}>{title}</Text>}
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fieldWrap: {
    marginBottom: 14,
  },
  box: {
    height: 58,
    borderRadius: 14,
    paddingHorizontal: 15,
    justifyContent: 'center',
    position: 'relative',
  },
  label: {
    position: 'absolute',
    left: 44,
    right: 15,
    textAlign: 'right',
    writingDirection: 'rtl',
    zIndex: 1,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: '100%',
    gap: 8,
  },
  prefix: {
    fontSize: 15,
    fontFamily: Fonts.bold,
    paddingTop: 15,
    writingDirection: 'ltr',
  },
  input: {
    flex: 1,
    fontSize: 15.5,
    fontFamily: Fonts.medium,
    textAlign: 'right',
    writingDirection: 'rtl',
    paddingTop: 22,
    paddingBottom: 6,
    paddingHorizontal: 0,
    height: '100%',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as any) : null),
  },
  trailingWrap: {
    minWidth: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtn: {
    padding: 2,
  },
  clearBtn: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 6,
    paddingHorizontal: 2,
  },
  metaMsgWrap: {
    flex: 1,
  },
  msgRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  msgText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: Fonts.medium,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  rulesWrap: {
    marginTop: 7,
    paddingHorizontal: 2,
    gap: 4,
  },
  ruleItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ruleText: {
    fontSize: 12.5,
    fontFamily: Fonts.medium,
    textAlign: 'right',
  },
  counter: {
    fontSize: 11.5,
    fontFamily: Fonts.bold,
    writingDirection: 'ltr',
  },
  strengthWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: -4,
    marginBottom: 14,
    paddingHorizontal: 2,
  },
  strengthBars: {
    flex: 1,
    flexDirection: 'row',
    gap: 4,
  },
  strengthSeg: {
    flex: 1,
    height: 3.5,
    borderRadius: 2,
  },
  strengthLabel: {
    fontSize: 12,
    fontFamily: Fonts.bold,
    minWidth: 64,
    textAlign: 'left',
  },
  submitBtn: {
    height: 52,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontFamily: Fonts.bold,
  },
});
