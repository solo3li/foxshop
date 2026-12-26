import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Animated, { FadeInDown, FadeOutUp, LinearTransition } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { Bike, Lock, User, AlertCircle, KeyRound } from 'lucide-react-native';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import { AnimatedAuthInput, AnimatedSubmitButton } from '../../components/auth/AnimatedAuthFields';
import {
  normalizeDigits,
  validateLoginIdentifier,
  validateLoginPassword,
} from '../../utils/authValidation';

export default function DriverLoginScreen() {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const login = useAuthStore((s) => s.login);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const clearError = useAuthStore((s) => s.clearError);

  const passwordRef = useRef<TextInput>(null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState<{ username?: boolean; password?: boolean }>({});
  const [submitted, setSubmitted] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);

  const usernameError = (touched.username || submitted) ? validateLoginIdentifier(username) : null;
  const passwordError = (touched.password || submitted) ? validateLoginPassword(password) : null;
  const isUsernameValid = !error && Boolean(username.trim()) && !validateLoginIdentifier(username);
  const isPasswordValid = !error && Boolean(password) && !validateLoginPassword(password);

  const handleLogin = async () => {
    setSubmitted(true);
    const uErr = validateLoginIdentifier(username);
    const pErr = validateLoginPassword(password);
    if (uErr || pErr) {
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
      setShakeKey((k) => k + 1);
      return;
    }

    const ok = await login(normalizeDigits(username).trim(), password);
    if (!ok) {
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
      setShakeKey((k) => k + 1);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.container}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Brand Header */}
          <Animated.View entering={FadeInDown.duration(340)} style={styles.header}>
            <View style={[styles.logoContainer, { backgroundColor: colors.primary }]}>
              <Bike size={44} color={colors.white} strokeWidth={2.2} />
            </View>
            <Text style={[styles.appName, { color: colors.primary, fontFamily: Fonts.extraBold }]}>
              ناولني كابتن
            </Text>
            <Text style={[styles.tagline, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
              بوابة الكباتن والتوصيل السريع
            </Text>
          </Animated.View>

          {/* Login Form Card */}
          <Animated.View
            entering={FadeInDown.delay(90).duration(360)}
            layout={LinearTransition.duration(200)}
            style={[
              styles.formCard,
              Shadows.soft,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.formTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
              تسجيل دخول الكابتن
            </Text>

            {error ? (
              <Animated.View
                entering={FadeInDown.duration(180)}
                exiting={FadeOutUp.duration(140)}
                style={[styles.errorBanner, { backgroundColor: colors.dangerLight }]}
              >
                <AlertCircle size={18} color={colors.danger} />
                <Text style={[styles.errorText, { color: colors.danger, fontFamily: Fonts.medium }]}>
                  {error}
                </Text>
              </Animated.View>
            ) : null}

            <AnimatedAuthInput
              label="اسم المستخدم أو رقم الموبايل"
              required
              placeholder="مثال: driver1 أو 010xxxxxxxx"
              value={username}
              onChangeText={(val) => {
                setUsername(normalizeDigits(val));
                if (error) clearError();
              }}
              onBlur={() => setTouched((t) => ({ ...t, username: true }))}
              error={usernameError}
              isValid={isUsernameValid}
              shakeKey={shakeKey}
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="username"
              autoComplete="username"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
              leadingIcon={<User size={20} color={usernameError ? colors.danger : colors.textSecondary} />}
            />

            <AnimatedAuthInput
              ref={passwordRef}
              label="كلمة المرور"
              required
              isPassword
              placeholder="أدخل كلمة المرور"
              value={password}
              onChangeText={(val) => {
                setPassword(val);
                if (error) clearError();
              }}
              onBlur={() => setTouched((t) => ({ ...t, password: true }))}
              error={passwordError}
              isValid={isPasswordValid}
              shakeKey={shakeKey}
              textContentType="password"
              autoComplete="password"
              returnKeyType="go"
              onSubmitEditing={() => void handleLogin()}
              leadingIcon={<Lock size={20} color={passwordError ? colors.danger : colors.textSecondary} />}
            />

            {/* Submit Button */}
            <AnimatedSubmitButton
              title="تسجيل الدخول"
              loading={isLoading}
              dimmed={!isUsernameValid || !isPasswordValid}
              onPress={() => void handleLogin()}
            />

            {/* Quick Demo Fill (Development Only) */}
            {__DEV__ ? (
              <TouchableOpacity
                onPress={() => {
                  setUsername('driver1');
                  setPassword('password123');
                  if (error) clearError();
                }}
                style={[styles.demoFillBtn, { backgroundColor: colors.surface }]}
              >
                <KeyRound size={14} color={colors.primary} />
                <Text style={[styles.demoFillText, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                  تعبئة سريعة:{' '}
                  <Text style={{ color: colors.primary, fontFamily: Fonts.bold }}>
                    driver1 / password123
                  </Text>
                </Text>
              </TouchableOpacity>
            ) : null}

            {/* Register Link */}
            <TouchableOpacity
              onPress={() => router.push('/auth/register')}
              style={styles.registerLink}
            >
              <Text style={[styles.registerLinkText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                لست مسجلاً ككابتن بعد؟{' '}
                <Text style={{ color: colors.primary, fontFamily: Fonts.bold }}>
                  انضم إلى فريق ناولني
                </Text>
              </Text>
            </TouchableOpacity>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: Spacing.xl,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    alignItems: 'center',
    marginBottom: Spacing.xl,
  },
  logoContainer: {
    width: 80,
    height: 80,
    borderRadius: Radius.xl,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
    ...Shadows.brand,
  },
  appName: {
    fontSize: 28,
  },
  tagline: {
    fontSize: 14,
    marginTop: 4,
  },
  formCard: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  formTitle: {
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 4,
  },
  errorBanner: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    padding: Spacing.md,
    borderRadius: Radius.md,
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    textAlign: 'right',
  },
  demoFillBtn: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: Radius.md,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  demoFillText: {
    fontSize: 13,
  },
  registerLink: {
    alignItems: 'center',
    marginTop: Spacing.xs,
  },
  registerLinkText: {
    fontSize: 13,
    textAlign: 'center',
  },
});
