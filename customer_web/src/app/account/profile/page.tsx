'use client';

import React, { useState } from 'react';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/store/uiStore';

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
  const [saving, setSaving] = useState(false);

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await updateProfile({
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      email: email.trim(),
    });
    setSaving(false);
    if (res.ok) toast.success(locale === 'ar' ? 'تم تحديث البيانات' : 'Profile updated');
    else toast.error(res.error || 'Error');
  };

  const handlePwSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPw.length < 6) {
      toast.error(locale === 'ar' ? 'كلمة المرور 6 أحرف على الأقل' : 'Min 6 characters');
      return;
    }
    const res = await changePassword({ old_password: oldPw, new_password: newPw });
    if (res.ok) {
      setOldPw('');
      setNewPw('');
      toast.success(locale === 'ar' ? 'تم تغيير كلمة المرور' : 'Password changed');
    } else toast.error(res.error || 'Error');
  };

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <h1 className="text-2xl font-extrabold text-main">
        {locale === 'ar' ? 'تعديل الملف الشخصي' : 'Edit Profile'}
      </h1>

      <form onSubmit={handleProfileSave} className="p-5 rounded-3xl bg-card border border-subtle space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            placeholder={locale === 'ar' ? 'الاسم الأول' : 'First name'}
            className="h-11 px-4 rounded-xl bg-surface text-sm outline-none"
          />
          <input
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            placeholder={locale === 'ar' ? 'اسم العائلة' : 'Last name'}
            className="h-11 px-4 rounded-xl bg-surface text-sm outline-none"
          />
        </div>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={locale === 'ar' ? 'البريد الإلكتروني' : 'Email'}
          className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none"
        />
        <button
          disabled={saving}
          className="h-11 px-6 rounded-xl bg-brand text-white text-sm font-extrabold"
        >
          {saving ? t('loading') : t('save')}
        </button>
      </form>

      <form onSubmit={handlePwSave} className="p-5 rounded-3xl bg-card border border-subtle space-y-4">
        <h2 className="font-extrabold text-sm text-main">
          {locale === 'ar' ? 'تغيير كلمة المرور' : 'Change Password'}
        </h2>
        <input
          type="password"
          value={oldPw}
          onChange={(e) => setOldPw(e.target.value)}
          placeholder={locale === 'ar' ? 'كلمة المرور الحالية' : 'Current password'}
          className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none"
        />
        <input
          type="password"
          value={newPw}
          onChange={(e) => setNewPw(e.target.value)}
          placeholder={locale === 'ar' ? 'كلمة المرور الجديدة' : 'New password'}
          className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none"
        />
        <button className="h-11 px-6 rounded-xl bg-surface hover:bg-surface-2 text-main text-sm font-extrabold">
          {locale === 'ar' ? 'تحديث كلمة المرور' : 'Update password'}
        </button>
      </form>
    </div>
  );
}
