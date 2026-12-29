import React, { useState } from 'react';
import { AlertCircle, Building2, Loader2, Lock, MapPin, Phone, User } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../api/client';
import { useAuthStore } from '../store/authStore';

interface AgencyRegisterFormProps {
  onBackToLogin: () => void;
}

export const AgencyRegisterForm: React.FC<AgencyRegisterFormProps> = ({ onBackToLogin }) => {
  const setPendingApplication = useAuthStore((s) => s.setPendingApplication);

  const [agencyName, setAgencyName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [cityArea, setCityArea] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!agencyName.trim() || !phone.trim() || !username.trim() || password.length < 6) {
      setError('يرجى استكمال اسم المكتب، رقم الهاتف، اسم المستخدم، وكلمة مرور من 6 أحرف على الأقل.');
      return;
    }

    setSubmitting(true);
    const res = await api.registerAgency({
      agency_name: agencyName.trim(),
      contact_person: contactPerson.trim() || agencyName.trim(),
      phone_number: phone.trim(),
      username: username.trim(),
      password,
      city_area: cityArea.trim(),
      notes: notes.trim(),
    });
    setSubmitting(false);

    if (res.error || !res.data) {
      setError(res.error || 'تعذر إرسال طلب تسجيل مكتب التوصيل.');
      return;
    }

    toast.success(res.data.message || 'تم استلام طلب مكتب التوصيل بنجاح');
    setPendingApplication({
      pendingToken: res.data.pending_token,
      userId: res.data.user_id,
      storeName: res.data.agency_name,
      businessKind: 'FLEET_AGENCY',
      approvalStatus: 'PENDING',
      rejectionReason: '',
    });
  };

  return (
    <form onSubmit={handleSubmit} className="p-6 space-y-4">
      <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 font-bold flex items-start gap-2">
        <Building2 size={16} className="text-indigo-600 shrink-0 mt-0.5" />
        <span>
          سجّل مكتب التوصيل الخارجي (3PL) للانضمام لشبكة شركاء ناولني. بعد اعتماد الإدارة ستتمكن من
          إضافة كباتنك فوراً ومتابعة رحلاتك وتسوياتك من بوابة الشركاء.
        </span>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-start gap-2">
          <AlertCircle size={15} className="shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="sm:col-span-2">
          <label className="block text-xs font-bold text-slate-700 mb-1">اسم مكتب / شركة التوصيل *</label>
          <div className="relative">
            <Building2 size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              required
              value={agencyName}
              onChange={(e) => setAgencyName(e.target.value)}
              placeholder="مثال: مكتب الفهد السريع للتوصيل"
              className="w-full pr-9 pl-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">اسم المسؤول *</label>
          <div className="relative">
            <User size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              required
              value={contactPerson}
              onChange={(e) => setContactPerson(e.target.value)}
              placeholder="الاسم الكامل"
              className="w-full pr-9 pl-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">رقم الموبايل للتواصل *</label>
          <div className="relative">
            <Phone size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              dir="ltr"
              placeholder="01012345678"
              className="w-full pr-9 pl-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none text-left"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">منطقة التغطية / المدينة</label>
          <div className="relative">
            <MapPin size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={cityArea}
              onChange={(e) => setCityArea(e.target.value)}
              placeholder="مثال: الشروق ومدينتي"
              className="w-full pr-9 pl-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">اسم المستخدم للدخول *</label>
          <input
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            dir="ltr"
            placeholder="agency_fahd"
            className="w-full px-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none text-left"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-bold text-slate-700 mb-1">كلمة المرور *</label>
          <div className="relative">
            <Lock size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              required
              type="password"
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="6 أحرف على الأقل"
              className="w-full pr-9 pl-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none"
            />
          </div>
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-bold text-slate-700 mb-1">
            عدد الكباتن التقريبي وملاحظات التعاقد (اختياري)
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="مثال: لدينا 12 كابتن دراجات نارية متاحين يومياً..."
            className="w-full p-3 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none resize-none"
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
        <button
          type="button"
          onClick={onBackToLogin}
          className="text-xs font-bold text-slate-500 hover:text-slate-900"
        >
          العودة لتسجيل الدخول
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="px-6 py-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-black flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          {submitting && <Loader2 size={14} className="animate-spin" />}
          <span>{submitting ? 'جاري إرسال الطلب...' : 'إرسال طلب انضمام مكتب التوصيل'}</span>
        </button>
      </div>
    </form>
  );
};
