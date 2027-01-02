import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Modal,
} from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { AlertCircle, X, Headphones } from 'lucide-react-native';
import { useTheme } from '../../hooks/use-theme';
import { useAuthStore } from '../../store/authStore';
import { api } from '../../services/api';
import { PasswordKeySvg } from '../../components/DiscoveryIcons';
import { AnimatedAuthInput, AnimatedSubmitButton } from '../../components/auth/AnimatedAuthFields';
import { AuthStepShell, IdentityPill } from '../../components/auth/AuthStepShell';
import {
  normalizeDigits,
  validateLoginIdentifier,
  validateLoginPassword,
} from '../../utils/authValidation';

interface CheckIdentifierResponse {
  exists: boolean;
  display_hint?: string;
  is_phone?: boolean;
  normalized_phone?: string;
}

export default function LoginScreen() {
  const router = useRouter();
  const theme = useTheme();
  const {
    login,
    isAuthenticated,
    isHydrated,
    isLoading,
    error,
    clearError,
    pendingDeletion,
    clearPendingDeletion,
  } = useAuthStore();

  const didSubmitAuthRef = useRef(false);
  const passwordInputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (isHydrated && isAuthenticated && !didSubmitAuthRef.current) {
      router.replace('/(tabs)');
    }
  }, [isHydrated, isAuthenticated, router]);

  const [step, setStep] = useState<1 | 2>(1);
  const [stepDir, setStepDir] = useState<'forward' | 'back'>('forward');
  const [identifier, setIdentifier] = useState('');
  const [displayHint, setDisplayHint] = useState('');
  const [checkingId, setCheckingId] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState<{ identifier?: boolean; password?: boolean }>({});
  const [submittedStep1, setSubmittedStep1] = useState(false);
  const [submittedStep2, setSubmittedStep2] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const [showForgotModal, setShowForgotModal] = useState(false);

  const rawNormalizedId = normalizeDigits(identifier).trim();
  const isPurePhoneDigits = /^\+?[\d\s\-()]+$/.test(rawNormalizedId) && rawNormalizedId.replace(/\D/g, '').length >= 4;
  const cleanId = isPurePhoneDigits
    ? rawNormalizedId.replace(/[\s\-()]+/g, '')
    : rawNormalizedId.replace(/\s+/g, '');
  const looksLikePhone = /^\+?\d{4,}$/.test(cleanId);

  const idError = (touched.identifier || submittedStep1) ? validateLoginIdentifier(identifier) : null;
  const passError = (touched.password || submittedStep2) ? validateLoginPassword(password) : null;
  const isIdValid = Boolean(cleanId) && !validateLoginIdentifier(identifier);
  const isPassValid = Boolean(password) && !validateLoginPassword(password);

  useEffect(() => {
    if (step === 2) {
      const t = setTimeout(() => passwordInputRef.current?.focus(), 260);
      return () => clearTimeout(t);
    }
  }, [step]);

  const handleContinueFromStep1 = async () => {
    setSubmittedStep1(true);
    setLocalError(null);
    clearError();

    const err = validateLoginIdentifier(identifier);
    if (err) {
      setShakeKey((k) => k + 1);
      return;
    }

    setCheckingId(true);
    try {
      const res = await api.post<CheckIdentifierResponse>('/api/v1/auth/check-identifier/', {
        identifier: cleanId,
      });

      if (res.status === 429) {
        setLocalError(res.error || 'محاولات كثيرة جداً، يرجى الانتظار دقيقة ثم المحاولة.');
        setShakeKey((k) => k + 1);
        return;
      }

      if (res.data && res.data.exists === false) {
        // Unified Uber/Talabat handoff: new user goes straight to multi-step registration with identifier prefilled
        const digitsOnly = cleanId.replace(/\D/g, '');
        const prefillAsPhone = Boolean(res.data.is_phone) || (/^\+?\d+$/.test(cleanId) && digitsOnly.length >= 4);
        router.push({
          pathname: '/auth/register',
          params: {
            prefill: prefillAsPhone ? (res.data.normalized_phone || cleanId) : cleanId,
            isPhone: prefillAsPhone ? '1' : '0',
          },
        } as any);
        return;
      }

      // Existing user (or network fallback) -> proceed smoothly to Password Step
      setDisplayHint(res.data?.display_hint || '');
      setStepDir('forward');
      setStep(2);
    } catch {
      // Offline / network fallback: still allow entering password directly
      setDisplayHint('');
      setStepDir('forward');
      setStep(2);
    } finally {
      setCheckingId(false);
    }
  };

  const handleBackToStep1 = () => {
    clearError();
    setLocalError(null);
    setPassword('');
    setSubmittedStep2(false);
    setTouched((t) => ({ ...t, password: false }));
    setStepDir('back');
    setStep(1);
  };

  const handleLogin = async () => {
    setSubmittedStep2(true);
    setLocalError(null);
    const pErr = validateLoginPassword(password);
    if (pErr) {
      setShakeKey((k) => k + 1);
      return;
    }

    didSubmitAuthRef.current = true;
    const success = await login(cleanId, password, false);
    if (success) {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/(tabs)');
      }
    } else {
      didSubmitAuthRef.current = false;
      setShakeKey((k) => k + 1);
    }
  };

  const handleRestoreAndLogin = async () => {
    if (!cleanId || !password) return;
    didSubmitAuthRef.current = true;
    const success = await login(cleanId, password, true);
    if (success) {
      clearPendingDeletion();
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/(tabs)');
      }
    } else {
      didSubmitAuthRef.current = false;
    }
  };

  const activeError = localError || error;

  const guestBtn = (
    <TouchableOpacity
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
      activeOpacity={0.7}
      style={[styles.guestChip, { backgroundColor: theme.surfaceSecondary }]}
    >
      <Text style={[styles.guestText, { color: theme.textSecondary }]}>تصفح كزائر</Text>
    </TouchableOpacity>
  );

  return (
    <>
      <AuthStepShell
        step={step}
        totalSteps={2}
        stepDirection={stepDir}
        showBrand={step === 1}
        title={
          step === 1
            ? 'أدخل رقم موبايلك أو اسم المستخدم'
            : displayHint
            ? `أهلاً بعودتك، ${displayHint}`
            : 'أدخل كلمة المرور'
        }
        subtitle={
          step === 1
            ? 'سنتعرّف تلقائياً إن كان لديك حساب أو نساعدك في إنشاء حساب جديد في ثوانٍ.'
            : 'أدخل كلمة المرور الخاصة بحسابك للمتابعة إلى ناولني.'
        }
        onBack={
          step === 2
            ? handleBackToStep1
            : () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))
        }
        rightAction={guestBtn}
        footer={
          step === 1 ? (
            <>
              <AnimatedSubmitButton
                title="متابعة"
                loading={checkingId}
                dimmed={!isIdValid}
                onPress={() => void handleContinueFromStep1()}
              />
              <View style={styles.footerRow}>
                <Text style={[styles.footerLabel, { color: theme.textSecondary }]}>
                  مستخدم جديد في ناولني؟
                </Text>
                <TouchableOpacity onPress={() => router.push('/auth/register' as any)}>
                  <Text style={[styles.footerLink, { color: theme.primary }]}>
                    إنشاء حساب جديد
                  </Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <AnimatedSubmitButton
              title="تسجيل الدخول"
              loading={isLoading}
              dimmed={!isPassValid}
              onPress={() => void handleLogin()}
            />
          )
        }
      >
        {activeError ? (
          <Animated.View
            entering={FadeInDown.duration(200)}
            exiting={FadeOutUp.duration(150)}
            style={[styles.errorBanner, { backgroundColor: theme.errorLight }]}
          >
            <AlertCircle size={17} color={theme.error} strokeWidth={1.85} />
            <Text style={[styles.errorText, { color: theme.error }]}>{activeError}</Text>
          </Animated.View>
        ) : null}

        {step === 1 ? (
          <>
            <AnimatedAuthInput
              label="رقم الموبايل أو اسم المستخدم"
              hint="مثال: 010 1234 5678 أو ahmed_ali"
              placeholder="010 1234 5678"
              value={identifier}
              onChangeText={(val) => {
                clearError();
                if (localError) setLocalError(null);
                setIdentifier(normalizeDigits(val));
              }}
              onBlur={() => setTouched((t) => ({ ...t, identifier: true }))}
              error={idError}
              isValid={isIdValid}
              shakeKey={shakeKey}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="default"
              textContentType="username"
              autoComplete="username"
              returnKeyType="next"
              onSubmitEditing={() => void handleContinueFromStep1()}
            />
          </>
        ) : (
          <>
            <IdentityPill
              value={cleanId}
              badge={looksLikePhone ? 'موبايل' : 'حساب'}
              onEdit={handleBackToStep1}
            />

            <AnimatedAuthInput
              ref={passwordInputRef}
              label="كلمة المرور"
              required
              isPassword
              placeholder="أدخل كلمة المرور"
              value={password}
              onChangeText={(val) => {
                clearError();
                if (localError) setLocalError(null);
                setPassword(val);
              }}
              onBlur={() => setTouched((t) => ({ ...t, password: true }))}
              error={passError}
              isValid={isPassValid}
              shakeKey={shakeKey}
              textContentType="password"
              autoComplete="password"
              returnKeyType="go"
              onSubmitEditing={() => void handleLogin()}
            />

            <TouchableOpacity
              onPress={() => setShowForgotModal(true)}
              style={styles.forgotBtn}
              activeOpacity={0.7}
            >
              <Text style={[styles.forgotText, { color: theme.primary }]}>
                نسيت كلمة المرور؟
              </Text>
            </TouchableOpacity>
          </>
        )}
      </AuthStepShell>

      {/* Clean Honest Password Recovery Guidance Modal */}
      <Modal
        visible={showForgotModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowForgotModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={() => setShowForgotModal(false)}
                style={[styles.modalCloseBtn, { backgroundColor: theme.surfaceSecondary }]}
              >
                <X size={18} color={theme.text} strokeWidth={1.9} />
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { color: theme.text }]}>استعادة كلمة المرور</Text>
              <View style={{ width: 34 }} />
            </View>

            <View style={[styles.modalIconCircle, { backgroundColor: theme.primaryLight }]}>
              <PasswordKeySvg size={26} color={theme.primary} />
            </View>

            <Text style={[styles.modalBodyTitle, { color: theme.text }]}>
              تحتاج مساعدة في الدخول؟
            </Text>
            <Text style={[styles.modalBodyDesc, { color: theme.textSecondary }]}>
              لحماية حسابك ({cleanId || 'حسابك'})، يتم إعادة تعيين كلمة المرور حالياً عبر فريق دعم ناولني بعد التحقق السريع من هويتك.
            </Text>

            <TouchableOpacity
              style={[styles.modalPrimaryBtn, { backgroundColor: theme.primary }]}
              onPress={() => {
                setShowForgotModal(false);
                router.push('/help' as any);
              }}
              activeOpacity={0.85}
            >
              <Headphones size={17} color="#FFFFFF" strokeWidth={2} />
              <Text style={styles.modalPrimaryBtnText}>الانتقال إلى مركز المساعدة</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.modalSecondaryBtn, { backgroundColor: theme.surfaceSecondary }]}
              onPress={() => setShowForgotModal(false)}
              activeOpacity={0.8}
            >
              <Text style={[styles.modalSecondaryBtnText, { color: theme.text }]}>إغلاق</Text>
            </TouchableOpacity>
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
          <View style={[styles.modalCard, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={clearPendingDeletion}
                style={[styles.modalCloseBtn, { backgroundColor: theme.surfaceSecondary }]}
              >
                <X size={18} color={theme.text} strokeWidth={1.9} />
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { color: theme.text }]}>استعادة الحساب</Text>
              <View style={{ width: 34 }} />
            </View>

            <View style={[styles.modalIconCircle, { backgroundColor: theme.errorLight }]}>
              <AlertCircle size={26} color={theme.error} strokeWidth={1.9} />
            </View>

            <Text style={[styles.modalBodyTitle, { color: theme.text }]}>
              حسابك مجدول للحذف النهائي
            </Text>
            <Text style={[styles.modalBodyDesc, { color: theme.textSecondary }]}>
              {pendingDeletion?.message}
            </Text>

            <View style={styles.restoreActions}>
              <TouchableOpacity
                style={[styles.modalSecondaryBtn, { flex: 1, backgroundColor: theme.surfaceSecondary }]}
                onPress={clearPendingDeletion}
                disabled={isLoading}
              >
                <Text style={[styles.modalSecondaryBtnText, { color: theme.text }]}>إبقاء الحذف</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalPrimaryBtn, { flex: 1.4, backgroundColor: theme.primary }]}
                onPress={() => void handleRestoreAndLogin()}
                disabled={isLoading}
              >
                <Text style={styles.modalPrimaryBtnText}>
                  {isLoading ? 'جاري الاستعادة...' : 'استعادة الآن'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  guestChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
  },
  guestText: {
    fontSize: 12.5,
    fontFamily: 'Tajawal_700Bold',
  },
  errorBanner: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'right',
    lineHeight: 19,
  },
  forgotBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  forgotText: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_700Bold',
  },
  footerRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 2,
  },
  footerLabel: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_500Medium',
  },
  footerLink: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_800ExtraBold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 24,
    borderWidth: 1,
    padding: 20,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 16,
    fontFamily: 'Tajawal_800ExtraBold',
  },
  modalIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginTop: 4,
  },
  modalBodyTitle: {
    fontSize: 17,
    fontFamily: 'Tajawal_800ExtraBold',
    textAlign: 'center',
  },
  modalBodyDesc: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'center',
    lineHeight: 21,
  },
  modalPrimaryBtn: {
    height: 48,
    borderRadius: 14,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  modalPrimaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontFamily: 'Tajawal_800ExtraBold',
  },
  modalSecondaryBtn: {
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSecondaryBtnText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  restoreActions: {
    flexDirection: 'row-reverse',
    gap: 10,
    marginTop: 4,
  },
});
