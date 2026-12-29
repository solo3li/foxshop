import React, { useCallback, useEffect, useState } from 'react';
import {
  AppState,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Image as ExpoImage } from 'expo-image';
import {
  Check,
  ChevronLeft,
  MessageSquare,
  RefreshCw,
  X,
} from 'lucide-react-native';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { Fonts } from '../../constants/theme';
import { centrifugo } from '../../services/centrifugo';
import {
  presentLocalDriverStatusNotification,
  registerDriverPushToken,
} from '../../services/pushOfferService';

const WIDE_BREAKPOINT = 640;

function formatRelativeCheck(ts: number | null, now: number): string {
  if (!ts) return 'الآن';
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 15) return 'الآن';
  if (diffSec < 60) return `منذ ${diffSec} ث`;
  const mins = Math.floor(diffSec / 60);
  if (mins === 1) return 'منذ دقيقة';
  if (mins === 2) return 'منذ دقيقتين';
  return `منذ ${mins} دقائق`;
}

export default function DriverPendingApprovalScreen() {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;

  const user = useAuthStore((s) => s.user);
  const pendingToken = useAuthStore((s) => s.pendingToken);
  const approvalStatus = useAuthStore((s) => s.approvalStatus);
  const rejectionReason = useAuthStore((s) => s.rejectionReason);
  const logout = useAuthStore((s) => s.logout);
  const checkApprovalStatus = useAuthStore((s) => s.checkApprovalStatus);
  const setApproved = useAuthStore((s) => s.setApproved);
  const setRejected = useAuthStore((s) => s.setRejected);

  const [isChecking, setIsChecking] = useState(false);
  const [checkNote, setCheckNote] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number>(() => Date.now());
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const isRejected = approvalStatus === 'REJECTED';

  // Subtle breathing pulse for the live-review indicator dot
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (isRejected) {
      pulse.value = 1;
      return;
    }
    pulse.value = withRepeat(
      withSequence(
        withTiming(0.35, { duration: 950, easing: Easing.inOut(Easing.ease) }),
        withTiming(1, { duration: 950, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      false
    );
  }, [isRejected, pulse]);
  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  // Update relative "last checked" clock softly every 15s
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);

  const syncStatusNow = useCallback(
    async (showMessage = false) => {
      const outcome = await checkApprovalStatus();
      const now = Date.now();
      setLastCheckedAt(now);
      setNowTick(now);

      if (outcome === 'ACTIVE') {
        router.replace('/(tabs)');
        return;
      }
      if (outcome === 'NEEDS_LOGIN') {
        setCheckNote('تم تفعيل حسابك بنجاح! يمكنك تسجيل الدخول الآن.');
        await logout({ skipRemote: true });
        router.replace('/auth/login');
        return;
      }
      if (showMessage) {
        if (outcome === 'REJECTED') {
          setCheckNote('تم تحديث الحالة: تعذر اعتماد الطلب حالياً.');
        } else {
          setCheckNote('لا يزال طلبك قيد المراجعة — نحدّث الحالة تلقائياً.');
        }
      }
    },
    [checkApprovalStatus, logout, router]
  );

  // Bind push token + real-time Centrifugo listener for instant activation or rejection
  useEffect(() => {
    if (!user?.id) return;

    if (pendingToken) {
      void registerDriverPushToken(pendingToken);
    }

    centrifugo.connect(user.id, pendingToken || undefined);

    const channel = `orders:driver_${user.id}`;
    const unsubscribe = centrifugo.subscribe(channel, (data) => {
      if (data?.event === 'DRIVER_APPROVED') {
        void presentLocalDriverStatusNotification(
          'تم قبول وتفعيل حساب الكابتن',
          data?.message || 'تهانينا! تم اعتماد حسابك ويمكنك الآن بدء العمل واستقبال الطلبات.'
        );
        void setApproved().then(() => {
          const state = useAuthStore.getState();
          if (state.isAuthenticated) {
            router.replace('/(tabs)');
          } else if (!state.isPendingApproval) {
            router.replace('/auth/login');
          }
        });
      } else if (data?.event === 'DRIVER_REJECTED') {
        const reason = data?.rejection_reason || '';
        void presentLocalDriverStatusNotification(
          'تحديث بخصوص طلب الانضمام',
          data?.message || 'تعذر قبول طلب انضمامك حالياً، يرجى مراجعة التفاصيل في التطبيق.'
        );
        void setRejected(reason);
      }
    });

    void syncStatusNow(false);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        centrifugo.connect(user.id, pendingToken || undefined);
        void syncStatusNow(false);
      }
    });

    const intervalId = setInterval(() => {
      void syncStatusNow(false);
    }, 12000);

    return () => {
      unsubscribe();
      appStateSub.remove();
      clearInterval(intervalId);
    };
  }, [user?.id, pendingToken, setApproved, setRejected, syncStatusNow, router]);

  const handleManualCheck = async () => {
    if (isChecking) return;
    setIsChecking(true);
    setCheckNote(null);
    await syncStatusNow(true);
    setIsChecking(false);
  };

  const handleSupportContact = () => {
    router.push('/support' as any);
  };

  const handleBackToLogin = async () => {
    await logout({ skipRemote: true });
    router.replace('/auth/login');
  };

  const firstName = (user?.first_name || '').trim();
  const displayGreeting = firstName ? `أهلاً كابتن ${firstName}،\nطلبك قيد المراجعة` : 'طلبك قيد المراجعة';

  const body = (
    <View style={styles.inner}>
      {/* Top Bar: Brand + quiet switch-account action */}
      <View style={styles.topBar}>
        <View style={styles.brandRow}>
          <ExpoImage
            source={require('../../../assets/images/icon.png')}
            style={styles.logoImg}
            contentFit="cover"
          />
          <Text style={[styles.brandText, { color: colors.text }]}>ناولني كابتن</Text>
        </View>

        <TouchableOpacity
          onPress={handleBackToLogin}
          activeOpacity={0.65}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Text style={[styles.topActionText, { color: colors.textSecondary }]}>
            تبديل الحساب
          </Text>
        </TouchableOpacity>
      </View>

      {/* Editorial Status Header */}
      <View style={styles.headerBlock}>
        <View
          style={[
            styles.statusPill,
            {
              backgroundColor: isRejected
                ? `${colors.danger}14`
                : `${colors.primary}12`,
            },
          ]}
        >
          <Animated.View
            style={[
              styles.statusDot,
              { backgroundColor: isRejected ? colors.danger : colors.primary },
              pulseStyle,
            ]}
          />
          <Text
            style={[
              styles.statusPillText,
              { color: isRejected ? colors.danger : colors.primary },
            ]}
          >
            {isRejected ? 'لم يتم الاعتماد' : 'قيد المراجعة · تحديث تلقائي'}
          </Text>
        </View>

        <Text style={[styles.title, { color: colors.text }]}>
          {isRejected ? 'تعذر قبول طلب الانضمام' : displayGreeting}
        </Text>

        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          {isRejected
            ? 'راجَع فريقنا بياناتك وتعذر اعتماد الطلب في الوقت الحالي. يمكنك الاطلاع على التفاصيل أدناه أو التواصل مع الدعم.'
            : 'يراجع فريقنا بياناتك ومستنداتك الآن. عادةً تستغرق المراجعة ساعات قليلة، وسيفتح التطبيق تلقائياً فور التفعيل.'}
        </Text>
      </View>

      {/* Clean 3-Step Vertical Timeline */}
      <View style={styles.timeline}>
        {/* Step 1: Received (Completed) */}
        <View style={styles.stepRow}>
          <View style={styles.stepRail}>
            <View style={[styles.stepNodeDone, { backgroundColor: colors.success }]}>
              <Check size={13} color="#FFFFFF" strokeWidth={3} />
            </View>
            <View style={[styles.stepLine, { backgroundColor: colors.border }]} />
          </View>
          <View style={styles.stepContent}>
            <View style={styles.stepHeaderRow}>
              <Text style={[styles.stepTitle, { color: colors.text }]}>
                استلام الطلب والمستندات
              </Text>
              <Text style={[styles.stepTag, { color: colors.success }]}>مكتمل</Text>
            </View>
            <Text style={[styles.stepDesc, { color: colors.textSecondary }]}>
              تم حفظ بياناتك الشخصية وصور التوثيق بنجاح.
            </Text>
          </View>
        </View>

        {/* Step 2: Review (Active or Rejected) */}
        <View style={styles.stepRow}>
          <View style={styles.stepRail}>
            {isRejected ? (
              <View style={[styles.stepNodeDone, { backgroundColor: colors.danger }]}>
                <X size={13} color="#FFFFFF" strokeWidth={3} />
              </View>
            ) : (
              <View
                style={[
                  styles.stepNodeActiveOuter,
                  { backgroundColor: `${colors.primary}1F` },
                ]}
              >
                <Animated.View
                  style={[
                    styles.stepNodeActiveInner,
                    { backgroundColor: colors.primary },
                    pulseStyle,
                  ]}
                />
              </View>
            )}
            <View style={[styles.stepLine, { backgroundColor: colors.border }]} />
          </View>
          <View style={styles.stepContent}>
            <View style={styles.stepHeaderRow}>
              <Text style={[styles.stepTitle, { color: colors.text }]}>
                مراجعة الهوية ووسيلة التوصيل
              </Text>
              <Text
                style={[
                  styles.stepTag,
                  { color: isRejected ? colors.danger : colors.primary },
                ]}
              >
                {isRejected ? 'مرفوض' : 'جاري الآن'}
              </Text>
            </View>
            {isRejected ? (
              <View
                style={[
                  styles.reasonBox,
                  {
                    backgroundColor: `${colors.danger}0D`,
                    borderColor: `${colors.danger}2E`,
                  },
                ]}
              >
                <Text style={[styles.reasonText, { color: colors.danger }]}>
                  {rejectionReason
                    ? `السبب: ${rejectionReason}`
                    : 'يرجى التواصل مع الدعم الفني لمعرفة التفاصيل أو تحديث مستنداتك.'}
                </Text>
              </View>
            ) : (
              <Text style={[styles.stepDesc, { color: colors.textSecondary }]}>
                نطابق بيانات الهوية والمركبة لضمان أمان حسابك.
              </Text>
            )}
          </View>
        </View>

        {/* Step 3: Activation (Upcoming) */}
        <View style={styles.stepRow}>
          <View style={styles.stepRail}>
            <View
              style={[
                styles.stepNodePending,
                { borderColor: colors.border, backgroundColor: colors.background },
              ]}
            />
          </View>
          <View style={[styles.stepContent, styles.stepContentLast]}>
            <View style={styles.stepHeaderRow}>
              <Text
                style={[
                  styles.stepTitle,
                  { color: isRejected ? colors.textMuted : colors.textSecondary },
                ]}
              >
                تفعيل الحساب وبدء العمل
              </Text>
              <Text style={[styles.stepTag, { color: colors.textMuted }]}>التالي</Text>
            </View>
            <Text style={[styles.stepDesc, { color: colors.textMuted }]}>
              سيصلك إشعار فوري عند التفعيل لاستقبال أول طلب.
            </Text>
          </View>
        </View>
      </View>

      {/* Subtle Auto-Sync Row (no giant stacked button) */}
      <View style={[styles.syncStrip, { borderTopColor: colors.border, borderBottomColor: colors.border }]}>
        <Text style={[styles.syncLabel, { color: colors.textMuted }]}>
          آخر تحقق: {formatRelativeCheck(lastCheckedAt, nowTick)}
        </Text>
        <TouchableOpacity
          onPress={handleManualCheck}
          disabled={isChecking}
          activeOpacity={0.65}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={styles.syncBtn}
        >
          {isChecking ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <RefreshCw size={14} color={colors.primary} strokeWidth={2.2} />
          )}
          <Text style={[styles.syncBtnText, { color: colors.primary }]}>
            {isChecking ? 'جاري التحديث...' : 'تحديث'}
          </Text>
        </TouchableOpacity>
      </View>

      {checkNote ? (
        <Text style={[styles.checkNote, { color: colors.textSecondary }]}>{checkNote}</Text>
      ) : null}

      {/* Clean Hairline Support Row */}
      <TouchableOpacity
        onPress={handleSupportContact}
        activeOpacity={0.7}
        style={[
          styles.hairlineRow,
          { borderBottomColor: colors.border },
        ]}
      >
        <View
          style={[
            styles.rowIconWrap,
            {
              backgroundColor: isRejected ? `${colors.primary}14` : colors.surface,
            },
          ]}
        >
          <MessageSquare
            size={18}
            color={isRejected ? colors.primary : colors.text}
            strokeWidth={1.9}
          />
        </View>
        <View style={styles.rowTextWrap}>
          <Text style={[styles.rowTitle, { color: colors.text }]}>
            تواصل مع مركز الدعم والمساعدة
          </Text>
          <Text style={[styles.rowSub, { color: colors.textSecondary }]}>
            {isRejected
              ? 'استفسر عن سبب الرفض أو أعد إرسال مستندات أوضح'
              : 'هل لديك استفسار أو تحتاج تحديث بياناتك؟'}
          </Text>
        </View>
        <ChevronLeft size={18} color={colors.textMuted} />
      </TouchableOpacity>

      {/* Quiet bottom account switch */}
      <TouchableOpacity
        onPress={handleBackToLogin}
        activeOpacity={0.65}
        style={styles.bottomLink}
      >
        <Text style={[styles.bottomLinkText, { color: colors.textMuted }]}>
          العودة لتسجيل الدخول بحساب آخر
        </Text>
      </TouchableOpacity>
    </View>
  );

  if (isWide) {
    return (
      <SafeAreaView
        style={[styles.safe, { backgroundColor: colors.surface }]}
        edges={['top', 'bottom']}
      >
        <ScrollView
          contentContainerStyle={styles.wideScroll}
          showsVerticalScrollIndicator={false}
        >
          <View
            style={[
              styles.wideCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            {body}
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={['top', 'bottom']}
    >
      <ScrollView
        contentContainerStyle={styles.mobileScroll}
        showsVerticalScrollIndicator={false}
      >
        {body}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  mobileScroll: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: 28,
  },
  wideScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  wideCard: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 28,
    paddingVertical: 26,
  },
  inner: {
    width: '100%',
  },
  topBar: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 26,
  },
  brandRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
  },
  logoImg: {
    width: 30,
    height: 30,
    borderRadius: 9,
  },
  brandText: {
    fontSize: 15,
    fontFamily: Fonts.extraBold,
  },
  topActionText: {
    fontSize: 13,
    fontFamily: Fonts.bold,
  },
  headerBlock: {
    alignItems: 'flex-end',
    marginBottom: 28,
  },
  statusPill: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    marginBottom: 14,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 12,
    fontFamily: Fonts.bold,
  },
  title: {
    fontSize: 25,
    lineHeight: 34,
    fontFamily: Fonts.extraBold,
    textAlign: 'right',
    writingDirection: 'rtl',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 22,
    fontFamily: Fonts.regular,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  timeline: {
    width: '100%',
    marginBottom: 22,
  },
  stepRow: {
    flexDirection: 'row-reverse',
    alignItems: 'stretch',
    gap: 14,
  },
  stepRail: {
    width: 24,
    alignItems: 'center',
  },
  stepNodeDone: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepNodeActiveOuter: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNodeActiveInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  stepNodePending: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    marginTop: 2,
  },
  stepLine: {
    width: 1.5,
    flex: 1,
    minHeight: 26,
    marginVertical: 5,
  },
  stepContent: {
    flex: 1,
    paddingBottom: 22,
  },
  stepContentLast: {
    paddingBottom: 4,
  },
  stepHeaderRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 3,
  },
  stepTitle: {
    fontSize: 14.5,
    fontFamily: Fonts.bold,
    textAlign: 'right',
    writingDirection: 'rtl',
    flexShrink: 1,
  },
  stepTag: {
    fontSize: 11.5,
    fontFamily: Fonts.bold,
  },
  stepDesc: {
    fontSize: 12.5,
    lineHeight: 19,
    fontFamily: Fonts.regular,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  reasonBox: {
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  reasonText: {
    fontSize: 12.5,
    lineHeight: 19,
    fontFamily: Fonts.medium,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  syncStrip: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 13,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  syncLabel: {
    fontSize: 12.5,
    fontFamily: Fonts.medium,
  },
  syncBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  syncBtnText: {
    fontSize: 13,
    fontFamily: Fonts.bold,
  },
  checkNote: {
    fontSize: 12,
    fontFamily: Fonts.medium,
    textAlign: 'right',
    writingDirection: 'rtl',
    marginTop: 10,
  },
  hairlineRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTextWrap: {
    flex: 1,
    alignItems: 'flex-end',
  },
  rowTitle: {
    fontSize: 14,
    fontFamily: Fonts.bold,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  rowSub: {
    fontSize: 12,
    fontFamily: Fonts.regular,
    textAlign: 'right',
    writingDirection: 'rtl',
    marginTop: 2,
  },
  bottomLink: {
    alignItems: 'center',
    paddingVertical: 18,
    marginTop: 4,
  },
  bottomLinkText: {
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
});
