import React, { useCallback, useEffect, useState } from 'react';
import { Star, MessageSquare, Send, RefreshCw, Loader2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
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

export const MerchantReviewsPage: React.FC = () => {
  const [filter, setFilter] = useState<'all' | 'unreplied' | 'orders' | 'products' | 'store_comments'>('all');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch<any>(`/api/v1/reviews/merchant/summary/?filter=${filter}`);
      setData(res);
    } catch (e: any) {
      toast.error(e?.message || 'تعذّر تحميل التقييمات والتعليقات');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const replyOrderReview = async (id: string) => {
    const text = (drafts[id] || '').trim();
    if (!text) return;
    setSendingId(id);
    try {
      await authFetch(`/api/v1/reviews/merchant/reviews/${id}/reply/`, {
        method: 'POST',
        body: JSON.stringify({ reply: text }),
      });
      setDrafts((prev) => ({ ...prev, [id]: '' }));
      toast.success('تم نشر رد المتجر بنجاح.');
      await loadData();
    } catch (e: any) {
      toast.error(e?.message || 'تعذّر إرسال الرد');
    } finally {
      setSendingId(null);
    }
  };

  const replyPublicReview = async (id: string) => {
    const text = (drafts[id] || '').trim();
    if (!text) return;
    setSendingId(id);
    try {
      await authFetch(`/api/v1/reviews/merchant/public/${id}/reply/`, {
        method: 'POST',
        body: JSON.stringify({ reply: text }),
      });
      setDrafts((prev) => ({ ...prev, [id]: '' }));
      toast.success('تم إضافة رد المتجر بنجاح.');
      await loadData();
    } catch (e: any) {
      toast.error(e?.message || 'تعذّر إرسال الرد');
    } finally {
      setSendingId(null);
    }
  };

  const rest = data?.restaurant || {};
  const hist = rest.histogram || {};
  const totalCount = Number(rest.rating_count || 0);

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5" dir="rtl">
      {/* Summary Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        <div className="md:col-span-4 space-y-1 text-center md:text-right">
          <div className="text-xs font-bold text-slate-500">تقييم المتجر الموثّق</div>
          {totalCount > 0 ? (
            <div className="flex items-center justify-center md:justify-start gap-2">
              <span className="text-4xl font-black text-slate-900">{Number(rest.rating || 0).toFixed(1)}</span>
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={n}
                    size={16}
                    className={n <= Math.round(Number(rest.rating || 0)) ? 'text-amber-500 fill-amber-500' : 'text-slate-200'}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="text-2xl font-black text-slate-800">جديد (0 تقييم)</div>
          )}
          <div className="text-xs text-slate-500">
            {totalCount} تقييم موثّق • {rest.unreplied_count || 0} بانتظار الرد
          </div>
        </div>

        <div className="md:col-span-5 space-y-1.5">
          {[5, 4, 3, 2, 1].map((star) => {
            const c = Number(hist[String(star)] || 0);
            const pct = totalCount > 0 ? Math.round((c / totalCount) * 100) : 0;
            return (
              <div key={star} className="flex items-center gap-2 text-[11px]">
                <span className="w-6 font-bold text-slate-600">{star}★</span>
                <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-slate-900 rounded-full" style={{ width: `${pct}%` }} />
                </div>
                <span className="w-8 text-left text-slate-500">{c}</span>
              </div>
            );
          })}
        </div>

        <div className="md:col-span-3 text-[11px] bg-slate-50 border border-slate-100 rounded-xl p-3 space-y-1 text-slate-600">
          <div className="font-bold text-slate-800 flex items-center gap-1">
            <ShieldCheck size={14} className="text-emerald-600" />
            <span>سياسة الشفافية</span>
          </div>
          <p className="leading-relaxed">
            يمكنك الرد على جميع تقييمات وتعليقات عملائك مباشرة. حذف أو إخفاء أي محتوى مسيء يتم حصراً عبر إدارة ناولني.
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {([
            { id: 'all', label: 'الكل' },
            { id: 'unreplied', label: `بانتظار رد (${rest.unreplied_count || 0})` },
            { id: 'orders', label: 'تقييمات الطلبات' },
            { id: 'products', label: 'المنتجات' },
            { id: 'store_comments', label: 'تعليقات المتجر' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                filter === t.id ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="p-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
          title="تحديث"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* List */}
      {loading ? (
        <div className="py-16 text-center text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin inline-block text-primary" />
        </div>
      ) : (data?.order_reviews || []).length === 0 && (data?.public_reviews || []).length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-2">
          <MessageSquare size={28} className="mx-auto text-slate-300" />
          <div className="text-sm font-bold text-slate-500">لا توجد تقييمات أو تعليقات مطابقة حالياً</div>
        </div>
      ) : (
        <div className="space-y-3">
          {(data?.order_reviews || []).map((r: any) => (
            <div key={r.id} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-slate-900">{r.customer_name}</span>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                      ✓ طلب موثّق #{r.order_number}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    جودة الطعام {r.food_rating}/5 • التغليف {r.packaging_rating}/5 • {fmtDate(r.created_at)}
                  </div>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star
                      key={n}
                      size={13}
                      className={n <= Math.round(Number(r.overall_rating || 0)) ? 'text-amber-500 fill-amber-500' : 'text-slate-200'}
                    />
                  ))}
                </div>
              </div>

              {r.restaurant_comment && <p className="text-sm text-slate-800">{r.restaurant_comment}</p>}

              {r.merchant_reply ? (
                <div className="border-r-2 border-primary pr-3 py-1 text-xs">
                  <div className="font-bold text-primary">رد متجرك</div>
                  <div className="text-slate-700 mt-0.5">{r.merchant_reply}</div>
                </div>
              ) : (
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={drafts[r.id] || ''}
                    onChange={(e) => setDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                    placeholder="اكتب ردك على العميل..."
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs outline-none focus:bg-white"
                  />
                  <button
                    type="button"
                    disabled={sendingId === r.id || !(drafts[r.id] || '').trim()}
                    onClick={() => void replyOrderReview(r.id)}
                    className="px-3.5 py-2 rounded-xl bg-primary text-white text-xs font-bold flex items-center gap-1 disabled:opacity-40"
                  >
                    <Send size={13} />
                    رد
                  </button>
                </div>
              )}
            </div>
          ))}

          {(data?.public_reviews || []).map((r: any) => (
            <div key={r.id} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-slate-900">{r.customer_name}</span>
                    <span className="text-xs font-semibold text-slate-600">
                      {r.menu_item_name ? `على: ${r.menu_item_name}` : 'تعليق عام على المتجر'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        r.is_verified ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {r.is_verified ? `✓ موثّق ${r.rating}/5` : 'تعليق عام'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{fmtDate(r.created_at)}</div>
                </div>
              </div>

              {r.comment && <p className="text-sm text-slate-800">{r.comment}</p>}

              {(r.replies || []).length > 0 && (
                <div className="space-y-1.5 pr-3 border-r-2 border-slate-200">
                  {r.replies.map((rp: any) => (
                    <div key={rp.id} className="text-xs">
                      <span className="font-bold text-slate-800">{rp.author_name}</span>{' '}
                      <span className="text-[10px] text-slate-400">({rp.role_label})</span>
                      <div className="text-slate-600">{rp.body}</div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={drafts[r.id] || ''}
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                  placeholder="اكتب رد المتجر..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs outline-none focus:bg-white"
                />
                <button
                  type="button"
                  disabled={sendingId === r.id || !(drafts[r.id] || '').trim()}
                  onClick={() => void replyPublicReview(r.id)}
                  className="px-3.5 py-2 rounded-xl bg-primary text-white text-xs font-bold flex items-center gap-1 disabled:opacity-40"
                >
                  <Send size={13} />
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
