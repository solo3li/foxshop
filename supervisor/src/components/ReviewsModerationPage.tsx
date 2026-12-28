import React, { useCallback, useEffect, useState } from 'react';
import {
  Star,
  MessageSquare,
  Flag,
  EyeOff,
  Eye,
  Trash2,
  Send,
  Search,
  RefreshCw,
  Loader2,
  Check,
  X,
} from 'lucide-react';
import { API_BASE_URL, api } from '../api/client';

async function authFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = api.getToken();
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.detail || `HTTP ${res.status}`);
  return data as T;
}

function fmtDate(val?: string | null) {
  if (!val) return '';
  try {
    return new Date(val).toLocaleString('ar-EG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return val;
  }
}

export const ReviewsModerationPage: React.FC<{
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ onNotify }) => {
  const [mode, setMode] = useState<'all' | 'orders' | 'products' | 'reported' | 'hidden'>('all');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const loadReviews = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ type: mode });
      if (query) params.set('q', query);
      const res = await authFetch<any>(`/api/v1/reviews/supervisor/?${params.toString()}`);
      setData(res);
    } catch (e: any) {
      onNotify(e?.message || 'تعذّر تحميل التقييمات', 'error');
    } finally {
      setLoading(false);
    }
  }, [mode, query, onNotify]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const sendReply = async (targetType: 'order_review' | 'product_review' | 'store_comment', targetId: string) => {
    const text = (replyDrafts[targetId] || '').trim();
    if (!text) return;
    setBusyId(targetId);
    try {
      await authFetch('/api/v1/reviews/supervisor/reply/', {
        method: 'POST',
        body: JSON.stringify({ target_type: targetType, target_id: targetId, reply: text }),
      });
      setReplyDrafts((prev) => ({ ...prev, [targetId]: '' }));
      onNotify('تم نشر رد إدارة ناولني بنجاح.', 'success');
      await loadReviews();
    } catch (e: any) {
      onNotify(e?.message || 'تعذّر إرسال الرد', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const moderate = async (
    targetType: 'order_review' | 'product_review' | 'store_comment' | 'reply',
    targetId: string,
    action: 'hide' | 'unhide' | 'delete'
  ) => {
    let reason = '';
    if (action === 'hide') {
      reason = window.prompt('اكتب سبب إخفاء المحتوى (يُحفظ في سجل الرقابة):', 'مخالفة سياسات النشر') || '';
      if (!reason.trim()) return;
    } else if (action === 'delete') {
      if (!window.confirm('هل أنت متأكد من الحذف النهائي؟ سيتم إعادة حساب متوسط النجوم تلقائياً.')) return;
    }
    setBusyId(targetId);
    try {
      await authFetch('/api/v1/reviews/supervisor/moderate/', {
        method: 'POST',
        body: JSON.stringify({ target_type: targetType, target_id: targetId, action, reason }),
      });
      onNotify(
        action === 'delete'
          ? 'تم الحذف النهائي وإعادة حساب المتوسط.'
          : action === 'hide'
          ? 'تم الإخفاء وإعادة حساب المتوسط.'
          : 'تم إعادة الإظهار.',
        'success'
      );
      await loadReviews();
    } catch (e: any) {
      onNotify(e?.message || 'تعذّر تنفيذ الإجراء', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const resolveReport = async (reportId: string, statusVal: 'RESOLVED' | 'DISMISSED') => {
    setBusyId(reportId);
    try {
      await authFetch(`/api/v1/reviews/supervisor/reports/${reportId}/resolve/`, {
        method: 'POST',
        body: JSON.stringify({ status: statusVal }),
      });
      onNotify('تم تحديث حالة البلاغ.', 'success');
      await loadReviews();
    } catch (e: any) {
      onNotify(e?.message || 'تعذّر تحديث البلاغ', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const stats = data?.stats || {};
  const canDelete = Boolean(data?.can_hard_delete);

  return (
    <div className="space-y-4">
      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'تقييمات الطلبات الموثّقة', value: stats.order_reviews_total ?? 0, icon: Star, cls: 'text-amber-600' },
          { label: 'تقييمات وتعليقات المنتجات', value: stats.product_reviews_total ?? 0, icon: MessageSquare, cls: 'text-primary' },
          { label: 'محتوى مخفي', value: stats.hidden_total ?? 0, icon: EyeOff, cls: 'text-slate-600' },
          { label: 'بلاغات مفتوحة', value: stats.open_reports_total ?? 0, icon: Flag, cls: 'text-rose-600' },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold text-slate-500">{k.label}</div>
                <div className="text-2xl font-black text-slate-900 mt-1">{k.value}</div>
              </div>
              <Icon className={`w-6 h-6 ${k.cls}`} />
            </div>
          );
        })}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center gap-3 justify-between">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {([
            { id: 'all', label: 'الكل' },
            { id: 'orders', label: 'تقييمات الطلبات' },
            { id: 'products', label: 'المنتجات والتعليقات' },
            { id: 'reported', label: `المُبلّغ عنها (${stats.open_reports_total ?? 0})` },
            { id: 'hidden', label: `المخفية (${stats.hidden_total ?? 0})` },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setMode(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                mode === t.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 flex-1 min-w-[220px] max-w-sm">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="ابحث بالمتجر، المنتج، العميل، أو نص التعليق..."
              className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold outline-none focus:bg-white"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadReviews()}
            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Open Reports */}
      {mode === 'reported' && (data?.open_reports || []).length > 0 && (
        <div className="bg-rose-50/70 border border-rose-200 rounded-2xl p-4 space-y-2.5">
          <div className="text-xs font-black text-rose-800 flex items-center gap-1.5">
            <Flag className="w-4 h-4" />
            <span>البلاغات المفتوحة للمراجعة</span>
          </div>
          {data.open_reports.map((rp: any) => (
            <div key={rp.id} className="bg-white rounded-xl border border-rose-100 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-bold text-slate-900">{rp.reason_label}</div>
                <div className="text-slate-500">{rp.details || 'بدون تفاصيل إضافية'} — المُبلِّغ: {rp.reporter_name}</div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busyId === rp.id}
                  onClick={() => void resolveReport(rp.id, 'RESOLVED')}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" /> تمت المعالجة
                </button>
                <button
                  type="button"
                  disabled={busyId === rp.id}
                  onClick={() => void resolveReport(rp.id, 'DISMISSED')}
                  className="px-2.5 py-1 rounded-lg bg-slate-200 text-slate-700 font-bold flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" /> رفض
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="py-16 text-center text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin inline-block text-primary" />
        </div>
      ) : (data?.order_reviews || []).length === 0 && (data?.product_reviews || []).length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-sm font-bold text-slate-400">
          لا توجد تقييمات أو تعليقات مطابقة حالياً
        </div>
      ) : (
        <div className="space-y-3">
          {(data?.order_reviews || []).map((r: any) => (
            <div
              key={r.id}
              className={`bg-white rounded-2xl border p-4 shadow-sm space-y-3 ${
                r.is_hidden ? 'border-slate-300 opacity-75' : 'border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-sm text-slate-900">{r.restaurant_name}</span>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                      ✓ طلب موثّق #{r.order_number}
                    </span>
                    {r.is_hidden && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-800 text-white text-[10px] font-bold">
                        مخفي: {r.hidden_reason}
                      </span>
                    )}
                    {r.open_reports_count > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 text-[10px] font-bold">
                        {r.open_reports_count} بلاغ
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {r.customer_name} • طعام {r.food_rating}/5 • تغليف {r.packaging_rating}/5
                    {r.driver_rating ? ` • كابتن ${r.driver_rating}/5` : ''} • {fmtDate(r.created_at)}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => void moderate('order_review', r.id, r.is_hidden ? 'unhide' : 'hide')}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                  >
                    {r.is_hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{r.is_hidden ? 'إظهار' : 'إخفاء'}</span>
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => void moderate('order_review', r.id, 'delete')}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-100 flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  )}
                </div>
              </div>

              {r.restaurant_comment && <p className="text-sm text-slate-800">{r.restaurant_comment}</p>}
              {r.driver_comment && (
                <p className="text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded-lg">
                  تعليق على الكابتن: {r.driver_comment}
                </p>
              )}

              {r.merchant_reply && (
                <div className="border-r-2 border-violet-500 pr-3 py-1 text-xs">
                  <div className="font-bold text-violet-700">رد المتجر</div>
                  <div className="text-slate-700">{r.merchant_reply}</div>
                </div>
              )}

              {r.supervisor_reply && (
                <div className="border-r-2 border-primary pr-3 py-1 text-xs">
                  <div className="font-bold text-primary">رد إدارة ناولني</div>
                  <div className="text-slate-700">{r.supervisor_reply}</div>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={replyDrafts[r.id] || ''}
                  onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                  placeholder="أضف رداً رسمياً باسم إدارة ناولني..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs outline-none focus:bg-white"
                />
                <button
                  type="button"
                  disabled={busyId === r.id || !(replyDrafts[r.id] || '').trim()}
                  onClick={() => void sendReply('order_review', r.id)}
                  className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1 disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                  رد
                </button>
              </div>
            </div>
          ))}

          {(data?.product_reviews || []).map((r: any) => (
            <div
              key={r.id}
              className={`bg-white rounded-2xl border p-4 shadow-sm space-y-3 ${
                r.is_hidden ? 'border-slate-300 opacity-75' : 'border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-sm text-slate-900">
                      {r.menu_item_name ? `${r.menu_item_name} — ${r.restaurant_name}` : r.restaurant_name}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        r.is_verified ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {r.is_verified ? `✓ موثّق • ${r.rating}/5` : 'تعليق عام'}
                    </span>
                    {r.is_hidden && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-800 text-white text-[10px] font-bold">
                        مخفي: {r.hidden_reason}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {r.customer_name} • {fmtDate(r.created_at)}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => void moderate(r.review_type, r.id, r.is_hidden ? 'unhide' : 'hide')}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                  >
                    {r.is_hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{r.is_hidden ? 'إظهار' : 'إخفاء'}</span>
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => void moderate(r.review_type, r.id, 'delete')}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-100 flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  )}
                </div>
              </div>

              {r.comment && <p className="text-sm text-slate-800">{r.comment}</p>}

              {(r.replies || []).length > 0 && (
                <div className="space-y-1.5 pr-3 border-r-2 border-slate-200">
                  {r.replies.map((rp: any) => (
                    <div key={rp.id} className="text-xs flex items-start justify-between gap-2">
                      <div>
                        <span className="font-bold text-slate-800">{rp.author_name}</span>{' '}
                        <span className="text-[10px] text-slate-400">({rp.role_label})</span>
                        <div className="text-slate-600">{rp.body}</div>
                      </div>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => void moderate('reply', rp.id, 'delete')}
                          className="text-rose-500 hover:text-rose-700 shrink-0"
                          title="حذف الرد"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={replyDrafts[r.id] || ''}
                  onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                  placeholder="أضف رداً رسمياً باسم إدارة ناولني..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs outline-none focus:bg-white"
                />
                <button
                  type="button"
                  disabled={busyId === r.id || !(replyDrafts[r.id] || '').trim()}
                  onClick={() => void sendReply(r.review_type, r.id)}
                  className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1 disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                  رد
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
