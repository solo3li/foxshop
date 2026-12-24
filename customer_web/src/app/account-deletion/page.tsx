import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'حذف الحساب | Account Deletion',
};

export default function AccountDeletionPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-5">
      <h1 className="text-3xl font-extrabold text-main">حذف الحساب — Account Deletion</h1>
      <p className="text-sm text-sub leading-relaxed">
        يمكنك حذف حسابك نهائياً في أي وقت من خلال صفحة الإعدادات داخل حسابك، وسيتم مسح بيانات الدخول
        والعناوين المحفوظة بشكل دائم.
      </p>
      <Link
        href="/account/settings"
        className="inline-flex h-11 px-6 rounded-2xl bg-brand text-white text-sm font-extrabold items-center"
      >
        الذهاب إلى الإعدادات / Go to Settings
      </Link>
    </div>
  );
}
