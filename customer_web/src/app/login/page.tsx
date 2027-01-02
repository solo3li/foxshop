'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, HelpCircle, Loader2, RotateCcw, Store } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/store/uiStore';
import { catalogService } from '@/services/catalogService';
import {
  looksLikePhoneInput,
  normalizeDigits,
  normalizeEgyptianPhone,
  validateLoginIdentifier,
  validateLoginPassword,
} from '@/lib/authValidation';
import { OutlinedFloatingInput } from '@/components/auth/OutlinedFloatingInput';
import { IdentityPill, WebStepShell } from '@/components/auth/WebStepShell';

interface PendingDeletionInfo {
  error: string;
  scheduled_date_str?: string;
  days_remaining?: number;
  can_restore?: boolean;
}

export default function LoginPage() {
  const { t, locale } = useT();
  const router = useRouter();
  const login = useAuthStore((s) => s.login);
  const isLoading = useAuthStore((s) => s.isLoading);

  const [step, setStep] = useState<1 | 2>(1);
  const [identifier, setIdentifier] = useState('');
  const [displayHint, setDisplayHint] = useState('');
  const [password, setPassword] = useState('');
  const [checkingId, setCheckingId] = useState(false);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [idError, setIdError] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [pendingDeletion, setPendingDeletion] = useState<PendingDeletionInfo | null>(null);
  const [restoring, setRestoring] = useState(false);

  const restoreDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dlg = restoreDialogRef.current;
    if (!dlg) return;
    if (pendingDeletion && !dlg.open) {
      dlg.showModal();
    } else if (!pendingDeletion && dlg.open) {
      dlg.close();
    }
  }, [pendingDeletion]);

  const handleIdentifierChange = (raw: string) => {
    setIdentifier(normalizeDigits(raw));
    if (idError) setIdError(null);
    if (formError) setFormError(null);
  };

  const normalizedIdentifierForApi = () => {
    const clean = normalizeDigits(identifier).trim();
    if (looksLikePhoneInput(clean)) {
      return normalizeEgyptianPhone(clean) || clean.replace(/[\s\-()]+/g, '');
    }
    return clean;
  };

  const handleStep1Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateLoginIdentifier(identifier, locale);
    if (err) {
      setIdError(err);
      setShakeKey((k) => k + 1);
      return;
    }

    setIdError(null);
    setFormError(null);
    setCheckingId(true);
    const cleanForApi = normalizedIdentifierForApi();
    const res = await catalogService.checkIdentifier({
      identifier: cleanForApi,
      field: 'any',
    });
    setCheckingId(false);

    if (res.status === 429) {
      setFormError(
        res.error ||
          (locale === 'en'
            ? 'Too many attempts. Please wait a minute and try again.'
            : 'محاولات كثيرة جداً، يرجى الانتظار دقيقة ثم المحاولة.')
      );
      setShakeKey((k) => k + 1);
      return;
    }

    if (res.data && res.data.exists === false) {
      const qs = new URLSearchParams();
      if (looksLikePhoneInput(identifier)) {
        qs.set('phone', identifier.trim());
      } else if (identifier.includes('@')) {
        qs.set('email', identifier.trim());
      } else {
        qs.set('username', identifier.trim());
      }
      toast.info(
        locale === 'en'
          ? "No account found yet — let's create yours in seconds!"
          : 'لم نجد حساباً بهذا المعرّف — لننشئ حسابك في ثوانٍ!'
      );
      router.push(`/register?${qs.toString()}`);
      return;
    }

    setDisplayHint(res.data?.display_hint || identifier.trim());
    setStep(2);
  };

  const handleStep2Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateLoginPassword(password, locale);
    if (err) {
      setPwError(err);
      setShakeKey((k) => k + 1);
      return;
    }
    setPwError(null);
    setFormError(null);

    const res = await login(normalizedIdentifierForApi(), password, false);
    if (res.ok) {
      toast.success(locale === 'en' ? 'Welcome back!' : 'أهلاً بك مجدداً في ناولني!');
      router.push('/');
      return;
    }

    if (res.errorData?.code === 'ACCOUNT_PENDING_DELETION' && res.errorData?.can_restore) {
      setPendingDeletion({
        error: res.errorData.error || res.error || '',
        scheduled_date_str: res.errorData.scheduled_date_str,
        days_remaining: res.errorData.days_remaining,
        can_restore: true,
      });
      return;
    }

    setFormError(
      res.error || (locale === 'en' ? 'Incorrect password or account' : 'كلمة المرور غير صحيحة')
    );
    setShakeKey((k) => k + 1);
  };

  const handleRestoreAndLogin = async () => {
    setRestoring(true);
    const res = await login(normalizedIdentifierForApi(), password, true);
    setRestoring(false);
    if (res.ok) {
      setPendingDeletion(null);
      toast.success(
        locale === 'en'
          ? 'Your account has been restored! Welcome back.'
          : 'تم استعادة حسابك وإلغاء الحذف بنجاح! أهلاً بعودتك.'
      );
      router.push('/');
    } else {
      setPendingDeletion(null);
      setFormError(res.error || (locale === 'en' ? 'Could not restore account' : 'تعذر استعادة الحساب'));
    }
  };

  const idIsValidPhone = looksLikePhoneInput(identifier) && Boolean(normalizeEgyptianPhone(identifier));

  return (
    <>
      <WebStepShell
        step={step}
        totalSteps={2}
        showLogo={step === 1}
        onBack={
          step === 2
            ? () => {
                setStep(1);
                setPassword('');
                setPwError(null);
                setFormError(null);
                setShowForgotHelp(false);
              }
            : undefined
        }
        title={
          step === 1
            ? locale === 'en'
              ? 'Sign in or create an account'
              : 'سجّل دخولك أو ابدأ حساباً جديداً'
            : locale === 'en'
            ? 'Enter your password'
            : 'أدخل كلمة المرور'
        }
        subtitle={
          step === 1
            ? locale === 'en'
              ? 'Enter your mobile number, username, or email to continue.'
              : 'أدخل رقم موبايلك المصري أو اسم المستخدم أو البريد الإلكتروني للمتابعة.'
            : locale === 'en'
            ? 'Welcome back! Enter your password to continue.'
            : 'أهلاً بعودتك! أدخل كلمة المرور الخاصة بحسابك للمتابعة.'
        }
        footer={
          <div className="space-y-3 text-center">
            <p className="text-sm text-sub">
              {locale === 'en' ? "Don't have an account?" : 'ليس لديك حساب بعد؟'}{' '}
              <Link href="/register" className="text-brand font-extrabold hover:underline">
                {t('register')}
              </Link>
            </p>
            <Link
              href="/partner"
              className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-sub hover:text-brand transition-colors"
            >
              <Store className="w-3.5 h-3.5" />
              <span>
                {locale === 'en'
                  ? 'Register as a store partner or captain'
                  : 'هل لديك متجر أو ترغب في الانضمام ككابتن؟'}
              </span>
            </Link>
          </div>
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

        {step === 1 ? (
          <form onSubmit={handleStep1Submit} noValidate className="space-y-4">
            <OutlinedFloatingInput
              id="login-identifier"
              name="username"
              label={
                locale === 'en'
                  ? 'Mobile number, username, or email'
                  : 'رقم الموبايل أو اسم المستخدم أو البريد'
              }
              value={identifier}
              onChange={handleIdentifierChange}
              type="text"
              inputMode="text"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="next"
              dir="auto"
              autoFocus
              clearable
              required
              placeholder={locale === 'en' ? '010 1234 5678' : 'مثال: 010 1234 5678'}
              status={idIsValidPhone ? 'valid' : 'idle'}
              error={idError}
              shakeKey={shakeKey}
            />

            <button
              type="submit"
              disabled={checkingId}
              className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-[15px] shadow-sm transition-all flex items-center justify-center gap-2"
            >
              {checkingId ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{locale === 'en' ? 'Checking...' : 'جاري التحقق...'}</span>
                </>
              ) : (
                <span>{locale === 'en' ? 'Continue' : 'متابعة'}</span>
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleStep2Submit} noValidate className="space-y-4">
            <IdentityPill
              value={displayHint || identifier}
              onChangeClick={() => {
                setStep(1);
                setPassword('');
                setPwError(null);
                setFormError(null);
              }}
            />

            <OutlinedFloatingInput
              id="login-password"
              name="password"
              label={locale === 'en' ? 'Password' : 'كلمة المرور'}
              value={password}
              onChange={(v) => {
                setPassword(v);
                if (pwError) setPwError(null);
                if (formError) setFormError(null);
              }}
              isPassword
              autoComplete="current-password"
              enterKeyHint="done"
              autoFocus
              required
              error={pwError}
              shakeKey={shakeKey}
            />

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowForgotHelp((v) => !v)}
                className="text-xs font-bold text-sub hover:text-brand transition-colors inline-flex items-center gap-1"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>{locale === 'en' ? 'Forgot password?' : 'نسيت كلمة المرور؟'}</span>
              </button>
            </div>

            {showForgotHelp && (
              <div className="p-3.5 rounded-2xl bg-surface border border-subtle text-xs text-sub space-y-2 leading-relaxed">
                <p className="font-bold text-main">
                  {locale === 'en'
                    ? 'Need help recovering your account?'
                    : 'هل تحتاج مساعدة في استعادة كلمة المرور؟'}
                </p>
                <p>
                  {locale === 'en'
                    ? 'For your security, password recovery is handled directly by our support team after verifying your registered phone number.'
                    : 'لحماية حسابك، يتم التحقق من هويتك وإعادة تعيين كلمة المرور مباشرة عبر فريق دعم ناولني.'}
                </p>
                <Link
                  href="/support"
                  className="inline-flex items-center gap-1 text-brand font-extrabold hover:underline"
                >
                  {locale === 'en' ? 'Contact Help Center' : 'التواصل مع مركز المساعدة'}
                </Link>
              </div>
            )}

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
                <span>{locale === 'en' ? 'Sign in' : 'تسجيل الدخول'}</span>
              )}
            </button>
          </form>
        )}
      </WebStepShell>

      {/* Native <dialog> for 30-day scheduled deletion account recovery */}
      <dialog
        ref={restoreDialogRef}
        aria-labelledby="restore-dialog-title"
        onClose={() => setPendingDeletion(null)}
        className="nawlny-dialog m-auto w-[calc(100%-2rem)] max-w-md"
      >
        <div className="bg-card rounded-3xl border border-subtle shadow-2xl p-6 space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/12 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <RotateCcw className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 id="restore-dialog-title" className="text-lg font-extrabold text-main">
              {locale === 'en' ? 'Account scheduled for deletion' : 'حسابك مجدول للحذف'}
            </h1>
            <p className="text-sm text-sub leading-relaxed">
              {pendingDeletion?.error}
            </p>
          </div>
          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setPendingDeletion(null)}
              className="h-11 px-5 rounded-xl bg-surface hover:bg-surface-2 text-sm font-bold text-sub"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={restoring}
              onClick={handleRestoreAndLogin}
              className="flex-1 h-11 rounded-xl bg-brand hover:opacity-95 disabled:opacity-60 text-white text-sm font-extrabold flex items-center justify-center gap-2"
            >
              {restoring ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>
                {locale === 'en' ? 'Restore & Sign in' : 'استعادة الحساب والدخول'}
              </span>
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
