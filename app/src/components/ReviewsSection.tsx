import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  Star,
  Flag,
  Trash2,
  Send,
  CheckCircle2,
  MessageSquare,
  Store,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
} from 'lucide-react-native';
import { useTheme } from '../hooks/use-theme';
import { api } from '../services/api';
import { useAuthStore } from '../store/authStore';

interface ReviewsSectionProps {
  targetType: 'restaurant' | 'item';
  targetId: string;
  onSummaryLoaded?: (summary: { rating: number; rating_count: number; comments_count?: number }) => void;
}

const STAR_SENTIMENTS: Record<number, string> = {
  1: 'تجربة سيئة جداً',
  2: 'أقل من المتوقع',
  3: 'جيد ومقبول',
  4: 'ممتاز جداً',
  5: 'تجربة رائعة!',
};

const POSITIVE_TAGS = ['طعم رائع', 'تغليف ممتاز', 'توصيل سريع', 'كمية مشبعة', 'سعر مناسب'];
const NEGATIVE_TAGS = ['تأخر التوصيل', 'الأكل وصل بارداً', 'التغليف يحتاج تحسين', 'جودة أقل من المتوقع'];

const REPORT_REASONS = [
  { code: 'ABUSE', label: 'ألفاظ مسيئة' },
  { code: 'FAKE', label: 'معلومات مضللة' },
  { code: 'SPAM', label: 'محتوى مزعج / إعلاني' },
] as const;

const AVATAR_TONES = [
  { bg: 'rgba(215, 15, 100, 0.12)', fg: '#D70F64' },
  { bg: 'rgba(217, 119, 6, 0.14)', fg: '#B45309' },
  { bg: 'rgba(5, 150, 105, 0.14)', fg: '#047857' },
  { bg: 'rgba(2, 132, 199, 0.14)', fg: '#0369A1' },
  { bg: 'rgba(124, 58, 237, 0.14)', fg: '#6D28D9' },
];

function pickAvatarTone(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

function fmtRelativeDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return 'الآن';
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `منذ ${diffHr} س`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `منذ ${diffDay} يوم`;
  return d.toLocaleDateString('ar-EG', { month: 'short', day: 'numeric', year: 'numeric' });
}

