'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useGsapEntrance } from '@/lib/animations';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/store/uiStore';
import {
  getPasswordStrength,
  normalizeEgyptianPhone,
  validateConfirmPassword,
  validateEgyptianPhone,
  validatePersonName,
  validateUsername,
} from '@/lib/authValidation';

export default function RegisterPage() {
  const { t, locale } = useT();
  const router = useRouter();
  const register = useAuthStore((s) => s.register);
  const isLoading = useAuthStore((s) => s.isLoading);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | null>>({});

  const strength = getPasswordStrength(password, locale);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string | null> = {
      firstName: validatePersonName(firstName, locale === 'ar' ? 'الاسم الأول' : 'First name', true, locale),
      lastName: validatePersonName(lastName, locale === 'ar' ? 'اسم العائلة' : 'Last name', false, locale),
      username: validateUsername(username, locale),
      phone: validateEgyptianPhone(phone, locale),
      password: password.length < 6 ? (locale === 'ar' ? 'كلمة المرور 6 أحرف على الأقل' : 'Min 6 chars') : null,
      confirm: validateConfirmPassword(password, confirmPassword, locale),
    };
    setFieldErrors(errs);
    if (Object.values(errs).some(Boolean)) return;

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
      toast.success(locale === 'ar' ? 'تم إنشاء حسابك بنجاح!' : 'Account created!');
      router.push('/');
    } else {
      setFormError(res.error || 'Registration failed');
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

  const cardRef = useGsapEntrance<HTMLDivElement>([], { y: 16, duration: 0.35 });

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-10">
      <div
        ref={cardRef}
        className="w-full max-w-lg bg-card rounded-3xl border border-subtle p-6 sm:p-8 shadow-sm space-y-5"
      >
        <div className="text-center space-y-1.5">
          <img src="/nawlny-logo.png" alt="Nawlny" className="w-14 h-14 rounded-2xl mx-auto" />
          <h1 className="text-2xl font-extrabold text-main">{t('register')}</h1>
          <p className="text-sm text-sub">
            {locale === 'ar' ? 'انضم إلى ناولني واطلب في ثوانٍ' : 'Join Nawlny and order in seconds'}
          </p>
        </div>

        {formError && (
          <div className="p-3 rounded-2xl bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <input
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder={locale === 'ar' ? 'الاسم الأول *' : 'First name *'}
                className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none focus:ring-2 focus:ring-[#D70F64]/25"
              />
              {fieldErrors.firstName && <p className="text-xs text-red-500 mt-1">{fieldErrors.firstName}</p>}
            </div>
            <div>
              <input
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder={locale === 'ar' ? 'اسم العائلة' : 'Last name'}
                className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none focus:ring-2 focus:ring-[#D70F64]/25"
              />
              {fieldErrors.lastName && <p className="text-xs text-red-500 mt-1">{fieldErrors.lastName}</p>}
            </div>
          </div>

          <div>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={locale === 'ar' ? 'اسم المستخدم (إنجليزي) *' : 'Username *'}
              className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none focus:ring-2 focus:ring-[#D70F64]/25"
            />
            {fieldErrors.username && <p className="text-xs text-red-500 mt-1">{fieldErrors.username}</p>}
          </div>

          <div>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={locale === 'ar' ? 'رقم الموبايل المصري (010...) *' : 'Egyptian phone (010...) *'}
              className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none focus:ring-2 focus:ring-[#D70F64]/25"
            />
            {fieldErrors.phone && <p className="text-xs text-red-500 mt-1">{fieldErrors.phone}</p>}
          </div>

          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={locale === 'ar' ? 'البريد الإلكتروني (اختياري)' : 'Email (optional)'}
            className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none focus:ring-2 focus:ring-[#D70F64]/25"
          />

          <div>
            <div className="relative">
              <input
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={locale === 'ar' ? 'كلمة المرور *' : 'Password *'}
                className="w-full h-11 px-4 pe-10 rounded-xl bg-surface text-sm outline-none focus:ring-2 focus:ring-[#D70F64]/25"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute top-1/2 -translate-y-1/2 end-3 text-muted"
              >
                {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {password && (
              <div className="mt-2 space-y-1">
                <div className="grid grid-cols-4 gap-1 h-1.5">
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
            {fieldErrors.password && <p className="text-xs text-red-500 mt-1">{fieldErrors.password}</p>}
          </div>

          <div>
            <input
              type={showPw ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder={locale === 'ar' ? 'تأكيد كلمة المرور *' : 'Confirm password *'}
              className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none focus:ring-2 focus:ring-[#D70F64]/25"
            />
            {fieldErrors.confirm && <p className="text-xs text-red-500 mt-1">{fieldErrors.confirm}</p>}
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full h-12 rounded-2xl bg-brand text-white font-extrabold text-sm shadow-sm disabled:opacity-60"
          >
            {isLoading ? t('loading') : t('register')}
          </button>
        </form>

        <p className="text-center text-sm text-sub">
          {locale === 'ar' ? 'لديك حساب بالفعل؟' : 'Already have an account?'}{' '}
          <Link href="/login" className="text-brand font-extrabold hover:underline">
            {t('login')}
          </Link>
        </p>
      </div>
    </div>
  );
}
