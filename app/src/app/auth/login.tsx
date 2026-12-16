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
  Modal,
  Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { User, Lock, Eye, EyeOff, AlertCircle, CheckCircle2, Phone, X } from 'lucide-react-native';
import { Image as ExpoImage } from 'expo-image';
import { useTheme } from '../../hooks/use-theme';
import { useAuthStore } from '../../store/authStore';
import { PasswordKeySvg } from '../../components/DiscoveryIcons';
import { BackButton } from '../../components/BackButton';

export default function LoginScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { login, isAuthenticated, isHydrated, isLoading, error, clearError, pendingDeletion, clearPendingDeletion } = useAuthStore();

  useEffect(() => {
    if (isHydrated && isAuthenticated) {
      router.replace('/(tabs)');
    }
  }, [isHydrated, isAuthenticated, router]);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Forgot Password Modal State
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [recoveryIdentifier, setRecoveryIdentifier] = useState('');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoverySuccess, setRecoverySuccess] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');

  const handleLogin = async () => {
    if (!username.trim() || !password) {
      return;
    }
    const success = await login(username.trim(), password, false);
    if (success) {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/(tabs)');
      }
    }
  };

  const handleRestoreAndLogin = async () => {
    if (!username.trim() || !password) return;
    const success = await login(username.trim(), password, true);
    if (success) {
      clearPendingDeletion();
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/(tabs)');
      }
    }
  };

  const handleSendRecovery = async () => {
    if (!recoveryIdentifier.trim()) {
      setRecoveryError('الرجاء إدخال اسم المستخدم أو رقم الهاتف أو البريد الإلكتروني');
      return;
    }
    setRecoveryError('');
    setRecoveryLoading(true);
    // Simulate recovery request / API
    setTimeout(() => {
      setRecoveryLoading(false);
      setRecoverySuccess(true);
    }, 1200);
  };

  const handleContactSupport = () => {
    const text = encodeURIComponent(`مرحباً هاتلي، أود المساعدة في استعادة كلمة المرور لحسابي: ${recoveryIdentifier || username}`);
    Linking.openURL(`https://wa.me/201000000000?text=${text}`).catch(() => {
      // Fallback
      Linking.openURL('tel:19000');
    });
  };

  const resetForgotModal = () => {
    setShowForgotModal(false);
    setRecoveryIdentifier('');
    setRecoverySuccess(false);
    setRecoveryError('');
  };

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

            {/* Brand Logo & Welcome */}
            <View style={styles.welcomeSection}>
              <View style={[styles.logoFrame, { borderColor: theme.borderSubtle }]}>
                <ExpoImage
                  source={require('../../../assets/images/icon.png')}
                  style={styles.logoImg}
                  contentFit="cover"
                />
              </View>
              <Text style={[styles.title, { color: theme.text }]}>تسجيل الدخول</Text>
              <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                أهلاً بك مجدداً في هاتلي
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
              {/* Username Input */}
              <Text style={[styles.inputLabel, { color: theme.text }]}>اسم المستخدم</Text>
              <View
                style={[
                  styles.inputContainer,
                  { backgroundColor: theme.surface, borderColor: theme.borderSubtle },
                ]}
              >
                <User size={18} color={theme.textMuted} strokeWidth={1.8} style={styles.inputIcon} />
                <TextInput
                  style={[styles.input, { color: theme.text }]}
                  placeholder="أدخل اسم المستخدم"
                  placeholderTextColor={theme.textMuted}
                  value={username}
                  onChangeText={(val) => {
                    clearError();
                    setUsername(val);
                  }}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>

              {/* Password Input */}
              <Text style={[styles.inputLabel, { color: theme.text }]}>كلمة المرور</Text>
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
                  onChangeText={(val) => {
                    clearError();
                    setPassword(val);
                  }}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  style={styles.eyeBtn}
                >
                  {showPassword ? (
                    <EyeOff size={18} color={theme.textMuted} strokeWidth={1.8} />
                  ) : (
                    <Eye size={18} color={theme.textMuted} strokeWidth={1.8} />
                  )}
                </TouchableOpacity>
              </View>

              {/* Forgot Password Link */}
              <TouchableOpacity
                onPress={() => {
                  setRecoveryIdentifier(username);
                  setShowForgotModal(true);
                }}
                style={styles.forgotBtn}
                activeOpacity={0.7}
              >
                <Text style={[styles.forgotText, { color: theme.textSecondary }]}>
                  نسيت كلمة المرور؟
                </Text>
              </TouchableOpacity>

              {/* Submit Button */}
              <TouchableOpacity
                style={[
                  styles.submitBtn,
                  { backgroundColor: theme.primary },
                  (!username.trim() || !password || isLoading) && styles.submitBtnDisabled,
                ]}
                onPress={handleLogin}
                disabled={!username.trim() || !password || isLoading}
                activeOpacity={0.86}
              >
                {isLoading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitBtnText}>تسجيل الدخول</Text>
                )}
              </TouchableOpacity>

              {/* Register Link */}
              <View style={styles.registerRow}>
                <Text style={[styles.registerLabel, { color: theme.textSecondary }]}>
                  ليس لديك حساب؟
                </Text>
                <TouchableOpacity onPress={() => router.push('/auth/register' as any)}>
                  <Text style={[styles.registerLink, { color: theme.primary }]}>
                    إنشاء حساب جديد
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Forgot Password Recovery Modal */}
      <Modal
        visible={showForgotModal}
        transparent
        animationType="fade"
        onRequestClose={resetForgotModal}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.recoveryCard, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={resetForgotModal}
                style={[styles.modalCloseBtn, { backgroundColor: theme.surfaceSecondary }]}
              >
                <X size={18} color={theme.text} strokeWidth={1.9} />
              </TouchableOpacity>
              <Text style={[styles.modalHeaderTitle, { color: theme.text }]}>
                استعادة كلمة المرور
              </Text>
              <View style={{ width: 34 }} />
            </View>

            {/* Restrained Icon Badge */}
            <View style={[styles.recoveryIconCircle, { backgroundColor: theme.surfaceSecondary }]}>
              <PasswordKeySvg size={26} color={theme.text} />
            </View>

            {recoverySuccess ? (
              <View style={styles.successBox}>
                <CheckCircle2
                  size={36}
                  color={theme.success}
                  strokeWidth={1.85}
                  style={{ alignSelf: 'center', marginBottom: 12 }}
                />
                <Text style={[styles.successTitle, { color: theme.text }]}>
                  تم إرسال تعليمات الاستعادة
                </Text>
                <Text style={[styles.successDesc, { color: theme.textSecondary }]}>
                  إذا كان الحساب مسجلاً لدينا، ستصلك رسالة تحتوي على خطوات إعادة تعيين كلمة المرور.
                </Text>
                <TouchableOpacity
                  style={[styles.closeDoneBtn, { backgroundColor: theme.primary }]}
                  onPress={resetForgotModal}
                >
                  <Text style={styles.closeDoneBtnText}>حسناً</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View>
                <Text style={[styles.recoveryInstruction, { color: theme.textSecondary }]}>
                  أدخل اسم المستخدم أو رقم الموبايل أو البريد الإلكتروني لإرسال كود الاستعادة.
                </Text>

                {recoveryError ? (
                  <View style={[styles.recoveryErrorBox, { backgroundColor: theme.errorLight }]}>
                    <AlertCircle size={16} color={theme.error} strokeWidth={1.85} />
                    <Text style={[styles.recoveryErrorText, { color: theme.error }]}>
                      {recoveryError}
                    </Text>
                  </View>
                ) : null}

                <View
                  style={[
                    styles.inputContainer,
                    {
                      marginTop: 12,
                      marginBottom: 12,
                      backgroundColor: theme.surface,
                      borderColor: theme.borderSubtle,
                    },
                  ]}
                >
                  <User size={18} color={theme.textMuted} strokeWidth={1.8} style={styles.inputIcon} />
                  <TextInput
                    style={[styles.input, { color: theme.text }]}
                    placeholder="اسم المستخدم / رقم الموبايل / الإيميل"
                    placeholderTextColor={theme.textMuted}
                    value={recoveryIdentifier}
                    onChangeText={(val) => {
                      setRecoveryIdentifier(val);
                      if (recoveryError) setRecoveryError('');
                    }}
                    autoCapitalize="none"
                  />
                </View>

                <TouchableOpacity
                  style={[
                    styles.recoverySubmitBtn,
                    { backgroundColor: theme.primary },
                    recoveryLoading && { opacity: 0.7 },
                  ]}
                  onPress={handleSendRecovery}
                  disabled={recoveryLoading}
                  activeOpacity={0.86}
                >
                  {recoveryLoading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.recoverySubmitText}>إرسال كود الاستعادة</Text>
                  )}
                </TouchableOpacity>

                {/* Visible Divider */}
                <View style={styles.supportDividerRow}>
                  <View style={[styles.supportDivider, { backgroundColor: theme.borderSubtle }]} />
                  <Text style={[styles.supportDividerText, { color: theme.textMuted }]}>أو</Text>
                  <View style={[styles.supportDivider, { backgroundColor: theme.borderSubtle }]} />
                </View>

                <TouchableOpacity
                  style={[
                    styles.supportBtn,
                    { backgroundColor: theme.surfaceSecondary, borderColor: theme.borderSubtle },
                  ]}
                  onPress={handleContactSupport}
                  activeOpacity={0.8}
                >
                  <Phone size={16} color={theme.text} strokeWidth={1.85} />
                  <Text style={[styles.supportBtnText, { color: theme.text }]}>
                    التواصل مع خدمة العملاء
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Pending 30-Day Account Deletion Restore Modal */}
      <Modal
        visible={pendingDeletion !== null}
        transparent
        animationType="fade"
        onRequestClose={clearPendingDeletion}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.recoveryCard, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={clearPendingDeletion}
                style={[styles.modalCloseBtn, { backgroundColor: theme.surfaceSecondary }]}
              >
                <X size={18} color={theme.text} strokeWidth={1.9} />
              </TouchableOpacity>
              <Text style={[styles.modalHeaderTitle, { color: theme.text }]}>
                استعادة الحساب وإلغاء الحذف
              </Text>
              <View style={{ width: 34 }} />
            </View>

            <View style={[styles.recoveryIconCircle, { backgroundColor: theme.errorLight }]}>
              <AlertCircle size={26} color={theme.error} strokeWidth={1.9} />
            </View>

            <Text style={[styles.successTitle, { color: theme.text, marginBottom: 8 }]}>
              حسابك معطّل ومجدول للحذف النهائي
            </Text>
            <Text style={[styles.successDesc, { color: theme.textSecondary, marginBottom: 18 }]}>
              {pendingDeletion?.message}
            </Text>

            <View style={{ flexDirection: 'row-reverse', gap: 10 }}>
              <TouchableOpacity
                style={[styles.closeDoneBtn, { flex: 1, backgroundColor: theme.surfaceSecondary }]}
                onPress={clearPendingDeletion}
                disabled={isLoading}
              >
                <Text style={[styles.closeDoneBtnText, { color: theme.text }]}>إبقاء الحذف</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.closeDoneBtn, { flex: 1.4, backgroundColor: theme.primary }]}
                onPress={() => void handleRestoreAndLogin()}
                disabled={isLoading}
              >
                <Text style={styles.closeDoneBtnText}>
                  {isLoading ? 'جاري الاستعادة...' : 'استعادة الحساب الآن'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  authSheet: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
  },
  guestText: {
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  welcomeSection: {
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 28,
  },
  logoFrame: {
    width: 64,
    height: 64,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 16,
  },
  logoImg: {
    width: '100%',
    height: '100%',
  },
  title: {
    fontSize: 24,
    fontFamily: 'Tajawal_700Bold',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 14,
    fontFamily: 'Tajawal_400Regular',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    padding: 12,
    marginBottom: 18,
    gap: 8,
  },
  errorText: {
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
    flex: 1,
    textAlign: 'right',
  },
  form: {
    width: '100%',
  },
  inputLabel: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
    marginBottom: 8,
    textAlign: 'right',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 50,
    marginBottom: 16,
  },
  inputIcon: {
    marginEnd: 10,
  },
  input: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  eyeBtn: {
    padding: 6,
  },
  submitBtn: {
    height: 50,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
  },
  submitBtnDisabled: {
    opacity: 0.48,
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
  },
  registerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 22,
    gap: 6,
  },
  registerLabel: {
    fontSize: 14,
    fontFamily: 'Tajawal_400Regular',
  },
  registerLink: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  forgotBtn: {
    alignSelf: 'flex-start',
    marginTop: -4,
    marginBottom: 16,
    paddingVertical: 4,
  },
  forgotText: {
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(9, 9, 11, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  recoveryCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 16,
    borderWidth: 1,
    padding: 22,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalHeaderTitle: {
    fontSize: 16,
    fontFamily: 'Tajawal_700Bold',
  },
  recoveryIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 14,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  recoveryInstruction: {
    fontSize: 13,
    fontFamily: 'Tajawal_400Regular',
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 4,
  },
  recoveryErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    padding: 10,
    marginTop: 8,
    gap: 8,
  },
  recoveryErrorText: {
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
    flex: 1,
    textAlign: 'right',
  },
  recoverySubmitBtn: {
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  recoverySubmitText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
  },
  supportDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 16,
  },
  supportDivider: {
    flex: 1,
    height: 1,
  },
  supportDividerText: {
    marginHorizontal: 10,
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
  },
  supportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    height: 46,
    borderRadius: 12,
    gap: 8,
  },
  supportBtnText: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
  },
  successBox: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  successTitle: {
    fontSize: 17,
    fontFamily: 'Tajawal_700Bold',
    marginBottom: 8,
    textAlign: 'center',
  },
  successDesc: {
    fontSize: 13,
    fontFamily: 'Tajawal_400Regular',
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 20,
  },
  closeDoneBtn: {
    height: 46,
    paddingHorizontal: 32,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeDoneBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
  },
});
