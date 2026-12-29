'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flag,
  Loader2,
  MessageSquare,
  Send,
  ShieldCheck,
  Star,
  Store,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  reviewService,
  type OrderReviewItem,
  type PublicReviewItem,
  type ReportReason,
  type ReviewFilter,
  type ReviewReplyItem,
  type ReviewSummary,
} from '@/services/reviewService';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/store/uiStore';

interface ReviewsSectionProps {
  targetType: 'restaurant' | 'item';
  targetId: string;
  onSummaryLoaded?: (summary: ReviewSummary) => void;
}

const STAR_SENTIMENTS_AR: Record<number, string> = {
  1: 'تجربة سيئة جداً',
  2: 'أقل من المتوقع',
  3: 'جيد ومقبول',
  4: 'ممتاز جداً',
  5: 'تجربة رائعة!',
};

const STAR_SENTIMENTS_EN: Record<number, string> = {
  1: 'Very poor',
  2: 'Below expectations',
  3: 'Good',
  4: 'Great',
  5: 'Amazing!',
};

const POSITIVE_TAGS_AR = ['طعم رائع', 'تغليف ممتاز', 'توصيل سريع', 'كمية مشبعة', 'سعر مناسب'];
const NEGATIVE_TAGS_AR = ['تأخر التوصيل', 'الأكل وصل بارداً', 'التغليف يحتاج تحسين', 'الجودة أقل من المتوقع'];
const POSITIVE_TAGS_EN = ['Great taste', 'Clean packaging', 'Fast delivery', 'Good portion', 'Fair price'];
const NEGATIVE_TAGS_EN = ['Late delivery', 'Arrived cold', 'Packaging issue', 'Below expectations'];

const REPORT_REASONS: Array<{ code: ReportReason; ar: string; en: string }> = [
  { code: 'ABUSE', ar: 'ألفاظ مسيئة', en: 'Abusive language' },
  { code: 'FAKE', ar: 'معلومات مضللة', en: 'Misleading / fake' },
  { code: 'SPAM', ar: 'محتوى مزعج / إعلاني', en: 'Spam / ad' },
];

const AVATAR_TONES = [
  'bg-rose-500/12 text-rose-600 dark:text-rose-400',
  'bg-amber-500/12 text-amber-700 dark:text-amber-400',
  'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400',
  'bg-sky-500/12 text-sky-700 dark:text-sky-400',
  'bg-violet-500/12 text-violet-700 dark:text-violet-400',
];

