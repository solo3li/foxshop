import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  ScrollView,
  Platform,
} from 'react-native';
import { Star, Flag, Trash2, Send, CheckCircle2, MessageSquare } from 'lucide-react-native';
import { useTheme } from '../hooks/use-theme';
import { api } from '../services/api';
import { useAuthStore } from '../store/authStore';

interface ReviewsSectionProps {
  targetType: 'restaurant' | 'item';
  targetId: string;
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

export const ReviewsSection: React.FC<ReviewsSectionProps> = ({ targetType, targetId }) => {
  const theme = useTheme();
  const isAuthenticated = useAuthStore((s) => Boolean(s.isAuthenticated));
  const [filter, setFilter] = useState<'all' | 'verified' | 'public' | '5' | '4' | '3' | '2' | '1'>('all');
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<any>({ rating: 0, rating_count: 0, comments_count: 0, histogram: {}, can_rate: false });
  const [orderReviews, setOrderReviews] = useState<any[]>([]);
  const [publicReviews, setPublicReviews] = useState<any[]>([]);

  const [commentText, setCommentText] = useState('');
  const [selectedStars, setSelectedStars] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const endpoint =
        targetType === 'restaurant'
          ? `/api/v1/reviews/customer/restaurants/${targetId}/reviews/?filter=${filter}`
          : `/api/v1/reviews/customer/items/${targetId}/reviews/?filter=${filter}`;
      const res = await api.get<any>(endpoint);
      if (res.data) {
        setSummary(res.data.summary || { rating: 0, rating_count: 0, comments_count: 0, histogram: {}, can_rate: false });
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
  }, [targetType, targetId, filter]);

  useEffect(() => {
    if (targetId) void load();
  }, [targetId, load]);

