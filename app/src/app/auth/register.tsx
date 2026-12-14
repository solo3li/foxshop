import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { User, Lock, Phone, AlertCircle, Eye, EyeOff } from 'lucide-react-native';
import { Image as ExpoImage } from 'expo-image';
import { BackButton } from '../../components/BackButton';
import { useTheme } from '../../hooks/use-theme';
import { useAuthStore } from '../../store/authStore';

export default function RegisterScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { register, isAuthenticated, isHydrated, isLoading, error, clearError } = useAuthStore();

  useEffect(() => {
    if (isHydrated && isAuthenticated) {
      router.replace('/(tabs)');
    }
  }, [isHydrated, isAuthenticated, router]);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleRegister = async () => {
    if (!firstName.trim() || !username.trim() || !phoneNumber.trim() || !password) {
      return;
    }
    const success = await register({
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      username: username.trim(),
      phone_number: phoneNumber.trim(),
      password,
    });
    if (success) {
      router.replace('/(tabs)');
    }
  };

  const isFormValid = firstName.trim() && username.trim() && phoneNumber.trim() && password.length >= 6;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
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
            <View style={styles.welcomeSection}>
              <View style={[styles.logoFrame, { borderColor: theme.borderSubtle }]}>
                <ExpoImage
                  source={require('../../../assets/images/icon.png')}
                  style={styles.logoImg}
                  contentFit="cover"
                />
              </View>
              <Text style={[styles.title, { color: theme.text }]}>إنشاء حساب جديد</Text>
              <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                انضم إلى هاتلي واطلب كل احتياجاتك اليومية بسهولة
              </Text>
            </View>

            {/* Error Banner */}
            {error && (
              <View style={[styles.errorBanner, { backgroundColor: theme.errorLight }]}>
                <AlertCircle size={17} color={theme.error} strokeWidth={1.85} />
                <Text style={[styles.errorText, { color: theme.error }]}>{error}</Text>
              </View>
            )}

            {/* Form */}
            <View style={styles.form}>
              {/* First & Last Name */}
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.inputLabel, { color: theme.text }]}>الاسم الأول *</Text>
                  <View
                    style={[
                      styles.inputContainer,
                      { backgroundColor: theme.surface, borderColor: theme.borderSubtle },
                    ]}
                  >
                    <TextInput
                      style={[styles.input, { color: theme.text }]}
                      placeholder="مثال: أحمد"
                      placeholderTextColor={theme.textMuted}
                      value={firstName}
                      onChangeText={(val) => { clearError(); setFirstName(val); }}
                    />
                  </View>
                </View>
                <View style={{ width: 12 }} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.inputLabel, { color: theme.text }]}>اسم العائلة</Text>
                  <View
                    style={[
                      styles.inputContainer,
                      { backgroundColor: theme.surface, borderColor: theme.borderSubtle },
                    ]}
                  >
                    <TextInput
                      style={[styles.input, { color: theme.text }]}
                      placeholder="مثال: علي"
                      placeholderTextColor={theme.textMuted}
                      value={lastName}
                      onChangeText={(val) => { clearError(); setLastName(val); }}
                    />
                  </View>
                </View>
              </View>

              {/* Username */}
              <Text style={[styles.inputLabel, { color: theme.text }]}>اسم المستخدم *</Text>
              <View
                style={[
                  styles.inputContainer,
                  { backgroundColor: theme.surface, borderColor: theme.borderSubtle },
                ]}
              >
                <User size={18} color={theme.textMuted} strokeWidth={1.8} style={styles.inputIcon} />
                <TextInput
                  style={[styles.input, { color: theme.text }]}
                  placeholder="أدخل اسم مستخدم فريد"
                  placeholderTextColor={theme.textMuted}
                  value={username}
                  onChangeText={(val) => { clearError(); setUsername(val); }}
                  autoCapitalize="none"
                />
              </View>

              {/* Phone Number */}
              <Text style={[styles.inputLabel, { color: theme.text }]}>رقم الموبايل *</Text>
              <View
                style={[
                  styles.inputContainer,
                  { backgroundColor: theme.surface, borderColor: theme.borderSubtle },
                ]}
              >
                <Phone size={18} color={theme.textMuted} strokeWidth={1.8} style={styles.inputIcon} />
                <TextInput
                  style={[styles.input, { color: theme.text }]}
                  placeholder="01XXXXXXXXX"
                  placeholderTextColor={theme.textMuted}
                  value={phoneNumber}
                  onChangeText={(val) => { clearError(); setPhoneNumber(val); }}
                  keyboardType="phone-pad"
                />
              </View>

              {/* Password */}
              <Text style={[styles.inputLabel, { color: theme.text }]}>
                كلمة المرور (6 أحرف على الأقل) *
              </Text>
              <View
                style={[
                  styles.inputContainer,
                  { backgroundColor: theme.surface, borderColor: theme.borderSubtle },
                ]}
              >
                <Lock size={18} color={theme.textMuted} strokeWidth={1.8} style={styles.inputIcon} />
                <TextInput
                  style={[styles.input, { color: theme.text }]}
                  placeholder="أدخل كلمة المرور"
                  placeholderTextColor={theme.textMuted}
                  secureTextEntry={!showPassword}
                  value={password}
                  onChangeText={(val) => { clearError(); setPassword(val); }}
                />
                <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeBtn}>
                  {showPassword ? (
                    <EyeOff size={18} color={theme.textMuted} strokeWidth={1.8} />
                  ) : (
                    <Eye size={18} color={theme.textMuted} strokeWidth={1.8} />
                  )}
                </TouchableOpacity>
              </View>

              {/* Submit Button */}
              <TouchableOpacity
                style={[
                  styles.submitBtn,
                  { backgroundColor: theme.primary },
                  (!isFormValid || isLoading) && styles.submitBtnDisabled,
                ]}
                onPress={handleRegister}
                disabled={!isFormValid || isLoading}
                activeOpacity={0.86}
              >
                {isLoading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitBtnText}>إنشاء الحساب</Text>
                )}
              </TouchableOpacity>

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
            </View>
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
  welcomeSection: { alignItems: 'center', marginTop: 12, marginBottom: 24 },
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
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
    gap: 8,
  },
  errorText: { fontSize: 13, fontFamily: 'Tajawal_500Medium', flex: 1, textAlign: 'right' },
  form: { width: '100%' },
  row: { flexDirection: 'row', width: '100%' },
  inputLabel: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
    marginBottom: 6,
    textAlign: 'right',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 48,
    marginBottom: 14,
  },
  inputIcon: { marginEnd: 10 },
  input: { flex: 1, fontSize: 14, fontFamily: 'Tajawal_500Medium', textAlign: 'right' },
  eyeBtn: { padding: 6 },
  submitBtn: {
    height: 50,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 10,
  },
  submitBtnDisabled: { opacity: 0.48 },
  submitBtnText: { color: '#FFFFFF', fontSize: 15, fontFamily: 'Tajawal_700Bold' },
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