function pickAvatarTone(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

function fmtRelativeDate(iso?: string, locale: 'ar' | 'en' = 'ar'): string {
  if (!iso) return '';
  const d = new Date(iso);
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return locale === 'en' ? 'Just now' : 'الآن';
  if (diffMin < 60) return locale === 'en' ? `${diffMin}m ago` : `منذ ${diffMin} د`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return locale === 'en' ? `${diffHr}h ago` : `منذ ${diffHr} س`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return locale === 'en' ? `${diffDay}d ago` : `منذ ${diffDay} يوم`;
  return d.toLocaleDateString(locale === 'en' ? 'en-US' : 'ar-EG', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function ReviewsSection({ targetType, targetId, onSummaryLoaded }: ReviewsSectionProps) {
  const { locale } = useT();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<ReviewSummary>({
    rating: 0,
    rating_count: 0,
    comments_count: 0,
    histogram: {},
    can_rate: false,
  });
  const [orderReviews, setOrderReviews] = useState<OrderReviewItem[]>([]);
  const [publicReviews, setPublicReviews] = useState<PublicReviewItem[]>([]);

  // Composer
  const [selectedStars, setSelectedStars] = useState<number>(0);
  const [hoverStars, setHoverStars] = useState<number>(0);
  const [commentText, setCommentText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Interactive thread, delete confirm & report picker states
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [expandedThreads, setExpandedThreads] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    kind: 'order_review' | 'product_review';
    id: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (targetType === 'restaurant') {
        const res = await reviewService.getRestaurantReviews(targetId, filter);
        if (res.data) {
          const s = res.data.summary || { rating: 0, rating_count: 0, comments_count: 0, histogram: {} };
          setSummary(s);
          onSummaryLoaded?.(s);
          setOrderReviews(res.data.order_reviews || []);
          setPublicReviews(res.data.public_comments || []);
        }
      } else {
        const res = await reviewService.getItemReviews(targetId, filter);
        if (res.data) {
          const s = res.data.summary || { rating: 0, rating_count: 0, comments_count: 0, histogram: {} };
          setSummary(s);
          onSummaryLoaded?.(s);
          setOrderReviews([]);
          setPublicReviews(res.data.reviews || []);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [targetType, targetId, filter, onSummaryLoaded]);

  useEffect(() => {
    if (targetId) void load();
  }, [targetId, load]);

  const canRateItem = targetType === 'item' && Boolean(summary.can_rate);
  const activeStars = hoverStars || selectedStars;
  const quickTags =
    selectedStars > 0 && selectedStars <= 2
      ? locale === 'en'
        ? NEGATIVE_TAGS_EN
        : NEGATIVE_TAGS_AR
      : locale === 'en'
      ? POSITIVE_TAGS_EN
      : POSITIVE_TAGS_AR;

  const appendQuickTag = (tag: string) => {
    setCommentText((prev) => {
      const clean = prev.trim();
      if (clean.includes(tag)) return prev;
      return clean ? `${clean}، ${tag}` : tag;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      toast.info(locale === 'en' ? 'Sign in to post a review or comment' : 'سجّل دخولك أولاً لإضافة تقييم أو تعليق');
      return;
    }
    const text = commentText.trim();
    if (canRateItem && selectedStars === 0 && !text) {
      toast.error(locale === 'en' ? 'Pick a star rating or write a comment' : 'اختر عدد النجوم أو اكتب تعليقك');
      return;
    }
    if (!canRateItem && !text) {
      toast.error(locale === 'en' ? 'Write your comment or question first' : 'اكتب تعليقك أو استفسارك أولاً');
      return;
    }

    setSubmitting(true);
    const res =
      targetType === 'restaurant'
        ? await reviewService.postStoreComment(targetId, text)
        : await reviewService.postItemReview(targetId, {
            comment: text,
            ...(canRateItem && selectedStars > 0 ? { rating: selectedStars } : {}),
          });
    setSubmitting(false);

    if (res.error) {
      toast.error(res.error);
    } else {
      setCommentText('');
      setSelectedStars(0);
      toast.success(locale === 'en' ? 'Published! Thank you for sharing.' : 'تم النشر بنجاح — شكراً لمشاركتك!');
      await load();
    }
  };

  const handleReplySubmit = async (kind: 'order_review' | 'product_review', id: string) => {
    const body = replyText.trim();
    if (!body) return;
    setBusyId(id);
    const res = await reviewService.postReply(
      kind === 'order_review' ? { order_review_id: id, body } : { product_review_id: id, body }
    );
    setBusyId(null);
    if (res.error) {
      toast.error(res.error);
    } else {
      setReplyText('');
      setReplyOpenId(null);
      toast.success(locale === 'en' ? 'Reply posted' : 'تم نشر ردك');
      await load();
    }
  };

  const handleDeletePublic = async (id: string) => {
    setBusyId(id);
    const res = await reviewService.deletePublicReview(id);
    setBusyId(null);
    setConfirmDeleteId(null);
    if (!res.error) {
      toast.success(locale === 'en' ? 'Comment deleted' : 'تم حذف التعليق');
      await load();
    } else {
      toast.error(res.error);
    }
  };

  const handleDeleteReply = async (id: string) => {
    setBusyId(id);
    const res = await reviewService.deleteReply(id);
    setBusyId(null);
    if (!res.error) {
      toast.success(locale === 'en' ? 'Reply deleted' : 'تم حذف الرد');
      await load();
    }
  };

  const handleSubmitReport = async (reason: ReportReason) => {
    if (!reportTarget) return;
    const { kind, id } = reportTarget;
    setBusyId(id);
    const res = await reviewService.reportReview(
      kind === 'order_review'
        ? { order_review_id: id, reason, details: 'بلاغ من ويب العميل' }
        : { product_review_id: id, reason, details: 'بلاغ من ويب العميل' }
    );
    setBusyId(null);
    setReportTarget(null);
    if (!res.error) {
      toast.success(
        locale === 'en'
          ? 'Report submitted — our moderation team will review it.'
          : 'تم استلام البلاغ وسيراجعه فريق ناولني قريباً.'
      );
    } else {
      toast.error(res.error);
    }
  };

  const totalVerified = Number(summary.rating_count || 0);
  const avgRating = Number(summary.rating || 0);
  const hist = summary.histogram || {};

  const renderStars = (score: number, sizeClass = 'w-3.5 h-3.5') => (
    <div className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`${sizeClass} ${
            n <= Math.round(score)
              ? 'text-amber-400 fill-amber-400'
              : 'text-zinc-300 dark:text-zinc-700'
          }`}
        />
      ))}
    </div>
  );

  const renderRepliesThread = (parentId: string, replies?: ReviewReplyItem[]) => {
    if (!replies || replies.length === 0) return null;
    const expanded = Boolean(expandedThreads[parentId]);
    const visible = expanded || replies.length <= 2 ? replies : replies.slice(0, 2);

    return (
      <div className="mt-3 ps-3.5 border-s-2 border-subtle space-y-2.5">
        {visible.map((rp) => {
          const isMerchant = rp.author_role === 'MERCHANT';
          const isAdmin = rp.author_role === 'SUPERVISOR' || rp.author_role === 'ADMIN';
          return (
            <div
              key={rp.id}
              className={`rounded-2xl p-3 text-xs space-y-1 ${
                isAdmin
                  ? 'bg-brand-soft/60 border border-[#D70F64]/20'
                  : isMerchant
                  ? 'bg-emerald-500/8 border border-emerald-500/20'
                  : 'bg-surface'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {isAdmin ? (
                    <ShieldCheck className="w-3.5 h-3.5 text-brand shrink-0" />
                  ) : isMerchant ? (
                    <Store className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : null}
                  <span
                    className={`font-extrabold truncate ${
                      isAdmin
                        ? 'text-brand'
                        : isMerchant
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-main'
                    }`}
                  >
                    {rp.author_name}
                  </span>
                  {(isMerchant || isAdmin) && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-card text-sub border border-subtle">
                      {rp.role_label}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-muted">{fmtRelativeDate(rp.created_at, locale)}</span>
                  {rp.can_delete && (
                    <button
                      type="button"
                      disabled={busyId === rp.id}
                      onClick={() => void handleDeleteReply(rp.id)}
                      aria-label={locale === 'en' ? 'Delete reply' : 'حذف الرد'}
                      className="text-muted hover:text-red-500 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <p className="text-sub leading-relaxed">{rp.body}</p>
            </div>
          );
        })}

        {replies.length > 2 && (
          <button
            type="button"
            onClick={() => setExpandedThreads((p) => ({ ...p, [parentId]: !p[parentId] }))}
            className="text-xs font-bold text-brand inline-flex items-center gap-1 hover:underline"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>{locale === 'en' ? 'Hide extra replies' : 'إخفاء باقي الردود'}</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>
                  {locale === 'en'
                    ? `Show ${replies.length - 2} more replies`
                    : `عرض ${replies.length - 2} ردود إضافية`}
                </span>
              </>
            )}
          </button>
        )}
      </div>
    );
  };

  const renderReportPicker = (kind: 'order_review' | 'product_review', id: string) => {
    if (!reportTarget || reportTarget.id !== id || reportTarget.kind !== kind) return null;
    return (
      <div className="mt-2.5 p-3 rounded-2xl bg-surface border border-subtle space-y-2 animate-nawlny-step">
        <div className="flex items-center justify-between">
          <span className="text-xs font-extrabold text-main">
            {locale === 'en' ? 'Why are you reporting this?' : 'ما سبب الإبلاغ؟'}
          </span>
          <button
            type="button"
            onClick={() => setReportTarget(null)}
            className="text-[11px] font-bold text-sub hover:text-main"
          >
            {locale === 'en' ? 'Cancel' : 'إلغاء'}
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {REPORT_REASONS.map((r) => (
            <button
              key={r.code}
              type="button"
              disabled={busyId === id}
              onClick={() => void handleSubmitReport(r.code)}
              className="px-3 py-1.5 rounded-full bg-card border border-subtle hover:border-red-500 hover:text-red-600 text-xs font-bold text-main transition-colors"
            >
              {locale === 'en' ? r.en : r.ar}
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <section className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg sm:text-xl font-extrabold text-main">
          {targetType === 'restaurant'
            ? locale === 'en'
              ? 'Ratings & Reviews'
              : 'التقييمات والتعليقات'
            : locale === 'en'
            ? 'Product Reviews & Q&A'
            : 'تقييمات وأسئلة المنتج'}
        </h2>
        {totalVerified > 0 && (
          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>
              {totalVerified} {locale === 'en' ? 'verified' : 'تقييم موثّق'}
            </span>
          </span>
        )}
      </div>

      {/* Rating Summary + Warm Gold Interactive 5-to-1 Breakdown */}
      <div className="p-5 rounded-3xl bg-card border border-subtle grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
        <div className="sm:col-span-4 flex flex-col items-center justify-center text-center sm:border-e sm:border-subtle sm:pe-4">
          {totalVerified > 0 ? (
            <>
              <div className="text-4xl font-extrabold text-main tabular-nums">
                {avgRating.toFixed(1)}
              </div>
              <div className="mt-1.5">{renderStars(avgRating, 'w-4 h-4')}</div>
              <div className="text-xs font-semibold text-sub mt-1.5">
                {locale === 'en'
                  ? `Based on ${totalVerified} verified orders`
                  : `بناءً على ${totalVerified} طلب موثّق`}
              </div>
            </>
          ) : (
            <>
              <span className="inline-flex items-center px-3.5 py-1 rounded-full bg-surface border border-subtle text-xs font-extrabold text-main mb-2">
                {locale === 'en' ? 'New' : 'جديد'}
              </span>
              <div className="text-sm font-extrabold text-main">
                {locale === 'en' ? 'New on Nawlny' : 'جديد على ناولني'}
              </div>
              <div className="text-xs text-sub mt-0.5">
                {locale === 'en' ? 'No verified ratings yet' : 'لا توجد تقييمات موثّقة بعد'}
              </div>
            </>
          )}
        </div>

        <div className="sm:col-span-8 space-y-2">
          {[5, 4, 3, 2, 1].map((s) => {
            const count = Number(hist[String(s)] || 0);
            const pct = totalVerified > 0 ? Math.round((count / totalVerified) * 100) : 0;
            const active = filter === String(s);
            return (
              <button
                key={s}
                type="button"
                onClick={() => setFilter(active ? 'all' : (String(s) as ReviewFilter))}
                className={`w-full flex items-center gap-2.5 px-2 py-1 rounded-xl transition-colors ${
                  active ? 'bg-amber-500/12' : 'hover:bg-surface'
                }`}
              >
                <span className="w-3 text-xs font-extrabold text-main tabular-nums">{s}</span>
                <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />
                <div className="flex-1 h-2 rounded-full bg-surface-2 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-amber-400 transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-9 text-end text-[11px] font-bold text-sub tabular-nums">
                  {pct}%
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Composer */}
      <div className="p-4 sm:p-5 rounded-3xl bg-card border border-subtle space-y-3.5">
        {!isAuthenticated ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-sub">
              {locale === 'en'
                ? 'Sign in to ask a question or share your transparent review.'
                : 'سجّل دخولك لمشاركة رأيك أو طرح استفسار بكل شفافية.'}
            </div>
            <Link
              href="/login"
              className="h-10 px-5 rounded-xl bg-brand text-white text-xs font-extrabold inline-flex items-center justify-center hover:opacity-95 transition-opacity"
            >
              {locale === 'en' ? 'Sign in' : 'تسجيل الدخول'}
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {canRateItem ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-extrabold text-main">
                    {locale === 'en' ? 'Rate your verified purchase' : 'قيّم تجربتك مع المنتج (طلب موثّق)'}
                  </div>
                  {activeStars > 0 && (
                    <div className="text-xs font-bold text-amber-600 dark:text-amber-400">
                      {locale === 'en'
                        ? STAR_SENTIMENTS_EN[activeStars]
                        : STAR_SENTIMENTS_AR[activeStars]}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1" onMouseLeave={() => setHoverStars(0)}>
                  {[1, 2, 3, 4, 5].map((n) => {
                    const filled = n <= activeStars;
                    return (
                      <button
                        key={n}
                        type="button"
                        onMouseEnter={() => setHoverStars(n)}
                        onClick={() => setSelectedStars(n)}
                        aria-label={`${n} stars`}
                        className="p-1 transition-transform hover:scale-115 active:scale-95"
                      >
                        <Star
                          className={`w-6 h-6 transition-colors ${
                            filled
                              ? 'text-amber-400 fill-amber-400'
                              : 'text-zinc-300 dark:text-zinc-600'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="text-xs font-semibold text-sub">
                {targetType === 'restaurant'
                  ? locale === 'en'
                    ? 'Public comment or question (star ratings are unlocked after receiving an order)'
                    : 'تعليق أو سؤال عام (تقييم النجوم الموثّق يُفتح تلقائياً بعد استلام الطلب)'
                  : locale === 'en'
                  ? 'Ask a question or leave a comment (star ratings are for verified buyers)'
                  : 'استفسار أو تعليق عام (تقييم النجوم متاح للمشترين الموثّقين فقط)'}
              </div>
            )}

            {/* Quick 1-Tap Sentiment Chips */}
            <div className="flex flex-wrap gap-1.5">
              {quickTags.map((tag) => {
                const picked = commentText.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => appendQuickTag(tag)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                      picked
                        ? 'border-[#D70F64] bg-brand-soft text-brand'
                        : 'border-subtle bg-surface text-sub hover:text-main'
                    }`}
                  >
                    + {tag}
                  </button>
                );
              })}
            </div>

            <div className="flex items-end gap-2.5">
              <textarea
                rows={2}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={
                  canRateItem
                    ? locale === 'en'
                      ? 'Share your honest thoughts about this item...'
                      : 'شاركنا رأيك في المنتج بكل شفافية...'
                    : locale === 'en'
                    ? 'Write your comment or question...'
                    : 'اكتب تعليقك أو استفسارك هنا...'
                }
                className="flex-1 rounded-2xl bg-surface border border-subtle focus:border-[#D70F64] focus:ring-[3px] focus:ring-[#D70F64]/12 px-4 py-3 text-sm text-main placeholder:text-muted outline-none resize-none transition-all"
              />
              <button
                type="submit"
                disabled={submitting}
                aria-label={locale === 'en' ? 'Send' : 'إرسال'}
                className="w-12 h-12 rounded-2xl bg-brand hover:opacity-95 disabled:opacity-50 text-white flex items-center justify-center shrink-0 shadow-sm transition-opacity"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            ['all', 'الكل', 'All', false],
            ['verified', 'طلب موثّق', 'Verified', false],
            ['public', 'تعليقات عامة', 'Comments', false],
            ['5', '5', '5', true],
            ['4', '4', '4', true],
            ['3', '3', '3', true],
            ['2', '2', '2', true],
            ['1', '1', '1', true],
          ] as const
        ).map(([id, ar, en, isStar]) => {
          const active = filter === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`shrink-0 h-9 px-3.5 rounded-full text-xs font-extrabold transition-colors inline-flex items-center gap-1 ${
                active
                  ? 'bg-main text-card'
                  : 'bg-surface text-sub hover:bg-surface-2 hover:text-main'
              }`}
              style={
                active
                  ? { backgroundColor: 'var(--text)', color: 'var(--card)' }
                  : undefined
              }
            >
              <span>{locale === 'en' ? en : ar}</span>
              {isStar && <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />}
            </button>
          );
        })}
      </div>

      {/* Reviews & Comments List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-28 rounded-3xl bg-surface animate-pulse" />
          ))}
        </div>
      ) : orderReviews.length === 0 && publicReviews.length === 0 ? (
        <div className="p-10 rounded-3xl bg-surface text-center space-y-2">
          <MessageSquare className="w-7 h-7 text-muted mx-auto" />
          <div className="text-sm font-extrabold text-main">
            {locale === 'en' ? 'No reviews or comments yet' : 'لا توجد تقييمات أو تعليقات بعد'}
          </div>
          <p className="text-xs text-sub">
            {locale === 'en'
              ? 'Be the first to share your experience or ask a question!'
              : 'كن أول من يشارك تجربته أو يطرح استفساراً.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Verified Order Reviews */}
          {orderReviews.map((r) => {
            const initial = (r.customer_name || 'ع').trim()[0]?.toUpperCase() || 'ع';
            return (
              <article key={r.id} className="p-4 sm:p-5 rounded-3xl bg-card border border-subtle space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-full font-extrabold text-sm flex items-center justify-center shrink-0 ${pickAvatarTone(
                        r.customer_name || ''
                      )}`}
                    >
                      {initial}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-sm text-main truncate">
                          {r.customer_name}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 text-[10px] font-extrabold">
                          <CheckCircle2 className="w-3 h-3" />
                          {locale === 'en' ? 'Verified Order' : 'طلب موثّق'}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        {renderStars(Number(r.overall_rating || 0))}
                        <span className="text-[11px] text-muted">
                          {fmtRelativeDate(r.created_at, locale)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {r.restaurant_comment && (
                  <p className="text-sm text-main leading-relaxed">{r.restaurant_comment}</p>
                )}

                {r.merchant_reply && (
                  <div className="p-3.5 rounded-2xl bg-emerald-500/8 border border-emerald-500/20 space-y-1 text-xs">
                    <div className="font-extrabold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                      <Store className="w-3.5 h-3.5" />
                      <span>{locale === 'en' ? 'Store Reply' : 'رد المتجر الرسمي'}</span>
                    </div>
                    <p className="text-sub leading-relaxed">{r.merchant_reply}</p>
                  </div>
                )}

                {r.supervisor_reply && (
                  <div className="p-3.5 rounded-2xl bg-brand-soft/60 border border-[#D70F64]/20 space-y-1 text-xs">
                    <div className="font-extrabold text-brand flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{locale === 'en' ? 'Nawlny Management' : 'إدارة ناولني'}</span>
                    </div>
                    <p className="text-sub leading-relaxed">{r.supervisor_reply}</p>
                  </div>
                )}

                {renderRepliesThread(r.id, r.replies)}

                <div className="pt-1 flex items-center gap-4 text-xs font-bold">
                  {isAuthenticated && (
                    <button
                      type="button"
                      onClick={() => setReplyOpenId(replyOpenId === r.id ? null : r.id)}
                      className="text-sub hover:text-brand transition-colors"
                    >
                      {locale === 'en' ? 'Reply' : 'رد'}
                    </button>
                  )}
                  {isAuthenticated && (
                    <button
                      type="button"
                      onClick={() =>
                        setReportTarget(
                          reportTarget?.id === r.id ? null : { kind: 'order_review', id: r.id }
                        )
                      }
                      className="text-muted hover:text-red-500 inline-flex items-center gap-1 transition-colors"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>{locale === 'en' ? 'Report' : 'إبلاغ'}</span>
                    </button>
                  )}
                </div>

                {renderReportPicker('order_review', r.id)}

                {replyOpenId === r.id && (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleReplySubmit('order_review', r.id);
                        }
                      }}
                      placeholder={locale === 'en' ? 'Write a reply...' : 'اكتب ردك...'}
                      className="flex-1 h-10 px-3.5 rounded-xl bg-surface border border-subtle focus:border-[#D70F64] text-xs text-main outline-none"
                    />
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => void handleReplySubmit('order_review', r.id)}
                      className="h-10 px-3.5 rounded-xl bg-brand text-white text-xs font-extrabold inline-flex items-center gap-1"
                    >
                      {busyId === r.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </article>
            );
          })}

          {/* Public Comments & Product Reviews */}
          {publicReviews.map((r) => {
            const initial = (r.customer_name || 'ع').trim()[0]?.toUpperCase() || 'ع';
            return (
              <article key={r.id} className="p-4 sm:p-5 rounded-3xl bg-card border border-subtle space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-full font-extrabold text-sm flex items-center justify-center shrink-0 ${pickAvatarTone(
                        r.customer_name || ''
                      )}`}
                    >
                      {initial}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-sm text-main truncate">
                          {r.customer_name}
                        </span>
                        {r.is_verified ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 text-[10px] font-extrabold">
                            <CheckCircle2 className="w-3 h-3" />
                            {locale === 'en' ? 'Verified' : 'طلب موثّق'}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-surface text-muted text-[10px] font-bold">
                            {locale === 'en' ? 'Public comment' : 'تعليق عام'}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        {r.is_verified && r.rating ? renderStars(r.rating) : null}
                        <span className="text-[11px] text-muted">
                          {fmtRelativeDate(r.created_at, locale)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {r.comment && <p className="text-sm text-main leading-relaxed">{r.comment}</p>}

                {renderRepliesThread(r.id, r.replies)}

                <div className="pt-1 flex items-center gap-4 text-xs font-bold flex-wrap">
                  {isAuthenticated && (
                    <button
                      type="button"
                      onClick={() => setReplyOpenId(replyOpenId === r.id ? null : r.id)}
                      className="text-sub hover:text-brand transition-colors"
                    >
                      {locale === 'en' ? 'Reply' : 'رد'}
                    </button>
                  )}
                  {r.can_delete ? (
                    confirmDeleteId === r.id ? (
                      <div className="inline-flex items-center gap-2">
                        <span className="text-red-600 dark:text-red-400">
                          {locale === 'en' ? 'Delete?' : 'تأكيد الحذف؟'}
                        </span>
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => void handleDeletePublic(r.id)}
                          className="px-2.5 py-0.5 rounded-lg bg-red-600 text-white text-[11px] font-extrabold"
                        >
                          {locale === 'en' ? 'Yes' : 'نعم'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-sub hover:text-main"
                        >
                          {locale === 'en' ? 'Cancel' : 'إلغاء'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(r.id)}
                        className="text-muted hover:text-red-500 inline-flex items-center gap-1 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{locale === 'en' ? 'Delete' : 'حذف'}</span>
                      </button>
                    )
                  ) : isAuthenticated ? (
                    <button
                      type="button"
                      onClick={() =>
                        setReportTarget(
                          reportTarget?.id === r.id ? null : { kind: 'product_review', id: r.id }
                        )
                      }
                      className="text-muted hover:text-red-500 inline-flex items-center gap-1 transition-colors"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>{locale === 'en' ? 'Report' : 'إبلاغ'}</span>
                    </button>
                  ) : null}
                </div>

                {renderReportPicker('product_review', r.id)}

                {replyOpenId === r.id && (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleReplySubmit('product_review', r.id);
                        }
                      }}
                      placeholder={locale === 'en' ? 'Write a reply...' : 'اكتب ردك...'}
                      className="flex-1 h-10 px-3.5 rounded-xl bg-surface border border-subtle focus:border-[#D70F64] text-xs text-main outline-none"
                    />
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => void handleReplySubmit('product_review', r.id)}
                      className="h-10 px-3.5 rounded-xl bg-brand text-white text-xs font-extrabold inline-flex items-center gap-1"
                    >
                      {busyId === r.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
