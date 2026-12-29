'use client';

import React, { useState } from 'react';
import { Bike, CheckCircle2, Loader2, Star, Store } from 'lucide-react';
import { toast } from 'sonner';
import { reviewService } from '@/services/reviewService';
import { useT } from '@/store/uiStore';

interface OrderRatingCardProps {
  orderId: string;
  restaurantName: string;
  hasDriver?: boolean;
}

const SENTIMENTS_AR: Record<number, string> = {
  1: 'سيئ جداً',
  2: 'أقل من المتوقع',
  3: 'جيد',
  4: 'ممتاز',
  5: 'تجربة رائعة!',
};

const SENTIMENTS_EN: Record<number, string> = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Great',
  5: 'Awesome!',
};

const QUICK_TAGS_AR = ['طعم رائع', 'تغليف ممتاز', 'توصيل سريع', 'كابتن محترم', 'كمية مشبعة'];
const QUICK_TAGS_EN = ['Great taste', 'Clean packaging', 'Fast delivery', 'Polite captain', 'Good portion'];

export function OrderRatingCard({ orderId, restaurantName, hasDriver = true }: OrderRatingCardProps) {
  const { locale } = useT();
  const [foodRating, setFoodRating] = useState(5);
  const [packagingRating, setPackagingRating] = useState(5);
  const [speedRating, setSpeedRating] = useState(5);
  const [driverRating, setDriverRating] = useState(5);
  const [storeComment, setStoreComment] = useState('');
  const [driverComment, setDriverComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const tags = locale === 'en' ? QUICK_TAGS_EN : QUICK_TAGS_AR;

  const StarRow = ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: number;
    onChange: (n: number) => void;
  }) => (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-xs font-extrabold text-main">{label}</div>
        <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
          {locale === 'en' ? SENTIMENTS_EN[value] : SENTIMENTS_AR[value]}
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            aria-label={`${label}: ${n}`}
            className="p-0.5 transition-transform hover:scale-110 active:scale-95"
          >
            <Star
              className={`w-6 h-6 ${
                n <= value ? 'text-amber-400 fill-amber-400' : 'text-zinc-300 dark:text-zinc-600'
              }`}
            />
          </button>
        ))}
      </div>
    </div>
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    const res = await reviewService.submitOrderReview(orderId, {
      food_rating: foodRating,
      packaging_rating: packagingRating,
      restaurant_comment: storeComment.trim(),
      delivery_speed_rating: speedRating,
      driver_rating: driverRating,
      driver_comment: driverComment.trim(),
    });
    setSubmitting(false);

    if (res.status >= 200 && res.status < 300) {
      setSubmitted(true);
      toast.success(
        locale === 'en'
          ? 'Thank you! Your verified review is now live.'
          : 'شكراً لك! تم نشر تقييمك الموثّق بنجاح.'
      );
    } else if (res.error && res.error.includes('مسبقاً')) {
      setSubmitted(true);
      toast.info(res.error);
    } else {
      toast.error(res.error || (locale === 'en' ? 'Could not submit review' : 'تعذر إرسال التقييم'));
    }
  };

  if (submitted) {
    return (
      <div className="p-5 rounded-3xl bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-3">
        <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
        <div>
          <div className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
            {locale === 'en' ? 'Verified review submitted!' : 'تم استلام تقييمك الموثّق بنجاح!'}
          </div>
          <p className="text-xs text-sub mt-0.5">
            {locale === 'en'
              ? 'Your feedback helps other customers and improves service quality.'
              : 'رأيك يساعد العملاء الآخرين ويرفع جودة الخدمة في ناولني.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="p-5 rounded-3xl bg-card border border-subtle space-y-4">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-brand">
          <Store className="w-4 h-4" />
          <span>{locale === 'en' ? 'Rate your delivered order' : 'قيّم تجربتك مع هذا الطلب'}</span>
        </div>
        <h2 className="text-base font-extrabold text-main">{restaurantName}</h2>
      </div>

      <div className="space-y-3 p-4 rounded-2xl bg-surface">
        <StarRow
          label={locale === 'en' ? 'Quality & taste' : 'الجودة والطعم'}
          value={foodRating}
          onChange={setFoodRating}
        />
        <div className="border-t border-subtle pt-3">
          <StarRow
            label={locale === 'en' ? 'Packaging' : 'التغليف والنظافة'}
            value={packagingRating}
            onChange={setPackagingRating}
          />
        </div>
        {hasDriver && (
          <>
            <div className="border-t border-subtle pt-3">
              <StarRow
                label={locale === 'en' ? 'Delivery speed' : 'سرعة التوصيل'}
                value={speedRating}
                onChange={setSpeedRating}
              />
            </div>
            <div className="border-t border-subtle pt-3">
              <div className="flex items-center gap-1.5 mb-1 text-[11px] font-bold text-sub">
                <Bike className="w-3.5 h-3.5 text-brand" />
                <span>{locale === 'en' ? 'Delivery captain' : 'تقييم الكابتن'}</span>
              </div>
              <StarRow
                label={locale === 'en' ? 'Captain attitude' : 'التعامل والالتزام'}
                value={driverRating}
                onChange={setDriverRating}
              />
            </div>
          </>
        )}
      </div>

      {/* Quick tags */}
      <div className="flex flex-wrap gap-1.5">
        {tags.map((tag) => {
          const active = storeComment.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              onClick={() =>
                setStoreComment((prev) =>
                  prev.includes(tag) ? prev : prev.trim() ? `${prev.trim()}، ${tag}` : tag
                )
              }
              className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                active
                  ? 'border-[#D70F64] bg-brand-soft text-brand'
                  : 'border-subtle bg-surface text-sub hover:text-main'
              }`}
            >
              + {tag}
            </button>
          );
        })}
      </div>

      <textarea
        rows={2}
        value={storeComment}
        onChange={(e) => setStoreComment(e.target.value)}
        placeholder={
          locale === 'en'
            ? 'Write a comment about the store (optional)...'
            : 'اكتب تعليقك عن المتجر والمنتجات (اختياري)...'
        }
        className="w-full rounded-2xl bg-surface border border-subtle focus:border-[#D70F64] px-4 py-3 text-sm text-main outline-none resize-none"
      />

      {hasDriver && (
        <input
          value={driverComment}
          onChange={(e) => setDriverComment(e.target.value)}
          placeholder={
            locale === 'en'
              ? 'Note about the captain (optional)...'
              : 'ملاحظة عن الكابتن (اختياري)...'
          }
          className="w-full h-11 rounded-2xl bg-surface border border-subtle focus:border-[#D70F64] px-4 text-sm text-main outline-none"
        />
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full h-12 rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-opacity"
      >
        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Star className="w-4 h-4 fill-white" />}
        <span>{locale === 'en' ? 'Publish verified review' : 'نشر التقييم الموثّق'}</span>
      </button>
    </form>
  );
}
