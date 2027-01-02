import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { AlertCircle } from 'lucide-react-native';
import {
  AnimatedAuthInput,
  AnimatedSubmitButton,
  PasswordStrengthMeter,
} from '../../components/auth/AnimatedAuthFields';
import { AuthStepShell } from '../../components/auth/AuthStepShell';
import { useTheme } from '../../hooks/use-theme';
import { useUsernameAvailability } from '../../hooks/useUsernameAvailability';
import { useAuthStore } from '../../store/authStore';
import {
  formatEgyptianPhoneInput,
  getPasswordRules,
  getUsernameRules,
  normalizeDigits,
  normalizeEgyptianPhone,
  validateConfirmPassword,
  validateEgyptianPhone,
  validateNewPassword,
  validatePersonName,
  validateUsername,
} from '../../utils/authValidation';

function suggestUsernameFromPhone(raw: string): string {
  const digits = normalizeDigits(raw).replace(/\D/g, '');
  if (digits.length >= 8) {
    return `user_${digits.slice(-8)}`;
  }
  return '';
}

export default function RegisterScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ prefill?: string; isPhone?: string }>();
  const theme = useTheme();
  const { register, isAuthenticated, isHydrated, isLoading, error, clearError } = useAuthStore();
  const didSubmitRef = useRef(false);

  const lastNameRef = useRef<TextInput>(null);
  const usernameRef = useRef<TextInput>(null);
  const confirmPasswordRef = useRef<TextInput>(null);

  useEffect(() => {
    if (isHydrated && isAuthenticated && !didSubmitRef.current) {
      router.replace('/(tabs)');
    }
  }, [isHydrated, isAuthenticated, router]);

  const initialPrefill = typeof params.prefill === 'string' ? normalizeDigits(params.prefill).trim() : '';
  const prefillIsPhone = params.isPhone === '1' || /^\+?\d{9,}$/.test(initialPrefill);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [stepDir, setStepDir] = useState<'forward' | 'back'>('forward');

  const [phoneNumber, setPhoneNumber] = useState(
    prefillIsPhone ? formatEgyptianPhoneInput(initialPrefill) : ''
  );
  const [username, setUsername] = useState(
    prefillIsPhone ? suggestUsernameFromPhone(initialPrefill) : initialPrefill
  );
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [stepSubmitted, setStepSubmitted] = useState<Record<number, boolean>>({});
  const [shakeKey, setShakeKey] = useState(0);

  const markTouched = (field: string) => setTouched((prev) => ({ ...prev, [field]: true }));

  const s1Sub = Boolean(stepSubmitted[1]);
  const s2Sub = Boolean(stepSubmitted[2]);
  const s3Sub = Boolean(stepSubmitted[3]);

  const phoneErr = (touched.phoneNumber || s1Sub) ? validateEgyptianPhone(phoneNumber) : null;
  const usernameErr = (touched.username || s1Sub) ? validateUsername(username) : null;
  const firstNameErr = (touched.firstName || s2Sub) ? validatePersonName(firstName, 'الاسم الأول', true) : null;
  const lastNameErr = (touched.lastName || s2Sub) ? validatePersonName(lastName, 'اسم العائلة', false) : null;
  const passwordErr = (touched.password || s3Sub) ? validateNewPassword(password) : null;
  const confirmErr = (touched.confirmPassword || s3Sub) ? validateConfirmPassword(password, confirmPassword) : null;

  const isPhoneValid = !validateEgyptianPhone(phoneNumber);
  const isUsernameValid = !validateUsername(username);
  const usernameAvailability = useUsernameAvailability(username, isUsernameValid);
  const isFirstNameValid = !validatePersonName(firstName, 'الاسم الأول', true);
  const isLastNameValid = Boolean(lastName.trim()) && !validatePersonName(lastName, 'اسم العائلة', false);
  const isPasswordValid = !validateNewPassword(password);
  const isConfirmValid = Boolean(confirmPassword) && !validateConfirmPassword(password, confirmPassword);
  const liveConfirmErr =
    confirmErr ||
    (confirmPassword.length >= password.length && confirmPassword.length > 0 && password !== confirmPassword
      ? 'كلمتا المرور غير متطابقتين'
      : null);

  const isStep1Ready = isPhoneValid && isUsernameValid && usernameAvailability !== 'taken' && usernameAvailability !== 'checking';
  const isStep2Ready = isFirstNameValid && !validatePersonName(lastName, 'اسم العائلة', false);
  const isStep3Ready = isPasswordValid && isConfirmValid;

  const handleNext = () => {
    clearError();
    if (step === 1) {
      setStepSubmitted((p) => ({ ...p, 1: true }));
      if (!isStep1Ready) {
        setShakeKey((k) => k + 1);
        return;
      }
      setStepDir('forward');
      setStep(2);
    } else if (step === 2) {
      setStepSubmitted((p) => ({ ...p, 2: true }));
      if (!isStep2Ready) {
        setShakeKey((k) => k + 1);
        return;
      }
      setStepDir('forward');
      setStep(3);
    }
  };

  const handleBack = () => {
    clearError();
    if (step === 3) {
      setStepDir('back');
      setStep(2);
    } else if (step === 2) {
      setStepDir('back');
      setStep(1);
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/auth/login' as any);
    }
  };

  const handleRegister = async () => {
    setStepSubmitted((p) => ({ ...p, 3: true }));
    if (!isStep3Ready) {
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

  const titles: Record<1 | 2 | 3, { title: string; subtitle: string }> = {
    1: {
      title: 'بيانات حسابك في ناولني',
      subtitle: 'أدخل رقم موبايلك المصري واختر اسم مستخدم سهل للدخول السريع.',
    },
    2: {
      title: 'ما هو اسمك؟',
      subtitle: 'نستخدم اسمك لتخصيص طلباتك وتسهيل التواصل مع الكابتن عند التوصيل.',
    },
    3: {
      title: 'احمِ حسابك بكلمة مرور',
      subtitle: 'اختر كلمة مرور قوية مكوّنة من 6 أحرف أو أرقام على الأقل.',
    },
  };

  return (
    <AuthStepShell
      step={step}
      totalSteps={3}
      stepDirection={stepDir}
      showBrand={step === 1}
      title={titles[step].title}
      subtitle={titles[step].subtitle}
      onBack={handleBack}
      rightAction={
        <TouchableOpacity
          onPress={() => router.replace('/auth/login' as any)}
          activeOpacity={0.7}
          style={[styles.loginChip, { backgroundColor: theme.surfaceSecondary }]}
        >
          <Text style={[styles.loginChipText, { color: theme.primary }]}>لدي حساب</Text>
        </TouchableOpacity>
      }
      footer={
        step < 3 ? (
          <AnimatedSubmitButton
            title={step === 1 && usernameAvailability === 'checking' ? 'جارٍ التحقق...' : 'التالي'}
            loading={step === 1 && usernameAvailability === 'checking'}
            dimmed={step === 1 ? !isStep1Ready : !isStep2Ready}
            onPress={handleNext}
          />
        ) : (
          <AnimatedSubmitButton
            title="إنشاء الحساب والبدء"
            loading={isLoading}
            dimmed={!isStep3Ready}
            onPress={() => void handleRegister()}
          />
        )
      }
    >
      {error ? (
        <Animated.View
          entering={FadeInDown.duration(200)}
          exiting={FadeOutUp.duration(150)}
          style={[styles.errorBanner, { backgroundColor: theme.errorLight }]}
        >
          <AlertCircle size={17} color={theme.error} strokeWidth={1.85} />
          <Text style={[styles.errorText, { color: theme.error }]}>{error}</Text>
        </Animated.View>
      ) : null}

      {step === 1 ? (
        <>
          <AnimatedAuthInput
            label="رقم الموبايل"
            required
            hint="010 / 011 / 012 / 015"
            placeholder="010 1234 5678"
            value={phoneNumber}
            onChangeText={(val) => {
              clearError();
              setPhoneNumber(formatEgyptianPhoneInput(val));
            }}
            onBlur={() => markTouched('phoneNumber')}
            error={phoneErr}
            isValid={isPhoneValid}
            shakeKey={shakeKey}
            autoFocus={!prefillIsPhone}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            returnKeyType="next"
            onSubmitEditing={() => usernameRef.current?.focus()}
          />

          <AnimatedAuthInput
            ref={usernameRef}
            label="اسم المستخدم"
            required
            placeholder="ahmed_ali"
            value={username}
            onChangeText={(val) => {
              clearError();
              setUsername(normalizeDigits(val));
            }}
            onBlur={() => markTouched('username')}
            error={usernameErr}
            isValid={isUsernameValid && usernameAvailability !== 'taken'}
            availability={usernameAvailability}
            rules={getUsernameRules(username)}
            shakeKey={shakeKey}
            autoFocus={prefillIsPhone}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username-new"
            returnKeyType="next"
            onSubmitEditing={handleNext}
          />
        </>
      ) : null}

      {step === 2 ? (
        <>
          <AnimatedAuthInput
            label="الاسم الأول"
            required
            placeholder="أحمد"
            value={firstName}
            onChangeText={(val) => {
              clearError();
              setFirstName(val);
            }}
            onBlur={() => markTouched('firstName')}
            error={firstNameErr}
            isValid={isFirstNameValid}
            shakeKey={shakeKey}
            autoFocus
            returnKeyType="next"
            onSubmitEditing={() => lastNameRef.current?.focus()}
          />

          <AnimatedAuthInput
            ref={lastNameRef}
            label="اسم العائلة"
            placeholder="علي (اختياري)"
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
            onSubmitEditing={handleNext}
          />
        </>
      ) : null}

      {step === 3 ? (
        <>
          <AnimatedAuthInput
            label="كلمة المرور"
            required
            isPassword
            placeholder="6 أحرف أو أرقام على الأقل"
            value={password}
            onChangeText={(val) => {
              clearError();
              setPassword(val);
            }}
            onBlur={() => markTouched('password')}
            error={passwordErr}
            isValid={isPasswordValid}
            rules={getPasswordRules(password)}
            shakeKey={shakeKey}
            autoFocus
            textContentType="newPassword"
            autoComplete="password-new"
            returnKeyType="next"
            onSubmitEditing={() => confirmPasswordRef.current?.focus()}
          />

          {password.length > 0 ? <PasswordStrengthMeter password={password} /> : null}

          <AnimatedAuthInput
            ref={confirmPasswordRef}
            label="تأكيد كلمة المرور"
            required
            isPassword
            placeholder="أعد كتابة كلمة المرور"
            value={confirmPassword}
            onChangeText={(val) => {
              clearError();
              setConfirmPassword(val);
            }}
            onBlur={() => markTouched('confirmPassword')}
            error={liveConfirmErr}
            isValid={isConfirmValid}
            rules={
              confirmPassword.length > 0
                ? [{ text: 'متطابقة مع كلمة المرور', ok: isConfirmValid }]
                : undefined
            }
            shakeKey={shakeKey}
            textContentType="newPassword"
            returnKeyType="go"
            onSubmitEditing={() => void handleRegister()}
          />
        </>
      ) : null}
    </AuthStepShell>
  );
}

const styles = StyleSheet.create({
  loginChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
  },
  loginChipText: {
    fontSize: 12.5,
    fontFamily: 'Tajawal_800ExtraBold',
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
});
