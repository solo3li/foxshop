'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, ShieldCheck, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/store/uiStore';
import {
  getPasswordRules,
  getPasswordStrength,
  validateConfirmPassword,
  validateOptionalEmail,
  validatePersonName,
} from '@/lib/authValidation';
import { OutlinedFloatingInput } from '@/components/auth/OutlinedFloatingInput';

export default function EditProfilePage() {
  const { t, locale } = useT();
  const user = useAuthStore((s) => s.user);
  const updateProfile = useAuthStore((s) => s.updateProfile);
  const changePassword = useAuthStore((s) => s.changePassword);

  const [firstName, setFirstName] = useState(user?.first_name || '');
  const [lastName, setLastName] = useState(user?.last_name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPw, setSavingPw] = useState(false);
  const [profileErrors, setProfileErrors] = useState<Record<string, string | null>>({});
  const [pwErrors, setPwErrors] = useState<Record<string, string | null>>({});
  const [shakeProfile, setShakeProfile] = useState(0);
  const [shakePw, setShakePw] = useState(0);

  useEffect(() => {
    if (!user) return;
    setFirstName((prev) => prev || user.first_name || '');
    setLastName((prev) => prev || user.last_name || '');
    setEmail((prev) => prev || user.email || '');
  }, [user]);

  const strength = getPasswordStrength(newPw, locale);
  const pwRules = getPasswordRules(newPw, locale);
  const confirmMatched = Boolean(newPw.length >= 6 && confirmPw && newPw === confirmPw);
  const liveConfirmErr =
    confirmPw && confirmPw !== newPw
      ? locale === 'en'
        ? 'Passwords do not match'
        : 'كلمتا المرور غير متطابقتين'
      : null;

  const strengthColor =
    strength.level === 'strong'
      ? 'bg-emerald-500'
      : strength.level === 'medium'
      ? 'bg-amber-500'
      : strength.level === 'weak'
      ? 'bg-red-500'
      : 'bg-surface-2';

  const handleProfileSave = async (e: React.FormEvent) => {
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
    setProfileErrors({ firstName: fnErr, lastName: lnErr, email: emErr });
    if (fnErr || lnErr || emErr) {
      setShakeProfile((k) => k + 1);
      return;
    }

    setSavingProfile(true);
    const res = await updateProfile({
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      email: email.trim(),
    });
    setSavingProfile(false);
    if (res.ok) toast.success(locale === 'en' ? 'Profile updated' : 'تم تحديث بياناتك بنجاح');
    else toast.error(res.error || 'Error');
  };

  const handlePwSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const oErr = !oldPw
      ? locale === 'en'
        ? 'Enter your current password'
        : 'أدخل كلمة المرور الحالية'
      : null;
    const nErr =
      newPw.length < 6
        ? locale === 'en'
          ? 'Password must be at least 6 characters'
          : 'كلمة المرور يجب أن تكون 6 أحرف على الأقل'
        : null;
    const cErr = validateConfirmPassword(newPw, confirmPw, locale);
    setPwErrors({ oldPw: oErr, newPw: nErr, confirmPw: cErr });
    if (oErr || nErr || cErr) {
      setShakePw((k) => k + 1);
      return;
    }

    setSavingPw(true);
    const res = await changePassword({
      old_password: oldPw,
      new_password: newPw,
      confirm_password: confirmPw,
    });
    setSavingPw(false);
    if (res.ok) {
      setOldPw('');
      setNewPw('');
      setConfirmPw('');
      setPwErrors({});
      toast.success(locale === 'en' ? 'Password updated' : 'تم تغيير كلمة المرور بنجاح');
    } else {
      toast.error(res.error || 'Error');
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 sm:py-8 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold text-main">
          {locale === 'en' ? 'Edit Profile' : 'تعديل الملف الشخصي'}
        </h1>
        <p className="text-sm text-sub">
          {locale === 'en'
            ? 'Keep your contact details and account security up to date.'
            : 'حافظ على تحديث بياناتك الشخصية وأمان حسابك.'}
        </p>
      </div>

      <form
        onSubmit={handleProfileSave}
        noValidate
        className="p-5 sm:p-6 rounded-3xl bg-card border border-subtle space-y-4"
      >
        <div className="flex items-center gap-2.5 pb-1">
          <div className="w-9 h-9 rounded-xl bg-brand-soft text-brand flex items-center justify-center">
            <UserRound className="w-4 h-4" />
          </div>
          <h2 className="font-extrabold text-base text-main">
            {locale === 'en' ? 'Personal details' : 'البيانات الشخصية'}
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <OutlinedFloatingInput
            id="profile-first-name"
            name="given-name"
            label={locale === 'en' ? 'First name' : 'الاسم الأول'}
            value={firstName}
            onChange={(v) => {
              setFirstName(v);
              if (profileErrors.firstName) setProfileErrors((p) => ({ ...p, firstName: null }));
            }}
            autoComplete="given-name"
            clearable
            required
            error={profileErrors.firstName}
            shakeKey={shakeProfile}
          />
          <OutlinedFloatingInput
            id="profile-last-name"
            name="family-name"
            label={locale === 'en' ? 'Last name' : 'اسم العائلة'}
            value={lastName}
            onChange={(v) => {
              setLastName(v);
              if (profileErrors.lastName) setProfileErrors((p) => ({ ...p, lastName: null }));
            }}
            autoComplete="family-name"
            clearable
            error={profileErrors.lastName}
            shakeKey={shakeProfile}
          />
        </div>

        <OutlinedFloatingInput
          id="profile-email"
          name="email"
          label={locale === 'en' ? 'Email address' : 'البريد الإلكتروني'}
          value={email}
          onChange={(v) => {
            setEmail(v);
            if (profileErrors.email) setProfileErrors((p) => ({ ...p, email: null }));
          }}
          type="email"
          inputMode="email"
          autoComplete="email"
          spellCheck={false}
          autoCapitalize="none"
          dir="ltr"
          clearable
          status={email.trim() && !validateOptionalEmail(email, locale) ? 'valid' : 'idle'}
          error={profileErrors.email}
          shakeKey={shakeProfile}
        />

        <button
          type="submit"
          disabled={savingProfile}
          className="h-12 px-7 rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-opacity"
        >
          {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          <span>{savingProfile ? t('loading') : locale === 'en' ? 'Save changes' : 'حفظ التغييرات'}</span>
        </button>
      </form>

      <form
        onSubmit={handlePwSave}
        noValidate
        className="p-5 sm:p-6 rounded-3xl bg-card border border-subtle space-y-4"
      >
        <div className="flex items-center gap-2.5 pb-1">
          <div className="w-9 h-9 rounded-xl bg-surface text-main flex items-center justify-center">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <h2 className="font-extrabold text-base text-main">
            {locale === 'en' ? 'Change Password' : 'تغيير كلمة المرور'}
          </h2>
        </div>

        <OutlinedFloatingInput
          id="profile-old-pw"
          name="current-password"
          label={locale === 'en' ? 'Current password' : 'كلمة المرور الحالية'}
          value={oldPw}
          onChange={(v) => {
            setOldPw(v);
            if (pwErrors.oldPw) setPwErrors((p) => ({ ...p, oldPw: null }));
          }}
          isPassword
          autoComplete="current-password"
          required
          error={pwErrors.oldPw}
          shakeKey={shakePw}
        />

        <div className="space-y-2">
          <OutlinedFloatingInput
            id="profile-new-pw"
            name="new-password"
            label={locale === 'en' ? 'New password' : 'كلمة المرور الجديدة'}
            value={newPw}
            onChange={(v) => {
              setNewPw(v);
              if (pwErrors.newPw) setPwErrors((p) => ({ ...p, newPw: null }));
            }}
            isPassword
            autoComplete="new-password"
            required
            error={pwErrors.newPw}
            rules={pwRules}
            showRules={Boolean(newPw)}
            shakeKey={shakePw}
          />
          {newPw && (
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
          id="profile-confirm-pw"
          name="confirm-password"
          label={locale === 'en' ? 'Confirm new password' : 'تأكيد كلمة المرور الجديدة'}
          value={confirmPw}
          onChange={(v) => {
            setConfirmPw(v);
            if (pwErrors.confirmPw) setPwErrors((p) => ({ ...p, confirmPw: null }));
          }}
          isPassword
          autoComplete="new-password"
          required
          status={confirmMatched ? 'valid' : liveConfirmErr ? 'invalid' : 'idle'}
          statusMessage={
            confirmMatched
              ? locale === 'en'
                ? 'Passwords match'
                : 'كلمتا المرور متطابقتان'
              : null
          }
          error={pwErrors.confirmPw || liveConfirmErr}
          shakeKey={shakePw}
        />

        <button
          type="submit"
          disabled={savingPw}
          className="h-12 px-7 rounded-2xl bg-surface hover:bg-surface-2 disabled:opacity-60 text-main text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors border border-subtle"
        >
          {savingPw ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          <span>{locale === 'en' ? 'Update password' : 'تحديث كلمة المرور'}</span>
        </button>
      </form>
    </div>
  );
}
