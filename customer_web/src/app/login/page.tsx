'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Eye, EyeOff, Lock, User, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/store/uiStore';
import { validateLoginIdentifier, validateLoginPassword } from '@/lib/authValidation';

export default function LoginPage() {
  const { t, locale } = useT();
  const router = useRouter();
  const login = useAuthStore((s) => s.login);
  const isLoading = useAuthStore((s) => s.isLoading);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [errors, setErrors] = useState<{ identifier?: string; password?: string; form?: string }>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const idErr = validateLoginIdentifier(identifier, locale);
    const pwErr = validateLoginPassword(password, locale);
    if (idErr || pwErr) {
      setErrors({ identifier: idErr || undefined, password: pwErr || undefined });
      return;
    }
    setErrors({});
    const res = await login(identifier, password);
    if (res.ok) {
      toast.success(locale === 'ar' ? 'أهلاً بك مجدداً!' : 'Welcome back!');
      router.push('/');
    } else {
      setErrors({ form: res.error || (locale === 'ar' ? 'بيانات الدخول غير صحيحة' : 'Invalid credentials') });
    }
  };

  return (
    <div className="min-h-[75vh] flex items-center justify-center px-4 py-10">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md bg-card rounded-3xl border border-subtle p-6 sm:p-8 shadow-sm space-y-6"
      >
        <div className="text-center space-y-2">
          <img
            src="/hatly-logo.png"
            alt="Hatly"
            className="w-16 h-16 rounded-2xl mx-auto shadow-sm"
          />
          <h1 className="text-2xl font-extrabold text-main">{t('login')}</h1>
          <p className="text-sm text-sub">
            {locale === 'ar'
              ? 'سجّل دخولك لمتابعة طلباتك وعناوينك'
              : 'Sign in to manage your orders and addresses'}
          </p>
        </div>

        {errors.form && (
          <motion.div
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            className="p-3 rounded-2xl bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-bold flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errors.form}</span>
          </motion.div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-sub">
              {locale === 'ar' ? 'اسم المستخدم أو الموبايل أو البريد' : 'Username, phone, or email'}
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-muted absolute top-1/2 -translate-y-1/2 start-3.5" />
              <input
                type="text"
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  if (errors.identifier) setErrors((p) => ({ ...p, identifier: undefined }));
                }}
                className={`w-full h-12 rounded-2xl bg-surface ps-10 pe-4 text-sm outline-none transition-all border ${
                  errors.identifier
                    ? 'border-red-500 ring-2 ring-red-500/15'
                    : 'border-transparent focus:border-[#D70F64] focus:ring-2 focus:ring-[#D70F64]/20'
                }`}
                placeholder={locale === 'ar' ? 'مثال: 010xxxxxxxx' : 'e.g. 010xxxxxxxx'}
              />
            </div>
            {errors.identifier && (
              <p className="text-xs text-red-500 font-semibold">{errors.identifier}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-sub">
              {locale === 'ar' ? 'كلمة المرور' : 'Password'}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-muted absolute top-1/2 -translate-y-1/2 start-3.5" />
              <input
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) setErrors((p) => ({ ...p, password: undefined }));
                }}
                className={`w-full h-12 rounded-2xl bg-surface ps-10 pe-11 text-sm outline-none transition-all border ${
                  errors.password
                    ? 'border-red-500 ring-2 ring-red-500/15'
                    : 'border-transparent focus:border-[#D70F64] focus:ring-2 focus:ring-[#D70F64]/20'
                }`}
                placeholder="••••••"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute top-1/2 -translate-y-1/2 end-3.5 text-muted hover:text-main"
              >
                {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {errors.password && (
              <p className="text-xs text-red-500 font-semibold">{errors.password}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full h-12 rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-sm shadow-sm transition-all"
          >
            {isLoading ? t('loading') : t('login')}
          </button>
        </form>

        <p className="text-center text-sm text-sub">
          {locale === 'ar' ? 'ليس لديك حساب؟' : "Don't have an account?"}{' '}
          <Link href="/register" className="text-brand font-extrabold hover:underline">
            {t('register')}
          </Link>
        </p>
      </motion.div>
    </div>
  );
}
