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
import { Bike, Motorbike, Car, ArrowRight, AlertCircle, Eye, EyeOff } from 'lucide-react-native';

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

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [vehicleType, setVehicleType] = useState<'MOTORCYCLE' | 'CAR' | 'BICYCLE'>('MOTORCYCLE');
  const [licensePlate, setLicensePlate] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const resetErrors = () => {
    if (localError) setLocalError(null);
    if (error) clearError();
  };

  const handleRegister = async () => {
    if (!firstName.trim() || !lastName.trim() || !username.trim() || !phoneNumber.trim() || !password.trim()) {
      setLocalError('يرجى ملء جميع الحقول الإلزامية');
      return;
    }
    if (password.length < 6) {
      setLocalError('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
      return;
    }
    setLocalError(null);

    const result = await register({
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      username: username.trim(),
      phone_number: phoneNumber.trim(),
      password,
      vehicle_type: vehicleType,
      license_plate: vehicleType === 'BICYCLE' ? '' : licensePlate.trim(),
    });

    if (result.success) {
      router.replace('/auth/pending');
    }
  };

  const displayedError = localError || error;

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      {/* Unified Header matching edit-profile.tsx */}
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
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text, fontFamily: Fonts.extraBold }]}>
              انضم إلى كباتن هاتلي
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              سجل بياناتك وابدأ في تحقيق دخل مميز مع مرونة كاملة في ساعات العمل
            </Text>
          </View>

          {/* Error Alert */}
          {displayedError ? (
            <View style={[styles.errorBanner, { backgroundColor: colors.dangerLight, borderColor: colors.danger }]}>
              <AlertCircle size={18} color={colors.danger} />
              <Text style={[styles.errorText, { color: colors.danger, fontFamily: Fonts.medium }]}>
                {displayedError}
              </Text>
            </View>
          ) : null}

          {/* Form Fields */}
          <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {/* Name Row */}
            <View style={styles.row}>
              <View style={[styles.inputGroup, styles.flexOne]}>
                <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                  الاسم الأول *
                </Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
                  placeholder="أحمد"
                  placeholderTextColor={colors.textMuted}
                  value={firstName}
                  onChangeText={(val) => {
                    setFirstName(val);
                    resetErrors();
                  }}
                  textAlign="right"
                />
              </View>
              <View style={[styles.inputGroup, styles.flexOne]}>
                <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                  الاسم الأخير *
                </Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
                  placeholder="السيد"
                  placeholderTextColor={colors.textMuted}
                  value={lastName}
                  onChangeText={(val) => {
                    setLastName(val);
                    resetErrors();
                  }}
                  textAlign="right"
                />
              </View>
            </View>

            {/* Username */}
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                اسم المستخدم للدخول *
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
                placeholder="ahmed_driver"
                placeholderTextColor={colors.textMuted}
                value={username}
                onChangeText={(val) => {
                  setUsername(val);
                  resetErrors();
                }}
                autoCapitalize="none"
                textAlign="right"
              />
            </View>

            {/* Phone Number */}
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                رقم الهاتف المحمول *
              </Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
                placeholder="+201xxxxxxxxx"
                placeholderTextColor={colors.textMuted}
                value={phoneNumber}
                onChangeText={(val) => {
                  setPhoneNumber(val);
                  resetErrors();
                }}
                keyboardType="phone-pad"
                textAlign="right"
              />
            </View>

            {/* Password with Visibility Toggle */}
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                كلمة المرور (6 خانات على الأقل) *
              </Text>
              <View
                style={[
                  styles.passwordInputWrap,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <TextInput
                  style={[styles.passwordInput, { color: colors.text }]}
                  placeholder="••••••••"
                  placeholderTextColor={colors.textMuted}
                  value={password}
                  onChangeText={(val) => {
                    setPassword(val);
                    resetErrors();
                  }}
                  secureTextEntry={!showPassword}
                  textAlign="right"
                />
                <TouchableOpacity
                  onPress={() => setShowPassword((prev) => !prev)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  {showPassword ? (
                    <EyeOff size={18} color={colors.textSecondary} />
                  ) : (
                    <Eye size={18} color={colors.textSecondary} />
                  )}
                </TouchableOpacity>
              </View>
            </View>

            {/* Vehicle Type Selection */}
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                نوع وسيلة التوصيل *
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
              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                  رقم اللوحة المرورية
                </Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
                  placeholder="مثال: أ ب ج 1234"
                  placeholderTextColor={colors.textMuted}
                  value={licensePlate}
                  onChangeText={(val) => {
                    setLicensePlate(val);
                    resetErrors();
                  }}
                  textAlign="right"
                />
              </View>
            ) : null}

            {/* Submit */}
            <TouchableOpacity
              onPress={handleRegister}
              disabled={isLoading}
              activeOpacity={0.85}
              style={[styles.submitBtn, Shadows.brand, { backgroundColor: colors.primary }]}
            >
              {isLoading ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={[styles.submitBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                  إرسال طلب الانضمام
                </Text>
              )}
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
  input: {
    height: 48,
    borderRadius: Radius.lg,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    fontSize: 14,
    fontFamily: Fonts.regular,
  },
  passwordInputWrap: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    height: 48,
    borderRadius: Radius.lg,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
  },
  passwordInput: {
    flex: 1,
    height: '100%',
    fontSize: 14,
    fontFamily: Fonts.regular,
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
  submitBtn: {
    height: 52,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.sm,
  },
  submitBtnText: {
    fontSize: 16,
  },
});
