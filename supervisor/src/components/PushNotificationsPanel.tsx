import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Loader2,
  Megaphone,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  UserCheck,
  Users,
} from 'lucide-react';
import { api, normalizeMediaUrl } from '../api/client';
import type {
  SupervisorPushBroadcastsResponse,
  SupervisorPushUserOption,
} from '../types';
import { formatDateEG } from '../utils/format';

interface PushNotificationsPanelProps {
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const TARGET_PRESETS = [
  { value: '/', label: 'الشاشة الرئيسية (/)' },
  { value: '/carts', label: 'السلة وإتمام الطلب (/carts)' },
  { value: '/orders', label: 'صفحة الطلبات (/orders)' },
  { value: '/notifications', label: 'مركز الإشعارات (/notifications)' },
  { value: '/help', label: 'مركز الدعم والتذاكر (/help)' },
];

export const PushNotificationsPanel: React.FC<PushNotificationsPanelProps> = ({
  onNotify,
}) => {
  const [data, setData] = useState<SupervisorPushBroadcastsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [audienceType, setAudienceType] = useState<
    'ALL_CUSTOMERS' | 'ALL_DRIVERS' | 'ALL_MERCHANTS' | 'SINGLE_USER'
  >('ALL_CUSTOMERS');
  const [notificationType, setNotificationType] = useState<
    'promo' | 'system' | 'support' | 'order'
  >('promo');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [targetUrl, setTargetUrl] = useState('/');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>('');

  // Single user search
  const [userSearch, setUserSearch] = useState('');
  const [userResults, setUserResults] = useState<SupervisorPushUserOption[]>([]);
  const [selectedUser, setSelectedUser] = useState<SupervisorPushUserOption | null>(null);
  const [searchingUsers, setSearchingUsers] = useState(false);

  const loadBroadcasts = useCallback(async () => {
    setLoading(true);
    const res = await api.getPushBroadcasts();
    setLoading(false);
    if (res.data) {
      setData(res.data);
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
  }, [onNotify]);

  useEffect(() => {
    void loadBroadcasts();
  }, [loadBroadcasts]);

  useEffect(() => {
    if (audienceType !== 'SINGLE_USER') return;
    const t = setTimeout(async () => {
      setSearchingUsers(true);
      const res = await api.searchPushUsers(userSearch);
      setSearchingUsers(false);
      if (res.data?.users) {
        setUserResults(res.data.users);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [audienceType, userSearch]);

  const handleImageChange = (file: File | null) => {
    setImageFile(file);
    if (file) {
      const url = URL.createObjectURL(file);
      setImagePreview(url);
    } else {
      setImagePreview('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      onNotify('يرجى إدخال عنوان الإشعار ونص الرسالة', 'error');
      return;
    }
    if (audienceType === 'SINGLE_USER' && !selectedUser) {
      onNotify('يرجى البحث عن المستخدم المستهدف واختياره أولاً', 'error');
      return;
    }

    const fd = new FormData();
    fd.append('audience_type', audienceType);
    fd.append('notification_type', notificationType);
    fd.append('title', title.trim());
    fd.append('body', body.trim());
    fd.append('target_url', targetUrl.trim() || '/');
    if (audienceType === 'SINGLE_USER' && selectedUser) {
      fd.append('target_user_id', selectedUser.id);
    }
    if (imageFile) {
      fd.append('image', imageFile);
    }

    setSubmitting(true);
    const res = await api.sendPushBroadcast(fd);
    setSubmitting(false);

    if (res.data) {
      onNotify(res.data.message || 'تم إرسال الإشعار بنجاح', 'success');
      setTitle('');
      setBody('');
      setImageFile(null);
      setImagePreview('');
      await loadBroadcasts();
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
  };

  const summary = data?.summary;
  const campaigns = data?.campaigns || [];

  return (
    <div className="space-y-5">
      {/* Header + Device Reach KPIs */}
      <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-pink-50 text-primary flex items-center justify-center shrink-0">
              <Megaphone className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-slate-900">إرسال الإشعارات (Push & In-App)</h2>
              <p className="text-xs text-slate-500">
                إنشاء وإرسال إشعارات فورية بشعار ناولني للعملاء والكباتن والتجار مع تسجيلها في مركز الإشعارات
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadBroadcasts()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold self-start"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث السجل</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold text-slate-500">الحملات المرسلة</div>
            <div className="text-xl font-black text-slate-900 mt-1">{summary?.total_campaigns ?? 0}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold text-slate-500">إجمالي المستلمين</div>
            <div className="text-xl font-black text-primary mt-1">{summary?.total_recipients ?? 0}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold text-slate-500">أجهزة العملاء</div>
            <div className="text-xl font-black text-emerald-600 mt-1">{summary?.active_customer_devices ?? 0}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold text-slate-500">أجهزة الكباتن</div>
            <div className="text-xl font-black text-slate-900 mt-1">{summary?.active_driver_devices ?? 0}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold text-slate-500">أجهزة التجار</div>
            <div className="text-xl font-black text-slate-900 mt-1">{summary?.active_merchant_devices ?? 0}</div>
          </div>
        </div>
      </div>

      {/* Composer + Live Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-4 text-xs"
        >
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
            <Send className="w-4 h-4 text-primary" />
            <span>تجهيز إشعار جديد</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">الفئة المستهدفة</label>
              <select
                value={audienceType}
                onChange={(e) => {
                  setAudienceType(e.target.value as any);
                  setSelectedUser(null);
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-bold bg-white"
              >
                <option value="ALL_CUSTOMERS">كل العملاء ({summary?.active_customer_devices ?? 0} جهاز)</option>
                <option value="ALL_DRIVERS">كل الكباتن ({summary?.active_driver_devices ?? 0} جهاز)</option>
                <option value="ALL_MERCHANTS">كل التجار ({summary?.active_merchant_devices ?? 0} جهاز)</option>
                <option value="SINGLE_USER">مستخدم محدد (عميل / كابتن / تاجر)</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">تصنيف الإشعار</label>
              <select
                value={notificationType}
                onChange={(e) => setNotificationType(e.target.value as any)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-bold bg-white"
              >
                <option value="promo">عروض وتخفيضات</option>
                <option value="system">تنبيه إداري / نظام</option>
                <option value="support">تنبيه دعم فني</option>
                <option value="order">تحديث خاص بطلب</option>
              </select>
            </div>
          </div>

          {audienceType === 'SINGLE_USER' && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-2">
              <label className="block font-bold text-slate-700">ابحث عن المستخدم (الاسم أو الهاتف أو username)</label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="اكتب جزءاً من الاسم أو رقم الهاتف..."
                  className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                />
              </div>

              {selectedUser && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded-xl font-bold">
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <UserCheck className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      المختار: {selectedUser.full_name} (@{selectedUser.username}) — {selectedUser.role}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedUser(null)}
                    className="text-[11px] underline text-rose-700 shrink-0"
                  >
                    تغيير
                  </button>
                </div>
              )}

              {!selectedUser && (
                <div className="max-h-36 overflow-y-auto divide-y divide-slate-200/70 bg-white rounded-xl border border-slate-200">
                  {searchingUsers ? (
                    <div className="p-3 text-center text-slate-400">جاري البحث...</div>
                  ) : userResults.length === 0 ? (
                    <div className="p-3 text-center text-slate-400">لا توجد نتائج</div>
                  ) : (
                    userResults.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => setSelectedUser(u)}
                        className="w-full text-right px-3 py-2 hover:bg-slate-50 flex flex-wrap items-center justify-between gap-2"
                      >
                        <span className="font-bold text-slate-800 min-w-0 truncate">
                          {u.full_name} <span className="text-slate-400 font-normal">(@{u.username})</span>
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 font-bold text-slate-600 shrink-0">
                          {u.role} {u.phone_number ? `• ${u.phone_number}` : ''}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-700 mb-1">عنوان الإشعار *</label>
            <input
              type="text"
              required
              maxLength={150}
              placeholder="مثال: خصم 20% اليوم فقط — استخدم كود NAWLNY20"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-bold focus:outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">نص الإشعار *</label>
            <textarea
              rows={3}
              required
              placeholder="اكتب محتوى الرسالة بوضوح..."
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-semibold resize-none focus:outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">مسار الفتح عند الضغط</label>
              <select
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-bold bg-white"
              >
                {TARGET_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">صورة مرفقة (اختياري — افتراضي شعار ناولني)</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleImageChange(e.target.files?.[0] || null)}
                className="w-full text-xs file:ml-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 file:font-bold"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white font-extrabold shadow-sm disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>إرسال الإشعار الآن</span>
            </button>
          </div>
        </form>

        {/* Clean Phone Push Preview */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-black text-slate-700 mb-3">
              <Smartphone className="w-4 h-4 text-primary" />
              <span>معاينة الإشعار على الموبايل والويب</span>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <div className="flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded bg-primary text-white flex items-center justify-center text-[9px] font-black">
                    H
                  </span>
                  <span className="font-bold text-slate-700">ناولني</span>
                </div>
                <span>الآن</span>
              </div>

              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-extrabold text-slate-900 truncate">
                    {title.trim() || 'عنوان الإشعار سيظهر هنا'}
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed line-clamp-3">
                    {body.trim() || 'نص الإشعار التفصيلي سيظهر بشكل واضح ومنسق مع شعار التطبيق.'}
                  </p>
                </div>
                <img
                  src={imagePreview || '/nawlny-logo.png'}
                  alt="Nawlny"
                  className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0 bg-white"
                />
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200/80 rounded-2xl p-3 leading-relaxed">
            سيتم حفظ هذا الإشعار في مركز الإشعارات داخل التطبيق لجميع المستهدفين، وإرسال تنبيه Push عبر FCM والويب مع الشعار المرفق.
          </div>
        </div>
      </div>

      {/* Sent Broadcast History */}
      <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <Bell className="w-4 h-4 text-primary" />
            <span>سجل الحملات المرسلة ({campaigns.length})</span>
          </h3>
        </div>

        {loading && !data ? (
          <div className="py-10 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        ) : campaigns.length === 0 ? (
          <div className="py-10 text-center text-xs font-bold text-slate-400 border border-dashed border-slate-200 rounded-2xl">
            لم يتم إرسال أي حملات إشعارات من لوحة الإشراف بعد
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {campaigns.map((c) => (
              <div key={c.id} className="py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-4 text-xs">
                <div className="flex items-start gap-3 min-w-0">
                  <img
                    src={normalizeMediaUrl(c.image_url) || '/nawlny-logo.png'}
                    alt={c.title}
                    className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0 bg-white"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-slate-900 text-sm">{c.title}</span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px]">
                        {c.audience_display}
                        {c.target_user_name ? `: ${c.target_user_name}` : ''}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-pink-50 text-primary font-bold text-[10px]">
                        {c.type_display}
                      </span>
                    </div>
                    <p className="text-slate-600 mt-1 line-clamp-2">{c.body}</p>
                    <div className="text-[11px] text-slate-400 mt-1">
                      بواسطة {c.sender_name} • {formatDateEG(c.created_at, 'datetime')}
                    </div>
                  </div>
                </div>
                <div className="shrink-0 text-left">
                  <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-700 font-extrabold">
                    <Users className="w-3.5 h-3.5" />
                    <span>{c.recipients_count} مستلم</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default PushNotificationsPanel;
