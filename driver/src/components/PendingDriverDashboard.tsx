import React, { useCallback, useEffect, useState } from 'react';
import {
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
  AlertTriangle,
  Ban,
  Bike,
  Car,
  Check,
  ChevronLeft,
  ClipboardList,
  Clock,
  Headphones,
  Lock,
  Radio,
  RefreshCw,
  Settings,
  ShieldAlert,
  Upload,
  User,
  Wallet,
  X,
} from 'lucide-react-native';
import { useAuthStore } from '../store/authStore';
import { useThemeStore } from '../store/themeStore';
import { Fonts, Shadows } from '../constants/theme';
import { normalizeMediaUrl } from '../utils/media';

const WIDE_BREAKPOINT = 680;

const VEHICLE_LABELS: Record<string, string> = {
  MOTORCYCLE: 'دراجة نارية',
  CAR: 'سيارة',
  BICYCLE: 'دراجة هوائية',
};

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

function formatCountdownParts(targetIso: string | null, nowMs: number) {
  if (!targetIso) return null;
  const targetMs = new Date(targetIso).getTime();
  if (Number.isNaN(targetMs)) return null;
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return { expired: diffSec <= 0, days, hours, mins, secs };
}

function formatArabicDateTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleString('ar-EG', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return d.toLocaleString();
  }
}

