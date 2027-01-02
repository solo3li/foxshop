import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Platform,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import {
  AlertCircle,
  KeyRound,
  ClipboardCheck,
  CheckCircle2,
  Clock,
  XCircle,
  X,
  Headphones,
} from 'lucide-react-native';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { api } from '../../services/api';
import { Fonts } from '../../constants/theme';
import { AnimatedAuthInput, AnimatedSubmitButton } from '../../components/auth/AnimatedAuthFields';
import { DriverAuthStepShell, DriverIdentityPill } from '../../components/auth/DriverAuthStepShell';
import {
  normalizeDigits,
  normalizeEgyptianPhone,
  validateLoginIdentifier,
  validateLoginPassword,
} from '../../utils/authValidation';

interface DriverStatusResult {
  status?: 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED';
  status_label?: 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED';
  message?: string;
  username?: string;
  is_active?: boolean;
}

export default function DriverLoginScreen() {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const login = useAuthStore((s) => s.login);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const clearError = useAuthStore((s) => s.clearError);

  const passwordRef = useRef<TextInput>(null);

  const [step, setStep] = useState<1 | 2>(1);
  const [stepDir, setStepDir] = useState<'forward' | 'back'>('forward');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState<{ identifier?: boolean; password?: boolean }>({});
  const [submittedS1, setSubmittedS1] = useState(false);
  const [submittedS2, setSubmittedS2] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);

  // Application status tracker modal
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [statusQuery, setStatusQuery] = useState('');
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [statusResult, setStatusResult] = useState<DriverStatusResult | null>(null);

  // Forgot password guidance modal
  const [showForgotModal, setShowForgotModal] = useState(false);

  const rawNormalizedId = normalizeDigits(identifier).trim();
  const isPurePhoneDigits = /^\+?[\d\s\-()]+$/.test(rawNormalizedId) && rawNormalizedId.replace(/\D/g, '').length >= 4;
  const cleanId = isPurePhoneDigits
    ? rawNormalizedId.replace(/[\s\-()]+/g, '')
    : rawNormalizedId.replace(/\s+/g, '');
  const looksLikePhone = /^\+?\d{4,}$/.test(cleanId);

  const idError = (touched.identifier || submittedS1) ? validateLoginIdentifier(identifier) : null;
  const passError = (touched.password || submittedS2) ? validateLoginPassword(password) : null;
  const isIdValid = Boolean(cleanId) && !validateLoginIdentifier(identifier);
  const isPassValid = Boolean(password) && !validateLoginPassword(password);

  useEffect(() => {
    if (step === 2) {
      const t = setTimeout(() => passwordRef.current?.focus(), 260);
      return () => clearTimeout(t);
    }
  }, [step]);

  const hapticError = () => {
    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    }
  };

  const handleContinueStep1 = () => {
    setSubmittedS1(true);
    if (error) clearError();
    if (validateLoginIdentifier(identifier)) {
      hapticError();
      setShakeKey((k) => k + 1);
      return;
    }
    setStepDir('forward');
    setStep(2);
  };

  const handleBackToStep1 = () => {
    if (error) clearError();
    setPassword('');
    setSubmittedS2(false);
    setTouched((t) => ({ ...t, password: false }));
    setStepDir('back');
    setStep(1);
  };

  const handleLogin = async () => {
    setSubmittedS2(true);
    if (validateLoginPassword(password)) {
      hapticError();
      setShakeKey((k) => k + 1);
      return;
    }

    const outcome = await login(cleanId, password);
    if (outcome === 'PENDING') {
      router.replace('/(tabs)');
      return;
    }
    if (outcome !== 'ACTIVE') {
      hapticError();
      setShakeKey((k) => k + 1);
    }
  };

  const handleCheckApplicationStatus = async () => {
    const q = normalizeDigits(statusQuery).trim();
    if (!q || q.length < 3) {
      setStatusError('يرجى إدخال رقم الموبايل أو اسم المستخدم المسجّل به.');
      return;
    }
    setStatusError('');
    setStatusResult(null);
    setStatusLoading(true);
    try {
      const isPhoneInput = /^\+?\d{7,}$/.test(q.replace(/\s+/g, ''));
      const param = isPhoneInput
        ? `phone=${encodeURIComponent(normalizeEgyptianPhone(q) || q)}`
        : `username=${encodeURIComponent(q)}`;
      const res = await api.get<DriverStatusResult>(`/api/v1/auth/driver/check-status/?${param}`);
      if (res.data) {
        setStatusResult(res.data);
      } else {
        setStatusError(res.error || 'لم يتم العثور على طلب انضمام بهذه البيانات.');
      }
    } catch {
      setStatusError('تعذر الاتصال بالخادم، يرجى المحاولة لاحقاً.');
    } finally {
      setStatusLoading(false);
    }
  };

  return (
    <>
      <DriverAuthStepShell
        step={step}
        totalSteps={2}
        stepDirection={stepDir}
        showBrand={step === 1}
        title={step === 1 ? 'تسجيل دخول الكابتن' : 'أدخل كلمة المرور'}
        subtitle={
          step === 1
            ? 'أدخل رقم موبايلك أو اسم المستخدم للوصول إلى رحلاتك وأرباحك.'
            : 'أدخل كلمة مرور حسابك لبدء الوردية واستقبال الطلبات.'
        }
        onBack={step === 2 ? handleBackToStep1 : undefined}
        rightAction={
          <TouchableOpacity
            onPress={() => {
              setStatusQuery(cleanId);
              setStatusError('');
              setStatusResult(null);
              setShowStatusModal(true);
            }}
            activeOpacity={0.75}
            style={[styles.statusChip, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <ClipboardCheck size={14} color={colors.primary} />
            <Text style={[styles.statusChipText, { color: colors.text, fontFamily: Fonts.bold }]}>
              حالة الطلب
            </Text>
          </TouchableOpacity>
        }
        footer={
          step === 1 ? (
            <>
              <AnimatedSubmitButton
                title="متابعة"
                dimmed={!isIdValid}
                onPress={handleContinueStep1}
              />
              {__DEV__ ? (
                <TouchableOpacity
                  onPress={() => {
                    setIdentifier('driver1');
                    setPassword('password123');
                    if (error) clearError();
                    setStepDir('forward');
                    setStep(2);
                  }}
                  style={[styles.demoFillBtn, { backgroundColor: colors.surface }]}
                >
                  <KeyRound size={14} color={colors.primary} />
                  <Text style={[styles.demoFillText, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                    تعبئة سريعة:{' '}
                    <Text style={{ color: colors.primary, fontFamily: Fonts.bold }}>driver1</Text>
                  </Text>
                </TouchableOpacity>
              ) : null}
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

        {step === 1 ? (
          <AnimatedAuthInput
            label="رقم الموبايل أو اسم المستخدم"
            hint="مثال: 010 1234 5678 أو driver1"
            placeholder="010 1234 5678"
            value={identifier}
            onChangeText={(val) => {
              setIdentifier(normalizeDigits(val));
              if (error) clearError();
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
            onSubmitEditing={handleContinueStep1}
          />
        ) : (
          <>
            <DriverIdentityPill
              value={cleanId}
              badge={looksLikePhone ? 'موبايل' : 'كابتن'}
              onEdit={handleBackToStep1}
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
              <Text style={[styles.forgotText, { color: colors.primary, fontFamily: Fonts.bold }]}>
                نسيت كلمة المرور؟
              </Text>
            </TouchableOpacity>
          </>
        )}
      </DriverAuthStepShell>

      {/* Real Application Status Check Modal (/api/v1/auth/driver/check-status/) */}
      <Modal
        visible={showStatusModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowStatusModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={() => setShowStatusModal(false)}
                style={[styles.modalCloseBtn, { backgroundColor: colors.surface }]}
              >
                <X size={18} color={colors.text} />
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                متابعة حالة طلب الانضمام
              </Text>
              <View style={{ width: 34 }} />
            </View>

            <Text style={[styles.modalDesc, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
              أدخل رقم الموبايل أو اسم المستخدم الذي قدّمت به الطلب للاستعلام الفوري عن حالة الاعتماد.
            </Text>

            <TextInput
              value={statusQuery}
              onChangeText={(v) => {
                setStatusQuery(normalizeDigits(v));
                if (statusError) setStatusError('');
              }}
              placeholder="010xxxxxxxx أو اسم المستخدم"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              style={[
                styles.modalInput,
                {
                  backgroundColor: colors.surface,
                  borderColor: statusError ? colors.danger : colors.border,
                  color: colors.text,
                  fontFamily: Fonts.bold,
                },
              ]}
            />

            {statusError ? (
              <Text style={[styles.modalErrorText, { color: colors.danger, fontFamily: Fonts.medium }]}>
                {statusError}
              </Text>
            ) : null}

            {statusResult ? (() => {
              const st = statusResult.status || statusResult.status_label;
              return (
              <View
                style={[
                  styles.statusResultBox,
                  {
                    backgroundColor:
                      st === 'ACTIVE'
                        ? colors.successLight
                        : st === 'REJECTED' || st === 'SUSPENDED'
                        ? colors.dangerLight
                        : colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                {st === 'ACTIVE' ? (
                  <CheckCircle2 size={22} color={colors.success} />
                ) : st === 'REJECTED' || st === 'SUSPENDED' ? (
                  <XCircle size={22} color={colors.danger} />
                ) : (
                  <Clock size={22} color={colors.primary} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.statusResultTitle, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                    {st === 'ACTIVE'
                      ? 'تم اعتماد حسابك — يمكنك الدخول الآن'
                      : st === 'REJECTED'
                      ? 'تم رفض الطلب'
                      : st === 'SUSPENDED'
                      ? 'الحساب موقوف مؤقتاً'
                      : 'الطلب قيد المراجعة والتدقيق'}
                  </Text>
                  {statusResult.message ? (
                    <Text style={[styles.statusResultMsg, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                      {statusResult.message}
                    </Text>
                  ) : null}
                </View>
              </View>
              );
            })() : null}

            <TouchableOpacity
              onPress={() => void handleCheckApplicationStatus()}
              disabled={statusLoading}
              style={[styles.modalPrimaryBtn, { backgroundColor: colors.primary }, statusLoading && { opacity: 0.7 }]}
            >
              {statusLoading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={[styles.modalPrimaryText, { fontFamily: Fonts.extraBold }]}>
                  استعلام عن الحالة
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Forgot Password Modal */}
      <Modal
        visible={showForgotModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowForgotModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={() => setShowForgotModal(false)}
                style={[styles.modalCloseBtn, { backgroundColor: colors.surface }]}
              >
                <X size={18} color={colors.text} />
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                استعادة كلمة المرور
              </Text>
              <View style={{ width: 34 }} />
            </View>

            <View style={[styles.modalIconCircle, { backgroundColor: colors.primaryLight }]}>
              <Headphones size={24} color={colors.primary} />
            </View>
            <Text style={[styles.modalDesc, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
              لأمان حسابات الكباتن وعهد الكاش، يرجى التواصل مع مشرف التشغيل في منطقتك لإعادة تعيين كلمة المرور لحساب ({cleanId || 'حسابك'}).
            </Text>

            <TouchableOpacity
              onPress={() => setShowForgotModal(false)}
              style={[styles.modalPrimaryBtn, { backgroundColor: colors.primary }]}
            >
              <Text style={[styles.modalPrimaryText, { fontFamily: Fonts.extraBold }]}>فهمت</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  statusChip: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  statusChipText: {
    fontSize: 12,
  },
  errorBanner: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    textAlign: 'right',
    lineHeight: 19,
  },
  forgotBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  forgotText: {
    fontSize: 13.5,
  },
  demoFillBtn: {
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  demoFillText: {
    fontSize: 12.5,
  },
  registerLink: {
    alignItems: 'center',
    paddingTop: 2,
  },
  registerLinkText: {
    fontSize: 13.5,
    textAlign: 'center',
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
  },
  modalIconCircle: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  modalDesc: {
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 21,
  },
  modalInput: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 14.5,
    textAlign: 'right',
  },
  modalErrorText: {
    fontSize: 12.5,
    textAlign: 'right',
  },
  statusResultBox: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  statusResultTitle: {
    fontSize: 13.5,
    textAlign: 'right',
  },
  statusResultMsg: {
    fontSize: 12.5,
    textAlign: 'right',
    marginTop: 2,
    lineHeight: 18,
  },
  modalPrimaryBtn: {
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalPrimaryText: {
    color: '#FFFFFF',
    fontSize: 14.5,
  },
});