  const showToast = (title: string, msg: string) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.alert(`${title}\n${msg}`);
    } else {
      Alert.alert(title, msg);
    }
  };

  const handleSubmit = async () => {
    if (!isAuthenticated) {
      showToast('تسجيل الدخول مطلوب', 'يرجى تسجيل الدخول لإضافة تقييم أو تعليق.');
      return;
    }
    const text = commentText.trim();
    const canRate = targetType === 'item' && Boolean(summary.can_rate);
    if (canRate && selectedStars === 0 && !text) {
      showToast('تنبيه', 'يرجى اختيار عدد النجوم أو كتابة تعليق.');
      return;
    }
    if (!canRate && !text) {
      showToast('تنبيه', 'يرجى كتابة تعليقك أو سؤالك.');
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
        showToast('تعذّر النشر', res.error);
      } else {
        setCommentText('');
        setSelectedStars(0);
        await load();
      }
    } catch (e: any) {
      showToast('خطأ', e?.message || 'حدث خطأ أثناء النشر.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReply = async (kind: 'order_review' | 'product_review', id: string) => {
    if (!isAuthenticated) {
      showToast('تسجيل الدخول مطلوب', 'يرجى تسجيل الدخول لإضافة رد.');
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
        await load();
      } else {
        showToast('خطأ', res.error);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePublic = async (id: string) => {
    setBusyId(id);
    try {
      const res = await api.delete(`/api/v1/reviews/customer/public/${id}/`);
      if (!res.error) await load();
    } finally {
      setBusyId(null);
    }
  };

  const handleReport = async (kind: 'order_review' | 'product_review', id: string) => {
    if (!isAuthenticated) {
      showToast('تسجيل الدخول مطلوب', 'يرجى تسجيل الدخول للإبلاغ عن محتوى.');
      return;
    }
    const payload =
      kind === 'order_review'
        ? { order_review_id: id, reason: 'ABUSE', details: 'بلاغ من العميل' }
        : { product_review_id: id, reason: 'ABUSE', details: 'بلاغ من العميل' };
    const res = await api.post<any>('/api/v1/reviews/reports/', payload);
    if (!res.error) {
      showToast('تم استلام البلاغ', 'سيراجعه فريق ناولني قريباً.');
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

  const renderReplies = (replies: any[]) =>
    replies && replies.length > 0 ? (
      <View style={[styles.repliesWrap, { borderStartColor: theme.borderSubtle }]}>
        {replies.map((rp) => {
          const isOfficial = rp.author_role === 'MERCHANT' || rp.author_role === 'SUPERVISOR' || rp.author_role === 'ADMIN';
          return (
            <View key={rp.id} style={styles.replyItem}>
              <View style={styles.replyHeader}>
                <Text
                  style={[
                    styles.replyAuthor,
                    { color: rp.author_role === 'SUPERVISOR' || rp.author_role === 'ADMIN' ? theme.primary : theme.text },
                  ]}
                >
                  {rp.author_name}
                </Text>
                {isOfficial ? (
                  <Text style={[styles.replyRole, { color: theme.textMuted }]}>• {rp.role_label}</Text>
                ) : null}
                <Text style={[styles.dateText, { color: theme.textMuted }]}>{fmtRelativeDate(rp.created_at)}</Text>
              </View>
              <Text style={[styles.replyBody, { color: theme.textSecondary }]}>{rp.body}</Text>
            </View>
          );
        })}
      </View>
    ) : null;

  return (
    <View style={[styles.section, { borderTopColor: theme.borderSubtle }]}>
      <Text style={[styles.sectionTitle, { color: theme.text }]}>
        {targetType === 'restaurant' ? 'التقييمات والتعليقات' : 'تقييمات وأسئلة المنتج'}
      </Text>

      {/* Summary + 5-to-1 distribution bars */}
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
              <Text style={[styles.newScoreLabel, { color: theme.text }]}>جديد</Text>
              <Text style={[styles.countText, { color: theme.textSecondary, textAlign: 'center' }]}>
                لا توجد تقييمات موثّقة بعد
              </Text>
            </>
          )}
        </View>

        <View style={styles.barsCol}>
          {[5, 4, 3, 2, 1].map((s) => {
            const c = Number(hist[String(s)] || 0);
            const pct = totalVerified > 0 ? (c / totalVerified) * 100 : 0;
            return (
              <TouchableOpacity
                key={s}
                style={styles.barRow}
                activeOpacity={0.7}
                onPress={() => setFilter(filter === String(s) ? 'all' : (String(s) as any))}
              >
                <Text style={[styles.barLabel, { color: theme.textSecondary }]}>{s}</Text>
                <Star size={10} color="#F59E0B" fill="#F59E0B" />
                <View style={[styles.barTrack, { backgroundColor: theme.isDark ? '#334155' : '#E2E8F0' }]}>
                  <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: theme.text }]} />
                </View>
                <Text style={[styles.barCount, { color: theme.textMuted }]}>{c}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Composer */}
      <View style={[styles.composer, { borderColor: theme.borderSubtle, backgroundColor: theme.card }]}>
        {targetType === 'item' && summary.can_rate ? (
          <View style={styles.starPickerRow}>
            <Text style={[styles.composerHint, { color: theme.text }]}>قيّم مشترياتك (طلب موثّق):</Text>
            <View style={styles.starsInline}>
              {[1, 2, 3, 4, 5].map((n) => (
                <TouchableOpacity key={n} onPress={() => setSelectedStars(n)} hitSlop={4}>
                  <Star
                    size={22}
                    color={n <= selectedStars ? '#F59E0B' : theme.textMuted}
                    fill={n <= selectedStars ? '#F59E0B' : 'transparent'}
                  />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ) : (
          <Text style={[styles.composerNote, { color: theme.textMuted }]}>
            {targetType === 'restaurant'
              ? 'تعليق أو سؤال عام (تقييم النجوم متاح بعد استلام الطلب فقط)'
              : 'سؤال أو تعليق عام (تقييم النجوم متاح للمشترين الموثّقين فقط)'}
          </Text>
        )}

        <View style={styles.inputRow}>
          <TextInput
            value={commentText}
            onChangeText={setCommentText}
            placeholder={
              targetType === 'item' && summary.can_rate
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
      </View>

      {/* Filter Chips */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
        {[
          { id: 'all', label: 'الكل' },
          { id: 'verified', label: 'موثّق' },
          { id: 'public', label: 'تعليقات عامة' },
          { id: '5', label: '5 ★' },
          { id: '4', label: '4 ★' },
          { id: '3', label: '3 ★' },
          { id: '2', label: '2 ★' },
          { id: '1', label: '1 ★' },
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
          {orderReviews.map((r) => (
            <View key={r.id} style={[styles.reviewCard, { borderBottomColor: theme.borderSubtle }]}>
              <View style={styles.reviewHeader}>
                <View style={styles.reviewMetaLeft}>
                  <Text style={[styles.reviewerName, { color: theme.text }]}>{r.customer_name}</Text>
                  <View style={styles.verifiedRow}>
                    <CheckCircle2 size={11} color="#059669" />
                    <Text style={styles.verifiedText}>طلب موثّق</Text>
                  </View>
                </View>
                <Text style={[styles.dateText, { color: theme.textMuted }]}>{fmtRelativeDate(r.created_at)}</Text>
              </View>
              {renderStarsRow(Number(r.overall_rating || 0), 12)}
              {r.restaurant_comment ? (
                <Text style={[styles.reviewBody, { color: theme.text }]}>{r.restaurant_comment}</Text>
              ) : null}

              {r.merchant_reply ? (
                <View style={[styles.officialReply, { borderStartColor: theme.textSecondary }]}>
                  <Text style={[styles.replyAuthor, { color: theme.text }]}>رد المتجر</Text>
                  <Text style={[styles.replyBody, { color: theme.textSecondary }]}>{r.merchant_reply}</Text>
                </View>
              ) : null}
              {r.supervisor_reply ? (
                <View style={[styles.officialReply, { borderStartColor: theme.primary }]}>
                  <Text style={[styles.replyAuthor, { color: theme.primary }]}>إدارة ناولني</Text>
                  <Text style={[styles.replyBody, { color: theme.textSecondary }]}>{r.supervisor_reply}</Text>
                </View>
              ) : null}
              {renderReplies(r.replies)}

              <View style={styles.reviewActions}>
                <TouchableOpacity onPress={() => setReplyOpenId(replyOpenId === r.id ? null : r.id)}>
                  <Text style={[styles.actionLink, { color: theme.textSecondary }]}>رد</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleReport('order_review', r.id)} style={styles.iconAction}>
                  <Flag size={12} color={theme.textMuted} />
                  <Text style={[styles.actionLink, { color: theme.textMuted }]}>إبلاغ</Text>
                </TouchableOpacity>
              </View>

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
                    onPress={() => handleReply('order_review', r.id)}
                    disabled={busyId === r.id}
                    style={[styles.replySendBtn, { backgroundColor: theme.text }]}
                  >
                    <Send size={13} color={theme.card} />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ))}

          {publicReviews.map((r) => (
            <View key={r.id} style={[styles.reviewCard, { borderBottomColor: theme.borderSubtle }]}>
              <View style={styles.reviewHeader}>
                <View style={styles.reviewMetaLeft}>
                  <Text style={[styles.reviewerName, { color: theme.text }]}>{r.customer_name}</Text>
                  {r.is_verified ? (
                    <View style={styles.verifiedRow}>
                      <CheckCircle2 size={11} color="#059669" />
                      <Text style={styles.verifiedText}>طلب موثّق</Text>
                    </View>
                  ) : (
                    <Text style={[styles.publicTag, { color: theme.textMuted }]}>تعليق عام</Text>
                  )}
                </View>
                <Text style={[styles.dateText, { color: theme.textMuted }]}>{fmtRelativeDate(r.created_at)}</Text>
              </View>

              {r.is_verified && r.rating ? renderStarsRow(r.rating, 12) : null}
              {r.comment ? <Text style={[styles.reviewBody, { color: theme.text }]}>{r.comment}</Text> : null}

              {renderReplies(r.replies)}

              <View style={styles.reviewActions}>
                <TouchableOpacity onPress={() => setReplyOpenId(replyOpenId === r.id ? null : r.id)}>
                  <Text style={[styles.actionLink, { color: theme.textSecondary }]}>رد</Text>
                </TouchableOpacity>
                {r.can_delete ? (
                  <TouchableOpacity onPress={() => handleDeletePublic(r.id)} style={styles.iconAction}>
                    <Trash2 size={12} color="#DC2626" />
                    <Text style={[styles.actionLink, { color: '#DC2626' }]}>حذف</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity onPress={() => handleReport('product_review', r.id)} style={styles.iconAction}>
                    <Flag size={12} color={theme.textMuted} />
                    <Text style={[styles.actionLink, { color: theme.textMuted }]}>إبلاغ</Text>
                  </TouchableOpacity>
                )}
              </View>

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
                    onPress={() => handleReply('product_review', r.id)}
                    disabled={busyId === r.id}
                    style={[styles.replySendBtn, { backgroundColor: theme.text }]}
                  >
                    <Send size={13} color={theme.card} />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ))}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    marginTop: 20,
    paddingTop: 18,
    paddingHorizontal: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sectionTitle: {
    fontSize: 17,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'left',
    marginBottom: 12,
  },
  summaryBox: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 14,
    gap: 14,
    marginBottom: 14,
    alignItems: 'center',
  },
  summaryScoreCol: {
    width: 92,
    alignItems: 'center',
    gap: 3,
  },
  bigScore: {
    fontSize: 28,
    fontFamily: 'Tajawal_700Bold',
    fontVariant: ['tabular-nums'],
  },
  newScoreLabel: {
    fontSize: 20,
    fontFamily: 'Tajawal_700Bold',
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
    gap: 5,
  },
  barLabel: {
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
    width: 10,
    textAlign: 'center',
  },
  barTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 3,
  },
  barCount: {
    fontSize: 10.5,
    fontFamily: 'Tajawal_500Medium',
    width: 20,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  composer: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    gap: 8,
  },
  starPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  composerHint: {
    fontSize: 12.5,
    fontFamily: 'Tajawal_700Bold',
  },
  composerNote: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'left',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  input: {
    flex: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    fontFamily: 'Tajawal_400Regular',
    minHeight: 42,
    maxHeight: 110,
    textAlign: 'right',
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsRow: {
    gap: 6,
    paddingBottom: 10,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 8,
  },
  chipText: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_700Bold',
  },
  emptyBox: {
    paddingVertical: 24,
    alignItems: 'center',
    gap: 6,
  },
  emptyText: {
    fontSize: 12.5,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'center',
  },
  reviewCard: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  reviewMetaLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  reviewerName: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_700Bold',
  },
  verifiedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  verifiedText: {
    fontSize: 10.5,
    fontFamily: 'Tajawal_700Bold',
    color: '#059669',
  },
  publicTag: {
    fontSize: 10.5,
    fontFamily: 'Tajawal_500Medium',
  },
  dateText: {
    fontSize: 10.5,
    fontFamily: 'Tajawal_400Regular',
  },
  starsInline: {
    flexDirection: 'row',
    gap: 2,
  },
  reviewBody: {
    fontSize: 13.5,
    fontFamily: 'Tajawal_400Regular',
    lineHeight: 20,
    textAlign: 'left',
  },
  officialReply: {
    borderStartWidth: 2,
    paddingStart: 10,
    marginTop: 4,
    gap: 2,
  },
  repliesWrap: {
    borderStartWidth: 2,
    paddingStart: 10,
    marginTop: 4,
    gap: 6,
  },
  replyItem: {
    gap: 2,
  },
  replyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  replyAuthor: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_700Bold',
  },
  replyRole: {
    fontSize: 10.5,
    fontFamily: 'Tajawal_500Medium',
  },
  replyBody: {
    fontSize: 12.5,
    fontFamily: 'Tajawal_400Regular',
    lineHeight: 18,
    textAlign: 'left',
  },
  reviewActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 2,
  },
  iconAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  actionLink: {
    fontSize: 11.5,
    fontFamily: 'Tajawal_700Bold',
  },
  replyInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  replyInput: {
    flex: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12.5,
    fontFamily: 'Tajawal_400Regular',
    textAlign: 'right',
  },
  replySendBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
