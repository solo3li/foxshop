import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import { Bike, Lock, User, Eye, EyeOff, AlertCircle, KeyRound } from 'lucide-react-native';

export default function DriverLoginScreen() {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const login = useAuthStore((s) => s.login);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const clearError = useAuthStore((s) => s.clearError);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleLogin = async () => {
    if (!username.trim() || !password.trim()) {
      setValidationError('يرجى إدخال اسم المستخدم وكلمة المرور');
      return;
    }
    setValidationError(null);
    // RootLayout handles redirecting to /(tabs) automatically once isAuthenticated becomes true
    await login(username.trim(), password);
  };

  const displayedError = validationError || error;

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
          <View style={styles.header}>
            <View style={[styles.logoContainer, { backgroundColor: colors.primary }]}>
              <Bike size={44} color={colors.white} strokeWidth={2.2} />
            </View>
            <Text style={[styles.appName, { color: colors.primary, fontFamily: Fonts.extraBold }]}>
              هاتلي كابتن
            </Text>
            <Text style={[styles.tagline, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
              بوابة الكباتن والتوصيل السريع
            </Text>
          </View>

          {/* Login Form Card */}
          <View
            style={[
              styles.formCard,
              Shadows.soft,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.formTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
              تسجيل دخول الكابتن
            </Text>

            {displayedError ? (
              <View style={[styles.errorBanner, { backgroundColor: colors.dangerLight }]}>
                <AlertCircle size={18} color={colors.danger} />
                <Text style={[styles.errorText, { color: colors.danger, fontFamily: Fonts.medium }]}>
                  {displayedError}
                </Text>
              </View>
            ) : null}

            {/* Username / Phone Input */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                اسم المستخدم أو رقم الهاتف
              </Text>
              <View style={[styles.inputWrapper, { backgroundColor: colors.surface }]}>
                <User size={20} color={colors.textSecondary} />
                <TextInput
                  style={[styles.input, { color: colors.text, fontFamily: Fonts.regular }]}
                  placeholder="أدخل اسم المستخدم"
                  placeholderTextColor={colors.textMuted}
                  value={username}
                  onChangeText={(val) => {
                    setUsername(val);
                    if (validationError) setValidationError(null);
                    if (error) clearError();
                  }}
                  autoCapitalize="none"
                  textAlign="right"
                />
              </View>
            </View>

            {/* Password Input (RTL: Lock on right matching User, Eye toggle on left) */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                كلمة المرور
              </Text>
              <View style={[styles.inputWrapper, { backgroundColor: colors.surface }]}>
                <Lock size={20} color={colors.textSecondary} />
                <TextInput
                  style={[styles.input, { color: colors.text, fontFamily: Fonts.regular }]}
                  placeholder="أدخل كلمة المرور"
                  placeholderTextColor={colors.textMuted}
                  value={password}
                  onChangeText={(val) => {
                    setPassword(val);
                    if (validationError) setValidationError(null);
                    if (error) clearError();
                  }}
                  secureTextEntry={!showPassword}
                  textAlign="right"
                />
                <TouchableOpacity
                  onPress={() => setShowPassword((prev) => !prev)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  {showPassword ? (
                    <EyeOff size={20} color={colors.textSecondary} />
                  ) : (
                    <Eye size={20} color={colors.textSecondary} />
                  )}
                </TouchableOpacity>
              </View>
            </View>

            {/* Submit Button */}
            <TouchableOpacity
              onPress={handleLogin}
              disabled={isLoading}
              activeOpacity={0.85}
              style={[styles.submitButton, { backgroundColor: colors.primary }]}
            >
              {isLoading ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={[styles.submitButtonText, { color: colors.white, fontFamily: Fonts.bold }]}>
                  تسجيل الدخول
                </Text>
              )}
            </TouchableOpacity>

            {/* Quick Demo Fill (Development Only) */}
            {__DEV__ ? (
              <TouchableOpacity
                onPress={() => {
                  setUsername('driver1');
                  setPassword('password123');
                  setValidationError(null);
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
                  انضم إلى فريق هاتلي
                </Text>
              </Text>
            </TouchableOpacity>
          </View>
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
    gap: Spacing.lg,
  },
  formTitle: {
    fontSize: 18,
    textAlign: 'center',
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
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    fontSize: 13,
    textAlign: 'right',
  },
  inputWrapper: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.lg,
    height: 52,
    gap: Spacing.sm,
  },
  input: {
    flex: 1,
    fontSize: 15,
    height: '100%',
  },
  submitButton: {
    height: 50,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonText: {
    fontSize: 16,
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
