import React, { useState } from 'react';
import { Lock, User as UserIcon, LogIn, X, AlertCircle, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { api, isAllowedSupervisorUser } from '../api/client';
import type { User } from '../types';

interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (user: User) => void;
  canClose?: boolean;
}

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

export const LoginModal: React.FC<LoginModalProps> = ({ isOpen, onClose, onSuccess, canClose = true }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState<{ username?: boolean; password?: boolean }>({});
  const [submitted, setSubmitted] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);

  if (!isOpen) return null;

  const usernameError = (touched.username || submitted) ? validateIdentifier(username) : null;
  const passwordError = (touched.password || submitted) ? validatePassword(password) : null;
  const isUsernameValid = !error && !validateIdentifier(username);
  const isPasswordValid = !error && !validatePassword(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setError(null);

    if (validateIdentifier(username) || validatePassword(password)) {
      setShakeKey((k) => k + 1);
      return;
    }

    setIsLoading(true);
    const res = await api.login({ username: normalizeDigits(username).trim(), password });
    setIsLoading(false);

    if (res.data && res.data.user) {
      if (!isAllowedSupervisorUser(res.data.user)) {
        api.logout();
        setError('غير مصرح بالدخول. هذه اللوحة مخصصة لفريق المشرفين وإدارة العمليات فقط.');
        setShakeKey((k) => k + 1);
        return;
      }
      onSuccess(res.data.user);
      onClose();
    } else {
      setError(res.error || 'فشل تسجيل الدخول، يرجى التأكد من البيانات');
      setShakeKey((k) => k + 1);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      dir="rtl"
    >
      <div
        key={`modal-${shakeKey > 0 && (error || usernameError || passwordError) ? shakeKey : 'idle'}`}
        className={`bg-white border border-slate-200 rounded-3xl w-full max-w-sm max-h-[90dvh] overflow-y-auto shadow-2xl transition-all animate-auth-fade-up ${
          shakeKey > 0 && (error || usernameError || passwordError) ? 'animate-auth-shake' : ''
        }`}
      >
        <div className="flex items-center justify-between p-5 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl overflow-hidden shadow-sm border border-primary-100 shrink-0">
              <img src="/nawlny-logo.png" alt="ناولني" className="w-full h-full object-cover" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">ناولني | غرفة العمليات</h3>
              <p className="text-[11px] font-semibold text-slate-500">تسجيل دخول المشرفين ومديري العمليات</p>
            </div>
          </div>
          {canClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 transition"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2 animate-auth-fade-up">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              اسم المستخدم أو رقم الموبايل <span className="text-primary">*</span>
            </label>
            <div className="relative">
              <input
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                value={username}
                onChange={(e) => {
                  if (error) setError(null);
                  setUsername(normalizeDigits(e.target.value));
                }}
                onBlur={() => setTouched((t) => ({ ...t, username: true }))}
                placeholder="مثال: supervisor1 أو 010xxxxxxxx"
                className={`w-full pl-9 pr-9 py-2.5 rounded-xl text-xs font-bold text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 shadow-sm transition-all ${
                  usernameError
                    ? 'bg-rose-50/70 border border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                    : isUsernameValid
                    ? 'bg-white border border-emerald-400/80 focus:border-primary focus:ring-primary/15'
                    : 'bg-white border border-slate-200 focus:border-primary focus:ring-primary/15'
                }`}
              />
              <UserIcon
                className={`w-4 h-4 absolute right-3 top-3 transition-colors ${
                  usernameError ? 'text-rose-500' : 'text-slate-400'
                }`}
              />
              {isUsernameValid && !usernameError && (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute left-3 top-3" />
              )}
            </div>
            {usernameError && (
              <p className="mt-1.5 text-[11px] font-bold text-rose-600 flex items-center gap-1 animate-auth-fade-up">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{usernameError}</span>
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              كلمة المرور <span className="text-primary">*</span>
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                value={password}
                onChange={(e) => {
                  if (error) setError(null);
                  setPassword(e.target.value);
                }}
                onBlur={() => setTouched((t) => ({ ...t, password: true }))}
                placeholder="أدخل كلمة المرور"
                className={`w-full pl-9 pr-9 py-2.5 rounded-xl text-xs font-bold text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 shadow-sm transition-all ${
                  passwordError
                    ? 'bg-rose-50/70 border border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                    : isPasswordValid
                    ? 'bg-white border border-emerald-400/80 focus:border-primary focus:ring-primary/15'
                    : 'bg-white border border-slate-200 focus:border-primary focus:ring-primary/15'
                }`}
              />
              <Lock
                className={`w-4 h-4 absolute right-3 top-3 transition-colors ${
                  passwordError ? 'text-rose-500' : 'text-slate-400'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="absolute left-3 top-2.5 text-slate-400 hover:text-slate-600 transition-colors p-0.5"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {passwordError && (
              <p className="mt-1.5 text-[11px] font-bold text-rose-600 flex items-center gap-1 animate-auth-fade-up">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{passwordError}</span>
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-primary hover:bg-primary-dark active:scale-[0.985] disabled:opacity-60 text-white transition-all flex items-center justify-center gap-2 shadow-sm"
          >
            <LogIn className="w-4 h-4" />
            <span>{isLoading ? 'جاري الدخول...' : 'دخول غرفة العمليات'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
