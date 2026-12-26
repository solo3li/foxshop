import React, { useState } from 'react';
import { Lock, User, AlertCircle, ArrowLeft, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { useAuthStore } from '../store/authStore';

const ARABIC_DIGITS: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

const normalizeDigits = (val: string) => val.replace(/[٠-٩۰-۹]/g, (c) => ARABIC_DIGITS[c] ?? c);

const validateIdentifier = (val: string): string | null => {
  const clean = normalizeDigits(val).trim();
  if (!clean) return 'يرجى إدخال اسم المستخدم أو رقم الموبايل أو البريد';
  if (clean.length < 3) return 'يجب أن يكون المعرّف 3 أحرف على الأقل';
  return null;
};

const validatePassword = (val: string): string | null => {
  if (!val) return 'يرجى إدخال كلمة المرور';
  if (val.length < 6) return 'كلمة المرور يجب أن تكون 6 أحرف على الأقل';
  return null;
};

interface LoginPageProps {
  onOpenRegister?: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onOpenRegister }) => {
  const login = useAuthStore((s) => s.login);
  const clearError = useAuthStore((s) => s.clearError);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState<{ username?: boolean; password?: boolean }>({});
  const [submitted, setSubmitted] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);

  const usernameError = (touched.username || submitted) ? validateIdentifier(username) : null;
  const passwordError = (touched.password || submitted) ? validatePassword(password) : null;
  const isUsernameValid = !error && !validateIdentifier(username);
  const isPasswordValid = !error && !validatePassword(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (validateIdentifier(username) || validatePassword(password)) {
      setShakeKey((k) => k + 1);
      return;
    }
    const ok = await login({ username: normalizeDigits(username).trim(), password });
    if (!ok) {
      setShakeKey((k) => k + 1);
    }
  };

  return (
    <div
      className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-rose-50/50 flex items-center justify-center p-4 relative overflow-hidden"
      dir="rtl"
    >
      <div className="absolute top-1/4 -right-20 w-80 h-80 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 -left-20 w-80 h-80 bg-secondary/10 rounded-full blur-3xl pointer-events-none" />

      <div
        key={`card-${shakeKey > 0 && (error || usernameError || passwordError) ? shakeKey : 'idle'}`}
        className={`w-full max-w-md bg-white rounded-3xl p-8 shadow-xl shadow-slate-200/70 relative z-10 border border-slate-200/80 animate-auth-fade-up ${
          shakeKey > 0 && (error || usernameError || passwordError) ? 'animate-auth-shake' : ''
        }`}
      >
        <div className="text-center mb-8">
          <div className="w-16 h-16 rounded-2xl overflow-hidden shadow-xl shadow-primary/25 mx-auto mb-4 transition-transform hover:scale-105">
            <img src="/nawlny-logo.png" alt="ناولني" className="w-full h-full object-cover" />
          </div>
          <h1 className="text-2xl font-black text-slate-800">ناولني | بوابة التاجر</h1>
          <p className="text-xs text-slate-500 mt-1 font-medium">
            لوحة تحكم وإدارة طلبات المتجر الحية
          </p>
        </div>

        {error && (
          <div className="mb-5 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2 animate-auth-fade-up">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              اسم المستخدم أو رقم الموبايل <span className="text-primary">*</span>
            </label>
            <div className="relative">
              <User
                size={16}
                className={`absolute right-3.5 top-1/2 -translate-y-1/2 transition-colors ${
                  usernameError ? 'text-rose-500' : 'text-slate-400'
                }`}
              />
              <input
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                value={username}
                onChange={(e) => {
                  clearError();
                  setUsername(normalizeDigits(e.target.value));
                }}
                onBlur={() => setTouched((t) => ({ ...t, username: true }))}
                placeholder="مثال: merchant1 أو 010xxxxxxxx"
                className={`w-full pr-10 pl-9 py-2.5 text-xs font-bold rounded-xl focus:bg-white focus:outline-none focus:ring-2 transition-all ${
                  usernameError
                    ? 'bg-rose-50/70 border border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                    : isUsernameValid
                    ? 'bg-slate-50 border border-emerald-400/80 focus:border-primary focus:ring-primary/15'
                    : 'bg-slate-50 border border-slate-200 focus:border-primary focus:ring-primary/15'
                }`}
              />
              {isUsernameValid && !usernameError && (
                <CheckCircle2 size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-emerald-500" />
              )}
            </div>
            {usernameError && (
              <p className="mt-1.5 text-[11px] font-bold text-rose-600 flex items-center gap-1 animate-auth-fade-up">
                <AlertCircle size={12} className="shrink-0" />
                <span>{usernameError}</span>
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              كلمة المرور <span className="text-primary">*</span>
            </label>
            <div className="relative">
              <Lock
                size={16}
                className={`absolute right-3.5 top-1/2 -translate-y-1/2 transition-colors ${
                  passwordError ? 'text-rose-500' : 'text-slate-400'
                }`}
              />
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                value={password}
                onChange={(e) => {
                  clearError();
                  setPassword(e.target.value);
                }}
                onBlur={() => setTouched((t) => ({ ...t, password: true }))}
                placeholder="أدخل كلمة المرور"
                className={`w-full pr-10 pl-10 py-2.5 text-xs font-bold rounded-xl focus:bg-white focus:outline-none focus:ring-2 transition-all ${
                  passwordError
                    ? 'bg-rose-50/70 border border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                    : isPasswordValid
                    ? 'bg-slate-50 border border-emerald-400/80 focus:border-primary focus:ring-primary/15'
                    : 'bg-slate-50 border border-slate-200 focus:border-primary focus:ring-primary/15'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors p-0.5"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {passwordError && (
              <p className="mt-1.5 text-[11px] font-bold text-rose-600 flex items-center gap-1 animate-auth-fade-up">
                <AlertCircle size={12} className="shrink-0" />
                <span>{passwordError}</span>
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full mt-2 py-3 rounded-xl bg-primary hover:bg-primary-dark active:scale-[0.985] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-primary/25 transition-all disabled:opacity-60"
          >
            {isLoading ? (
              <span>جاري التحقق...</span>
            ) : (
              <>
                <span>دخول لوحة المتجر</span>
                <ArrowLeft size={16} />
              </>
            )}
          </button>

          {onOpenRegister && (
            <div className="pt-3 border-t border-slate-100 text-center">
              <p className="text-xs text-slate-500 font-medium mb-2">لديك محل تجاري أو مشروع منزلي من البيت؟</p>
              <button
                type="button"
                onClick={onOpenRegister}
                className="w-full py-2.5 rounded-xl border-2 border-primary/25 hover:border-primary hover:bg-primary/5 text-primary font-extrabold text-xs transition-all"
              >
                سجّل متجرك أو مشروعك المنزلي الآن
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
