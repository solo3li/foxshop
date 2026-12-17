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
import {
  Bike,
  Motorbike,
  Car,
  ArrowRight,
  AlertCircle,
  User,
  Phone,
  Lock,
  ShieldCheck,
  Hash,
} from 'lucide-react-native';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Radius, Spacing } from '../../constants/theme';
import {
  AnimatedAuthInput,
  AnimatedSubmitButton,
  PasswordStrengthMeter,
} from '../../components/auth/AnimatedAuthFields';
import {
  normalizeDigits,
  normalizeEgyptianPhone,
  validateConfirmPassword,
  validateEgyptianPhone,
  validateLicensePlate,
  validateNewPassword,
  validatePersonName,
  validateUsername,
} from '../../utils/authValidation';

const VEHICLE_OPTIONS = [
  { key: 'MOTORCYCLE', label: 'دراجة نارية', icon: Motorbike },
  { key: 'CAR', label: 'سيارة', icon: Car },
  { key: 'BICYCLE', label: 'دراجة هوائية', icon: Bike },
] as const;

export default function DriverRegisterScreen() {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const register = useAuthStore((s) => s.register);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const clearError = useAuthStore((s) => s.clearError);

  const lastNameRef = useRef<TextInput>(null);
  const usernameRef = useRef<TextInput>(null);
  const phoneRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmPasswordRef = useRef<TextInput>(null);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [vehicleType, setVehicleType] = useState<'MOTORCYCLE' | 'CAR' | 'BICYCLE'>('MOTORCYCLE');
  const [licensePlate, setLicensePlate] = useState('');

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);

  const markTouched = (key: string) => setTouched((prev) => ({ ...prev, [key]: true }));
  const clearServerError = () => {
    if (error) clearError();
  };

  const firstNameErr = (touched.firstName || submitted) ? validatePersonName(firstName, 'الاسم الأول', true) : null;
  const lastNameErr = (touched.lastName || submitted) ? validatePersonName(lastName, 'الاسم الأخير', true) : null;
  const usernameErr = (touched.username || submitted) ? validateUsername(username) : null;
  const phoneErr = (touched.phoneNumber || submitted) ? validateEgyptianPhone(phoneNumber) : null;
  const passwordErr = (touched.password || submitted) ? validateNewPassword(password) : null;
  const confirmErr = (touched.confirmPassword || submitted) ? validateConfirmPassword(password, confirmPassword) : null;
  const plateErr = (touched.licensePlate || submitted) ? validateLicensePlate(licensePlate, vehicleType) : null;

  const isFirstNameValid = !validatePersonName(firstName, 'الاسم الأول', true);
  const isLastNameValid = !validatePersonName(lastName, 'الاسم الأخير', true);
  const isUsernameValid = !validateUsername(username);
  const isPhoneValid = !validateEgyptianPhone(phoneNumber);
  const isPasswordValid = !validateNewPassword(password);
  const isConfirmValid = Boolean(confirmPassword) && !validateConfirmPassword(password, confirmPassword);
  const isPlateValid = Boolean(licensePlate.trim()) && !validateLicensePlate(licensePlate, vehicleType);

  const isFormReady =
    isFirstNameValid &&
    isLastNameValid &&
    isUsernameValid &&
    isPhoneValid &&
    isPasswordValid &&
    isConfirmValid &&
    !validateLicensePlate(licensePlate, vehicleType);

  const handleRegister = async () => {
    setSubmitted(true);
    const hasErrors =
      validatePersonName(firstName, 'الاسم الأول', true) ||
      validatePersonName(lastName, 'الاسم الأخير', true) ||
      validateUsername(username) ||
      validateEgyptianPhone(phoneNumber) ||
      validateNewPassword(password) ||
      validateConfirmPassword(password, confirmPassword) ||
      validateLicensePlate(licensePlate, vehicleType);

    if (hasErrors) {
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
      setShakeKey((k) => k + 1);
      return;
    }

    const e164Phone = normalizeEgyptianPhone(phoneNumber) || normalizeDigits(phoneNumber).trim();
    const result = await register({
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      username: normalizeDigits(username).trim(),
      phone_number: e164Phone,
      password,
      vehicle_type: vehicleType,
      license_plate: vehicleType === 'BICYCLE' ? '' : normalizeDigits(licensePlate).trim(),
    });

    if (result.success) {
      router.replace('/auth/pending');
    } else {
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
      setShakeKey((k) => k + 1);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      {/* Unified Header */}
      <View style={[styles.topHeader, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/auth/login'))}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
          activeOpacity={0.75}
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.topHeaderTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
          إنشاء حساب كابتن
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.container}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Intro Header */}
          <Animated.View entering={FadeInDown.duration(340)} style={styles.header}>
            <Text style={[styles.title, { color: colors.text, fontFamily: Fonts.extraBold }]}>
              انضم إلى كباتن هاتلي
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              سجل بياناتك وابدأ في تحقيق دخل مميز مع مرونة كاملة في ساعات العمل
            </Text>
          </Animated.View>

          {/* Error Alert */}
          {error ? (
            <Animated.View
              entering={FadeInDown.duration(180)}
              exiting={FadeOutUp.duration(140)}
              style={[styles.errorBanner, { backgroundColor: colors.dangerLight, borderColor: colors.danger }]}
            >
              <AlertCircle size={18} color={colors.danger} />
              <Text style={[styles.errorText, { color: colors.danger, fontFamily: Fonts.medium }]}>
                {error}
              </Text>
            </Animated.View>
          ) : null}

          {/* Form Fields */}
          <Animated.View
            entering={FadeInDown.delay(90).duration(360)}
            layout={LinearTransition.duration(200)}
            style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            {/* Name Row */}
            <View style={styles.row}>
              <View style={styles.flexOne}>
                <AnimatedAuthInput
                  label="الاسم الأول"
                  required
                  placeholder="أحمد"
                  value={firstName}
                  onChangeText={(val) => {
                    setFirstName(val);
                    clearServerError();
                  }}
                  onBlur={() => markTouched('firstName')}
                  error={firstNameErr}
                  isValid={isFirstNameValid}
                  shakeKey={shakeKey}
                  returnKeyType="next"
                  onSubmitEditing={() => lastNameRef.current?.focus()}
                />
              </View>
              <View style={styles.flexOne}>
                <AnimatedAuthInput
                  ref={lastNameRef}
                  label="الاسم الأخير"
                  required
                  placeholder="السيد"
                  value={lastName}
                  onChangeText={(val) => {
                    setLastName(val);
                    clearServerError();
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
              label="اسم المستخدم للدخول"
              required
              hint="حروف إنجليزية بدون مسافات"
              placeholder="ahmed_driver"
              value={username}
              onChangeText={(val) => {
                setUsername(normalizeDigits(val));
                clearServerError();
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
              leadingIcon={<User size={18} color={usernameErr ? colors.danger : colors.textSecondary} />}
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
                setPhoneNumber(normalizeDigits(val));
                clearServerError();
              }}
              onBlur={() => markTouched('phoneNumber')}
              error={phoneErr}
              isValid={isPhoneValid}
              shakeKey={shakeKey}
              keyboardType="phone-pad"
              autoComplete="tel"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
              leadingIcon={<Phone size={18} color={phoneErr ? colors.danger : colors.textSecondary} />}
            />

            {/* Password */}
            <AnimatedAuthInput
              ref={passwordRef}
              label="كلمة المرور"
              required
              isPassword
              hint="6 خانات فأكثر"
              placeholder="أدخل كلمة مرور قوية"
              value={password}
              onChangeText={(val) => {
                setPassword(val);
                clearServerError();
              }}
              onBlur={() => markTouched('password')}
              error={passwordErr}
              isValid={isPasswordValid}
              shakeKey={shakeKey}
              textContentType="newPassword"
              autoComplete="password-new"
              returnKeyType="next"
              onSubmitEditing={() => confirmPasswordRef.current?.focus()}
              leadingIcon={<Lock size={18} color={passwordErr ? colors.danger : colors.textSecondary} />}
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
                setConfirmPassword(val);
                clearServerError();
              }}
              onBlur={() => markTouched('confirmPassword')}
              error={confirmErr}
              isValid={isConfirmValid}
              shakeKey={shakeKey}
              textContentType="newPassword"
              returnKeyType="done"
              leadingIcon={<ShieldCheck size={18} color={confirmErr ? colors.danger : colors.textSecondary} />}
            />

            {/* Vehicle Type Selection */}
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                نوع وسيلة التوصيل <Text style={{ color: colors.primary }}>*</Text>
              </Text>
              <View style={styles.vehicleOptionsRow}>
                {VEHICLE_OPTIONS.map((opt) => {
                  const isSelected = vehicleType === opt.key;
                  const IconComp = opt.icon;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      onPress={() => setVehicleType(opt.key)}
                      activeOpacity={0.8}
                      style={[
                        styles.vehicleCard,
                        {
                          backgroundColor: isSelected ? colors.primaryLight : colors.surface,
                          borderColor: isSelected ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <IconComp size={22} color={isSelected ? colors.primary : colors.textSecondary} />
                      <Text
                        style={[
                          styles.vehicleLabel,
                          {
                            color: isSelected ? colors.primary : colors.textSecondary,
                            fontFamily: isSelected ? Fonts.bold : Fonts.medium,
                          },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* License Plate Number */}
            {vehicleType !== 'BICYCLE' ? (
              <AnimatedAuthInput
                label="رقم اللوحة المرورية"
                hint="اختياري"
                placeholder="مثال: أ ب ج 1234"
                value={licensePlate}
                onChangeText={(val) => {
                  setLicensePlate(normalizeDigits(val));
                  clearServerError();
                }}
                onBlur={() => markTouched('licensePlate')}
                error={plateErr}
                isValid={isPlateValid}
                shakeKey={shakeKey}
                returnKeyType="go"
                onSubmitEditing={() => void handleRegister()}
                leadingIcon={<Hash size={17} color={plateErr ? colors.danger : colors.textSecondary} />}
              />
            ) : null}

            {/* Submit */}
            <AnimatedSubmitButton
              title="إرسال طلب الانضمام"
              loading={isLoading}
              dimmed={!isFormReady}
              onPress={() => void handleRegister()}
            />

            {/* Login Link */}
            <TouchableOpacity
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/auth/login'))}
              style={styles.loginLink}
            >
              <Text style={[styles.loginLinkText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                لديك حساب بالفعل؟{' '}
                <Text style={{ color: colors.primary, fontFamily: Fonts.bold }}>
                  تسجيل الدخول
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
  flexOne: {
    flex: 1,
  },
  topHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topHeaderTitle: {
    fontSize: 17,
  },
  headerSpacer: {
    width: 38,
  },
  scrollContent: {
    flexGrow: 1,
    padding: Spacing.xl,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    alignItems: 'flex-end',
    marginBottom: Spacing.lg,
  },
  title: {
    fontSize: 24,
    textAlign: 'right',
  },
  subtitle: {
    fontSize: 13,
    textAlign: 'right',
    marginTop: 4,
    lineHeight: 20,
  },
  errorBanner: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    gap: 8,
    marginBottom: Spacing.md,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    textAlign: 'right',
  },
  formCard: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  row: {
    flexDirection: 'row-reverse',
    gap: Spacing.md,
  },
  inputGroup: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    textAlign: 'right',
  },
  vehicleOptionsRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.sm,
  },
  vehicleCard: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  vehicleLabel: {
    fontSize: 11,
    textAlign: 'center',
  },
  loginLink: {
    alignItems: 'center',
    marginTop: Spacing.xs,
  },
  loginLinkText: {
    fontSize: 13,
    textAlign: 'center',
  },
});
