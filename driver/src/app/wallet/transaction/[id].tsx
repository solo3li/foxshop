import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowRight,
  TrendingUp,
  ArrowUpRight,
  ArrowDownLeft,
  CheckCircle2,
  Clock,
  XCircle,
  Hash,
  Calendar,
  FileText,
  Receipt,
  X,
} from 'lucide-react-native';
import { useThemeStore } from '../../../store/themeStore';
import { useWalletStore } from '../../../store/walletStore';
import { Fonts, Radius, Shadows, Spacing } from '../../../constants/theme';
import { formatEGP } from '../../../utils/currency';
import { normalizeMediaUrl } from '../../../utils/media';
import { TransactionDetailSkeleton } from '../../../components/Skeleton';

export default function TransactionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useThemeStore((s) => s.colors);

  const tx = useWalletStore((s) =>
    id ? s.transactions.find((t) => String(t.id) === String(id)) : undefined
  );
  const isLoading = useWalletStore((s) => s.isLoading);
  const fetchTransactions = useWalletStore((s) => s.fetchTransactions);
  const hydrateFromCache = useWalletStore((s) => s.hydrateFromCache);

  const [zoomOpen, setZoomOpen] = useState(false);
  const [isRefreshingMissing, setIsRefreshingMissing] = useState(false);
  const fetchedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!id || tx) return;
    const targetId = String(id);
    if (fetchedIdRef.current === targetId) return;
    fetchedIdRef.current = targetId;

    let cancelled = false;
    const loadMissing = async () => {
      setIsRefreshingMissing(true);
      await hydrateFromCache();
      if (!cancelled && !useWalletStore.getState().getTransactionById(targetId)) {
        await fetchTransactions();
      }
      if (!cancelled) {
        setIsRefreshingMissing(false);
      }
    };

    void loadMissing();
    return () => {
      cancelled = true;
    };
  }, [id, tx, hydrateFromCache, fetchTransactions]);

  const statusMeta =
    tx?.status === 'COMPLETED'
      ? {
          label: tx.statusDisplay || 'مكتملة',
          color: colors.success,
          bg: colors.successLight,
          Icon: CheckCircle2,
        }
      : tx?.status === 'REJECTED'
      ? {
          label: tx.statusDisplay || 'مرفوضة',
          color: colors.danger,
          bg: colors.dangerLight,
          Icon: XCircle,
        }
      : {
          label: tx?.statusDisplay || 'بانتظار المراجعة',
          color: colors.warning,
          bg: colors.warningLight,
          Icon: Clock,
        };

  const StatusIcon = statusMeta.Icon;
  const receiptUrl = tx?.receiptScreenshotUrl ? normalizeMediaUrl(tx.receiptScreenshotUrl) : '';
  const showSkeleton = !tx && (isLoading || isRefreshingMissing);

  const heroAmountFormatted = tx
    ? tx.amount > 0
      ? `+${formatEGP(tx.amount, { forceDecimals: true })}`
      : formatEGP(tx.amount, { forceDecimals: true })
    : '';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <View
        style={[
          styles.header,
          Shadows.soft,
          { backgroundColor: colors.card, borderBottomColor: colors.border },
        ]}
      >
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/wallet'))}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
          accessibilityLabel="العودة للمحفظة"
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
          تفاصيل العملية المالية
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      {showSkeleton ? (
        <ScrollView showsVerticalScrollIndicator={false}>
          <TransactionDetailSkeleton />
        </ScrollView>
      ) : !tx ? (
        <View style={styles.centerBox}>
          <View style={[styles.emptyIconCircle, { backgroundColor: colors.surface }]}>
            <Receipt size={34} color={colors.textMuted} />
          </View>
          <Text style={[styles.notFoundTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
            لم يتم العثور على تفاصيل هذه العملية
          </Text>
          <TouchableOpacity
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/wallet'))}
            style={[styles.backActionBtn, { backgroundColor: colors.primary }]}
          >
            <Text style={{ color: colors.white, fontFamily: Fonts.bold, fontSize: 13 }}>
              العودة للمحفظة
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {/* Hero Summary Section */}
          <View style={[styles.card, Shadows.soft, styles.heroSection, { backgroundColor: colors.card }]}>
            <View
              style={[
                styles.heroIcon,
                {
                  backgroundColor:
                    tx.type === 'EARNING'
                      ? colors.successLight
                      : tx.type === 'PAYOUT'
                      ? colors.primaryLight
                      : colors.secondaryLight,
                },
              ]}
            >
              {tx.type === 'EARNING' ? (
                <TrendingUp size={28} color={colors.success} />
              ) : tx.type === 'PAYOUT' ? (
                <ArrowUpRight size={28} color={colors.primary} />
              ) : (
                <ArrowDownLeft size={28} color={colors.secondary} />
              )}
            </View>

            <Text style={[styles.heroTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
              {tx.title}
            </Text>

            <Text
              style={[
                styles.heroAmount,
                {
                  color: tx.amount > 0 ? colors.success : colors.text,
                  fontFamily: Fonts.extraBold,
                },
              ]}
            >
              {heroAmountFormatted}
            </Text>

            <View style={[styles.statusPill, { backgroundColor: statusMeta.bg }]}>
              <StatusIcon size={15} color={statusMeta.color} />
              <Text style={[styles.statusText, { color: statusMeta.color, fontFamily: Fonts.bold }]}>
                {statusMeta.label}
              </Text>
            </View>
          </View>

          {/* Details Rows (Consistent RTL row-reverse alignment) */}
          <View style={[styles.card, Shadows.soft, styles.detailsSection, { backgroundColor: colors.card }]}>
            <View style={styles.detailRow}>
              <View style={styles.detailLabelWrap}>
                <Hash size={15} color={colors.textMuted} />
                <Text style={[styles.detailLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                  رقم المرجع
                </Text>
              </View>
              <Text style={[styles.detailVal, { color: colors.text, fontFamily: Fonts.bold }]}>
                {tx.referenceNumber || tx.id}
              </Text>
            </View>

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            <View style={styles.detailRow}>
              <View style={styles.detailLabelWrap}>
                <Calendar size={15} color={colors.textMuted} />
                <Text style={[styles.detailLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                  التاريخ والوقت
                </Text>
              </View>
              <Text style={[styles.detailVal, { color: colors.text, fontFamily: Fonts.medium }]}>
                {tx.date || '-'}
              </Text>
            </View>

            {tx.balanceBefore !== undefined ? (
              <>
                <View style={[styles.divider, { backgroundColor: colors.border }]} />
                <View style={styles.detailRow}>
                  <Text style={[styles.detailLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                    {tx.type === 'PAYOUT' ? 'رصيد المحفظة قبل السحب' : 'العهدة قبل التوريد'}
                  </Text>
                  <Text style={[styles.detailVal, { color: colors.text, fontFamily: Fonts.bold }]}>
                    {formatEGP(tx.balanceBefore, { forceDecimals: true })}
                  </Text>
                </View>

                <View style={styles.detailRow}>
                  <Text style={[styles.detailLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                    {tx.type === 'PAYOUT'
                      ? 'رصيد المحفظة بعد السحب'
                      : tx.status === 'COMPLETED'
                      ? 'العهدة بعد الاعتماد'
                      : 'العهدة المتوقعة بعد الاعتماد'}
                  </Text>
                  <Text style={[styles.detailVal, { color: colors.success, fontFamily: Fonts.bold }]}>
                    {formatEGP(tx.balanceAfter || 0, { forceDecimals: true })}
                  </Text>
                </View>
              </>
            ) : null}

            {tx.reviewedByName ? (
              <>
                <View style={[styles.divider, { backgroundColor: colors.border }]} />
                <View style={styles.detailRow}>
                  <Text style={[styles.detailLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                    المشرف المراجع / المعتمد
                  </Text>
                  <Text style={[styles.detailVal, { color: colors.text, fontFamily: Fonts.bold }]}>
                    {tx.reviewedByName}
                    {tx.reviewedAt ? ` (${tx.reviewedAt})` : ''}
                  </Text>
                </View>
              </>
            ) : null}

            {tx.subtitle ? (
              <>
                <View style={[styles.divider, { backgroundColor: colors.border }]} />
                <View style={styles.noteBox}>
                  <View style={styles.detailLabelWrap}>
                    <FileText size={15} color={colors.textMuted} />
                    <Text style={[styles.detailLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                      التفاصيل والملاحظات
                    </Text>
                  </View>
                  <Text style={[styles.noteText, { color: colors.text, fontFamily: Fonts.regular }]}>
                    {tx.subtitle}
                  </Text>
                </View>
              </>
            ) : null}

            {tx.rejectionReason ? (
              <>
                <View style={[styles.divider, { backgroundColor: colors.border }]} />
                <View style={[styles.rejectBox, { backgroundColor: colors.dangerLight }]}>
                  <Text style={[styles.rejectTitle, { color: colors.danger, fontFamily: Fonts.bold }]}>
                    سبب الرفض:
                  </Text>
                  <Text style={[styles.rejectText, { color: colors.danger, fontFamily: Fonts.regular }]}>
                    {tx.rejectionReason}
                  </Text>
                </View>
              </>
            ) : null}
          </View>

          {/* Receipt Screenshot Preview */}
          {receiptUrl ? (
            <View style={[styles.card, Shadows.soft, styles.detailsSection, { backgroundColor: colors.card }]}>
              <View style={styles.detailLabelWrap}>
                <Receipt size={16} color={colors.primary} />
                <Text style={[styles.detailLabel, { color: colors.text, fontFamily: Fonts.bold }]}>
                  صورة إيصال التوريد (سكرين شوت)
                </Text>
              </View>

              <TouchableOpacity onPress={() => setZoomOpen(true)} activeOpacity={0.9}>
                <Image
                  source={{ uri: receiptUrl }}
                  style={[styles.receiptImg, { backgroundColor: colors.surface }]}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              </TouchableOpacity>
            </View>
          ) : null}
        </ScrollView>
      )}

      <Modal visible={zoomOpen} transparent animationType="fade" onRequestClose={() => setZoomOpen(false)}>
        <View style={[styles.zoomBackdrop, { backgroundColor: colors.overlay }]}>
          <TouchableOpacity
            onPress={() => setZoomOpen(false)}
            style={[
              styles.zoomCloseBtn,
              {
                top: Math.max(insets.top + 12, 24),
                backgroundColor: colors.card,
              },
            ]}
            accessibilityLabel="إغلاق المعاينة"
          >
            <X size={22} color={colors.text} />
          </TouchableOpacity>
          {receiptUrl ? (
            <Image
              source={{ uri: receiptUrl }}
              style={styles.zoomImg}
              contentFit="contain"
              cachePolicy="memory-disk"
            />
          ) : null}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSpacer: {
    width: 40,
    height: 40,
  },
  headerTitle: { fontSize: 17, textAlign: 'center' },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notFoundTitle: {
    fontSize: 15,
    textAlign: 'center',
  },
  backActionBtn: {
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
  },
  content: {
    padding: Spacing.lg,
    gap: Spacing.md,
    paddingBottom: 40,
  },
  card: {
    borderRadius: Radius.xl,
  },
  heroSection: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.xl,
    alignItems: 'center',
    gap: 10,
  },
  detailsSection: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.lg,
    gap: 14,
  },
  heroIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: { fontSize: 16, textAlign: 'center' },
  heroAmount: { fontSize: 28 },
  statusPill: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  statusText: { fontSize: 12 },
  detailRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  detailLabelWrap: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  detailLabel: { fontSize: 13, textAlign: 'right' },
  detailVal: { fontSize: 13, flexShrink: 1, textAlign: 'left' },
  divider: { height: StyleSheet.hairlineWidth },
  noteBox: { alignItems: 'flex-end', gap: 6 },
  noteText: { fontSize: 13, textAlign: 'right', lineHeight: 20 },
  rejectBox: { padding: 12, borderRadius: Radius.lg, gap: 4, alignItems: 'flex-end', width: '100%' },
  rejectTitle: { fontSize: 12 },
  rejectText: { fontSize: 13, textAlign: 'right' },
  receiptImg: {
    width: '100%',
    height: 220,
    borderRadius: Radius.lg,
    marginTop: 4,
  },
  zoomBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomCloseBtn: {
    position: 'absolute',
    right: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  zoomImg: { width: '92%', height: '80%' },
});
