import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  ActivityIndicator,
  Platform,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTripStore } from '../../store/tripStore';
import { useThemeStore } from '../../store/themeStore';
import { useWalletStore } from '../../store/walletStore';
import { Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import { api } from '../../services/api';
import {
  Wallet,
  DollarSign,
  TrendingUp,
  AlertTriangle,
  Star,
  CheckCircle,
  Navigation,
  ArrowUpRight,
  ArrowDownLeft,
  X,
  CreditCard,
  Building,
  Smartphone,
  Receipt,
  Clock,
  Sparkles,
  Store,
  KeyRound,
  ShieldCheck,
  ArrowRight,
  Camera,
} from 'lucide-react-native';

function showAlert(title: string, message: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

export default function DriverWalletScreen() {
  const router = useRouter();
  const { colors } = useThemeStore();
  const { analytics, fetchAnalytics } = useTripStore();
  const [refreshing, setRefreshing] = useState(false);

  // Modals state
  const [showPayoutModal, setShowPayoutModal] = useState(false);
  const [showSettlementModal, setShowSettlementModal] = useState(false);
  const [showStoreSettlementModal, setShowStoreSettlementModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Store Shift Settlement state
  const [pendingStoreSettlements, setPendingStoreSettlements] = useState<any[]>([]);
  const [isLoadingPendingSettlements, setIsLoadingPendingSettlements] = useState(false);
  const [selectedStoreId, setSelectedStoreId] = useState<string>('');
  const [storeOtpCode, setStoreOtpCode] = useState('');
  const [isVerifyingStoreOtp, setIsVerifyingStoreOtp] = useState(false);

  // Payout form
  const [payoutMethod, setPayoutMethod] = useState<'INSTAPAY' | 'VODAFONE_CASH' | 'BANK'>('INSTAPAY');
  const [payoutIdentifier, setPayoutIdentifier] = useState('');
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutError, setPayoutError] = useState<string | null>(null);

  // Settlement form
  const [settlementMethod, setSettlementMethod] = useState<'FAWRY' | 'BRANCH' | 'BANK_TRANSFER'>('FAWRY');
  const [settlementReference, setSettlementReference] = useState('');
  const [settlementAmount, setSettlementAmount] = useState('');
  const [receiptFile, setReceiptFile] = useState<any>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [settlementError, setSettlementError] = useState<string | null>(null);
  const receiptInputRef = useRef<HTMLInputElement | null>(null);

  // History Tab Filter
  const [historyTab, setHistoryTab] = useState<'ALL' | 'EARNINGS' | 'PAYOUTS' | 'COD'>('ALL');

  const { transactions, balance: walletBalance, isLoading: isLoadingTransactions, fetchTransactions } = useWalletStore();

  useEffect(() => {
    fetchAnalytics();
    fetchTransactions();
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchAnalytics(), fetchTransactions()]);
    setRefreshing(false);
  };

  const cashInHand = parseFloat(analytics?.cash_in_hand || '0');
  const codCeiling = parseFloat(analytics?.cod_max_ceiling || '500');
  const ceilingPercent = Math.min(Math.round((cashInHand / (codCeiling || 1)) * 100), 100);
  const isCeilingWarning = ceilingPercent >= 80;
  const currentEarnings = parseFloat(analytics?.earnings_today || '0');

  // Submit Payout Request
  const handleRequestPayout = async () => {
    setPayoutError(null);
    const amountNum = parseFloat(payoutAmount);
    if (!payoutAmount || isNaN(amountNum) || amountNum <= 0) {
      setPayoutError('يرجى إدخال مبلغ صحيح لسحبه');
      return;
    }
    if (amountNum < 50) {
      setPayoutError('الحد الأدنى لسحب الأرباح هو 50 ج.م');
      return;
    }
    if (!payoutIdentifier.trim()) {
      setPayoutError('يرجى إدخال تفاصيل حساب التحويل (رقم المحفظة أو عنوان InstaPay)');
      return;
    }

    setIsSubmitting(true);
    const methodLabel =
      payoutMethod === 'INSTAPAY'
        ? 'انستاباي'
        : payoutMethod === 'VODAFONE_CASH'
        ? 'فودافون كاش'
        : 'تحويل بنكي';

    const res = await api.post('/api/v1/driver/wallet/payout-request/', {
      amount: amountNum.toFixed(2),
      note: `${methodLabel}: ${payoutIdentifier.trim()}`,
    });

    setIsSubmitting(false);

    if (res.data) {
      setShowPayoutModal(false);
      setPayoutAmount('');
      setPayoutIdentifier('');
      setPayoutError(null);
      await Promise.all([fetchAnalytics(), fetchTransactions()]);
      showAlert(
        'تم بنجاح',
        res.data.message || `تم رفع طلب سحب مبلغ ${amountNum} ج.م بنجاح، وسيتم إيداعها بحسابك خلال ساعتين.`
      );
    } else {
      setPayoutError(res.error || 'حدث خطأ أثناء إرسال طلب السحب');
    }
  };

  // Submit COD Settlement (requires receipt screenshot)
  const handleSettleCOD = async () => {
    setSettlementError(null);
    const rawAmount = settlementAmount.trim() || (cashInHand > 0 ? String(cashInHand) : '');
    const amountNum = parseFloat(rawAmount);
    if (!rawAmount || isNaN(amountNum) || amountNum <= 0) {
      setSettlementError('يرجى إدخال مبلغ صحيح للتوريد');
      return;
    }
    if (!settlementReference.trim()) {
      setSettlementError('يرجى إدخال رقم إيصال الدفع أو المرجع');
      return;
    }
    if (!receiptFile) {
      setSettlementError('يرجى إرفاق صورة (سكرين شوت) إيصال التوريد');
      return;
    }

    setIsSubmitting(true);
    const formData = new FormData();
    formData.append('amount', amountNum.toFixed(2));
    formData.append('reference_number', `${settlementMethod}-${settlementReference.trim()}`);
    formData.append('receipt_screenshot', receiptFile);

    const res = await api.post('/api/v1/driver/wallet/cash-deposit/', formData);

    setIsSubmitting(false);

    if (res.data) {
      setShowSettlementModal(false);
      setSettlementReference('');
      setSettlementAmount('');
      setReceiptFile(null);
      setReceiptPreview(null);
      setSettlementError(null);
      if (receiptInputRef.current) receiptInputRef.current.value = '';
      await Promise.all([fetchAnalytics(), fetchTransactions()]);
      showAlert(
        'تم استلام إيصال التوريد',
        res.data.message || `تم إرسال إيصال التوريد لمبلغ ${amountNum} ج.م وبانتظار مراجعة واعتماد الإدارة.`
      );
    } else {
      setSettlementError(res.error || 'حدث خطأ أثناء إرسال بيانات التوريد');
    }
  };

  // Fetch Pending Settlements with Stores
  const fetchPendingStoreSettlements = async () => {
    setIsLoadingPendingSettlements(true);
    const res = await api.get('/api/v1/driver/settlement/pending/');
    const list = Array.isArray(res.data) 
      ? res.data 
      : (res.data?.settlements || []);
    setPendingStoreSettlements(list);
    if (list.length > 0 && !selectedStoreId) {
      const first = list[0];
      setSelectedStoreId(first.restaurant_id || first.restaurant || first.id);
    }
    setIsLoadingPendingSettlements(false);
  };

  // Verify Store OTP & Settle Shift
  const handleVerifyStoreOtp = async () => {
    if (!selectedStoreId) {
      Alert.alert('تنبيه', 'يرجى اختيار المتجر المراد تسليم النقدية له');
      return;
    }
    if (!storeOtpCode.trim() || storeOtpCode.trim().length !== 6) {
      Alert.alert('تنبيه', 'يرجى إدخال رمز التحقق OTP المكون من 6 أرقام والمقدم من المتجر');
      return;
    }

    setIsVerifyingStoreOtp(true);
    const targetSettlement = pendingStoreSettlements.find(
      (s) => (s.restaurant_id === selectedStoreId || s.restaurant === selectedStoreId || s.id === selectedStoreId)
    );
    const res = await api.post('/api/v1/driver/settlement/verify-otp/', {
      settlement_id: targetSettlement?.id,
      restaurant_id: targetSettlement?.restaurant_id || targetSettlement?.restaurant || selectedStoreId,
      otp_code: storeOtpCode.trim(),
    });

    if (res.data) {
      const settled = res.data.settlement;
      const remainingCash = res.data.remaining_cash_in_hand;
      const goodsAmount = parseFloat(settled?.total_goods_amount || '0');

      await Promise.all([fetchAnalytics(), fetchTransactions()]);

      showAlert(
        'تم إخلاء العهدة بنجاح',
        `تم تأكيد تسليم الكاش للمتجر بمبلغ ${goodsAmount.toFixed(2)} ج.م وإخلاء عهدتك.\nالمتبقي في عهدتك: ${Number(remainingCash ?? 0).toFixed(2)} ج.م`
      );

      setShowStoreSettlementModal(false);
      setStoreOtpCode('');
      await fetchPendingStoreSettlements();
    } else {
      showAlert('خطأ في التحقق', res.error || 'رمز OTP غير صحيح أو منتهي الصلاحية');
    }
    setIsVerifyingStoreOtp(false);
  };

  // Filtered transactions
  const filteredTransactions = transactions.filter((tx) => {
    if (historyTab === 'ALL') return true;
    if (historyTab === 'EARNINGS') return tx.type === 'EARNING';
    if (historyTab === 'PAYOUTS') return tx.type === 'PAYOUT';
    if (historyTab === 'COD') return tx.type === 'COD_DEPOSIT';
    return true;
  });

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, Shadows.soft, { backgroundColor: colors.card }]}>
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
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {/* Wallet Balance & Earnings Hero Banner */}
        <View style={[styles.heroCard, Shadows.brand, { backgroundColor: colors.primary }]}>
          <Text style={[styles.heroLabel, { fontFamily: Fonts.medium }]}>
            رصيد المحفظة المتاح للسحب
          </Text>
          <View style={styles.heroAmountRow}>
            <Text style={[styles.heroCurrency, { fontFamily: Fonts.bold }]}>ج.م</Text>
            <Text style={[styles.heroAmount, { fontFamily: Fonts.extraBold }]}>
              {Number(walletBalance || 0).toFixed(2)}
            </Text>
          </View>
          <Text style={[styles.heroSub, { fontFamily: Fonts.regular }]}>
            أرباح اليوم: {analytics?.earnings_today || '0.00'} ج.م • {analytics?.trips_today_count || 0} طلبات توصيل اليوم
          </Text>

          {/* Quick breakdown row */}
          <View style={styles.heroBreakdown}>
            <View style={styles.breakdownItem}>
              <Text style={[styles.breakdownLabel, { fontFamily: Fonts.regular }]}>أرباح الأسبوع</Text>
              <Text style={[styles.breakdownVal, { fontFamily: Fonts.bold }]}>
                {analytics?.earnings_week || '0'} ج.م
              </Text>
            </View>
            <View style={styles.dividerVertical} />
            <View style={styles.breakdownItem}>
              <Text style={[styles.breakdownLabel, { fontFamily: Fonts.regular }]}>أرباح الشهر</Text>
              <Text style={[styles.breakdownVal, { fontFamily: Fonts.bold }]}>
                {analytics?.earnings_month || '0'} ج.م
              </Text>
            </View>
          </View>
        </View>

        {/* Action Buttons: Payout & COD Settlement */}
        <View style={styles.actionButtonsRow}>
          <TouchableOpacity
            onPress={() => setShowPayoutModal(true)}
            activeOpacity={0.8}
            style={[styles.actionBtn, { backgroundColor: colors.primary }]}
          >
            <ArrowUpRight size={20} color="#FFFFFF" />
            <Text style={[styles.actionBtnText, { fontFamily: Fonts.bold }]}>
              سحب الأرباح
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              setSettlementAmount(cashInHand > 0 ? String(cashInHand) : '');
              setShowSettlementModal(true);
            }}
            activeOpacity={0.8}
            style={[styles.actionBtn, { backgroundColor: colors.secondary }]}
          >
            <ArrowDownLeft size={20} color="#FFFFFF" />
            <Text style={[styles.actionBtnText, { fontFamily: Fonts.bold }]}>
              توريد الكاش
            </Text>
          </TouchableOpacity>
        </View>

        {/* Store End-of-Shift Cash Settlement Button (OTP Handover) */}
        <TouchableOpacity
          onPress={() => {
            fetchPendingStoreSettlements();
            setShowStoreSettlementModal(true);
          }}
          activeOpacity={0.85}
          style={[styles.storeSettlementCard, Shadows.soft, { backgroundColor: colors.card }]}
        >
          <View style={styles.storeSettleRight}>
            <View style={[styles.storeSettleIconBox, { backgroundColor: colors.primary }]}>
              <Store size={22} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 6 }}>
                <Text style={[styles.storeSettleTitle, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                  تسليم كاش للمتجر (رمز OTP)
                </Text>
                <KeyRound size={16} color={colors.primary} />
              </View>
              <Text style={[styles.storeSettleSub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                توريد مبالغ طلبات الكاش للمتجر وإخلاء العهدة برمز الأمان
              </Text>
            </View>
          </View>
          <View style={[styles.storeSettleBadge, { backgroundColor: colors.primaryLight }]}>
            <Text style={[styles.storeSettleBadgeText, { color: colors.primary, fontFamily: Fonts.bold }]}>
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
                الحد الأقصى المسموح به: {codCeiling} ج.م
              </Text>
            </View>
          </View>

          {/* Progress Bar */}
          <View style={styles.meterContainer}>
            <View style={styles.meterLabels}>
              <Text style={[styles.meterValue, { color: colors.text, fontFamily: Fonts.bold }]}>
                {cashInHand.toFixed(2)} ج.م
              </Text>
              <Text style={[styles.meterPercent, { color: isCeilingWarning ? colors.danger : colors.primary, fontFamily: Fonts.bold }]}>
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

          {isCeilingWarning && (
            <View style={[styles.warningBox, { backgroundColor: colors.dangerLight }]}>
              <AlertTriangle size={18} color={colors.danger} />
              <Text style={[styles.warningText, { color: colors.danger, fontFamily: Fonts.medium }]}>
                اقتربت من الحد الأقصى للنقدية. يرجى توريد الكاش للفرع أو عبر فوري لمتابعة استقبال طلبات الدفع عند الاستلام.
              </Text>
            </View>
          )}
        </View>

        {/* Performance Metrics */}
        <View style={styles.metricsGrid}>
          {/* Total Delivered */}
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

          {/* Rating */}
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

          {/* Total Distance */}
          <View style={[styles.metricCard, Shadows.soft, { backgroundColor: colors.card }]}>
            <View style={[styles.metricIconBox, { backgroundColor: colors.primaryLight }]}>
              <Navigation size={22} color={colors.primary} />
            </View>
            <Text style={[styles.metricValue, { color: colors.text, fontFamily: Fonts.extraBold }]}>
              {analytics?.total_distance_km || 0}
            </Text>
            <Text style={[styles.metricLabel, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              إجمالي الكيلومترات
            </Text>
          </View>

          {/* Trips This Week */}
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

        {/* Transaction History Section */}
        <View style={[styles.card, Shadows.soft, { backgroundColor: colors.card, marginTop: Spacing.xs }]}>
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

          {/* History Filter Tabs */}
          <View style={styles.filterTabsRow}>
            {(
              [
                { id: 'ALL', label: 'الكل' },
                { id: 'EARNINGS', label: 'الأرباح' },
                { id: 'PAYOUTS', label: 'المسحوبات' },
                { id: 'COD', label: 'توريد كاش' },
              ] as const
            ).map((tab) => (
              <TouchableOpacity
                key={tab.id}
                onPress={() => setHistoryTab(tab.id)}
                style={[
                  styles.filterTabPill,
                  historyTab === tab.id
                    ? { backgroundColor: colors.primary }
                    : { backgroundColor: colors.surface },
                ]}
              >
                <Text
                  style={[
                    styles.filterTabLabel,
                    {
                      color: historyTab === tab.id ? '#FFFFFF' : colors.textSecondary,
                      fontFamily: historyTab === tab.id ? Fonts.bold : Fonts.medium,
                    },
                  ]}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Transactions List */}
          <View style={styles.transactionsList}>
            {isLoadingTransactions && filteredTransactions.length === 0 ? (
              <View style={{ paddingVertical: Spacing.lg, alignItems: 'center' }}>
                <ActivityIndicator size="small" color={colors.primary} />
              </View>
            ) : filteredTransactions.length === 0 ? (
              <Text style={{ textAlign: 'center', color: colors.textSecondary, fontFamily: Fonts.regular, paddingVertical: Spacing.md }}>
                لا توجد معاملات مالية مسجلة حتى الآن
              </Text>
            ) : (
              filteredTransactions.map((tx) => (
              <TouchableOpacity
                key={tx.id}
                activeOpacity={0.75}
                onPress={() => router.push(`/wallet/transaction/${tx.id}` as any)}
                style={[styles.transactionRow, { borderBottomColor: colors.surface }]}
              >
                <View
                  style={[
                    styles.txIconBox,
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
                    <TrendingUp size={18} color={colors.success} />
                  ) : tx.type === 'PAYOUT' ? (
                    <ArrowUpRight size={18} color={colors.primary} />
                  ) : (
                    <ArrowDownLeft size={18} color={colors.secondary} />
                  )}
                </View>

                <View style={styles.txInfo}>
                  <Text style={[styles.txTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                    {tx.title}
                  </Text>
                  <Text style={[styles.txSub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                    {tx.subtitle} • {tx.date}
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
                    {tx.amount > 0 ? `+${tx.amount.toFixed(2)}` : tx.amount.toFixed(2)} ج.م
                  </Text>
                  <View
                    style={[
                      styles.txStatusPill,
                      {
                        backgroundColor:
                          tx.status === 'COMPLETED'
                            ? colors.successLight
                            : tx.status === 'REJECTED'
                            ? colors.dangerLight
                            : colors.warningLight,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.txStatusText,
                        {
                          color:
                            tx.status === 'COMPLETED'
                              ? colors.success
                              : tx.status === 'REJECTED'
                              ? colors.danger
                              : colors.warning,
                          fontFamily: Fonts.medium,
                        },
                      ]}
                    >
                      {tx.status === 'COMPLETED'
                        ? 'مكتمل'
                        : tx.status === 'REJECTED'
                        ? 'مرفوض'
                        : 'قيد المعالجة'}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>
            )))}
          </View>
        </View>
      </ScrollView>

      {/* Payout Modal */}
      <Modal
        visible={showPayoutModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowPayoutModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, Shadows.floating, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={() => setShowPayoutModal(false)}
                style={[styles.modalCloseBtn, { backgroundColor: colors.surface }]}
              >
                <X size={18} color={colors.textSecondary} />
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                طلب سحب أرباحك
              </Text>
            </View>

            <Text style={[styles.modalSubtitle, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              الرصيد المتاح للسحب: {Number(walletBalance || 0).toFixed(2)} ج.م — اختر طريقة السحب وأدخل المبلغ (الحد الأدنى 50 ج.م):
            </Text>

            {payoutError && (
              <View style={{ backgroundColor: colors.dangerLight, padding: 10, borderRadius: Radius.md }}>
                <Text style={{ color: colors.danger, fontFamily: Fonts.bold, fontSize: 12, textAlign: 'right' }}>
                  {payoutError}
                </Text>
              </View>
            )}

            {/* Method Selector */}
            <View style={styles.methodSelectorRow}>
              {[
                { id: 'INSTAPAY', label: 'انستاباي', icon: Sparkles },
                { id: 'VODAFONE_CASH', label: 'فودافون كاش', icon: Smartphone },
                { id: 'BANK', label: 'تحويل بنكي', icon: Building },
              ].map((m) => {
                const IconComponent = m.icon;
                const isSelected = payoutMethod === m.id;
                return (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => setPayoutMethod(m.id as any)}
                    style={[
                      styles.methodOption,
                      {
                        backgroundColor: isSelected ? colors.primaryLight : colors.surface,
                      },
                    ]}
                  >
                    <IconComponent size={20} color={isSelected ? colors.primary : colors.textSecondary} />
                    <Text
                      style={[
                        styles.methodLabel,
                        {
                          color: isSelected ? colors.primary : colors.text,
                          fontFamily: isSelected ? Fonts.bold : Fonts.medium,
                        },
                      ]}
                    >
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Identifier input */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                {payoutMethod === 'INSTAPAY'
                  ? 'عنوان الدفع اللحظي (IPA) أو رقم الهاتف:'
                  : payoutMethod === 'VODAFONE_CASH'
                  ? 'رقم محفظة فودافون كاش:'
                  : 'رقم الآيبان البنكي (IBAN):'}
              </Text>
              <TextInput
                style={[
                  styles.textInput,
                  {
                    backgroundColor: colors.surface,
                    color: colors.text,
                    fontFamily: Fonts.medium,
                  },
                ]}
                placeholder={
                  payoutMethod === 'INSTAPAY'
                    ? 'user@instapay أو 01012345678'
                    : payoutMethod === 'VODAFONE_CASH'
                    ? '010XXXXXXXX'
                    : 'EG0000000000000000000000000'
                }
                placeholderTextColor={colors.textMuted}
                value={payoutIdentifier}
                onChangeText={setPayoutIdentifier}
                textAlign="right"
              />
            </View>

            {/* Amount input */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                المبلغ المراد سحبه (ج.م):
              </Text>
              <TextInput
                style={[
                  styles.textInput,
                  {
                    backgroundColor: colors.surface,
                    color: colors.text,
                    fontFamily: Fonts.extraBold,
                    fontSize: 18,
                  },
                ]}
                placeholder="100"
                placeholderTextColor={colors.textMuted}
                keyboardType="numeric"
                value={payoutAmount}
                onChangeText={setPayoutAmount}
                textAlign="center"
              />
            </View>

            {/* Submit Payout Button */}
            <TouchableOpacity
              onPress={handleRequestPayout}
              disabled={isSubmitting}
              style={[styles.modalSubmitBtn, { backgroundColor: colors.primary }]}
            >
              {isSubmitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={[styles.modalSubmitBtnText, { fontFamily: Fonts.bold }]}>
                  تأكيد وإرسال طلب السحب
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* COD Settlement Modal */}
      <Modal
        visible={showSettlementModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSettlementModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, Shadows.floating, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={() => setShowSettlementModal(false)}
                style={[styles.modalCloseBtn, { backgroundColor: colors.surface }]}
              >
                <X size={18} color={colors.textSecondary} />
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                تسوية وتوريد الكاش
              </Text>
            </View>

            {/* Current COD Banner */}
            <View style={[styles.settleBanner, { backgroundColor: colors.warningLight }]}>
              <Text style={[styles.settleBannerTitle, { color: colors.warning, fontFamily: Fonts.bold }]}>
                إجمالي العهدة النقدية الحالية
              </Text>
              <Text style={[styles.settleBannerAmount, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                {cashInHand.toFixed(2)} ج.م
              </Text>
            </View>

            {/* Settlement Instructions */}
            <View style={styles.methodSelectorRow}>
              {[
                { id: 'FAWRY', label: 'كود فوري', icon: Smartphone },
                { id: 'BRANCH', label: 'مقر الفرع', icon: Building },
                { id: 'BANK_TRANSFER', label: 'حساب بنكي', icon: CreditCard },
              ].map((m) => {
                const IconComponent = m.icon;
                const isSelected = settlementMethod === m.id;
                return (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => setSettlementMethod(m.id as any)}
                    style={[
                      styles.methodOption,
                      {
                        backgroundColor: isSelected ? colors.secondaryLight : colors.surface,
                      },
                    ]}
                  >
                    <IconComponent size={20} color={isSelected ? colors.secondary : colors.textSecondary} />
                    <Text
                      style={[
                        styles.methodLabel,
                        {
                          color: isSelected ? colors.secondary : colors.text,
                          fontFamily: isSelected ? Fonts.bold : Fonts.medium,
                        },
                      ]}
                    >
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={[styles.guideBox, { backgroundColor: colors.surface }]}>
              <Text style={[styles.guideText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                {settlementMethod === 'FAWRY'
                  ? 'كود خدمة فوري لتوريد مناديب هاتلي: 71982. احتفظ بإيصال فوري وأدخل رقمه المرجعي بالأسفل.'
                  : settlementMethod === 'BRANCH'
                  ? 'يرجى التوجه إلى مقر الإدارة الرئيسي أو أقرب فرع تشغيلي وتسليم المبلغ لمسؤول الخزينة مع استلام وصل استلام.'
                  : 'رقم حساب شركة هاتلي (CIB): EG1200000001000987654321. حوّل المبلغ وأدخل رقم العملية.'}
                {'\n'}يُخصم المبلغ من إجمالي العهدة تلقائياً، وأي فائض يُضاف لرصيد محفظتك بعد الاعتماد.
              </Text>
            </View>

            {/* Settlement Amount input */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                مبلغ التوريد (ج.م):
              </Text>
              <TextInput
                style={[
                  styles.textInput,
                  {
                    backgroundColor: colors.surface,
                    color: colors.text,
                    fontFamily: Fonts.extraBold,
                    fontSize: 18,
                  },
                ]}
                placeholder={cashInHand > 0 ? cashInHand.toFixed(2) : '100'}
                placeholderTextColor={colors.textMuted}
                keyboardType="decimal-pad"
                value={settlementAmount}
                onChangeText={setSettlementAmount}
                textAlign="center"
              />
            </View>

            {/* Reference Number input */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                رقم إيصال السداد / المرجع:
              </Text>
              <TextInput
                style={[
                  styles.textInput,
                  {
                    backgroundColor: colors.surface,
                    color: colors.text,
                    fontFamily: Fonts.medium,
                  },
                ]}
                placeholder="مثال: FW-9821345"
                placeholderTextColor={colors.textMuted}
                value={settlementReference}
                onChangeText={setSettlementReference}
                textAlign="right"
              />
            </View>

            {/* Screenshot Upload (Mandatory) */}
            {Platform.OS === 'web' && (
              <input
                ref={receiptInputRef as any}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e: any) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setReceiptFile(file);
                    setReceiptPreview(URL.createObjectURL(file));
                    setSettlementError(null);
                  }
                }}
              />
            )}

            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                صورة إيصال التوريد (سكرين شوت) *:
              </Text>
              <TouchableOpacity
                onPress={() => Platform.OS === 'web' && receiptInputRef.current?.click()}
                activeOpacity={0.8}
                style={{
                  borderWidth: 1.5,
                  borderStyle: 'dashed',
                  borderColor: receiptPreview ? colors.success : colors.primary,
                  backgroundColor: colors.surface,
                  borderRadius: Radius.lg,
                  padding: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                {receiptPreview ? (
                  <Image
                    source={{ uri: receiptPreview }}
                    style={{ width: '100%', height: 120, borderRadius: Radius.md }}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 8 }}>
                    <Camera size={20} color={colors.primary} />
                    <Text style={{ color: colors.primary, fontFamily: Fonts.bold, fontSize: 13 }}>
                      إرفاق سكرين شوت الإيصال (مطلوب)
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>

            {settlementError && (
              <View style={{ backgroundColor: colors.dangerLight, padding: 10, borderRadius: Radius.md }}>
                <Text style={{ color: colors.danger, fontFamily: Fonts.bold, fontSize: 12, textAlign: 'right' }}>
                  {settlementError}
                </Text>
              </View>
            )}

            {/* Submit Settlement Button */}
            <TouchableOpacity
              onPress={handleSettleCOD}
              disabled={isSubmitting}
              style={[styles.modalSubmitBtn, { backgroundColor: colors.secondary }]}
            >
              {isSubmitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={[styles.modalSubmitBtnText, { fontFamily: Fonts.bold }]}>
                  تأكيد توريد العهدة
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Store End-of-Shift Cash Settlement Modal (OTP Handover) */}
      <Modal
        visible={showStoreSettlementModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowStoreSettlementModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, Shadows.floating, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={() => setShowStoreSettlementModal(false)}
                style={[styles.modalCloseBtn, { backgroundColor: colors.surface }]}
              >
                <X size={18} color={colors.textSecondary} />
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                تسليم كاش للمتجر (رمز OTP)
              </Text>
            </View>

            <Text style={[styles.modalSubtitle, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              اختر المتجر لتوريد مبالغ طلبات الكاش المسلمة، واستلم رمز الـ OTP المكون من 6 أرقام من المتجر لإخلاء عهدتك فوراً:
            </Text>

            {isLoadingPendingSettlements ? (
              <View style={{ padding: Spacing.xl, alignItems: 'center' }}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={{ marginTop: 8, color: colors.textSecondary, fontFamily: Fonts.regular, fontSize: 12 }}>
                  جاري فحص المتاجر المعلقة...
                </Text>
              </View>
            ) : pendingStoreSettlements.length === 0 ? (
              <View style={[styles.guideBox, { backgroundColor: colors.surface, alignItems: 'center', gap: 6 }]}>
                <CheckCircle size={32} color={colors.success} />
                <Text style={[{ color: colors.text, fontFamily: Fonts.bold, fontSize: 14 }]}>
                  لا توجد عهدة كاش مستحقة للمتاجر
                </Text>
                <Text style={[styles.guideText, { color: colors.textSecondary, textAlign: 'center' }]}>
                  لقد قمت بتسوية جميع مبالغ الطلبات النقدية المسلمة بنجاح!
                </Text>
              </View>
            ) : (
              <View style={{ gap: Spacing.sm }}>
                <Text style={[styles.inputLabel, { color: colors.text, fontFamily: Fonts.bold }]}>
                  اختر المتجر:
                </Text>
                {pendingStoreSettlements.map((store) => {
                  const storeKey = store.restaurant_id || store.restaurant || store.id;
                  const isSelected = selectedStoreId === storeKey;
                  return (
                    <TouchableOpacity
                      key={storeKey}
                      onPress={() => setSelectedStoreId(storeKey)}
                      activeOpacity={0.8}
                      style={[
                        styles.storeSelectRow,
                        {
                          backgroundColor: isSelected ? colors.primaryLight : colors.surface,
                        },
                      ]}
                    >
                      <View style={{ flex: 1, alignItems: 'flex-end', gap: 2 }}>
                        <Text style={[{ color: colors.text, fontFamily: Fonts.bold, fontSize: 13 }]}>
                          {store.restaurant_name}
                        </Text>
                        <Text style={[{ color: colors.textSecondary, fontFamily: Fonts.regular, fontSize: 11 }]}>
                          {store.orders_count} طلبات كاش • {store.restaurant_address || ''}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-start' }}>
                        <Text style={[{ color: colors.primary, fontFamily: Fonts.extraBold, fontSize: 14 }]}>
                          {Number(store.total_goods_amount).toFixed(2)} ج.م
                        </Text>
                        <Text style={[{ color: colors.textMuted, fontFamily: Fonts.regular, fontSize: 10 }]}>
                          قيمة البضاعة 100%
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}

                {/* OTP Input */}
                <View style={styles.inputGroup}>
                  <Text style={[styles.inputLabel, { color: colors.textSecondary, fontFamily: Fonts.bold }]}>
                    رمز التحقق (OTP) المستلم من التاجر:
                  </Text>
                  <TextInput
                    style={[
                      styles.textInput,
                      styles.otpTextInput,
                      {
                        backgroundColor: colors.surface,
                        color: colors.text,
                        fontFamily: Fonts.extraBold,
                      },
                    ]}
                    placeholder="••••••"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={6}
                    value={storeOtpCode}
                    onChangeText={setStoreOtpCode}
                    textAlign="center"
                  />
                  <Text style={[{ color: colors.textMuted, fontFamily: Fonts.regular, fontSize: 11, textAlign: 'right' }]}>
                    * اطلب من صاحب المتجر إعطائك رمز الـ OTP بعد تسليمه المبلغ كاملاً.
                  </Text>
                </View>

                {/* Verify OTP Button */}
                <TouchableOpacity
                  onPress={handleVerifyStoreOtp}
                  disabled={isVerifyingStoreOtp}
                  style={[styles.modalSubmitBtn, { backgroundColor: colors.primary }]}
                >
                  {isVerifyingStoreOtp ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={[styles.modalSubmitBtnText, { fontFamily: Fonts.bold }]}>
                      تأكيد تسليم الكاش وإخلاء العهدة
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>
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
    gap: Spacing.md,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
  },
  scrollContent: {
    padding: Spacing.lg,
    gap: Spacing.md,
    paddingBottom: Spacing.xxl + 20,
  },
  heroCard: {
    borderRadius: Radius.xl,
    padding: Spacing.xl,
    alignItems: 'center',
    elevation: 6,
    shadowColor: '#D70F64',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    gap: 4,
  },
  heroLabel: {
    color: '#FFFFFF',
    fontSize: 14,
    opacity: 0.9,
  },
  heroAmountRow: {
    flexDirection: 'row-reverse',
    alignItems: 'baseline',
    gap: 4,
  },
  heroCurrency: {
    color: '#FFFFFF',
    fontSize: 20,
  },
  heroAmount: {
    color: '#FFFFFF',
    fontSize: 40,
  },
  heroSub: {
    color: '#FFFFFF',
    fontSize: 12,
    opacity: 0.85,
    marginTop: 2,
  },
  heroBreakdown: {
    flexDirection: 'row-reverse',
    width: '100%',
    marginTop: Spacing.lg,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'space-around',
  },
  breakdownItem: {
    alignItems: 'center',
  },
  breakdownLabel: {
    color: '#FFFFFF',
    fontSize: 12,
    opacity: 0.8,
  },
  breakdownVal: {
    color: '#FFFFFF',
    fontSize: 16,
    marginTop: 2,
  },
  dividerVertical: {
    width: 1,
    height: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  actionButtonsRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.md,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: Radius.lg,
    gap: 8,
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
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
  },
  cardSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  meterContainer: {
    gap: 6,
  },
  meterLabels: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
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
    lineHeight: 17,
    textAlign: 'right',
  },
  metricsGrid: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  metricCard: {
    width: '47.5%',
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
    fontSize: 20,
  },
  metricLabel: {
    fontSize: 12,
  },
  filterTabsRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.xs,
    marginTop: 2,
  },
  filterTabPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  filterTabLabel: {
    fontSize: 12,
  },
  transactionsList: {
    marginTop: Spacing.xs,
  },
  transactionRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: Spacing.sm,
  },
  txIconBox: {
    width: 36,
    height: 36,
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
  },
  txSub: {
    fontSize: 11,
  },
  txAmountCol: {
    alignItems: 'flex-start',
    gap: 2,
  },
  txAmount: {
    fontSize: 14,
  },
  txStatusPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  txStatusText: {
    fontSize: 10,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    borderRadius: Radius.xl,
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  modalHeader: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 18,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'right',
  },
  methodSelectorRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.sm,
  },
  methodOption: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: Radius.md,
    gap: 6,
  },
  methodLabel: {
    fontSize: 12,
  },
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    fontSize: 13,
    textAlign: 'right',
  },
  textInput: {
    borderRadius: Radius.md,
    padding: Spacing.md,
    fontSize: 14,
  },
  modalSubmitBtn: {
    paddingVertical: 14,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.sm,
  },
  modalSubmitBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
  },
  settleBanner: {
    borderRadius: Radius.lg,
    padding: Spacing.md,
    alignItems: 'center',
    gap: 4,
  },
  settleBannerTitle: {
    fontSize: 13,
  },
  settleBannerAmount: {
    fontSize: 22,
  },
  guideBox: {
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  guideText: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'right',
  },
  storeSettlementCard: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
    borderRadius: Radius.xl,
    marginTop: Spacing.xs,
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
  storeSettleTitle: {
    fontSize: 14,
  },
  storeSettleSub: {
    fontSize: 11,
    marginTop: 2,
  },
  storeSettleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.full,
    marginLeft: Spacing.xs,
  },
  storeSettleBadgeText: {
    fontSize: 10,
  },
  storeSelectRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
    borderRadius: Radius.lg,
  },
  otpTextInput: {
    fontSize: 26,
    letterSpacing: 8,
  },
});