export function PendingDriverDashboard() {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;

  const user = useAuthStore((s) => s.user);
  const driverProfile = useAuthStore((s) => s.driverProfile);
  const approvalStatus = useAuthStore((s) => s.approvalStatus);
  const rejectionReason = useAuthStore((s) => s.rejectionReason);
  const isSuspended = useAuthStore((s) => s.isSuspended);
  const suspensionType = useAuthStore((s) => s.suspensionType);
  const suspendedUntil = useAuthStore((s) => s.suspendedUntil);
  const suspensionReason = useAuthStore((s) => s.suspensionReason);
  const checkApprovalStatus = useAuthStore((s) => s.checkApprovalStatus);
  const logout = useAuthStore((s) => s.logout);

  const [isChecking, setIsChecking] = useState(false);
  const [checkNote, setCheckNote] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number>(() => Date.now());
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [autoUnlockTriggered, setAutoUnlockTriggered] = useState(false);

  const isRejected = !isSuspended && approvalStatus === 'REJECTED';
  const isTemporarySusp = isSuspended && suspensionType === 'TEMPORARY';
  const isPermanentBan = isSuspended && suspensionType === 'PERMANENT';
  const isIndefiniteSusp = isSuspended && !isTemporarySusp && !isPermanentBan;
  const countdown = isTemporarySusp ? formatCountdownParts(suspendedUntil, nowTick) : null;

  const pulse = useSharedValue(1);
  useEffect(() => {
    if (isRejected || isPermanentBan) {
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
  }, [isRejected, isPermanentBan, pulse]);
  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  // Tick every 1s during temporary suspension countdown; every 15s otherwise
  useEffect(() => {
    const stepMs = isTemporarySusp ? 1000 : 15000;
    const id = setInterval(() => setNowTick(Date.now()), stepMs);
    return () => clearInterval(id);
  }, [isTemporarySusp]);

  // Auto-unlock check the moment a temporary suspension countdown reaches 00:00
  useEffect(() => {
    if (isTemporarySusp && countdown?.expired && !autoUnlockTriggered) {
      setAutoUnlockTriggered(true);
      void checkApprovalStatus().then((outcome) => {
        if (outcome === 'ACTIVE') {
          router.replace('/(tabs)');
        }
      });
    }
  }, [isTemporarySusp, countdown?.expired, autoUnlockTriggered, checkApprovalStatus, router]);

  const handleManualCheck = useCallback(async () => {
    if (isChecking) return;
    setIsChecking(true);
    setCheckNote(null);
    const outcome = await checkApprovalStatus();
    const now = Date.now();
    setLastCheckedAt(now);
    setNowTick(now);
    setIsChecking(false);

    if (outcome === 'ACTIVE') {
      router.replace('/(tabs)');
      return;
    }
    if (outcome === 'NEEDS_LOGIN') {
      setCheckNote('تم تفعيل حسابك بنجاح! يرجى تسجيل الدخول الآن.');
      await logout({ skipRemote: true });
      router.replace('/auth/login');
      return;
    }
    if (outcome === 'SUSPENDED') {
      setCheckNote('لا يزال الحساب موقوفاً عن العمل حالياً.');
    } else if (outcome === 'REJECTED') {
      setCheckNote('تم تحديث الحالة: يرجى مراجعة سبب الرفض وتعديل المستندات.');
    } else {
      setCheckNote('لا يزال طلبك قيد المراجعة — سيتم تفعيل التطبيق تلقائياً فور الموافقة.');
    }
  }, [isChecking, checkApprovalStatus, logout, router]);

  const statusToneColor = isPermanentBan
    ? colors.danger
    : isTemporarySusp
      ? colors.warning
      : isIndefiniteSusp || isRejected
        ? colors.danger
        : colors.primary;

  const statusPillLabel = isPermanentBan
    ? 'معطّل نهائياً'
    : isTemporarySusp
      ? 'موقوف مؤقتاً'
      : isIndefiniteSusp
        ? 'موقوف عن العمل'
        : isRejected
          ? 'مرفوض'
          : 'قيد المراجعة';

  const brandSubLabel = isPermanentBan
    ? 'تم تعطيل الحساب نهائياً'
    : isTemporarySusp
      ? 'حسابك موقوف مؤقتاً عن العمل'
      : isIndefiniteSusp
        ? 'حسابك موقوف عن العمل لحين المراجعة'
        : isRejected
          ? 'الحساب بحاجة لتحديث المستندات'
          : 'حسابك قيد المراجعة';

  const fullName =
    `${user?.first_name || ''} ${user?.last_name || ''}`.trim() ||
    user?.username ||
    'كابتن ناولني';
  const rawVehicle = driverProfile?.vehicle_type || 'MOTORCYCLE';
  const vehicleLabel = VEHICLE_LABELS[rawVehicle] || rawVehicle;
  const licensePlate = (driverProfile?.license_plate || '').trim();
  const avatarRaw = driverProfile?.personal_photo || user?.avatar || '';
  const avatarUri = avatarRaw ? normalizeMediaUrl(avatarRaw) : '';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      {/* Top App Bar (Real Driver App Chrome) */}
      <View
        style={[
          styles.topBar,
          { backgroundColor: colors.card, borderBottomColor: colors.borderLight },
        ]}
      >
        <View style={styles.brandRow}>
          <ExpoImage
            source={require('../../assets/images/icon.png')}
            style={styles.logoImg}
            contentFit="cover"
          />
          <View>
            <Text style={[styles.brandText, { color: colors.text }]}>ناولني كابتن</Text>
            <Text
              style={[
                styles.brandSub,
                { color: statusToneColor },
              ]}
            >
              {brandSubLabel}
            </Text>
          </View>
        </View>

        <View style={styles.topActions}>
          <TouchableOpacity
            onPress={() => router.push('/support' as any)}
            activeOpacity={0.75}
            style={[styles.iconBtn, { backgroundColor: colors.surface }]}
            accessibilityLabel="الدعم الفني"
          >
            <Headphones size={19} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.push('/(tabs)/settings')}
            activeOpacity={0.75}
            style={[styles.iconBtn, { backgroundColor: colors.surface }]}
            accessibilityLabel="حسابي والإعدادات"
          >
            <Settings size={19} color={colors.text} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, isWide && styles.scrollContentWide]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.container, isWide && styles.containerWide]}>
          {/* Account Summary Card */}
          <View
            style={[
              styles.accountCard,
              Shadows.soft,
              { backgroundColor: colors.card, borderColor: colors.borderLight },
            ]}
          >
            <View style={styles.accountTopRow}>
              <View style={styles.accountIdentity}>
                {avatarUri ? (
                  <ExpoImage
                    source={{ uri: avatarUri }}
                    style={styles.avatar}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <View style={[styles.avatarFallback, { backgroundColor: colors.primaryLight }]}>
                    <User size={24} color={colors.primary} />
                  </View>
                )}

                <View style={styles.accountTextCol}>
                  <Text style={[styles.accountName, { color: colors.text }]} numberOfLines={1}>
                    {fullName}
                  </Text>
                  <Text style={[styles.accountMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                    {user?.username ? `@${user.username}` : ''}
                    {user?.username && user?.phone_number ? ' · ' : ''}
                    {user?.phone_number || ''}
                  </Text>
                </View>
              </View>

              <View
                style={[
                  styles.statusPill,
                  {
                    backgroundColor: `${statusToneColor}16`,
                  },
                ]}
              >
                <Animated.View
                  style={[
                    styles.statusDot,
                    { backgroundColor: statusToneColor },
                    pulseStyle,
                  ]}
                />
                <Text
                  style={[
                    styles.statusPillText,
                    { color: statusToneColor },
                  ]}
                >
                  {statusPillLabel}
                </Text>
              </View>
            </View>

            {/* Vehicle & ID Chips */}
            <View style={[styles.metaChipsRow, { borderTopColor: colors.borderLight }]}>
              <View style={[styles.metaChip, { backgroundColor: colors.surface }]}>
                {rawVehicle === 'CAR' ? (
                  <Car size={13} color={colors.primary} />
                ) : (
                  <Bike size={13} color={colors.primary} />
                )}
                <Text style={[styles.metaChipText, { color: colors.text }]}>{vehicleLabel}</Text>
              </View>
              {licensePlate ? (
                <View style={[styles.metaChip, { backgroundColor: colors.surface }]}>
                  <Text style={[styles.metaChipText, { color: colors.textSecondary }]}>
                    لوحة: {licensePlate}
                  </Text>
                </View>
              ) : null}
              {driverProfile?.national_id_masked ? (
                <View style={[styles.metaChip, { backgroundColor: colors.surface }]}>
                  <Text style={[styles.metaChipText, { color: colors.textSecondary }]}>
                    الهوية: {driverProfile.national_id_masked}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* Main Status Card: SUSPENDED vs PENDING/REJECTED */}
          {isSuspended ? (
            <View
              style={[
                styles.card,
                Shadows.soft,
                { backgroundColor: colors.card, borderColor: `${statusToneColor}35` },
              ]}
            >
              <View style={styles.suspHeroRow}>
                <View style={[styles.suspIconWrap, { backgroundColor: `${statusToneColor}16` }]}>
                  {isPermanentBan ? (
                    <Ban size={24} color={statusToneColor} />
                  ) : isTemporarySusp ? (
                    <Clock size={24} color={statusToneColor} />
                  ) : (
                    <ShieldAlert size={24} color={statusToneColor} />
                  )}
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={[styles.sectionHeading, { color: colors.text }]}>
                    {isPermanentBan
                      ? 'تم تعطيل حسابك نهائياً'
                      : isTemporarySusp
                        ? 'حسابك موقوف مؤقتاً عن العمل'
                        : 'حسابك موقوف عن العمل حالياً'}
                  </Text>
                  <Text style={[styles.sectionSub, { color: colors.textSecondary }]}>
                    {isPermanentBan
                      ? 'تم إيقاف الحساب بشكل دائم من قِبل الإدارة ولا يمكن استقبال طلبات جديدة. يمكنك التواصل مع الدعم لتصفية أي مستحقات أو عهد.'
                      : isTemporarySusp
                        ? 'لا يمكنك استقبال طلبات جديدة خلال فترة الإيقاف، وسيعود حسابك للعمل تلقائياً فور انتهاء المدة أدناه.'
                        : 'تم تعليق نشاط حسابك مؤقتاً لحين مراجعة الإدارة. يمكنك تقديم تظلم أو الاستفسار عبر مركز الدعم الفني.'}
                  </Text>
                </View>
              </View>

              {/* Temporary Suspension Live Countdown */}
              {isTemporarySusp && countdown && (
                <View
                  style={[
                    styles.countdownCard,
                    { backgroundColor: `${colors.warning}10`, borderColor: `${colors.warning}30` },
                  ]}
                >
                  <Text style={[styles.countdownLabel, { color: colors.warning }]}>
                    {countdown.expired ? 'انتهت مدة الإيقاف — جاري إعادة التفعيل...' : 'الوقت المتبقي للعودة التلقائية للعمل'}
                  </Text>
                  <View style={styles.countdownGrid}>
                    {[
                      { val: countdown.days, label: 'يوم' },
                      { val: countdown.hours, label: 'ساعة' },
                      { val: countdown.mins, label: 'دقيقة' },
                      { val: countdown.secs, label: 'ثانية' },
                    ].map((unit) => (
                      <View
                        key={unit.label}
                        style={[styles.countdownCell, { backgroundColor: colors.card, borderColor: colors.borderLight }]}
                      >
                        <Text style={[styles.countdownNum, { color: colors.text }]}>
                          {String(unit.val).padStart(2, '0')}
                        </Text>
                        <Text style={[styles.countdownUnit, { color: colors.textSecondary }]}>
                          {unit.label}
                        </Text>
                      </View>
                    ))}
                  </View>
                  {suspendedUntil ? (
                    <Text style={[styles.countdownUntil, { color: colors.textSecondary }]}>
                      موعد التفعيل التلقائي: {formatArabicDateTime(suspendedUntil)}
                    </Text>
                  ) : null}
                </View>
              )}

              {/* Suspension Reason Box */}
              <View
                style={[
                  styles.rejectionBox,
                  {
                    backgroundColor: `${statusToneColor}0E`,
                    borderColor: `${statusToneColor}2E`,
                  },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <AlertTriangle size={15} color={statusToneColor} />
                  <Text style={[styles.rejectionTitle, { color: statusToneColor }]}>
                    {isPermanentBan ? 'سبب التعطيل النهائي' : 'سبب الإيقاف من الإدارة'}
                  </Text>
                </View>
                <Text style={[styles.rejectionText, { color: colors.text }]}>
                  {suspensionReason || 'قرار إداري — يرجى التواصل مع مركز الدعم الفني لمزيد من التفاصيل.'}
                </Text>
              </View>

              {/* Appeal / Support Primary CTA */}
              <TouchableOpacity
                onPress={() => router.push('/support' as any)}
                activeOpacity={0.85}
                style={[styles.resubmitBtn, { backgroundColor: colors.primary }]}
              >
                <Headphones size={17} color="#FFFFFF" />
                <Text style={styles.resubmitBtnText}>
                  {isPermanentBan ? 'التواصل مع الدعم الفني / تصفية العهدة' : 'تقديم تظلم / التواصل مع الدعم الفني'}
                </Text>
              </TouchableOpacity>

              {!isPermanentBan && (
                <View style={[styles.syncRow, { borderTopColor: colors.borderLight }]}>
                  <Text style={[styles.syncMeta, { color: colors.textSecondary }]}>
                    آخر تحديث: {formatRelativeCheck(lastCheckedAt, nowTick)}
                  </Text>
                  <TouchableOpacity
                    onPress={handleManualCheck}
                    disabled={isChecking}
                    activeOpacity={0.7}
                    style={[styles.syncBtn, { backgroundColor: colors.surface }]}
                  >
                    {isChecking ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <RefreshCw size={13} color={colors.primary} />
                    )}
                    <Text style={[styles.syncBtnText, { color: colors.primary }]}>
                      {isChecking ? 'جاري التحقق...' : 'تحديث الحالة'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
              {checkNote ? (
                <Text style={[styles.checkNote, { color: colors.textSecondary }]}>{checkNote}</Text>
              ) : null}
            </View>
          ) : (
          <View
            style={[
              styles.card,
              Shadows.soft,
              { backgroundColor: colors.card, borderColor: colors.borderLight },
            ]}
          >
            <Text style={[styles.sectionHeading, { color: colors.text }]}>
              {isRejected ? 'تعذر اعتماد طلبك حالياً' : 'طلبك قيد المراجعة والتدقيق'}
            </Text>
            <Text style={[styles.sectionSub, { color: colors.textSecondary }]}>
              {isRejected
                ? 'يمكنك تعديل البيانات أو إعادة رفع المستندات المطلوبة على نفس حسابك لإعادة المراجعة فوراً.'
                : 'يراجع الأدمن أو المشرف بياناتك ومستنداتك الآن. لا يمكن بدء العمل أو استقبال الطلبات قبل الاعتماد، وسيُفتح التطبيق تلقائياً فور التفعيل.'}
            </Text>

            {isRejected && (
              <View
                style={[
                  styles.rejectionBox,
                  {
                    backgroundColor: `${colors.danger}10`,
                    borderColor: `${colors.danger}30`,
                  },
                ]}
              >
                <Text style={[styles.rejectionTitle, { color: colors.danger }]}>
                  سبب الرفض من الإدارة
                </Text>
                <Text style={[styles.rejectionText, { color: colors.text }]}>
                  {rejectionReason || 'يرجى التأكد من وضوح صور الهوية والمركبة وإعادة إرسالها للمراجعة.'}
                </Text>

                <TouchableOpacity
                  onPress={() => router.push('/auth/resubmit' as any)}
                  activeOpacity={0.85}
                  style={[styles.resubmitBtn, { backgroundColor: colors.primary }]}
                >
                  <Upload size={16} color="#FFFFFF" />
                  <Text style={styles.resubmitBtnText}>تعديل وإعادة إرسال المستندات</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* 3-Step Vertical Timeline */}
            <View style={styles.timeline}>
              {/* Step 1 */}
              <View style={styles.stepRow}>
                <View style={styles.stepRail}>
                  <View style={[styles.stepNodeDone, { backgroundColor: colors.success }]}>
                    <Check size={12} color="#FFFFFF" strokeWidth={3} />
                  </View>
                  <View style={[styles.stepLine, { backgroundColor: colors.border }]} />
                </View>
                <View style={styles.stepContent}>
                  <View style={styles.stepHeaderRow}>
                    <Text style={[styles.stepTitle, { color: colors.text }]}>
                      إنشاء الحساب واستلام المستندات
                    </Text>
                    <Text style={[styles.stepTag, { color: colors.success }]}>مكتمل</Text>
                  </View>
                  <Text style={[styles.stepDesc, { color: colors.textSecondary }]}>
                    تم تسجيل حسابك بنجاح وحفظ صور الهوية والمركبة.
                  </Text>
                </View>
              </View>

              {/* Step 2 */}
              <View style={styles.stepRow}>
                <View style={styles.stepRail}>
                  {isRejected ? (
                    <View style={[styles.stepNodeDone, { backgroundColor: colors.danger }]}>
                      <X size={12} color="#FFFFFF" strokeWidth={3} />
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.stepNodeActiveOuter,
                        { backgroundColor: `${colors.primary}20` },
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
                      مراجعة واعتماد الإدارة
                    </Text>
                    <Text
                      style={[
                        styles.stepTag,
                        { color: isRejected ? colors.danger : colors.primary },
                      ]}
                    >
                      {isRejected ? 'يتطلب تعديل' : 'جاري الآن'}
                    </Text>
                  </View>
                  <Text style={[styles.stepDesc, { color: colors.textSecondary }]}>
                    {isRejected
                      ? 'قم بتحديث المستندات المطلوبة ليتم عرض طلبك على المشرف مجدداً.'
                      : 'يتحقق فريق العمليات من المستندات قبل منح صلاحية استقبال الطلبات.'}
                  </Text>
                </View>
              </View>

              {/* Step 3 */}
              <View style={styles.stepRow}>
                <View style={styles.stepRail}>
                  <View style={[styles.stepNodePending, { borderColor: colors.border }]} />
                </View>
                <View style={styles.stepContentLast}>
                  <View style={styles.stepHeaderRow}>
                    <Text style={[styles.stepTitle, { color: colors.textSecondary }]}>
                      فتح الرادار وبدء استقبال الطلبات
                    </Text>
                    <Text style={[styles.stepTag, { color: colors.textMuted }]}>بعد الموافقة</Text>
                  </View>
                  <Text style={[styles.stepDesc, { color: colors.textMuted }]}>
                    تُفتح الخريطة والمحفظة والرحلات تلقائياً فور التفعيل دون إعادة تسجيل الدخول.
                  </Text>
                </View>
              </View>
            </View>

            {/* Quiet live sync footer */}
            <View style={[styles.syncRow, { borderTopColor: colors.borderLight }]}>
              <Text style={[styles.syncMeta, { color: colors.textSecondary }]}>
                آخر تحديث: {formatRelativeCheck(lastCheckedAt, nowTick)}
              </Text>
              <TouchableOpacity
                onPress={handleManualCheck}
                disabled={isChecking}
                activeOpacity={0.7}
                style={[styles.syncBtn, { backgroundColor: colors.surface }]}
              >
                {isChecking ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <RefreshCw size={13} color={colors.primary} />
                )}
                <Text style={[styles.syncBtnText, { color: colors.primary }]}>
                  {isChecking ? 'جاري التحقق...' : 'تحديث الحالة'}
                </Text>
              </TouchableOpacity>
            </View>
            {checkNote ? (
              <Text style={[styles.checkNote, { color: colors.textSecondary }]}>{checkNote}</Text>
            ) : null}
          </View>
          )}

          {/* Locked Operational Modules Preview */}
          <View style={styles.lockedSection}>
            <Text style={[styles.lockedHeader, { color: colors.textSecondary }]}>
              أقسام العمل (مقفولة حتى موافقة الإدارة)
            </Text>
            <View style={styles.lockedGrid}>
              <View
                style={[
                  styles.lockedTile,
                  { backgroundColor: colors.card, borderColor: colors.borderLight },
                ]}
              >
                <View style={styles.lockedTileTop}>
                  <View style={[styles.lockedIconWrap, { backgroundColor: colors.surface }]}>
                    <Radio size={17} color={colors.textMuted} />
                  </View>
                  <Lock size={13} color={colors.textMuted} />
                </View>
                <Text style={[styles.lockedTileTitle, { color: colors.text }]}>الرادار</Text>
                <Text style={[styles.lockedTileSub, { color: colors.textMuted }]}>
                  مقفول حتى التفعيل
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => router.push('/(tabs)/trips')}
                activeOpacity={0.75}
                style={[
                  styles.lockedTile,
                  { backgroundColor: colors.card, borderColor: colors.borderLight },
                ]}
              >
                <View style={styles.lockedTileTop}>
                  <View style={[styles.lockedIconWrap, { backgroundColor: colors.surface }]}>
                    <ClipboardList size={17} color={colors.textMuted} />
                  </View>
                  <Lock size={13} color={colors.textMuted} />
                </View>
                <Text style={[styles.lockedTileTitle, { color: colors.text }]}>مشاويري</Text>
                <Text style={[styles.lockedTileSub, { color: colors.textMuted }]}>
                  مقفول حتى التفعيل
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => router.push('/(tabs)/wallet')}
                activeOpacity={0.75}
                style={[
                  styles.lockedTile,
                  { backgroundColor: colors.card, borderColor: colors.borderLight },
                ]}
              >
                <View style={styles.lockedTileTop}>
                  <View style={[styles.lockedIconWrap, { backgroundColor: colors.surface }]}>
                    <Wallet size={17} color={colors.textMuted} />
                  </View>
                  <Lock size={13} color={colors.textMuted} />
                </View>
                <Text style={[styles.lockedTileTitle, { color: colors.text }]}>المحفظة</Text>
                <Text style={[styles.lockedTileSub, { color: colors.textMuted }]}>
                  مقفول حتى التفعيل
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Available Now: Support & Account Settings */}
          <View
            style={[
              styles.actionsCard,
              Shadows.soft,
              { backgroundColor: colors.card, borderColor: colors.borderLight },
            ]}
          >
            <TouchableOpacity
              onPress={() => router.push('/support' as any)}
              activeOpacity={0.75}
              style={styles.actionRow}
            >
              <View style={styles.actionRowRight}>
                <View style={[styles.actionIconCircle, { backgroundColor: colors.primaryLight }]}>
                  <Headphones size={18} color={colors.primary} />
                </View>
                <View style={styles.actionTextCol}>
                  <Text style={[styles.actionTitle, { color: colors.text }]}>
                    مركز الدعم الفني
                  </Text>
                  <Text style={[styles.actionSub, { color: colors.textSecondary }]}>
                    تواصل مع الإدارة للاستفسار عن طلب التفعيل
                  </Text>
                </View>
              </View>
              <ChevronLeft size={18} color={colors.textMuted} />
            </TouchableOpacity>

            <View style={[styles.rowDivider, { backgroundColor: colors.borderLight }]} />

            <TouchableOpacity
              onPress={() => router.push('/(tabs)/settings')}
              activeOpacity={0.75}
              style={styles.actionRow}
            >
              <View style={styles.actionRowRight}>
                <View style={[styles.actionIconCircle, { backgroundColor: colors.surface }]}>
                  <Settings size={18} color={colors.text} />
                </View>
                <View style={styles.actionTextCol}>
                  <Text style={[styles.actionTitle, { color: colors.text }]}>
                    حسابي والإعدادات
                  </Text>
                  <Text style={[styles.actionSub, { color: colors.textSecondary }]}>
                    بيانات الحساب، الوضع الليلي، أو تسجيل الخروج
                  </Text>
                </View>
              </View>
              <ChevronLeft size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logoImg: {
    width: 36,
    height: 36,
    borderRadius: 10,
  },
  brandText: {
    fontSize: 16,
    fontFamily: Fonts.extraBold,
  },
  brandSub: {
    fontSize: 11.5,
    fontFamily: Fonts.medium,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  scrollContentWide: {
    alignItems: 'center',
  },
  container: {
    width: '100%',
    gap: 14,
  },
  containerWide: {
    maxWidth: 640,
  },
  accountCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  accountTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  accountIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 16,
  },
  avatarFallback: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountTextCol: {
    flex: 1,
    gap: 2,
  },
  accountName: {
    fontSize: 16,
    fontFamily: Fonts.extraBold,
  },
  accountMeta: {
    fontSize: 12,
    fontFamily: Fonts.regular,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusPillText: {
    fontSize: 11.5,
    fontFamily: Fonts.bold,
  },
  metaChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  metaChipText: {
    fontSize: 11.5,
    fontFamily: Fonts.medium,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  sectionHeading: {
    fontSize: 18,
    fontFamily: Fonts.extraBold,
  },
  sectionSub: {
    fontSize: 13,
    fontFamily: Fonts.regular,
    lineHeight: 20,
  },
  rejectionBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 8,
    marginTop: 4,
  },
  rejectionTitle: {
    fontSize: 12.5,
    fontFamily: Fonts.extraBold,
  },
  rejectionText: {
    fontSize: 13,
    fontFamily: Fonts.medium,
    lineHeight: 20,
  },
  resubmitBtn: {
    marginTop: 6,
    height: 46,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  resubmitBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: Fonts.extraBold,
  },
  timeline: {
    marginTop: 8,
  },
  stepRow: {
    flexDirection: 'row',
    gap: 12,
  },
  stepRail: {
    width: 22,
    alignItems: 'center',
  },
  stepNodeDone: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNodeActiveOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNodeActiveInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  stepNodePending: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
  },
  stepLine: {
    width: 2,
    flex: 1,
    minHeight: 26,
    marginVertical: 3,
  },
  stepContent: {
    flex: 1,
    paddingBottom: 16,
    gap: 3,
  },
  stepContentLast: {
    flex: 1,
    paddingBottom: 4,
    gap: 3,
  },
  stepHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stepTitle: {
    fontSize: 13.5,
    fontFamily: Fonts.bold,
  },
  stepTag: {
    fontSize: 11,
    fontFamily: Fonts.bold,
  },
  stepDesc: {
    fontSize: 12,
    fontFamily: Fonts.regular,
    lineHeight: 18,
  },
  syncRow: {
    marginTop: 8,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  syncMeta: {
    fontSize: 11.5,
    fontFamily: Fonts.regular,
  },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  syncBtnText: {
    fontSize: 12,
    fontFamily: Fonts.bold,
  },
  checkNote: {
    fontSize: 12,
    fontFamily: Fonts.medium,
  },
  lockedSection: {
    gap: 8,
  },
  lockedHeader: {
    fontSize: 12.5,
    fontFamily: Fonts.bold,
    paddingHorizontal: 4,
  },
  lockedGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  lockedTile: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 6,
    opacity: 0.85,
  },
  lockedTileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  lockedIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedTileTitle: {
    fontSize: 13,
    fontFamily: Fonts.bold,
  },
  lockedTileSub: {
    fontSize: 10.5,
    fontFamily: Fonts.regular,
  },
  actionsCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 15,
    gap: 10,
  },
  actionRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  actionIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionTextCol: {
    flex: 1,
    gap: 2,
  },
  actionTitle: {
    fontSize: 14,
    fontFamily: Fonts.bold,
  },
  actionSub: {
    fontSize: 11.5,
    fontFamily: Fonts.regular,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 16,
  },
  suspHeroRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  suspIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countdownCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
    marginTop: 4,
  },
  countdownLabel: {
    fontSize: 12.5,
    fontFamily: Fonts.extraBold,
    textAlign: 'center',
  },
  countdownGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  countdownCell: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 10,
    alignItems: 'center',
    gap: 2,
  },
  countdownNum: {
    fontSize: 18,
    fontFamily: Fonts.extraBold,
  },
  countdownUnit: {
    fontSize: 10.5,
    fontFamily: Fonts.medium,
  },
  countdownUntil: {
    fontSize: 11.5,
    fontFamily: Fonts.medium,
    textAlign: 'center',
  },
});
