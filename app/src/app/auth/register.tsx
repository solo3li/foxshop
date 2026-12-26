import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeInDown, FadeOutUp, LinearTransition } from 'react-native-reanimated';
import { User, Lock, Phone, AlertCircle, ShieldCheck } from 'lucide-react-native';
import { Image as ExpoImage } from 'expo-image';
import { BackButton } from '../../components/BackButton';
import {
  AnimatedAuthInput,
  AnimatedSubmitButton,
  PasswordStrengthMeter,
} from '../../components/auth/AnimatedAuthFields';
import { useTheme } from '../../hooks/use-theme';
import { useAuthStore } from '../../store/authStore';
import {
  normalizeDigits,
  normalizeEgyptianPhone,
  validateConfirmPassword,
  validateEgyptianPhone,
  validateNewPassword,
  validatePersonName,
  validateUsername,
} from '../../utils/authValidation';

export default function RegisterScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { register, isAuthenticated, isHydrated, isLoading, error, clearError } = useAuthStore();
  const didSubmitRef = useRef(false);

  const lastNameRef = useRef<TextInput>(null);
  const usernameRef = useRef<TextInput>(null);
  const phoneRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmPasswordRef = useRef<TextInput>(null);

  useEffect(() => {
    if (isHydrated && isAuthenticated && !didSubmitRef.current) {
      router.replace('/(tabs)');
    }
  }, [isHydrated, isAuthenticated, router]);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);

  const markTouched = (field: string) => setTouched((prev) => ({ ...prev, [field]: true }));

  const firstNameErr = (touched.firstName || submitted) ? validatePersonName(firstName, 'الاسم الأول', true) : null;
  const lastNameErr = (touched.lastName || submitted) ? validatePersonName(lastName, 'اسم العائلة', false) : null;
  const usernameErr = (touched.username || submitted) ? validateUsername(username) : null;
  const phoneErr = (touched.phoneNumber || submitted) ? validateEgyptianPhone(phoneNumber) : null;
  const passwordErr = (touched.password || submitted) ? validateNewPassword(password) : null;
  const confirmErr = (touched.confirmPassword || submitted) ? validateConfirmPassword(password, confirmPassword) : null;

  const isFirstNameValid = !validatePersonName(firstName, 'الاسم الأول', true);
  const isLastNameValid = Boolean(lastName.trim()) && !validatePersonName(lastName, 'اسم العائلة', false);
  const isUsernameValid = !validateUsername(username);
  const isPhoneValid = !validateEgyptianPhone(phoneNumber);
  const isPasswordValid = !validateNewPassword(password);
  const isConfirmValid = Boolean(confirmPassword) && !validateConfirmPassword(password, confirmPassword);

  const isFormReady =
    isFirstNameValid &&
    !validatePersonName(lastName, 'اسم العائلة', false) &&
    isUsernameValid &&
    isPhoneValid &&
    isPasswordValid &&
    isConfirmValid;

  const handleRegister = async () => {
    setSubmitted(true);
    const hasErrors =
      validatePersonName(firstName, 'الاسم الأول', true) ||
      validatePersonName(lastName, 'اسم العائلة', false) ||
      validateUsername(username) ||
      validateEgyptianPhone(phoneNumber) ||
      validateNewPassword(password) ||
      validateConfirmPassword(password, confirmPassword);

    if (hasErrors) {
      setShakeKey((k) => k + 1);
      return;
    }

    const e164Phone = normalizeEgyptianPhone(phoneNumber) || normalizeDigits(phoneNumber).trim();
    didSubmitRef.current = true;
    const success = await register({
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      username: normalizeDigits(username).trim(),
      phone_number: e164Phone,
      password,
    });
    if (success) {
      router.replace('/(tabs)');
    } else {
      didSubmitRef.current = false;
      setShakeKey((k) => k + 1);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.authSheet}>
            {/* Header */}
            <View style={styles.header}>
              <BackButton
                onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
                variant="ghost"
              />
              <TouchableOpacity
                onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
                activeOpacity={0.7}
              >
                <Text style={[styles.guestText, { color: theme.textSecondary }]}>تصفح كزائر</Text>
              </TouchableOpacity>
            </View>

            {/* Brand & Welcome */}
            <Animated.View entering={FadeInDown.duration(340)} style={styles.welcomeSection}>
              <View style={[styles.logoFrame, { borderColor: theme.borderSubtle }]}>
                <ExpoImage
                  source={require('../../../assets/images/icon.png')}
                  style={styles.logoImg}
                  contentFit="cover"
                />
              </View>
              <Text style={[styles.title, { color: theme.text }]}>إنشاء حساب جديد</Text>
              <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                انضم إلى ناولني واطلب كل احتياجاتك اليومية بسهولة
              </Text>
            </Animated.View>

            {/* Error Banner */}
            {error && (
              <Animated.View
                entering={FadeInDown.duration(200)}
                exiting={FadeOutUp.duration(150)}
                style={[styles.errorBanner, { backgroundColor: theme.errorLight }]}
              >
                <AlertCircle size={17} color={theme.error} strokeWidth={1.85} />
                <Text style={[styles.errorText, { color: theme.error }]}>{error}</Text>
              </Animated.View>
            )}

            {/* Form */}
            <Animated.View
              entering={FadeInDown.delay(90).duration(360)}
              layout={LinearTransition.duration(200)}
              style={styles.form}
            >
              {/* First & Last Name */}
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <AnimatedAuthInput
                    label="الاسم الأول"
                    required
                    placeholder="مثال: أحمد"
                    value={firstName}
                    onChangeText={(val) => {
                      clearError();
                      setFirstName(val);
                    }}
                    onBlur={() => markTouched('firstName')}
                    error={firstNameErr}
                    isValid={isFirstNameValid}
                    shakeKey={shakeKey}
                    returnKeyType="next"
                    onSubmitEditing={() => lastNameRef.current?.focus()}
                  />
                </View>
                <View style={{ width: 12 }} />
                <View style={{ flex: 1 }}>
                  <AnimatedAuthInput
                    ref={lastNameRef}
                    label="اسم العائلة"
                    placeholder="مثال: علي"
                    value={lastName}
                    onChangeText={(val) => {
                      clearError();
                      setLastName(val);
                    }}
                    onBlur={() => markTouched('lastName')}
                    error={lastNameErr}
                    isValid={isLastNameValid}
                    shakeKey={shakeKey}
                    returnKeyType="next"
                    onSubmitEditing={() => usernameRef.current?.focus()}
                  />
                </View>
              </View>

              {/* Username */}
              <AnimatedAuthInput
                ref={usernameRef}
                label="اسم المستخدم"
                required
                hint="حروف إنجليزية بدون مسافات"
                placeholder="مثال: ahmed_ali"
                value={username}
                onChangeText={(val) => {
                  clearError();
                  setUsername(normalizeDigits(val));
                }}
                onBlur={() => markTouched('username')}
                error={usernameErr}
                isValid={isUsernameValid}
                shakeKey={shakeKey}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username-new"
                returnKeyType="next"
                onSubmitEditing={() => phoneRef.current?.focus()}
                leftIcon={<User size={18} color={usernameErr ? theme.error : theme.textMuted} strokeWidth={1.8} />}
              />

              {/* Phone Number */}
              <AnimatedAuthInput
                ref={phoneRef}
                label="رقم الموبايل"
                required
                hint="010 / 011 / 012 / 015"
                placeholder="010xxxxxxxx"
                value={phoneNumber}
                onChangeText={(val) => {
                  clearError();
                  setPhoneNumber(normalizeDigits(val));
                }}
                onBlur={() => markTouched('phoneNumber')}
                error={phoneErr}
                isValid={isPhoneValid}
                shakeKey={shakeKey}
                keyboardType="phone-pad"
                autoComplete="tel"
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
                leftIcon={<Phone size={18} color={phoneErr ? theme.error : theme.textMuted} strokeWidth={1.8} />}
              />

              {/* Password */}
              <AnimatedAuthInput
                ref={passwordRef}
                label="كلمة المرور"
                required
                isPassword
                hint="6 أحرف فأكثر"
                placeholder="أدخل كلمة مرور قوية"
                value={password}
                onChangeText={(val) => {
                  clearError();
                  setPassword(val);
                }}
                onBlur={() => markTouched('password')}
                error={passwordErr}
                isValid={isPasswordValid}
                shakeKey={shakeKey}
                textContentType="newPassword"
                autoComplete="password-new"
                returnKeyType="next"
                onSubmitEditing={() => confirmPasswordRef.current?.focus()}
                leftIcon={<Lock size={18} color={passwordErr ? theme.error : theme.textMuted} strokeWidth={1.8} />}
              />

              <PasswordStrengthMeter password={password} />

              {/* Confirm Password */}
              <AnimatedAuthInput
                ref={confirmPasswordRef}
                label="تأكيد كلمة المرور"
                required
                isPassword
                placeholder="أعد إدخال كلمة المرور"
                value={confirmPassword}
                onChangeText={(val) => {
                  clearError();
                  setConfirmPassword(val);
                }}
                onBlur={() => markTouched('confirmPassword')}
                error={confirmErr}
                isValid={isConfirmValid}
                shakeKey={shakeKey}
                textContentType="newPassword"
                returnKeyType="go"
                onSubmitEditing={() => void handleRegister()}
                leftIcon={<ShieldCheck size={18} color={confirmErr ? theme.error : theme.textMuted} strokeWidth={1.8} />}
              />

              {/* Submit Button */}
              <AnimatedSubmitButton
                title="إنشاء الحساب"
                loading={isLoading}
                dimmed={!isFormReady}
                onPress={() => void handleRegister()}
              />

              {/* Login Link */}
              <View style={styles.loginRow}>
                <Text style={[styles.loginLabel, { color: theme.textSecondary }]}>
                  لديك حساب بالفعل؟
                </Text>
                <TouchableOpacity
                  onPress={() => (router.canGoBack() ? router.back() : router.replace('/auth/login'))}
                >
                  <Text style={[styles.loginLink, { color: theme.primary }]}>تسجيل الدخول</Text>
                </TouchableOpacity>
              </View>
            </Animated.View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingHorizontal: 20, paddingBottom: 40 },
  authSheet: { width: '100%', maxWidth: 460, alignSelf: 'center' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
  },
  guestText: { fontSize: 14, fontFamily: 'Tajawal_500Medium', paddingVertical: 6, paddingHorizontal: 4 },
  welcomeSection: { alignItems: 'center', marginTop: 12, marginBottom: 22 },
  logoFrame: {
    width: 56,
    height: 56,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 14,
  },
  logoImg: { width: '100%', height: '100%' },
  title: { fontSize: 23, fontFamily: 'Tajawal_700Bold', marginBottom: 6 },
  subtitle: { fontSize: 14, fontFamily: 'Tajawal_400Regular', textAlign: 'center' },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    gap: 8,
  },
  errorText: { fontSize: 13, fontFamily: 'Tajawal_500Medium', flex: 1, textAlign: 'right' },
  form: { width: '100%' },
  row: { flexDirection: 'row', width: '100%' },
  loginRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 20,
    gap: 6,
  },
  loginLabel: { fontSize: 14, fontFamily: 'Tajawal_400Regular' },
  loginLink: { fontSize: 14, fontFamily: 'Tajawal_700Bold' },
});
