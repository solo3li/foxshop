import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'سياسة الخصوصية | Privacy Policy',
};

export default function PrivacyPolicyPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-5">
      <h1 className="text-3xl font-extrabold text-main">سياسة الخصوصية — Privacy Policy</h1>
      <p className="text-sm text-sub leading-relaxed">
        تحترم منصة ناولني (Nawlny) خصوصيتك وتلتزم بحماية بياناتك الشخصية بما في ذلك الاسم، رقم الهاتف،
        العنوان الجغرافي، وسجل الطلبات، وذلك حصرياً لتنفيذ وتوصيل طلباتك وتحسين جودة الخدمة.
      </p>
      <p className="text-sm text-sub leading-relaxed">
        Nawlny collects only the data required to process and deliver your orders accurately (name,
        phone number, delivery location, and order history). We never sell your personal data to
        third parties.
      </p>
    </div>
  );
}
