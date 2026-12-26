'use client';

import React, { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { Store, Bike, CheckCircle2, Home } from 'lucide-react';
import { toast } from 'sonner';
import { APP_CONFIG } from '@/lib/config';
import { catalogService } from '@/services/catalogService';
import { useT } from '@/store/uiStore';

const DynamicMap = dynamic(
  () => import('@/components/map/DynamicMap').then((m) => m.DynamicMap),
  { ssr: false }
);

function PartnerContent() {
  const params = useSearchParams();
  const initialTab = params.get('tab') === 'captain' ? 'captain' : 'store';
  const { t, locale } = useT();

  const [tab, setTab] = useState<'store' | 'captain'>(initialTab);
  const [businessKind, setBusinessKind] = useState<'COMMERCIAL_STORE' | 'HOME_BASED'>('COMMERCIAL_STORE');
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({
    lat: APP_CONFIG.defaultCoordinates.latitude,
    lng: APP_CONFIG.defaultCoordinates.longitude,
  });
  const [zoneName, setZoneName] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const [form, setForm] = useState({
    first_name: '',
    username: '',
    phone_number: '',
    password: '',
    store_name: '',
    store_type: 'RESTAURANT',
    address_text: '',
    national_id: '',
    plate_number: '',
  });
  const [files, setFiles] = useState<Record<string, File | null>>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => {
      if (v) fd.append(k, v);
    });
    fd.append('latitude', String(coords.lat));
    fd.append('longitude', String(coords.lng));
    if (tab === 'store') {
      fd.append('business_kind', businessKind);
    }
    Object.entries(files).forEach(([k, f]) => {
      if (f) fd.append(k, f);
    });

    setSubmitting(true);
    const res =
      tab === 'store'
        ? await catalogService.registerPartner(fd)
        : await catalogService.registerDriver(fd);
    setSubmitting(false);

    if (res.status >= 200 && res.status < 300) {
      setSubmitted(true);
      toast.success(locale === 'ar' ? 'تم إرسال طلبك للمراجعة بنجاح!' : 'Application submitted!');
    } else toast.error(res.error || 'Submission failed');
  };

  if (submitted) {
    return (
      <div className="max-w-lg mx-auto px-4 py-20 text-center space-y-4">
        <CheckCircle2 className="w-16 h-16 text-emerald-500 mx-auto" />
        <h1 className="text-2xl font-extrabold text-main">
          {locale === 'ar' ? 'تم استلام طلبك بنجاح' : 'Application Received'}
        </h1>
        <p className="text-sm text-sub">
          {locale === 'ar'
            ? 'سيقوم فريق العمليات بمراجعة البيانات والتواصل معك قريباً.'
            : 'Our operations team will review your documents and contact you shortly.'}
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 md:py-10 space-y-6">
      <div className="text-center space-y-2">
        <h1 className="text-3xl font-extrabold text-main">{t('partner')}</h1>
        <p className="text-sm text-sub">
          {locale === 'ar'
            ? 'سجّل متجرك، مشروعك المنزلي، أو انضم ككابتن توصيل مع ناولني'
            : 'Register your commercial store, home business, or apply as a delivery captain'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button
          onClick={() => setTab('store')}
          className={`p-4 rounded-2xl border font-extrabold text-sm flex items-center justify-center gap-2 ${
            tab === 'store'
              ? 'border-[#D70F64] bg-brand-soft text-brand'
              : 'border-subtle bg-card text-sub'
          }`}
        >
          <Store className="w-5 h-5" />
          {locale === 'ar' ? 'متجر / مشروع منزلي' : 'Store / Home Business'}
        </button>
        <button
          onClick={() => setTab('captain')}
          className={`p-4 rounded-2xl border font-extrabold text-sm flex items-center justify-center gap-2 ${
            tab === 'captain'
              ? 'border-[#D70F64] bg-brand-soft text-brand'
              : 'border-subtle bg-card text-sub'
          }`}
        >
          <Bike className="w-5 h-5" />
          {locale === 'ar' ? 'كابتن توصيل' : 'Delivery Captain'}
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-6 rounded-3xl bg-card border border-subtle space-y-4">
        {tab === 'store' && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setBusinessKind('COMMERCIAL_STORE')}
              className={`h-11 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
                businessKind === 'COMMERCIAL_STORE' ? 'bg-brand text-white' : 'bg-surface text-sub'
              }`}
            >
              <Store className="w-4 h-4" />
              {locale === 'ar' ? 'متجر تجاري' : 'Commercial'}
            </button>
            <button
              type="button"
              onClick={() => setBusinessKind('HOME_BASED')}
              className={`h-11 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
                businessKind === 'HOME_BASED' ? 'bg-brand text-white' : 'bg-surface text-sub'
              }`}
            >
              <Home className="w-4 h-4" />
              {locale === 'ar' ? 'مشروع منزلي' : 'Home Based'}
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            required
            placeholder={locale === 'ar' ? 'الاسم الكامل *' : 'Full name *'}
            value={form.first_name}
            onChange={(e) => setForm({ ...form, first_name: e.target.value })}
            className="h-11 px-4 rounded-xl bg-surface text-sm outline-none"
          />
          <input
            required
            placeholder={locale === 'ar' ? 'رقم الهاتف / واتساب *' : 'Phone / WhatsApp *'}
            value={form.phone_number}
            onChange={(e) => setForm({ ...form, phone_number: e.target.value })}
            className="h-11 px-4 rounded-xl bg-surface text-sm outline-none"
          />
          <input
            required
            placeholder={locale === 'ar' ? 'اسم المستخدم *' : 'Username *'}
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
            className="h-11 px-4 rounded-xl bg-surface text-sm outline-none"
          />
          <input
            required
            type="password"
            placeholder={locale === 'ar' ? 'كلمة المرور *' : 'Password *'}
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            className="h-11 px-4 rounded-xl bg-surface text-sm outline-none"
          />
        </div>

        {tab === 'store' ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                placeholder={locale === 'ar' ? 'اسم المتجر / المشروع *' : 'Store name *'}
                value={form.store_name}
                onChange={(e) => setForm({ ...form, store_name: e.target.value })}
                className="h-11 px-4 rounded-xl bg-surface text-sm outline-none"
              />
              <select
                value={form.store_type}
                onChange={(e) => setForm({ ...form, store_type: e.target.value })}
                className="h-11 px-4 rounded-xl bg-surface text-sm outline-none"
              >
                <option value="RESTAURANT">{locale === 'ar' ? 'مطعم' : 'Restaurant'}</option>
                <option value="SUPERMARKET">{locale === 'ar' ? 'سوبرماركت' : 'Supermarket'}</option>
                <option value="PHARMACY">{locale === 'ar' ? 'صيدلية' : 'Pharmacy'}</option>
                <option value="SWEETS">{locale === 'ar' ? 'حلويات ومخبوزات' : 'Sweets'}</option>
                <option value="CAFE">{locale === 'ar' ? 'كافيه' : 'Cafe'}</option>
              </select>
            </div>
            <input
              required
              placeholder={locale === 'ar' ? 'العنوان بالتفصيل *' : 'Full address *'}
              value={form.address_text}
              onChange={(e) => setForm({ ...form, address_text: e.target.value })}
              className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none"
            />
            <DynamicMap
              center={coords}
              zoom={14}
              pickable
              onPick={async (c) => {
                setCoords(c);
                const z = await catalogService.detectZone(c.lat, c.lng);
                setZoneName(z.data?.matched_zone?.name || null);
              }}
              markers={[{ lat: coords.lat, lng: coords.lng, kind: 'pin', color: '#D70F64' }]}
              className="w-full h-56 rounded-2xl overflow-hidden"
            />
            {zoneName && (
              <div className="text-xs font-bold text-emerald-600">
                {locale === 'ar' ? `المنطقة المكتشفة: ${zoneName}` : `Detected zone: ${zoneName}`}
              </div>
            )}
          </>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              placeholder={locale === 'ar' ? 'الرقم القومي *' : 'National ID *'}
              value={form.national_id}
              onChange={(e) => setForm({ ...form, national_id: e.target.value })}
              className="h-11 px-4 rounded-xl bg-surface text-sm outline-none"
            />
            <input
              required
              placeholder={locale === 'ar' ? 'رقم اللوحة *' : 'Plate number *'}
              value={form.plate_number}
              onChange={(e) => setForm({ ...form, plate_number: e.target.value })}
              className="h-11 px-4 rounded-xl bg-surface text-sm outline-none"
            />
          </div>
        )}

        <div className="space-y-2 pt-2">
          <label className="text-xs font-bold text-sub block">
            {locale === 'ar' ? 'صورة البطاقة / المستند الرسمي' : 'ID / Verification Document'}
          </label>
          <input
            type="file"
            accept="image/*,.pdf"
            onChange={(e) =>
              setFiles((p) => ({ ...p, id_document: e.target.files?.[0] || null }))
            }
            className="w-full text-xs text-sub"
          />
        </div>

        <button
          disabled={submitting}
          className="w-full h-12 rounded-2xl bg-brand text-white font-extrabold text-sm disabled:opacity-60"
        >
          {submitting
            ? t('loading')
            : locale === 'ar'
            ? 'إرسال الطلب للمراجعة'
            : 'Submit application'}
        </button>
      </form>
    </div>
  );
}

export default function PartnerPage() {
  return (
    <Suspense fallback={<div className="max-w-3xl mx-auto p-6">Loading...</div>}>
      <PartnerContent />
    </Suspense>
  );
}
