'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/store/uiStore';
import {
  formatEgyptianPhoneInput,
  getPasswordRules,
  getPasswordStrength,
  getUsernameRules,
  normalizeEgyptianPhone,
  validateConfirmPassword,
  validateEgyptianPhone,
  validateOptionalEmail,
  validatePersonName,
  validateUsername,
} from '@/lib/authValidation';
import { useUsernameAvailability } from '@/hooks/useUsernameAvailability';
import { OutlinedFloatingInput } from '@/components/auth/OutlinedFloatingInput';
import { WebStepShell } from '@/components/auth/WebStepShell';

function RegisterContent() {
  const { t, locale } = useT();
  const router = useRouter();
  const params = useSearchParams();
  const register = useAuthStore((s) => s.register);
  const isLoading = useAuthStore((s) => s.isLoading);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [username, setUsername] = useState(params.get('username') || '');
  const [phone, setPhone] = useState(
    params.get('phone') ? formatEgyptianPhoneInput(params.get('phone')!) : ''
  );
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState(params.get('email') || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);

  const usernameCheck = useUsernameAvailability(username, step === 1);
  const usernameRules = getUsernameRules(username, locale);
  const passwordRules = getPasswordRules(password, locale);
  const strength = getPasswordStrength(password, locale);

  const markTouched = (k: string) => setTouched((p) => ({ ...p, [k]: true }));

  const liveConfirmError =
    touched.confirm && confirmPassword
      ? validateConfirmPassword(password, confirmPassword, locale)
      : null;
  const confirmMatched = Boolean(
    password.length >= 6 && confirmPassword && password === confirmPassword
  );

  const phoneValid = Boolean(normalizeEgyptianPhone(phone));
  const usernameFormatValid = !validateUsername(username, locale);

  const handleStep1Next = (e: React.FormEvent) => {
    e.preventDefault();
    const uErr = validateUsername(username, locale);
    const pErr = validateEgyptianPhone(phone, locale);
    const takenErr =
      usernameCheck.status === 'taken'
        ? locale === 'en'
          ? 'This username is already taken'
          : 'اسم المستخدم هذا مستخدم بالفعل، اختر اسماً آخر'
        : null;

    const nextErrs = { username: uErr || takenErr, phone: pErr };
    setErrors((prev) => ({ ...prev, ...nextErrs }));
    if (nextErrs.username || nextErrs.phone) {
      setShakeKey((k) => k + 1);
      return;
    }
    setFormError(null);
    setStep(2);
  };

  const handleStep2Next = (e: React.FormEvent) => {
    e.preventDefault();
    const fnErr = validatePersonName(
      firstName,
      locale === 'en' ? 'First name' : 'الاسم الأول',
      true,
      locale
    );
    const lnErr = validatePersonName(
      lastName,
      locale === 'en' ? 'Last name' : 'اسم العائلة',
      false,
      locale
    );
    const emErr = validateOptionalEmail(email, locale);
    setErrors((prev) => ({ ...prev, firstName: fnErr, lastName: lnErr, email: emErr }));
    if (fnErr || lnErr || emErr) {
      setShakeKey((k) => k + 1);
      return;
    }
    setFormError(null);
    setStep(3);
  };

  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pwErr =
      password.length < 6
        ? locale === 'en'
          ? 'Password must be at least 6 characters'
          : 'كلمة المرور يجب أن تكون 6 أحرف على الأقل'
        : null;
    const cfErr = validateConfirmPassword(password, confirmPassword, locale);
    setErrors((prev) => ({ ...prev, password: pwErr, confirm: cfErr }));
    if (pwErr || cfErr) {
      setShakeKey((k) => k + 1);
      return;
    }

    setFormError(null);
    const e164 = normalizeEgyptianPhone(phone) || phone.trim();
    const res = await register({
      first_name: firstName.trim(),
      last_name: lastName.trim() || undefined,
      username: username.trim(),
      phone_number: e164,
      email: email.trim() || undefined,
      password,
    });
    if (res.ok) {
      toast.success(
        locale === 'en' ? 'Welcome to Nawlny! Account created.' : 'مرحباً بك في ناولني! تم إنشاء حسابك بنجاح.'
      );
      router.push('/');
    } else {
      setFormError(res.error || (locale === 'en' ? 'Registration failed' : 'تعذر إنشاء الحساب'));
      setShakeKey((k) => k + 1);
    }
  };

  const strengthColor =
    strength.level === 'strong'
      ? 'bg-emerald-500'
      : strength.level === 'medium'
      ? 'bg-amber-500'
      : strength.level === 'weak'
      ? 'bg-red-500'
      : 'bg-surface-2';

  const titles: Record<1 | 2 | 3, { title: string; subtitle: string }> = {
    1: {
      title: locale === 'en' ? 'Create your account' : 'ابدأ إنشاء حسابك',
      subtitle:
        locale === 'en'
          ? 'Choose a unique username and enter your Egyptian mobile number.'
          : 'اختر اسم مستخدم مميزاً وأدخل رقم موبايلك المصري للتواصل مع الكابتن.',
    },
    2: {
      title: locale === 'en' ? "What's your name?" : 'ما هو اسمك؟',
      subtitle:
        locale === 'en'
          ? 'We use your name to personalize orders and delivery handoff.'
          : 'نستخدم اسمك لتخصيص طلباتك وتسهيل التواصل مع الكابتن عند التوصيل.',
    },
    3: {
      title: locale === 'en' ? 'Protect your account' : 'تأمين حسابك',
      subtitle:
        locale === 'en'
          ? 'Set a strong password you will remember.'
          : 'اختر كلمة مرور قوية لحماية طلباتك ومحفظتك.',
    },
  };

  return (
    <WebStepShell
      step={step}
      totalSteps={3}
      showLogo={step === 1}
      onBack={
        step > 1
          ? () => {
              setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : 1));
              setFormError(null);
            }
          : () => router.push('/login')
      }
      topAction={
        <Link
          href="/login"
          className="px-3 py-1.5 rounded-full bg-surface hover:bg-surface-2 text-brand text-xs font-extrabold transition-colors"
        >
          {locale === 'en' ? 'Sign in' : 'لدي حساب'}
        </Link>
      }
      title={titles[step].title}
      subtitle={titles[step].subtitle}
      footer={
        <p className="text-center text-sm text-sub">
          {locale === 'en' ? 'Already have an account?' : 'لديك حساب بالفعل؟'}{' '}
          <Link href="/login" className="text-brand font-extrabold hover:underline">
            {t('login')}
          </Link>
        </p>
      }
    >
      {formError && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs font-bold flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{formError}</span>
        </div>
      )}

      {step === 1 && (
        <form onSubmit={handleStep1Next} noValidate className="space-y-4">
          <OutlinedFloatingInput
            id="reg-username"
            name="username"
            label={locale === 'en' ? 'Username' : 'اسم المستخدم (إنجليزي)'}
            value={username}
            onChange={(v) => {
              setUsername(v.replace(/\s+/g, ''));
              if (errors.username) setErrors((p) => ({ ...p, username: null }));
            }}
            onBlur={() => markTouched('username')}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="next"
            dir="ltr"
            autoFocus
            clearable
            required
            placeholder="ahmed_ali"
            status={
              usernameCheck.status === 'checking'
                ? 'checking'
                : usernameCheck.status === 'available'
                ? 'valid'
                : usernameCheck.status === 'taken'
                ? 'invalid'
                : 'idle'
            }
            statusMessage={
              usernameCheck.status === 'available'
                ? locale === 'en'
                  ? 'Username is available'
                  : 'اسم المستخدم متاح'
                : usernameCheck.status === 'taken'
                ? locale === 'en'
                  ? 'Username already taken'
                  : 'اسم المستخدم مستخدم بالفعل'
                : null
            }
            error={
              errors.username ||
              (touched.username && username && !usernameFormatValid
                ? validateUsername(username, locale)
                : null)
            }
            rules={usernameRules}
            showRules={Boolean(username) && !usernameFormatValid}
            shakeKey={shakeKey}
          />

          <OutlinedFloatingInput
            id="reg-phone"
            name="tel"
            label={locale === 'en' ? 'Egyptian mobile number' : 'رقم الموبايل المصري'}
            value={phone}
            onChange={(v) => {
              setPhone(formatEgyptianPhoneInput(v));
              if (errors.phone) setErrors((p) => ({ ...p, phone: null }));
            }}
            onBlur={() => markTouched('phone')}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            enterKeyHint="next"
            dir="ltr"
            clearable
            required
            placeholder="010 1234 5678"
            status={phoneValid ? 'valid' : 'idle'}
            error={
              errors.phone ||
              (touched.phone && phone && !phoneValid
                ? validateEgyptianPhone(phone, locale)
                : null)
            }
            shakeKey={shakeKey}
          />

          <button
            type="submit"
            disabled={usernameCheck.status === 'checking'}
            className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-[15px] shadow-sm transition-all"
          >
            {locale === 'en' ? 'Next' : 'التالي'}
          </button>
        </form>
      )}

      {step === 2 && (
        <form onSubmit={handleStep2Next} noValidate className="space-y-4">
          <OutlinedFloatingInput
            id="reg-first-name"
            name="given-name"
            label={locale === 'en' ? 'First name' : 'الاسم الأول'}
            value={firstName}
            onChange={(v) => {
              setFirstName(v);
              if (errors.firstName) setErrors((p) => ({ ...p, firstName: null }));
            }}
            onBlur={() => markTouched('firstName')}
            autoComplete="given-name"
            enterKeyHint="next"
            autoFocus
            clearable
            required
            status={
              firstName.trim().length >= 2 &&
              !validatePersonName(firstName, 'First name', true, locale)
                ? 'valid'
                : 'idle'
            }
            error={errors.firstName}
            shakeKey={shakeKey}
          />

          <OutlinedFloatingInput
            id="reg-last-name"
            name="family-name"
            label={locale === 'en' ? 'Last name (optional)' : 'اسم العائلة (اختياري)'}
            value={lastName}
            onChange={(v) => {
              setLastName(v);
              if (errors.lastName) setErrors((p) => ({ ...p, lastName: null }));
            }}
            autoComplete="family-name"
            enterKeyHint="next"
            clearable
            error={errors.lastName}
            shakeKey={shakeKey}
          />

          <OutlinedFloatingInput
            id="reg-email"
            name="email"
            label={locale === 'en' ? 'Email (optional)' : 'البريد الإلكتروني (اختياري)'}
            value={email}
            onChange={(v) => {
              setEmail(v);
              if (errors.email) setErrors((p) => ({ ...p, email: null }));
            }}
            onBlur={() => markTouched('email')}
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="next"
            dir="ltr"
            clearable
            placeholder="name@example.com"
            status={email.trim() && !validateOptionalEmail(email, locale) ? 'valid' : 'idle'}
            error={
              errors.email ||
              (touched.email && email ? validateOptionalEmail(email, locale) : null)
            }
            shakeKey={shakeKey}
          />

          <button
            type="submit"
            className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 text-white font-extrabold text-[15px] shadow-sm transition-all"
          >
            {locale === 'en' ? 'Next' : 'التالي'}
          </button>
        </form>
      )}

      {step === 3 && (
        <form onSubmit={handleFinalSubmit} noValidate className="space-y-4">
          <div className="space-y-2">
            <OutlinedFloatingInput
              id="reg-password"
              name="new-password"
              label={locale === 'en' ? 'Password' : 'كلمة المرور'}
              value={password}
              onChange={(v) => {
                setPassword(v);
                if (errors.password) setErrors((p) => ({ ...p, password: null }));
              }}
              isPassword
              autoComplete="new-password"
              enterKeyHint="next"
              autoFocus
              required
              error={errors.password}
              rules={passwordRules}
              showRules={Boolean(password)}
              shakeKey={shakeKey}
            />

            {password && (
              <div className="px-1 space-y-1">
                <div className="grid grid-cols-4 gap-1.5 h-1.5">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className={`rounded-full transition-colors ${
                        i <= strength.score ? strengthColor : 'bg-surface-2'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-[11px] font-bold text-sub">{strength.label}</span>
              </div>
            )}
          </div>

          <OutlinedFloatingInput
            id="reg-confirm-password"
            name="confirm-password"
            label={locale === 'en' ? 'Confirm password' : 'تأكيد كلمة المرور'}
            value={confirmPassword}
            onChange={(v) => {
              setConfirmPassword(v);
              markTouched('confirm');
              if (errors.confirm) setErrors((p) => ({ ...p, confirm: null }));
            }}
            isPassword
            autoComplete="new-password"
            enterKeyHint="done"
            required
            status={confirmMatched ? 'valid' : liveConfirmError ? 'invalid' : 'idle'}
            statusMessage={
              confirmMatched
                ? locale === 'en'
                  ? 'Passwords match'
                  : 'كلمتا المرور متطابقتان'
                : null
            }
            error={errors.confirm || liveConfirmError}
            shakeKey={shakeKey}
          />

          <button
            type="submit"
            disabled={isLoading}
            className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-[15px] shadow-sm transition-all flex items-center justify-center gap-2"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t('loading')}</span>
              </>
            ) : (
              <span>{locale === 'en' ? 'Create account' : 'إنشاء الحساب'}</span>
            )}
          </button>
        </form>
      )}
    </WebStepShell>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-brand animate-spin" />
        </div>
      }
    >
      <RegisterContent />
    </Suspense>
  );
}
