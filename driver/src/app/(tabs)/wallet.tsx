import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Alert,
  Platform,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTripStore } from '../../store/tripStore';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { PendingLockedFeatureView } from '../../components/PendingLockedFeatureView';
import { useWalletStore, WalletTransactionItem } from '../../store/walletStore';
import { ColorPalette, Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import { formatDistanceKm, formatEGP } from '../../utils/currency';
import {
  DollarSign,
  TrendingUp,
  AlertTriangle,
  Star,
  CheckCircle,
  Navigation,
  ArrowUpRight,
  ArrowDownLeft,
  Receipt,
  Store,
  KeyRound,
  ArrowRight,
} from 'lucide-react-native';
import { WalletTransactionsSkeleton } from '../../components/Skeleton';
import { PayoutRequestModal } from '../../components/wallet/PayoutRequestModal';
import { StoreSettlementOtpModal } from '../../components/wallet/StoreSettlementOtpModal';

type HistoryTabKey = 'ALL' | 'EARNINGS' | 'PAYOUTS' | 'COD';

const HISTORY_TABS: ReadonlyArray<{ id: HistoryTabKey; label: string }> = [
  { id: 'ALL', label: 'الكل' },
  { id: 'EARNINGS', label: 'الأرباح' },
  { id: 'PAYOUTS', label: 'المسحوبات' },
  { id: 'COD', label: 'توريد كاش' },
];

function showAlert(title: string, message: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

interface TransactionRowProps {
  tx: WalletTransactionItem;
  colors: ColorPalette;
  onPress: (id: string) => void;
}

const TransactionRow = React.memo<TransactionRowProps>(({ tx, colors, onPress }) => {
  const iconBg =
    tx.type === 'EARNING'
      ? colors.successLight
      : tx.type === 'PAYOUT'
      ? colors.primaryLight
      : colors.secondaryLight;

  const statusBg =
    tx.status === 'COMPLETED'
      ? colors.successLight
      : tx.status === 'REJECTED'
      ? colors.dangerLight
      : colors.warningLight;

  const statusColor =
    tx.status === 'COMPLETED'
      ? colors.success
      : tx.status === 'REJECTED'
      ? colors.danger
      : colors.warning;

  const statusLabel =
    tx.status === 'COMPLETED'
      ? 'مكتمل'
      : tx.status === 'REJECTED'
      ? 'مرفوض'
      : 'قيد المعالجة';

  const formattedAmount =
    tx.amount > 0
      ? `+${formatEGP(tx.amount, { forceDecimals: true })}`
      : formatEGP(tx.amount, { forceDecimals: true });

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={() => onPress(tx.id)}
      style={[
        styles.transactionCard,
        Shadows.soft,
        { backgroundColor: colors.card, borderColor: colors.borderLight },
      ]}
    >
      <View style={[styles.txIconBox, { backgroundColor: iconBg }]}>
        {tx.type === 'EARNING' ? (
          <TrendingUp size={18} color={colors.success} />
        ) : tx.type === 'PAYOUT' ? (
          <ArrowUpRight size={18} color={colors.primary} />
        ) : (
          <ArrowDownLeft size={18} color={colors.secondary} />
        )}
      </View>

      <View style={styles.txInfo}>
        <Text numberOfLines={1} style={[styles.txTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
          {tx.title}
        </Text>
        <Text
          numberOfLines={1}
          style={[styles.txSub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}
        >
          {tx.subtitle ? `${tx.subtitle} • ` : ''}
          {tx.date}
        </Text>
      </View>

      <View style={styles.txAmountCol}>
        <Text
          style={[
            styles.txAmount,
            {
              color: tx.amount > 0 ? colors.success : colors.text,
              fontFamily: Fonts.extraBold,
            },
          ]}
        >
          {formattedAmount}
        </Text>
        <View style={[styles.txStatusPill, { backgroundColor: statusBg }]}>
          <Text style={[styles.txStatusText, { color: statusColor, fontFamily: Fonts.medium }]}>
            {statusLabel}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
});

const RowSeparator = () => <View style={styles.rowSeparator} />;

export default function DriverWalletScreen() {
  const isPendingApproval = useAuthStore((s) => s.isPendingApproval);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  if (isPendingApproval && !isAuthenticated) {
    return (
      <PendingLockedFeatureView
        title="المحفظة والأرباح"
        description="ستُفتح المحفظة وسجل الأرباح وطلبات السحب تلقائياً فور مراجعة واعتماد حسابك من الإدارة أو المشرف."
      />
    );
  }
  return <ActiveDriverWalletScreen />;
}

function ActiveDriverWalletScreen() {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);

  const analytics = useTripStore((s) => s.analytics);
  const fetchAnalytics = useTripStore((s) => s.fetchAnalytics);

  const transactions = useWalletStore((s) => s.transactions);
  const walletBalance = useWalletStore((s) => s.balance);
  const isLoadingTransactions = useWalletStore((s) => s.isLoading);
  const fetchTransactions = useWalletStore((s) => s.fetchTransactions);
  const hydrateFromCache = useWalletStore((s) => s.hydrateFromCache);

  const [refreshing, setRefreshing] = useState(false);
  const [showPayoutModal, setShowPayoutModal] = useState(false);
  const [showStoreSettlementModal, setShowStoreSettlementModal] = useState(false);
  const [historyTab, setHistoryTab] = useState<HistoryTabKey>('ALL');

  useEffect(() => {
    void hydrateFromCache();
  }, [hydrateFromCache]);

  useFocusEffect(
    useCallback(() => {
      void Promise.all([fetchAnalytics(), fetchTransactions()]);
    }, [fetchAnalytics, fetchTransactions])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([fetchAnalytics(), fetchTransactions()]);
    setRefreshing(false);
  }, [fetchAnalytics, fetchTransactions]);

  const handleOpenTransaction = useCallback(
    (txId: string) => {
      router.push(`/wallet/transaction/${txId}` as any);
    },
    [router]
  );

  const handlePayoutSuccess = useCallback(
    async (message: string) => {
      await Promise.all([fetchAnalytics(), fetchTransactions()]);
      showAlert('تم بنجاح', message);
    },
    [fetchAnalytics, fetchTransactions]
  );

  const handleStoreSettlementSuccess = useCallback(
    async (title: string, message: string) => {
      await Promise.all([fetchAnalytics(), fetchTransactions()]);
      showAlert(title, message);
    },
    [fetchAnalytics, fetchTransactions]
  );

  const filteredTransactions = useMemo(() => {
    if (historyTab === 'ALL') return transactions;
    if (historyTab === 'EARNINGS') return transactions.filter((tx) => tx.type === 'EARNING');
    if (historyTab === 'PAYOUTS') return transactions.filter((tx) => tx.type === 'PAYOUT');
    return transactions.filter((tx) => tx.type === 'COD_DEPOSIT');
  }, [transactions, historyTab]);

  const cashInHand = parseFloat(analytics?.cash_in_hand || '0') || 0;
  const codCeiling = parseFloat(analytics?.cod_max_ceiling || '500') || 500;
  const ceilingPercent = Math.min(Math.round((cashInHand / (codCeiling || 1)) * 100), 100);
  const isCeilingWarning = ceilingPercent >= 80;

  const renderItem = useCallback(
    ({ item }: { item: WalletTransactionItem }) => (
      <TransactionRow tx={item} colors={colors} onPress={handleOpenTransaction} />
    ),
    [colors, handleOpenTransaction]
  );

  const keyExtractor = useCallback((item: WalletTransactionItem) => String(item.id), []);

  const listHeader = useMemo(
    () => (
      <View style={styles.headerSections}>
        {/* Wallet Balance & Earnings Hero Banner */}
        <View style={[styles.heroCard, Shadows.brand, { backgroundColor: colors.primary }]}>
          <Text style={[styles.heroLabel, { color: colors.white, fontFamily: Fonts.medium }]}>
            رصيد المحفظة المتاح للسحب
          </Text>
          <View style={styles.heroAmountRow}>
            <Text style={[styles.heroAmount, { color: colors.white, fontFamily: Fonts.extraBold }]}>
              {formatEGP(walletBalance, { showSymbol: false, forceDecimals: true })}
            </Text>
            <Text style={[styles.heroCurrency, { color: colors.white, fontFamily: Fonts.bold }]}>
              ج.م
            </Text>
          </View>
          <Text style={[styles.heroSub, { color: colors.white, fontFamily: Fonts.regular }]}>
            أرباح اليوم: {formatEGP(analytics?.earnings_today || 0)} • {analytics?.trips_today_count || 0} طلبات توصيل اليوم
          </Text>

          {/* Quick breakdown row */}
          <View style={styles.heroBreakdown}>
            <View style={styles.breakdownItem}>
              <Text style={[styles.breakdownLabel, { color: colors.white, fontFamily: Fonts.regular }]}>
                أرباح الأسبوع
              </Text>
              <Text style={[styles.breakdownVal, { color: colors.white, fontFamily: Fonts.bold }]}>
                {formatEGP(analytics?.earnings_week || 0)}
              </Text>
            </View>
            <View style={styles.dividerVertical} />
            <View style={styles.breakdownItem}>
              <Text style={[styles.breakdownLabel, { color: colors.white, fontFamily: Fonts.regular }]}>
                أرباح الشهر
              </Text>
              <Text style={[styles.breakdownVal, { color: colors.white, fontFamily: Fonts.bold }]}>
                {formatEGP(analytics?.earnings_month || 0)}
              </Text>
            </View>
          </View>
        </View>

        {/* Primary Action: Withdraw Earnings */}
        <TouchableOpacity
          onPress={() => setShowPayoutModal(true)}
          activeOpacity={0.85}
          style={[styles.payoutActionBtn, Shadows.brand, { backgroundColor: colors.primary }]}
        >
          <ArrowUpRight size={20} color={colors.white} />
          <Text style={[styles.payoutActionBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
            سحب الأرباح
          </Text>
        </TouchableOpacity>

        {/* Single Prominent Store Cash Settlement CTA (OTP Handover) */}
        <TouchableOpacity
          onPress={() => setShowStoreSettlementModal(true)}
          activeOpacity={0.85}
          style={[
            styles.storeSettlementCard,
            Shadows.soft,
            { backgroundColor: colors.card, borderColor: colors.custodyBorder },
          ]}
        >
          <View style={styles.storeSettleRight}>
            <View style={[styles.storeSettleIconBox, { backgroundColor: colors.custodyLight }]}>
              <Store size={22} color={colors.custody} />
            </View>
            <View style={styles.storeSettleTextCol}>
              <View style={styles.storeSettleTitleRow}>
                <Text style={[styles.storeSettleTitle, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                  تسليم كاش المتجر (OTP)
                </Text>
                <KeyRound size={15} color={colors.custody} />
              </View>
              <Text style={[styles.storeSettleSub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                توريد مبالغ طلبات الكاش للمتجر وإخلاء العهدة برمز الأمان
              </Text>
            </View>
          </View>
          <View style={[styles.storeSettleBadge, { backgroundColor: colors.custodyLight }]}>
            <Text style={[styles.storeSettleBadgeText, { color: colors.custody, fontFamily: Fonts.bold }]}>
              تسوية شفت
            </Text>
          </View>
        </TouchableOpacity>

        {/* COD Cash in Hand & Ceiling Meter */}
        <View style={[styles.card, Shadows.soft, { backgroundColor: colors.card }]}>
          <View style={styles.cardTitleRow}>
            <View style={[styles.cardIconBox, { backgroundColor: colors.warningLight }]}>
              <DollarSign size={20} color={colors.warning} />
            </View>
            <View style={styles.cardTitleText}>
              <Text style={[styles.cardTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                النقدية في عهدتك (COD)
              </Text>
              <Text style={[styles.cardSubtitle, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                الحد الأقصى المسموح به: {formatEGP(codCeiling)}
              </Text>
            </View>
          </View>

          {/* Progress Bar */}
          <View style={styles.meterContainer}>
            <View style={styles.meterLabels}>
              <Text style={[styles.meterValue, { color: colors.text, fontFamily: Fonts.bold }]}>
                {formatEGP(cashInHand, { forceDecimals: true })}
              </Text>
              <Text
                style={[
                  styles.meterPercent,
                  { color: isCeilingWarning ? colors.danger : colors.primary, fontFamily: Fonts.bold },
                ]}
              >
                {ceilingPercent}% من الحد
              </Text>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: colors.surface }]}>
              <View
                style={[
                  styles.progressBar,
                  {
                    width: `${ceilingPercent}%`,
                    backgroundColor: isCeilingWarning ? colors.danger : colors.primary,
                  },
                ]}
              />
            </View>
          </View>

          {isCeilingWarning ? (
            <View style={[styles.warningBox, { backgroundColor: colors.dangerLight }]}>
              <AlertTriangle size={18} color={colors.danger} />
              <Text style={[styles.warningText, { color: colors.danger, fontFamily: Fonts.medium }]}>
                اقتربت من الحد الأقصى للنقدية. يرجى تسليم العهدة للمتاجر عبر رمز OTP لمتابعة استقبال طلبات الدفع عند الاستلام.
              </Text>
            </View>
          ) : null}
        </View>

        {/* 2x2 Performance Metrics Grid (flex: 1 rows) */}
        <View style={styles.metricsWrapper}>
          <View style={styles.metricsRow}>
            <View style={[styles.metricCard, Shadows.soft, { backgroundColor: colors.card }]}>
              <View style={[styles.metricIconBox, { backgroundColor: colors.successLight }]}>
                <CheckCircle size={22} color={colors.success} />
              </View>
              <Text style={[styles.metricValue, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                {analytics?.total_delivered || 0}
              </Text>
              <Text style={[styles.metricLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                طلبات مكتملة
              </Text>
            </View>

            <View style={[styles.metricCard, Shadows.soft, { backgroundColor: colors.card }]}>
              <View style={[styles.metricIconBox, { backgroundColor: colors.warningLight }]}>
                <Star size={22} color={colors.warning} fill={colors.warning} />
              </View>
              <Text style={[styles.metricValue, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                {analytics?.rating ? Number(analytics.rating).toFixed(1) : '5.0'}
              </Text>
              <Text style={[styles.metricLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                تقييم الكابتن
              </Text>
            </View>
          </View>

          <View style={styles.metricsRow}>
            <View style={[styles.metricCard, Shadows.soft, { backgroundColor: colors.card }]}>
              <View style={[styles.metricIconBox, { backgroundColor: colors.primaryLight }]}>
                <Navigation size={22} color={colors.primary} />
              </View>
              <Text style={[styles.metricValue, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                {formatDistanceKm(analytics?.total_distance_km || 0)}
              </Text>
              <Text style={[styles.metricLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                إجمالي المسافة
              </Text>
            </View>

            <View style={[styles.metricCard, Shadows.soft, { backgroundColor: colors.card }]}>
              <View style={[styles.metricIconBox, { backgroundColor: colors.secondaryLight }]}>
                <TrendingUp size={22} color={colors.secondary} />
              </View>
              <Text style={[styles.metricValue, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                {analytics?.trips_week_count || 0}
              </Text>
              <Text style={[styles.metricLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                رحلات هذا الأسبوع
              </Text>
            </View>
          </View>
        </View>

        {/* Transaction History Header & Filter Pills */}
        <View style={styles.historySectionHeader}>
          <View style={styles.cardTitleRow}>
            <View style={[styles.cardIconBox, { backgroundColor: colors.primaryLight }]}>
              <Receipt size={20} color={colors.primary} />
            </View>
            <View style={styles.cardTitleText}>
              <Text style={[styles.cardTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                سجل المعاملات والحركات المالية
              </Text>
              <Text style={[styles.cardSubtitle, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                تفاصيل الأرباح، السحوبات، وتوريد العهد
              </Text>
            </View>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterTabsRow}
          >
            {HISTORY_TABS.map((tab) => {
              const isSelected = historyTab === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  onPress={() => setHistoryTab(tab.id)}
                  activeOpacity={0.8}
                  style={[
                    styles.filterTabPill,
                    {
                      backgroundColor: isSelected ? colors.primary : colors.card,
                      borderColor: isSelected ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.filterTabLabel,
                      {
                        color: isSelected ? colors.white : colors.textSecondary,
                        fontFamily: isSelected ? Fonts.bold : Fonts.medium,
                      },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </View>
    ),
    [colors, walletBalance, analytics, cashInHand, codCeiling, ceilingPercent, isCeilingWarning, historyTab]
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Symmetrical Centered Header */}
      <View
        style={[
          styles.header,
          Shadows.soft,
          { backgroundColor: colors.card, borderBottomColor: colors.borderLight },
        ]}
      >
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'))}
          activeOpacity={0.8}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
          accessibilityLabel="العودة للإعدادات"
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
          المحفظة والأرباح
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      {/* FlashList of Transactions with Hero + Metrics Header */}
      <FlashList
        data={filteredTransactions}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ListHeaderComponent={listHeader}
        ItemSeparatorComponent={RowSeparator}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
            progressBackgroundColor={colors.card}
          />
        }
        ListEmptyComponent={
          isLoadingTransactions ? (
            <WalletTransactionsSkeleton />
          ) : (
            <View style={[styles.emptyCard, Shadows.soft, { backgroundColor: colors.card }]}>
              <View style={[styles.emptyIconCircle, { backgroundColor: colors.surface }]}>
                <Receipt size={32} color={colors.textMuted} />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                لا توجد معاملات مالية هنا
              </Text>
              <Text style={[styles.emptySub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                ستظهر جميع أرباح التوصيل وطلبات السحب وتوريد الكاش في هذا السجل تلقائياً
              </Text>
            </View>
          )
        }
      />

      {/* Extracted Modals */}
      <PayoutRequestModal
        visible={showPayoutModal}
        walletBalance={walletBalance}
        onClose={() => setShowPayoutModal(false)}
        onSuccess={handlePayoutSuccess}
      />

      <StoreSettlementOtpModal
        visible={showStoreSettlementModal}
        onClose={() => setShowStoreSettlementModal(false)}
        onSuccess={handleStoreSettlementSuccess}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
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
  headerTitle: {
    fontSize: 18,
    textAlign: 'center',
  },
  listContent: {
    paddingBottom: Spacing.xxl + 24,
  },
  headerSections: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    gap: Spacing.md,
    paddingBottom: Spacing.md,
  },
  heroCard: {
    borderRadius: Radius.xl,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: 4,
  },
  heroLabel: {
    fontSize: 14,
    opacity: 0.92,
  },
  heroAmountRow: {
    flexDirection: 'row-reverse',
    alignItems: 'baseline',
    gap: 6,
  },
  heroCurrency: {
    fontSize: 20,
  },
  heroAmount: {
    fontSize: 38,
  },
  heroSub: {
    fontSize: 12,
    opacity: 0.88,
    marginTop: 2,
    textAlign: 'center',
  },
  heroBreakdown: {
    flexDirection: 'row-reverse',
    width: '100%',
    marginTop: Spacing.lg,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.22)',
    justifyContent: 'space-around',
  },
  breakdownItem: {
    alignItems: 'center',
  },
  breakdownLabel: {
    fontSize: 12,
    opacity: 0.84,
  },
  breakdownVal: {
    fontSize: 16,
    marginTop: 2,
  },
  dividerVertical: {
    width: 1,
    height: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  payoutActionBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: Radius.lg,
    gap: 8,
  },
  payoutActionBtnText: {
    fontSize: 15,
  },
  storeSettlementCard: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
    borderRadius: Radius.xl,
    borderWidth: 1,
    gap: Spacing.sm,
  },
  storeSettleRight: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.md,
    flex: 1,
  },
  storeSettleIconBox: {
    width: 44,
    height: 44,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storeSettleTextCol: {
    flex: 1,
    alignItems: 'flex-end',
  },
  storeSettleTitleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  storeSettleTitle: {
    fontSize: 14,
    textAlign: 'right',
  },
  storeSettleSub: {
    fontSize: 11,
    marginTop: 2,
    textAlign: 'right',
    lineHeight: 16,
  },
  storeSettleBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  storeSettleBadgeText: {
    fontSize: 11,
  },
  card: {
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  cardTitleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  cardIconBox: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitleText: {
    flex: 1,
    alignItems: 'flex-end',
  },
  cardTitle: {
    fontSize: 15,
    textAlign: 'right',
  },
  cardSubtitle: {
    fontSize: 12,
    marginTop: 2,
    textAlign: 'right',
  },
  meterContainer: {
    gap: 6,
  },
  meterLabels: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  meterValue: {
    fontSize: 16,
  },
  meterPercent: {
    fontSize: 13,
  },
  progressTrack: {
    height: 10,
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    borderRadius: Radius.full,
  },
  warningBox: {
    flexDirection: 'row-reverse',
    padding: Spacing.md,
    borderRadius: Radius.md,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  warningText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'right',
  },
  metricsWrapper: {
    gap: Spacing.md,
  },
  metricsRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.md,
  },
  metricCard: {
    flex: 1,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    alignItems: 'center',
    gap: 4,
  },
  metricIconBox: {
    width: 44,
    height: 44,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  metricValue: {
    fontSize: 19,
    textAlign: 'center',
  },
  metricLabel: {
    fontSize: 12,
    textAlign: 'center',
  },
  historySectionHeader: {
    gap: Spacing.md,
    marginTop: Spacing.xs,
  },
  filterTabsRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.sm,
    alignItems: 'center',
  },
  filterTabPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterTabLabel: {
    fontSize: 12,
  },
  rowSeparator: {
    height: Spacing.sm,
  },
  transactionCard: {
    marginHorizontal: Spacing.lg,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    gap: Spacing.sm,
  },
  txIconBox: {
    width: 38,
    height: 38,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txInfo: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 2,
  },
  txTitle: {
    fontSize: 13,
    textAlign: 'right',
  },
  txSub: {
    fontSize: 11,
    textAlign: 'right',
  },
  txAmountCol: {
    alignItems: 'flex-start',
    gap: 3,
  },
  txAmount: {
    fontSize: 14,
  },
  txStatusPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  txStatusText: {
    fontSize: 10,
  },
  emptyCard: {
    marginHorizontal: Spacing.lg,
    borderRadius: Radius.xl,
    paddingVertical: Spacing.xxl,
    paddingHorizontal: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  emptyIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 15,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 260,
  },
});