export const ReviewsSection: React.FC<ReviewsSectionProps> = ({
  targetType,
  targetId,
  onSummaryLoaded,
}) => {
  const theme = useTheme();
  const router = useRouter();
  const isAuthenticated = useAuthStore((s) => Boolean(s.isAuthenticated));
  const [filter, setFilter] = useState<'all' | 'verified' | 'public' | '5' | '4' | '3' | '2' | '1'>('all');
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<any>({
    rating: 0,
    rating_count: 0,
    comments_count: 0,
    histogram: {},
    can_rate: false,
  });
  const [orderReviews, setOrderReviews] = useState<any[]>([]);
  const [publicReviews, setPublicReviews] = useState<any[]>([]);

  const [commentText, setCommentText] = useState('');
  const [selectedStars, setSelectedStars] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);

  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [expandedThreads, setExpandedThreads] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{ kind: 'order_review' | 'product_review'; id: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
    };
  }, []);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const endpoint =
        targetType === 'restaurant'
          ? `/api/v1/reviews/customer/restaurants/${targetId}/reviews/?filter=${filter}`
          : `/api/v1/reviews/customer/items/${targetId}/reviews/?filter=${filter}`;
      const res = await api.get<any>(endpoint);
      if (res.data) {
        const s = res.data.summary || {
          rating: 0,
          rating_count: 0,
          comments_count: 0,
          histogram: {},
          can_rate: false,
        };
        setSummary(s);
        onSummaryLoaded?.({
          rating: Number(s.rating || 0),
          rating_count: Number(s.rating_count || 0),
          comments_count: Number(s.comments_count || 0),
        });
        if (targetType === 'restaurant') {
          setOrderReviews(res.data.order_reviews || []);
          setPublicReviews(res.data.public_comments || []);
        } else {
          setOrderReviews([]);
          setPublicReviews(res.data.reviews || []);
        }
      }
    } catch {
      // silent fallback
    } finally {
      setLoading(false);
    }
  }, [targetType, targetId, filter, onSummaryLoaded]);

  useEffect(() => {
    if (targetId) void load();
  }, [targetId, load]);

  const canRate = targetType === 'item' && Boolean(summary.can_rate);
  const quickTags = selectedStars > 0 && selectedStars <= 2 ? NEGATIVE_TAGS : POSITIVE_TAGS;

  const appendQuickTag = (tag: string) => {
    setCommentText((prev) => {
      const clean = prev.trim();
      if (clean.includes(tag)) return prev;
      return clean ? `${clean}، ${tag}` : tag;
    });
  };

  const handleSubmit = async () => {
    if (!isAuthenticated) {
      showNotice('err', 'يرجى تسجيل الدخول لإضافة تقييم أو تعليق.');
      return;
    }
    const text = commentText.trim();
    if (canRate && selectedStars === 0 && !text) {
      showNotice('err', 'يرجى اختيار عدد النجوم أو كتابة تعليق.');
      return;
    }
    if (!canRate && !text) {
      showNotice('err', 'يرجى كتابة تعليقك أو سؤالك أولاً.');
      return;
    }
    setSubmitting(true);
    try {
      const endpoint =
        targetType === 'restaurant'
          ? `/api/v1/reviews/customer/restaurants/${targetId}/comments/`
          : `/api/v1/reviews/customer/items/${targetId}/reviews/`;
      const payload =
        targetType === 'restaurant'
          ? { comment: text }
          : { comment: text, ...(canRate && selectedStars > 0 ? { rating: selectedStars } : {}) };
      const res = await api.post<any>(endpoint, payload);
      if (res.error) {
        showNotice('err', res.error);
      } else {
        setCommentText('');
        setSelectedStars(0);
        showNotice('ok', 'تم النشر بنجاح — شكراً لمشاركتك!');
        await load();
      }
    } catch (e: any) {
      showNotice('err', e?.message || 'حدث خطأ أثناء النشر.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReply = async (kind: 'order_review' | 'product_review', id: string) => {
    if (!isAuthenticated) {
      showNotice('err', 'يرجى تسجيل الدخول لإضافة رد.');
      return;
    }
    const body = replyText.trim();
    if (!body) return;
    setBusyId(id);
    try {
      const payload = kind === 'order_review' ? { order_review_id: id, body } : { product_review_id: id, body };
      const res = await api.post<any>('/api/v1/reviews/replies/', payload);
      if (!res.error) {
        setReplyText('');
        setReplyOpenId(null);
        showNotice('ok', 'تم نشر ردك بنجاح.');
        await load();
      } else {
        showNotice('err', res.error);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePublic = async (id: string) => {
    setBusyId(id);
    try {
      const res = await api.delete(`/api/v1/reviews/customer/public/${id}/`);
      setConfirmDeleteId(null);
      if (!res.error) {
        showNotice('ok', 'تم حذف التعليق.');
        await load();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleReport = async (reason: string) => {
    if (!reportTarget) return;
    const { kind, id } = reportTarget;
    setBusyId(id);
    try {
      const payload =
        kind === 'order_review'
          ? { order_review_id: id, reason, details: 'بلاغ من العميل' }
          : { product_review_id: id, reason, details: 'بلاغ من العميل' };
      const res = await api.post<any>('/api/v1/reviews/reports/', payload);
      setReportTarget(null);
      if (!res.error) {
        showNotice('ok', 'تم استلام البلاغ وسيراجعه فريق ناولني قريباً.');
      } else {
        showNotice('err', res.error);
      }
    } finally {
      setBusyId(null);
    }
  };

  const totalVerified = Number(summary.rating_count || 0);
  const avgRating = Number(summary.rating || 0);
  const hist = summary.histogram || {};

  const renderStarsRow = (count: number, size = 12) => (
    <View style={styles.starsInline}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={size}
          color={n <= Math.round(count) ? '#F59E0B' : theme.isDark ? '#334155' : '#E2E8F0'}
          fill={n <= Math.round(count) ? '#F59E0B' : 'transparent'}
        />
      ))}
    </View>
  );

  const renderReplies = (parentId: string, replies: any[]) => {
    if (!replies || replies.length === 0) return null;
    const expanded = Boolean(expandedThreads[parentId]);
    const visible = expanded || replies.length <= 2 ? replies : replies.slice(0, 2);

    return (
      <View style={[styles.repliesWrap, { borderStartColor: theme.borderSubtle }]}>
        {visible.map((rp) => {
          const isMerchant = rp.author_role === 'MERCHANT';
          const isAdmin = rp.author_role === 'SUPERVISOR' || rp.author_role === 'ADMIN';
          return (
            <View
              key={rp.id}
              style={[
                styles.replyBubble,
                {
                  backgroundColor: isAdmin
                    ? `${theme.primary}12`
                    : isMerchant
                    ? 'rgba(5, 150, 105, 0.08)'
                    : theme.surfaceSecondary,
                  borderColor: isAdmin
                    ? `${theme.primary}2E`
                    : isMerchant
                    ? 'rgba(5, 150, 105, 0.24)'
                    : 'transparent',
                },
              ]}
            >
              <View style={styles.replyHeader}>
                {isAdmin ? (
                  <ShieldCheck size={13} color={theme.primary} />
                ) : isMerchant ? (
                  <Store size={13} color="#059669" />
                ) : null}
                <Text
                  style={[
                    styles.replyAuthor,
                    { color: isAdmin ? theme.primary : isMerchant ? '#059669' : theme.text },
                  ]}
                >
                  {rp.author_name}
                </Text>
                {(isMerchant || isAdmin) ? (
                  <Text style={[styles.replyRole, { color: theme.textMuted }]}>• {rp.role_label}</Text>
                ) : null}
                <Text style={[styles.dateText, { color: theme.textMuted }]}>{fmtRelativeDate(rp.created_at)}</Text>
              </View>
              <Text style={[styles.replyBody, { color: theme.textSecondary }]}>{rp.body}</Text>
            </View>
          );
        })}

        {replies.length > 2 && (
          <TouchableOpacity
            onPress={() => setExpandedThreads((p) => ({ ...p, [parentId]: !p[parentId] }))}
            style={styles.expandThreadBtn}
          >
            {expanded ? (
              <ChevronUp size={14} color={theme.primary} />
            ) : (
              <ChevronDown size={14} color={theme.primary} />
            )}
            <Text style={[styles.expandThreadText, { color: theme.primary }]}>
              {expanded ? 'إخفاء باقي الردود' : `عرض ${replies.length - 2} ردود إضافية`}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const renderReportPicker = (kind: 'order_review' | 'product_review', id: string) => {
    if (!reportTarget || reportTarget.id !== id || reportTarget.kind !== kind) return null;
    return (
      <View style={[styles.reportPicker, { backgroundColor: theme.surfaceSecondary, borderColor: theme.borderSubtle }]}>
        <View style={styles.reportHeader}>
          <Text style={[styles.reportTitle, { color: theme.text }]}>ما سبب الإبلاغ؟</Text>
          <TouchableOpacity onPress={() => setReportTarget(null)}>
            <Text style={[styles.cancelText, { color: theme.textMuted }]}>إلغاء</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.quickTagsWrap}>
          {REPORT_REASONS.map((r) => (
            <TouchableOpacity
              key={r.code}
              disabled={busyId === id}
              onPress={() => void handleReport(r.code)}
              style={[styles.reportPill, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}
            >
              <Text style={[styles.reportPillText, { color: theme.text }]}>{r.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.section, { borderTopColor: theme.borderSubtle }]}>
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          {targetType === 'restaurant' ? 'التقييمات والتعليقات' : 'تقييمات وأسئلة المنتج'}
        </Text>
        {totalVerified > 0 && (
          <View style={styles.verifiedSummaryPill}>
            <CheckCircle2 size={12} color="#059669" />
            <Text style={styles.verifiedSummaryText}>{totalVerified} تقييم موثّق</Text>
          </View>
        )}
      </View>

      {notice ? (
        <View
          style={[
            styles.noticeBanner,
            {
              backgroundColor: notice.type === 'ok' ? 'rgba(5,150,105,0.12)' : 'rgba(220,38,38,0.12)',
              borderColor: notice.type === 'ok' ? 'rgba(5,150,105,0.3)' : 'rgba(220,38,38,0.3)',
            },
          ]}
        >
          <Text
            style={[
              styles.noticeText,
              { color: notice.type === 'ok' ? '#047857' : '#DC2626' },
            ]}
          >
            {notice.text}
          </Text>
        </View>
      ) : null}

      {/* Summary + Warm Gold 5-to-1 distribution bars */}
      <View style={[styles.summaryBox, { backgroundColor: theme.surfaceSecondary }]}>
        <View style={styles.summaryScoreCol}>
          {totalVerified > 0 ? (
            <>
              <Text style={[styles.bigScore, { color: theme.text }]}>{avgRating.toFixed(1)}</Text>
              {renderStarsRow(avgRating, 13)}
              <Text style={[styles.countText, { color: theme.textSecondary }]}>
                {totalVerified} تقييم موثّق
              </Text>
            </>
          ) : (
            <>
              <View
                style={[
                  styles.newPill,
                  { backgroundColor: theme.card, borderColor: theme.border },
                ]}
              >
                <Text style={[styles.newPillText, { color: theme.text }]}>جديد</Text>
              </View>
              <Text style={[styles.countText, { color: theme.textSecondary, textAlign: 'center' }]}>
                لا توجد تقييمات موثّقة بعد
              </Text>
            </>
          )}
        </View>

        <View style={styles.barsCol}>
          {[5, 4, 3, 2, 1].map((s) => {
            const c = Number(hist[String(s)] || 0);
            const pct = totalVerified > 0 ? Math.round((c / totalVerified) * 100) : 0;
            const active = filter === String(s);
            return (
              <TouchableOpacity
                key={s}
                style={[styles.barRow, active && { backgroundColor: 'rgba(245, 158, 11, 0.14)', borderRadius: 8 }]}
                activeOpacity={0.7}
                onPress={() => setFilter(active ? 'all' : (String(s) as any))}
              >
                <Text style={[styles.barLabel, { color: theme.text }]}>{s}</Text>
                <Star size={10} color="#F59E0B" fill="#F59E0B" />
                <View style={[styles.barTrack, { backgroundColor: theme.isDark ? '#334155' : '#E2E8F0' }]}>
                  <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: '#F59E0B' }]} />
                </View>
                <Text style={[styles.barCount, { color: theme.textMuted }]}>{pct}%</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Interactive Composer */}
      <View style={[styles.composer, { borderColor: theme.borderSubtle, backgroundColor: theme.card }]}>
        {!isAuthenticated ? (
          <View style={styles.guestPromptRow}>
            <Text style={[styles.guestPromptText, { color: theme.textSecondary }]}>
              سجّل دخولك لمشاركة رأيك أو طرح سؤال
            </Text>
            <TouchableOpacity
              onPress={() => router.push('/auth/login' as any)}
              style={[styles.guestLoginBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={styles.guestLoginText}>تسجيل الدخول</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {canRate ? (
              <View style={styles.starPickerBlock}>
                <View style={styles.starPickerRow}>
                  <Text style={[styles.composerHint, { color: theme.text }]}>قيّم مشترياتك (طلب موثّق):</Text>
                  <View style={styles.starsInline}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <TouchableOpacity key={n} onPress={() => setSelectedStars(n)} hitSlop={4}>
                        <Star
                          size={24}
                          color={n <= selectedStars ? '#F59E0B' : theme.textMuted}
                          fill={n <= selectedStars ? '#F59E0B' : 'transparent'}
                        />
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                {selectedStars > 0 ? (
                  <Text style={styles.sentimentLabel}>{STAR_SENTIMENTS[selectedStars]}</Text>
                ) : null}
              </View>
            ) : (
              <Text style={[styles.composerNote, { color: theme.textMuted }]}>
                {targetType === 'restaurant'
                  ? 'تعليق أو سؤال عام (تقييم النجوم الموثّق يُفتح بعد استلام الطلب)'
                  : 'سؤال أو تعليق عام (تقييم النجوم متاح للمشترين الموثّقين فقط)'}
              </Text>
            )}

            {/* Quick 1-Tap Sentiment Chips */}
            <View style={styles.quickTagsWrap}>
              {quickTags.map((tag) => {
                const active = commentText.includes(tag);
                return (
                  <TouchableOpacity
                    key={tag}
                    onPress={() => appendQuickTag(tag)}
                    style={[
                      styles.quickTagChip,
                      {
                        backgroundColor: active ? `${theme.primary}15` : theme.surfaceSecondary,
                        borderColor: active ? theme.primary : theme.borderSubtle,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.quickTagText,
                        { color: active ? theme.primary : theme.textSecondary },
                      ]}
                    >
                      + {tag}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.inputRow}>
              <TextInput
                value={commentText}
                onChangeText={setCommentText}
                placeholder={
                  canRate
                    ? 'شاركنا رأيك في المنتج بكل شفافية...'
                    : 'اكتب تعليقك أو استفسارك...'
                }
                placeholderTextColor={theme.textMuted}
                multiline
                style={[styles.input, { color: theme.text, backgroundColor: theme.surfaceSecondary }]}
              />
              <TouchableOpacity
                onPress={handleSubmit}
                disabled={submitting}
                activeOpacity={0.85}
                style={[styles.sendBtn, { backgroundColor: theme.primary, opacity: submitting ? 0.6 : 1 }]}
              >
                {submitting ? <ActivityIndicator size="small" color="#FFF" /> : <Send size={16} color="#FFF" />}
              </TouchableOpacity>
            </View>
          </>
        )}
      </View>

      {/* Filter Chips */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
        {[
          { id: 'all', label: 'الكل', isStar: false },
          { id: 'verified', label: 'موثّق', isStar: false },
          { id: 'public', label: 'تعليقات عامة', isStar: false },
          { id: '5', label: '5', isStar: true },
          { id: '4', label: '4', isStar: true },
          { id: '3', label: '3', isStar: true },
          { id: '2', label: '2', isStar: true },
          { id: '1', label: '1', isStar: true },
        ].map((chip) => {
          const active = filter === chip.id;
          return (
            <TouchableOpacity
              key={chip.id}
              onPress={() => setFilter(chip.id as any)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? theme.text : theme.surfaceSecondary,
                },
              ]}
            >
              <Text style={[styles.chipText, { color: active ? theme.card : theme.textSecondary }]}>
                {chip.label}
              </Text>
              {chip.isStar && <Star size={12} color="#F59E0B" fill="#F59E0B" />}
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* List */}
      {loading ? (
        <ActivityIndicator style={{ marginVertical: 20 }} color={theme.primary} />
      ) : orderReviews.length === 0 && publicReviews.length === 0 ? (
        <View style={styles.emptyBox}>
          <MessageSquare size={22} color={theme.textMuted} />
          <Text style={[styles.emptyText, { color: theme.textMuted }]}>
            لا توجد تقييمات أو تعليقات بعد — كن أول من يشارك تجربته
          </Text>
        </View>
      ) : (
        <View>
          {orderReviews.map((r) => {
            const tone = pickAvatarTone(r.customer_name || '');
            const initial = (r.customer_name || 'ع').trim()[0]?.toUpperCase() || 'ع';
            return (
              <View key={r.id} style={[styles.reviewCard, { borderBottomColor: theme.borderSubtle }]}>
                <View style={styles.reviewHeader}>
                  <View style={styles.reviewAuthorRow}>
                    <View style={[styles.avatarCircle, { backgroundColor: tone.bg }]}>
                      <Text style={[styles.avatarLetter, { color: tone.fg }]}>{initial}</Text>
                    </View>
                    <View style={styles.reviewMetaCol}>
                      <View style={styles.reviewMetaLeft}>
                        <Text style={[styles.reviewerName, { color: theme.text }]}>{r.customer_name}</Text>
                        <View style={styles.verifiedPill}>
                          <CheckCircle2 size={10} color="#059669" />
                          <Text style={styles.verifiedText}>طلب موثّق</Text>
                        </View>
                      </View>
                      <View style={styles.starsAndDateRow}>
                        {renderStarsRow(Number(r.overall_rating || 0), 12)}
                        <Text style={[styles.dateText, { color: theme.textMuted }]}>
                          {fmtRelativeDate(r.created_at)}
                        </Text>
                      </View>
                    </View>
                  </View>
                </View>

                {r.restaurant_comment ? (
                  <Text style={[styles.reviewBody, { color: theme.text }]}>{r.restaurant_comment}</Text>
                ) : null}

                {r.merchant_reply ? (
                  <View style={[styles.officialReplyCard, { backgroundColor: 'rgba(5,150,105,0.08)', borderColor: 'rgba(5,150,105,0.22)' }]}>
                    <View style={styles.replyHeader}>
                      <Store size={13} color="#059669" />
                      <Text style={[styles.replyAuthor, { color: '#059669' }]}>رد المتجر الرسمي</Text>
                    </View>
                    <Text style={[styles.replyBody, { color: theme.textSecondary }]}>{r.merchant_reply}</Text>
                  </View>
                ) : null}
                {r.supervisor_reply ? (
                  <View style={[styles.officialReplyCard, { backgroundColor: `${theme.primary}12`, borderColor: `${theme.primary}2E` }]}>
                    <View style={styles.replyHeader}>
                      <ShieldCheck size={13} color={theme.primary} />
                      <Text style={[styles.replyAuthor, { color: theme.primary }]}>إدارة ناولني</Text>
                    </View>
                    <Text style={[styles.replyBody, { color: theme.textSecondary }]}>{r.supervisor_reply}</Text>
                  </View>
                ) : null}

                {renderReplies(r.id, r.replies)}

                {isAuthenticated && (
                  <View style={styles.reviewActions}>
                    <TouchableOpacity onPress={() => setReplyOpenId(replyOpenId === r.id ? null : r.id)}>
                      <Text style={[styles.actionLink, { color: theme.textSecondary }]}>رد</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() =>
                        setReportTarget(
                          reportTarget?.id === r.id ? null : { kind: 'order_review', id: r.id }
                        )
                      }
                      style={styles.iconAction}
                    >
                      <Flag size={12} color={theme.textMuted} />
                      <Text style={[styles.actionLink, { color: theme.textMuted }]}>إبلاغ</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {renderReportPicker('order_review', r.id)}

                {replyOpenId === r.id && (
                  <View style={styles.replyInputRow}>
                    <TextInput
                      value={replyText}
                      onChangeText={setReplyText}
                      placeholder="اكتب ردك..."
                      placeholderTextColor={theme.textMuted}
                      style={[styles.replyInput, { color: theme.text, backgroundColor: theme.surfaceSecondary }]}
                    />
                    <TouchableOpacity
                      onPress={() => void handleReply('order_review', r.id)}
                      disabled={busyId === r.id}
                      style={[styles.replySendBtn, { backgroundColor: theme.primary }]}
                    >
                      <Send size={13} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })}

          {publicReviews.map((r) => {
            const tone = pickAvatarTone(r.customer_name || '');
            const initial = (r.customer_name || 'ع').trim()[0]?.toUpperCase() || 'ع';
            return (
              <View key={r.id} style={[styles.reviewCard, { borderBottomColor: theme.borderSubtle }]}>
                <View style={styles.reviewHeader}>
                  <View style={styles.reviewAuthorRow}>
                    <View style={[styles.avatarCircle, { backgroundColor: tone.bg }]}>
                      <Text style={[styles.avatarLetter, { color: tone.fg }]}>{initial}</Text>
                    </View>
                    <View style={styles.reviewMetaCol}>
                      <View style={styles.reviewMetaLeft}>
                        <Text style={[styles.reviewerName, { color: theme.text }]}>{r.customer_name}</Text>
                        {r.is_verified ? (
                          <View style={styles.verifiedPill}>
                            <CheckCircle2 size={10} color="#059669" />
                            <Text style={styles.verifiedText}>طلب موثّق</Text>
                          </View>
                        ) : (
                          <Text style={[styles.publicTag, { color: theme.textMuted }]}>تعليق عام</Text>
                        )}
                      </View>
                      <View style={styles.starsAndDateRow}>
                        {r.is_verified && r.rating ? renderStarsRow(r.rating, 12) : null}
                        <Text style={[styles.dateText, { color: theme.textMuted }]}>
                          {fmtRelativeDate(r.created_at)}
                        </Text>
                      </View>
                    </View>
                  </View>
                </View>

                {r.comment ? <Text style={[styles.reviewBody, { color: theme.text }]}>{r.comment}</Text> : null}

                {renderReplies(r.id, r.replies)}

                {isAuthenticated && (
                  <View style={styles.reviewActions}>
                    <TouchableOpacity onPress={() => setReplyOpenId(replyOpenId === r.id ? null : r.id)}>
                      <Text style={[styles.actionLink, { color: theme.textSecondary }]}>رد</Text>
                    </TouchableOpacity>
                    {r.can_delete ? (
                      confirmDeleteId === r.id ? (
                        <View style={styles.confirmDeleteRow}>
                          <Text style={[styles.actionLink, { color: '#DC2626' }]}>تأكيد الحذف؟</Text>
                          <TouchableOpacity
                            disabled={busyId === r.id}
                            onPress={() => void handleDeletePublic(r.id)}
                            style={styles.confirmYesBtn}
                          >
                            <Text style={styles.confirmYesText}>نعم</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => setConfirmDeleteId(null)}>
                            <Text style={[styles.actionLink, { color: theme.textMuted }]}>إلغاء</Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <TouchableOpacity
                          onPress={() => setConfirmDeleteId(r.id)}
                          style={styles.iconAction}
                        >
                          <Trash2 size={12} color="#EF4444" />
                          <Text style={[styles.actionLink, { color: '#EF4444' }]}>حذف</Text>
                        </TouchableOpacity>
                      )
                    ) : (
                      <TouchableOpacity
                        onPress={() =>
                          setReportTarget(
                            reportTarget?.id === r.id ? null : { kind: 'product_review', id: r.id }
                          )
                        }
                        style={styles.iconAction}
                      >
                        <Flag size={12} color={theme.textMuted} />
                        <Text style={[styles.actionLink, { color: theme.textMuted }]}>إبلاغ</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}

                {renderReportPicker('product_review', r.id)}

                {replyOpenId === r.id && (
                  <View style={styles.replyInputRow}>
                    <TextInput
                      value={replyText}
                      onChangeText={setReplyText}
                      placeholder="اكتب ردك..."
                      placeholderTextColor={theme.textMuted}
                      style={[styles.replyInput, { color: theme.text, backgroundColor: theme.surfaceSecondary }]}
                    />
                    <TouchableOpacity
                      onPress={() => void handleReply('product_review', r.id)}
                      disabled={busyId === r.id}
                      style={[styles.replySendBtn, { backgroundColor: theme.primary }]}
                    >
                      <Send size={13} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    marginTop: 8,
    paddingTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 17,
    fontFamily: 'Tajawal_700Bold',
  },
  verifiedSummaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(5, 150, 105, 0.1)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  verifiedSummaryText: {
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
    color: '#059669',
  },
  noticeBanner: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 10,
  },
  noticeText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'right',
  },
  summaryBox: {
    flexDirection: 'row',
    borderRadius: 16,
    padding: 14,
    gap: 14,
    alignItems: 'center',
    marginBottom: 14,
  },
  summaryScoreCol: {
    width: 100,
    alignItems: 'center',
    gap: 4,
  },
  newPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    marginBottom: 4,
  },
  newPillText: {
    fontSize: 12.5,
    fontFamily: 'Tajawal_800ExtraBold',
  },
  bigScore: {
    fontSize: 30,
    fontFamily: 'Tajawal_800ExtraBold',
    lineHeight: 34,
  },
  countText: {
    fontSize: 11,
    fontFamily: 'Tajawal_500Medium',
  },
  barsCol: {
    flex: 1,
    gap: 4,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  barLabel: {
    width: 12,
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'center',
  },
  barTrack: {
    flex: 1,
    height: 7,
    borderRadius: 4,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },
  barCount: {
    width: 30,
    fontSize: 10,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'left',
  },
  composer: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  guestPromptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  guestPromptText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  guestLoginBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  guestLoginText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  starPickerBlock: {
    gap: 4,
  },
  starPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sentimentLabel: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
    color: '#D97706',
    textAlign: 'right',
  },
  composerHint: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
  },
  composerNote: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  quickTagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  quickTagChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickTagText: {
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 100,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsRow: {
    gap: 7,
    paddingBottom: 12,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
  },
  chipText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 26,
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'center',
  },
  reviewCard: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  reviewAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontSize: 14,
    fontFamily: 'Tajawal_800ExtraBold',
  },
  reviewMetaCol: {
    flex: 1,
    gap: 3,
  },
  reviewMetaLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },
  starsAndDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  reviewerName: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_700Bold',
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(5, 150, 105, 0.1)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  verifiedText: {
    fontSize: 10,
    fontFamily: 'Tajawal_700Bold',
    color: '#059669',
  },
  publicTag: {
    fontSize: 10.5,
    fontFamily: 'Tajawal_500Medium',
  },
  dateText: {
    fontSize: 11,
    fontFamily: 'Tajawal_400Regular',
  },
  starsInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  reviewBody: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_400Regular',
    lineHeight: 21,
    textAlign: 'right',
  },
  officialReplyCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  repliesWrap: {
    marginTop: 4,
    paddingStart: 10,
    borderStartWidth: 2,
    gap: 8,
  },
  replyBubble: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 9,
    gap: 3,
  },
  replyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexWrap: 'wrap',
  },
  replyAuthor: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  replyRole: {
    fontSize: 11,
    fontFamily: 'Tajawal_500Medium',
  },
  replyBody: {
    fontSize: 12.5,
    fontFamily: 'Tajawal_400Regular',
    lineHeight: 18,
    textAlign: 'right',
  },
  expandThreadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
  },
  expandThreadText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  reviewActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginTop: 2,
  },
  iconAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  actionLink: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  confirmDeleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  confirmYesBtn: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 7,
  },
  confirmYesText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
  },
  reportPicker: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 8,
    marginTop: 4,
  },
  reportHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  reportTitle: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  cancelText: {
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
  },
  reportPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  reportPillText: {
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
  },
  replyInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  replyInput: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    paddingHorizontal: 10,
    fontSize: 12.5,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  replySendBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
