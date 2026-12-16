import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ChevronRight,
  Ticket,
  Copy,
  Check,
  Tag,
  Percent,
  AlertCircle,
  Calendar,
  ShoppingBag,
  ArrowRight,
  BadgePercent,
} from 'lucide-react-native';
import Animated, { FadeInUp, FadeInDown } from 'react-native-reanimated';
import { BackButton } from '../components/BackButton';
import { useTheme } from '../hooks/use-theme';
import { CURRENCY, formatCurrency } from '../constants/config';
import { promotionService, CouponItem } from '../services/promotionService';
import { useAuthStore } from '../store/authStore';

export default function VouchersScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { isAuthenticated } = useAuthStore();

  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Manual code input
  const [inputCode, setInputCode] = useState('');
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<{
    success: boolean;
    message: string;
    discount?: number;
  } | null>(null);

  // Copied code feedback
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const fetchCoupons = useCallback(async () => {
    setFetchError(null);
    try {
      const res = await promotionService.getCoupons();
      if (Array.isArray(res.data)) {
        setCoupons(res.data);
      } else if (res.error) {
        setFetchError(res.error);
      }
    } catch (err: any) {
      console.warn('Error fetching coupons:', err);
      setFetchError(err?.message || 'تعذر تحميل القسائم من الخادم');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchCoupons();
  }, [fetchCoupons]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchCoupons();
  };

  const handleCopyCode = async (code: string) => {
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(code);
      }
      setCopiedCode(code);
      setTimeout(() => {
        setCopiedCode((prev) => (prev === code ? null : prev));
      }, 2500);
    } catch {
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 2500);
    }
  };

  const handleValidateCode = async () => {
    const trimmed = inputCode.trim();
    if (!trimmed) return;

    if (!isAuthenticated) {
      setValidationResult({
        success: false,
        message: 'يرجى تسجيل الدخول أولاً للتحقق من صلاحية الكوبون في حسابك.',
      });
      return;
    }

    setValidating(true);
    setValidationResult(null);

    try {
      const res = await promotionService.validateCoupon(trimmed, 100);
      if (res.data && res.data.valid) {
        const isFreeDel = res.data.is_free_delivery || res.data.discount_type === 'FREE_DELIVERY' || res.data.coupon?.discount_type === 'FREE_DELIVERY';
        const maxDel = Number(res.data.coupon?.discount_value || 0);
        const storeNote = res.data.note ? ` (${res.data.note})` : '';
        const msg = isFreeDel
          ? (maxDel > 0
              ? `كوبون صالح! يمنحك خصم توصيل مجاني حتى ${maxDel} ${CURRENCY}${storeNote}`
              : `كوبون صالح! يمنحك توصيل مجاني بالكامل عند الطلب${storeNote}`)
          : `كوبون صالح! يمنحك خصماً بقيمة ${res.data.discount_amount} ${CURRENCY} عند الاستخدام${storeNote}`;
        setValidationResult({
          success: true,
          message: msg,
          discount: res.data.discount_amount,
        });
      } else {
        setValidationResult({
          success: false,
          message: res.error || 'كوبون الخصم غير صالح أو منتهي الصلاحية',
        });
      }
    } catch {
      setValidationResult({
        success: false,
        message: 'حدث خطأ أثناء فحص الكوبون. يرجى المحاولة لاحقاً',
      });
    } finally {
      setValidating(false);
    }
  };

  const formatDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString('ar-EG', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return dateStr;
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Unified Top Header */}
      <View
        style={[
          styles.header,
          {
            backgroundColor: theme.background,
            borderBottomWidth: 1,
            borderBottomColor: theme.borderSubtle,
            justifyContent: 'space-between',
          },
        ]}
      >
        <BackButton
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          variant="ghost"
        />
        <Text style={[styles.headerTitle, { color: theme.text, fontSize: 16 }]}>القسائم والعروض</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} />
        }
      >
        {/* Manual Voucher Input Section */}
        <View
          style={[
            styles.inputCard,
            { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.borderSubtle },
          ]}
        >
          <View style={styles.inputCardHeader}>
            <Ticket size={18} color={theme.textSecondary} strokeWidth={1.8} />
            <Text style={[styles.inputCardTitle, { color: theme.text }]}>هل لديك كود خصم؟</Text>
          </View>
          <View style={styles.inputRow}>
            <TextInput
              style={[styles.input, { color: theme.text, backgroundColor: theme.surfaceSecondary }]}
              placeholder="أدخل كود الكوبون..."
              placeholderTextColor={theme.textMuted}
              value={inputCode}
              onChangeText={(txt) => {
                setInputCode(txt.toUpperCase());
                if (validationResult) setValidationResult(null);
              }}
              autoCapitalize="characters"
            />
            <TouchableOpacity
              style={[
                styles.applyButton,
                { backgroundColor: theme.text },
                (!inputCode.trim() || validating) && styles.applyButtonDisabled,
              ]}
              onPress={handleValidateCode}
              disabled={!inputCode.trim() || validating}
              activeOpacity={0.8}
            >
              {validating ? (
                <ActivityIndicator size="small" color={theme.background} />
              ) : (
                <Text style={[styles.applyButtonText, { color: theme.background }]}>تحقق</Text>
              )}
            </TouchableOpacity>
          </View>

          {/* Validation Result Box */}
          {validationResult && (
            <Animated.View
              entering={FadeInDown.duration(200)}
              style={[
                styles.feedbackBox,
                validationResult.success ? styles.feedbackSuccess : styles.feedbackError,
              ]}
            >
              {validationResult.success ? (
                <Check size={18} color={theme.success} style={{ marginLeft: 8 }} />
              ) : (
                <AlertCircle size={18} color={theme.error} style={{ marginLeft: 8 }} />
              )}
              <Text
                style={[
                  styles.feedbackText,
                  validationResult.success ? styles.feedbackSuccessText : styles.feedbackErrorText,
                ]}
              >
                {validationResult.message}
              </Text>
            </Animated.View>
          )}
        </View>

        {/* Section Title */}
        <View style={styles.sectionHeader}>
          <Tag size={18} color={theme.text} strokeWidth={1.85} />
          <Text style={[styles.sectionTitle, { color: theme.text }]}>العروض المتاحة لك الآن</Text>
        </View>

        {/* Loading Spinner */}
        {loading && (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={theme.primary} />
            <Text style={[styles.loadingText, { color: theme.textSecondary }]}>جاري تحميل أقوى العروض...</Text>
          </View>
        )}

        {/* Error State */}
        {!loading && fetchError && (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <AlertCircle size={40} color="#DC2626" />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>تعذر تحميل القسائم</Text>
            <Text style={[styles.emptySubtitle, { color: theme.textSecondary }]}>{fetchError}</Text>
            <TouchableOpacity
              onPress={() => {
                setLoading(true);
                fetchCoupons();
              }}
              style={[styles.applyButton, { backgroundColor: theme.primary, marginTop: 14 }]}
              activeOpacity={0.8}
            >
              <Text style={styles.applyButtonText}>إعادة المحاولة</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Empty State */}
        {!loading && !fetchError && coupons.length === 0 && (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <BadgePercent size={48} color="#9CA3AF" />
            </View>
            <Text style={styles.emptyTitle}>لا توجد كوبونات متاحة حالياً</Text>
            <Text style={styles.emptySubtitle}>تابعنا باستمرار للاستفادة من أحدث العروض والخصومات القادمة.</Text>
          </View>
        )}

        {/* Coupons List */}
        {!loading && !fetchError &&
          coupons.map((coupon, index) => {
            const isCopied = copiedCode === coupon.code;
            const isPercent = coupon.discount_type === 'PERCENT';
            const isFreeDelivery = coupon.discount_type === 'FREE_DELIVERY';
            const discountVal = Number(coupon.discount_value);

            return (
              <Animated.View
                key={coupon.id}
                entering={FadeInUp.delay(150 + index * 80).springify()}
                style={styles.ticketCard}
              >
                {/* Left Ticket Stub (Discount value) */}
                <View style={styles.ticketStub}>
                  {isFreeDelivery ? (
                    <Text style={[styles.discountCurrency, { fontSize: 16, textAlign: 'center' }]}>
                      توصيل مجاني
                    </Text>
                  ) : (
                    <View style={styles.discountValueRow}>
                      <Text style={styles.discountNum}>{discountVal}</Text>
                      {isPercent ? (
                        <Percent size={18} color="#FFFFFF" strokeWidth={3} />
                      ) : (
                        <Text style={styles.discountCurrency}>{CURRENCY}</Text>
                      )}
                    </View>
                  )}
                  <Text style={styles.stubSubtext}>
                    {isFreeDelivery ? 'شحن مجاني' : isPercent ? 'خصم مئوي' : 'خصم مباشر'}
                  </Text>
                  {coupon.first_order_only && (
                    <View style={styles.firstOrderTag}>
                      <Text style={[styles.firstOrderTagText, { color: theme.primary }]}>أول طلب</Text>
                    </View>
                  )}
                </View>

                {/* Perforation Cutouts */}
                <View style={[styles.notchContainer, { backgroundColor: theme.card }]}>
                  <View style={[styles.notchTop, { backgroundColor: theme.background }]} />
                  <View style={[styles.dashedLine, { backgroundColor: theme.surfaceSecondary }]} />
                  <View style={[styles.notchBottom, { backgroundColor: theme.background }]} />
                </View>

                {/* Right Ticket Body (Details & Code Action) */}
                <View style={[styles.ticketBody, { backgroundColor: theme.card }]}>
                  <View style={styles.couponTopRow}>
                    <View style={[styles.codePill, { backgroundColor: theme.surfaceSecondary }]}>
                      <Tag size={13} color={theme.primary} />
                      <Text style={[styles.codePillText, { color: theme.text }]}>{coupon.code}</Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.copyBtn, isCopied && styles.copyBtnSuccess]}
                      onPress={() => handleCopyCode(coupon.code)}
                      activeOpacity={0.7}
                    >
                      {isCopied ? (
                        <>
                          <Check size={14} color="#059669" />
                          <Text style={styles.copiedText}>تم النسخ</Text>
                        </>
                      ) : (
                        <>
                          <Copy size={14} color={theme.primary} />
                          <Text style={[styles.copyBtnText, { color: theme.primary }]}>نسخ الكود</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>

                  <Text style={[styles.ticketTitle, { color: theme.text }]}>
                    {isFreeDelivery
                      ? 'توصيل مجاني على طلبك'
                      : `وفر ${discountVal} ${isPercent ? '%' : ` ${CURRENCY}`} عند الطلب`}
                  </Text>

                  {coupon.restaurant_name ? (
                    <View style={styles.conditionRow}>
                      <Tag size={12} color={theme.primary} />
                      <Text style={[styles.conditionText, { color: theme.primary }]}>
                        متاح لدى: {coupon.restaurant_name}
                      </Text>
                    </View>
                  ) : null}

                  {/* Conditions */}
                  <View style={styles.conditionRow}>
                    <ShoppingBag size={12} color={theme.textMuted} />
                    <Text style={[styles.conditionText, { color: theme.textSecondary }]}>
                      الحد الأدنى للطلب: {Number(coupon.min_order_amount)} {CURRENCY}
                    </Text>
                  </View>

                  {coupon.valid_to && (
                    <View style={styles.conditionRow}>
                      <Calendar size={12} color="#6B7280" />
                      <Text style={styles.conditionText}>
                        ينتهي في: {formatDate(coupon.valid_to)}
                      </Text>
                    </View>
                  )}

                  {coupon.remaining_total_uses !== undefined && coupon.remaining_total_uses !== null && (
                    <View style={styles.conditionRow}>
                      <Ticket size={12} color={theme.primary} />
                      <Text style={[styles.conditionText, { color: theme.primary }]}>
                        متبقي {coupon.remaining_total_uses} استخدام متاح
                      </Text>
                    </View>
                  )}

                  {/* Order Now Link */}
                  <TouchableOpacity
                    style={styles.useNowBtn}
                    onPress={() => router.push('/')}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.useNowBtnText, { color: theme.primary }]}>استخدم الكوبون الآن</Text>
                    <ArrowRight size={14} color={theme.primary} />
                  </TouchableOpacity>
                </View>
              </Animated.View>
            );
          })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 0,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
  headerTitleContainer: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontFamily: 'Tajawal_700Bold',
    color: '#111827',
    textAlign: 'left',
  },
  headerSubtitle: {
    fontSize: 12,
    fontFamily: 'Tajawal_400Regular',
    color: '#6B7280',
    textAlign: 'left',
    marginTop: 2,
  },
  badgeWrapper: {
    marginLeft: 8,
  },
  countBadge: {
    backgroundColor: '#FCE7F3',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
  },
  countBadgeText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    color: '#D70F64',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  inputCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderWidth: 0,
    boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
  },
  inputCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  inputCardTitle: {
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
    color: '#1F2937',
    marginRight: 8,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    flex: 1,
    height: 48,
    backgroundColor: '#F9FAFB',
    borderRadius: 10,
    borderWidth: 0,
    paddingHorizontal: 14,
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
    color: '#111827',
    textAlign: 'right',
  },
  applyButton: {
    backgroundColor: '#D70F64',
    borderRadius: 10,
    paddingHorizontal: 20,
    justifyContent: 'center',
    alignItems: 'center',
    height: 48,
  },
  applyButtonDisabled: {
    opacity: 0.6,
  },
  applyButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  feedbackBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    padding: 10,
    marginTop: 12,
  },
  feedbackSuccess: {
    backgroundColor: '#ECFDF5',
    borderWidth: 0,
  },
  feedbackError: {
    backgroundColor: '#FEF2F2',
    borderWidth: 0,
  },
  feedbackText: {
    flex: 1,
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'left',
  },
  feedbackSuccessText: {
    color: '#065F46',
  },
  feedbackErrorText: {
    color: '#991B1B',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 17,
    fontFamily: 'Tajawal_700Bold',
    color: '#1F2937',
    marginRight: 8,
  },
  loadingContainer: {
    paddingVertical: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
    color: '#6B7280',
  },
  emptyContainer: {
    paddingVertical: 60,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontFamily: 'Tajawal_700Bold',
    color: '#1F2937',
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 14,
    fontFamily: 'Tajawal_400Regular',
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 22,
  },
  ticketCard: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    marginBottom: 16,
    overflow: 'hidden',
    borderWidth: 0,
    boxShadow: '0 4px 12px rgba(0,0,0,0.04)',
  },
  ticketStub: {
    width: 100,
    backgroundColor: '#D70F64',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
  },
  discountValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
  },
  discountNum: {
    fontSize: 28,
    fontFamily: 'Tajawal_700Bold',
    color: '#FFFFFF',
    lineHeight: 34,
  },
  discountCurrency: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
    color: '#FFFFFF',
    marginRight: 2,
  },
  stubSubtext: {
    fontSize: 11,
    fontFamily: 'Tajawal_500Medium',
    color: '#FFE4E6',
    marginTop: 2,
  },
  firstOrderTag: {
    marginTop: 8,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  firstOrderTagText: {
    fontSize: 10,
    fontFamily: 'Tajawal_700Bold',
    color: '#D70F64',
  },
  notchContainer: {
    width: 16,
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    position: 'relative',
  },
  notchTop: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#F9FAFB',
    marginTop: -8,
  },
  dashedLine: {
    flex: 1,
    width: 1,
    backgroundColor: '#E5E7EB',
    marginVertical: 4,
  },
  notchBottom: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#F9FAFB',
    marginBottom: -8,
  },
  ticketBody: {
    flex: 1,
    padding: 14,
  },
  couponTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  codePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FCE7F3',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 4,
  },
  codePillText: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
    color: '#D70F64',
    letterSpacing: 0.5,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
    gap: 4,
  },
  copyBtnSuccess: {
    backgroundColor: '#ECFDF5',
  },
  copyBtnText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
    color: '#D70F64',
  },
  copiedText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
    color: '#059669',
  },
  ticketTitle: {
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
    color: '#111827',
    marginBottom: 8,
    textAlign: 'left',
  },
  conditionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  conditionText: {
    fontSize: 12,
    fontFamily: 'Tajawal_400Regular',
    color: '#6B7280',
    textAlign: 'left',
  },
  useNowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 0,
    gap: 4,
  },
  useNowBtnText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
    color: '#D70F64',
  },
});
