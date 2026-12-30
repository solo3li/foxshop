import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Modal,
  Pressable,
  Animated,
  Easing,
} from 'react-native';
import { useShiftStore, ShiftStatus } from '../store/shiftStore';
import { useTripStore } from '../store/tripStore';
import { useThemeStore } from '../store/themeStore';
import { Fonts, Radius, Shadows, Spacing } from '../constants/theme';
import {
  Radio,
  Coffee,
  PowerOff,
  AlertTriangle,
  Lock,
  Package,
  Check,
} from 'lucide-react-native';

interface ShiftOption {
  key: ShiftStatus;
  label: string;
  title: string;
  subtitle: string;
  badgeText: string;
  color: string;
  softBg: string;
  icon: typeof Radio;
  confirmTitle: string;
  confirmText: string;
  confirmBtnLabel: string;
}

export const ShiftSlider: React.FC = React.memo(() => {
  const colors = useThemeStore((s) => s.colors);
  const mode = useThemeStore((s) => s.mode);
  const status = useShiftStore((s) => s.status);
  const isShiftLocked = useShiftStore((s) => s.isShiftLocked);
  const shiftLockedUntil = useShiftStore((s) => s.shiftLockedUntil);
  const shiftLockReason = useShiftStore((s) => s.shiftLockReason);
  const isUpdating = useShiftStore((s) => s.isUpdating);
  const setShiftStatus = useShiftStore((s) => s.setShiftStatus);
  const activeTrip = useTripStore((s) => s.activeTrip);

  const [pendingStatus, setPendingStatus] = useState<ShiftStatus | null>(null);
  const [updatingTarget, setUpdatingTarget] = useState<ShiftStatus | null>(null);
  const [blockedInfo, setBlockedInfo] = useState<{
    title: string;
    message: string;
    tone: 'danger' | 'warning';
  } | null>(null);

  // Smooth live pulse animation for ONLINE state
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const isLiveOnline = status === 'ONLINE' && !isShiftLocked;

  useEffect(() => {
    if (!isLiveOnline) {
      pulseAnim.stopAnimation();
      pulseAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1400,
          easing: Easing.out(Easing.ease),
          useNativeDriver: false,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 0,
          useNativeDriver: false,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [isLiveOnline, pulseAnim]);

  const pulseScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 2.3],
  });
  const pulseOpacity = pulseAnim.interpolate({
    inputRange: [0, 0.7, 1],
    outputRange: [0.55, 0.12, 0],
  });

  const options = useMemo<ShiftOption[]>(
    () => [
      {
        key: 'ONLINE',
        label: 'متصل',
        title: 'أنت متصل وتستقبل الطلبات',
        subtitle: 'الرادار نشط الآن وستصلك الطلبات القريبة فورياً',
        badgeText: 'نشط الآن',
        color: colors.success,
        softBg: colors.successLight,
        icon: Radio,
        confirmTitle: 'بدء الوردية',
        confirmText: 'هل أنت متأكد من تفعيل حالة الاتصال لبدء استقبال الطلبات؟',
        confirmBtnLabel: 'ابدأ العمل',
      },
      {
        key: 'BREAK',
        label: 'استراحة',
        title: 'أنت في استراحة مؤقتة',
        subtitle: 'استقبال الطلبات متوقف مؤقتاً — يمكنك العودة للعمل بضغطة واحدة',
        badgeText: 'استراحة',
        color: colors.warning,
        softBg: colors.warningLight,
        icon: Coffee,
        confirmTitle: 'الدخول في استراحة مؤقتة؟',
        confirmText: 'لن تصلك طلبات جديدة خلال الاستراحة، ويمكنك العودة للاتصال في أي وقت بنقرة واحدة.',
        confirmBtnLabel: 'تأكيد الاستراحة',
      },
      {
        key: 'OFFLINE',
        label: 'متوقف',
        title: 'غير متصل حالياً',
        subtitle: 'الوردية متوقفة — اضغط «متصل» لبدء استقبال الطلبات',
        badgeText: 'متوقف',
        color: colors.danger,
        softBg: colors.dangerLight,
        icon: PowerOff,
        confirmTitle: 'إنهاء الوردية وإيقاف الطلبات؟',
        confirmText: 'سيتوقف استقبال الطلبات الجديدة وتتبع الرادار حتى تعاود الاتصال مرة أخرى.',
        confirmBtnLabel: 'إنهاء الوردية',
      },
    ],
    [
      colors.success,
      colors.successLight,
      colors.warning,
      colors.warningLight,
      colors.danger,
      colors.dangerLight,
    ]
  );

  const formattedUnlockTime = useMemo(() => {
    if (!shiftLockedUntil) return '12:00 منتصف الليل (بتوقيت القاهرة)';
    try {
      return new Date(shiftLockedUntil).toLocaleString('ar-EG', {
        timeZone: 'Africa/Cairo',
        hour: '2-digit',
        minute: '2-digit',
        day: 'numeric',
        month: 'short',
        numberingSystem: 'latn',
      });
    } catch {
      return '12:00 منتصف الليل';
    }
  }, [shiftLockedUntil]);

  const currentOption = useMemo(
    () => options.find((o) => o.key === status) || options[2],
    [options, status]
  );

  const executeStatusChange = async (target: ShiftStatus) => {
    setUpdatingTarget(target);
    try {
      const ok = await setShiftStatus(target);
      if (!ok) {
        const err =
          useShiftStore.getState().shiftError || 'تعذر تغيير حالة العمل، يرجى المحاولة مرة أخرى.';
        setBlockedInfo({
          title: 'تعذر تحديث الحالة',
          message: err,
          tone: 'warning',
        });
      }
    } finally {
      setUpdatingTarget(null);
    }
  };

  const handlePressOption = (nextKey: ShiftStatus) => {
    if (isUpdating || nextKey === status) return;

    if (nextKey === 'ONLINE' && isShiftLocked) {
      setBlockedInfo({
        title: 'الوردية مقفولة من الإدارة',
        message: `تم قفل ورديتك لباقي اليوم حتى ${formattedUnlockTime}.\nالسبب: ${shiftLockReason || 'قرار إداري'}`,
        tone: 'danger',
      });
      return;
    }

    if ((nextKey === 'BREAK' || nextKey === 'OFFLINE') && activeTrip) {
      setBlockedInfo({
        title: 'لديك طلب نشط حالياً',
        message: `لا يمكنك الدخول في استراحة أو إنهاء الوردية أثناء توصيل الطلب (#${activeTrip.order_number}). يرجى إتمام التسليم أولاً.`,
        tone: 'warning',
      });
      return;
    }

    // World-class UX: going ONLINE is instant (1 tap); BREAK/OFFLINE confirm via sleek Bottom Sheet
    if (nextKey === 'ONLINE') {
      void executeStatusChange('ONLINE');
      return;
    }

    setPendingStatus(nextKey);
  };

  const handleConfirmChange = () => {
    if (!pendingStatus) return;
    const target = pendingStatus;
    setPendingStatus(null);
    void executeStatusChange(target);
  };

  const pendingOption = options.find((o) => o.key === pendingStatus) || null;
  const PendingIcon = pendingOption?.icon || PowerOff;
  const HeroIcon = isShiftLocked ? Lock : currentOption.icon;
  const heroColor = isShiftLocked ? colors.danger : currentOption.color;
  const heroSoftBg = isShiftLocked ? colors.dangerLight : currentOption.softBg;
  const heroTitle = isShiftLocked ? 'ورديتك مقفولة لباقي اليوم' : currentOption.title;
  const heroSubtitle = isShiftLocked
    ? `يُعاد الفتح تلقائياً: ${formattedUnlockTime}`
    : currentOption.subtitle;
  const heroBadgeText = isShiftLocked ? 'مقفولة' : currentOption.badgeText;

  return (
    <>
      <View
        style={[
          styles.commandCard,
          Shadows.soft,
          {
            backgroundColor: colors.card,
            borderColor: isShiftLocked
              ? `${colors.danger}45`
              : isLiveOnline
              ? `${colors.success}40`
              : colors.border,
          },
        ]}
      >
        {/* Top Live Status Hero */}
        <View style={styles.heroRow}>
          <View style={styles.heroIdentity}>
            <View style={[styles.heroIconBox, { backgroundColor: heroSoftBg }]}>
              <HeroIcon size={20} color={heroColor} strokeWidth={2.2} />
            </View>
            <View style={styles.heroTextCol}>
              <Text
                style={[styles.heroTitle, { color: colors.text, fontFamily: Fonts.bold }]}
                numberOfLines={1}
              >
                {heroTitle}
              </Text>
              <Text
                style={[styles.heroSubtitle, { color: colors.textSecondary, fontFamily: Fonts.regular }]}
                numberOfLines={2}
              >
                {heroSubtitle}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.liveBadge,
              {
                backgroundColor: heroSoftBg,
                borderColor: `${heroColor}35`,
              },
            ]}
          >
            <View style={styles.pulseDotWrap}>
              {isLiveOnline ? (
                <Animated.View
                  style={[
                    styles.pulseRing,
                    {
                      backgroundColor: heroColor,
                      transform: [{ scale: pulseScale }],
                      opacity: pulseOpacity,
                    },
                  ]}
                />
              ) : null}
              <View style={[styles.liveDotCore, { backgroundColor: heroColor }]} />
            </View>
            <Text style={[styles.liveBadgeText, { color: heroColor, fontFamily: Fonts.bold }]}>
              {heroBadgeText}
            </Text>
          </View>
        </View>

        {/* Inline Contextual Banner: Admin Shift Lock */}
        {isShiftLocked ? (
          <View
            style={[
              styles.inlineNotice,
              {
                backgroundColor: mode === 'dark' ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2',
                borderColor: mode === 'dark' ? 'rgba(239, 68, 68, 0.32)' : '#FECACA',
              },
            ]}
          >
            <Lock size={15} color={colors.danger} />
            <Text
              style={[
                styles.inlineNoticeText,
                {
                  color: mode === 'dark' ? '#FCA5A5' : '#991B1B',
                  fontFamily: Fonts.medium,
                },
              ]}
            >
              السبب: {shiftLockReason || 'قرار إداري'} · يُعاد الفتح تلقائياً {formattedUnlockTime}
            </Text>
          </View>
        ) : activeTrip ? (
          /* Inline Contextual Banner: Active Delivery Order */
          <View
            style={[
              styles.inlineNotice,
              {
                backgroundColor: mode === 'dark' ? 'rgba(245, 158, 11, 0.14)' : '#FFFBEB',
                borderColor: mode === 'dark' ? 'rgba(245, 158, 11, 0.32)' : '#FDE68A',
              },
            ]}
          >
            <Package size={15} color={colors.warning} />
            <Text
              style={[
                styles.inlineNoticeText,
                {
                  color: mode === 'dark' ? '#FCD34D' : '#92400E',
                  fontFamily: Fonts.medium,
                },
              ]}
            >
              لديك طلب نشط (#{activeTrip.order_number}) — أنهِ التسليم أولاً قبل الاستراحة أو التوقف
            </Text>
          </View>
        ) : null}

        {/* Subtle Separator */}
        <View style={[styles.cardDivider, { backgroundColor: colors.borderLight }]} />

        {/* 3 Comfortable Compact Mode Tiles */}
        <View style={styles.tilesRow}>
          {options.map((opt) => {
            const isActive = status === opt.key;
            const isLockedOption = opt.key === 'ONLINE' && isShiftLocked;
            const isTripBlockedOption =
              (opt.key === 'BREAK' || opt.key === 'OFFLINE') && Boolean(activeTrip);
            const isSpinning = isUpdating && (updatingTarget === opt.key || (!updatingTarget && isActive));
            const IconComponent = isLockedOption ? Lock : opt.icon;

            return (
              <TouchableOpacity
                key={opt.key}
                onPress={() => handlePressOption(opt.key)}
                disabled={isUpdating}
                activeOpacity={0.82}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive, disabled: isUpdating }}
                accessibilityLabel={opt.label}
                style={[
                  styles.modeTile,
                  {
                    backgroundColor: isActive ? opt.softBg : colors.surface,
                    borderColor: isActive ? opt.color : 'transparent',
                    borderWidth: 1.5,
                  },
                  (isLockedOption || isTripBlockedOption) && !isActive && styles.modeTileMuted,
                ]}
              >
                {isActive ? (
                  <View style={[styles.activeCheckDot, { backgroundColor: opt.color }]}>
                    <Check size={9} color={colors.white} strokeWidth={3} />
                  </View>
                ) : null}

                <View
                  style={[
                    styles.tileIconCircle,
                    {
                      backgroundColor: isActive ? opt.color : colors.card,
                    },
                  ]}
                >
                  {isSpinning ? (
                    <ActivityIndicator
                      size="small"
                      color={isActive ? colors.white : opt.color}
                    />
                  ) : (
                    <IconComponent
                      size={17}
                      color={isActive ? colors.white : colors.textSecondary}
                      strokeWidth={2.2}
                    />
                  )}
                </View>

                <Text
                  numberOfLines={1}
                  style={[
                    styles.tileLabel,
                    {
                      color: isActive ? opt.color : colors.textSecondary,
                      fontFamily: isActive ? Fonts.bold : Fonts.medium,
                    },
                  ]}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Bottom Sheet: Confirmation for BREAK / OFFLINE */}
      <Modal
        visible={pendingOption !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPendingStatus(null)}
      >
        <View style={[styles.sheetBackdrop, { backgroundColor: colors.overlay }]}>
          <Pressable style={styles.sheetDismissArea} onPress={() => setPendingStatus(null)} />
          <View
            style={[
              styles.sheetCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
            <View
              style={[
                styles.sheetIconCircle,
                { backgroundColor: pendingOption?.softBg || colors.surface },
              ]}
            >
              <PendingIcon size={26} color={pendingOption?.color || colors.primary} strokeWidth={2.2} />
            </View>
            <Text style={[styles.sheetTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
              {pendingOption?.confirmTitle}
            </Text>
            <Text style={[styles.sheetDesc, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              {pendingOption?.confirmText}
            </Text>
            <View style={styles.sheetActions}>
              <TouchableOpacity
                onPress={() => setPendingStatus(null)}
                activeOpacity={0.8}
                style={[styles.sheetBtn, { backgroundColor: colors.surface }]}
              >
                <Text style={[styles.sheetBtnText, { color: colors.text, fontFamily: Fonts.bold }]}>
                  تراجع
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmChange}
                activeOpacity={0.85}
                style={[
                  styles.sheetBtn,
                  { backgroundColor: pendingOption?.color || colors.primary },
                ]}
              >
                <Text style={[styles.sheetBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                  {pendingOption?.confirmBtnLabel || 'تأكيد'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Bottom Sheet: Blocked / Error Info */}
      <Modal
        visible={blockedInfo !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setBlockedInfo(null)}
      >
        <View style={[styles.sheetBackdrop, { backgroundColor: colors.overlay }]}>
          <Pressable style={styles.sheetDismissArea} onPress={() => setBlockedInfo(null)} />
          <View
            style={[
              styles.sheetCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
            <View
              style={[
                styles.sheetIconCircle,
                {
                  backgroundColor:
                    blockedInfo?.tone === 'danger' ? colors.dangerLight : colors.warningLight,
                },
              ]}
            >
              {blockedInfo?.tone === 'danger' ? (
                <Lock size={25} color={colors.danger} />
              ) : (
                <AlertTriangle size={25} color={colors.warning} />
              )}
            </View>
            <Text style={[styles.sheetTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
              {blockedInfo?.title}
            </Text>
            <Text style={[styles.sheetDesc, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              {blockedInfo?.message}
            </Text>
            <TouchableOpacity
              onPress={() => setBlockedInfo(null)}
              activeOpacity={0.85}
              style={[styles.sheetPrimaryFullBtn, { backgroundColor: colors.primary }]}
            >
              <Text style={[styles.sheetBtnText, { color: colors.white, fontFamily: Fonts.bold }]}>
                حسناً
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
});
ShiftSlider.displayName = 'ShiftSlider';

const styles = StyleSheet.create({
  commandCard: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.md,
    gap: Spacing.md,
  },
  heroRow: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  heroIdentity: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  heroIconBox: {
    width: 42,
    height: 42,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  heroTextCol: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-end',
    gap: 2,
  },
  heroTitle: {
    fontSize: 14.5,
    textAlign: 'right',
  },
  heroSubtitle: {
    fontSize: 11.5,
    lineHeight: 17,
    textAlign: 'right',
  },
  liveBadge: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
    borderWidth: 1,
    flexShrink: 0,
  },
  pulseDotWrap: {
    width: 10,
    height: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  liveDotCore: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  liveBadgeText: {
    fontSize: 11,
  },
  inlineNotice: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: Spacing.md,
    paddingVertical: 9,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  inlineNoticeText: {
    flex: 1,
    minWidth: 0,
    fontSize: 11.5,
    lineHeight: 17,
    textAlign: 'right',
  },
  cardDivider: {
    height: 1,
    width: '100%',
  },
  tilesRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.sm,
  },
  modeTile: {
    flex: 1,
    minHeight: 74,
    borderRadius: Radius.md,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    position: 'relative',
  },
  modeTileMuted: {
    opacity: 0.52,
  },
  activeCheckDot: {
    position: 'absolute',
    top: 7,
    left: 7,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileIconCircle: {
    width: 34,
    height: 34,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLabel: {
    fontSize: 12.5,
    textAlign: 'center',
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetDismissArea: {
    flex: 1,
  },
  sheetCard: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xxl,
    alignItems: 'center',
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    marginBottom: Spacing.lg,
  },
  sheetIconCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  sheetTitle: {
    fontSize: 17,
    textAlign: 'center',
    marginBottom: 8,
  },
  sheetDesc: {
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: Spacing.xl,
  },
  sheetActions: {
    flexDirection: 'row-reverse',
    gap: 10,
    width: '100%',
  },
  sheetBtn: {
    flex: 1,
    height: 48,
    borderRadius: Radius.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheetPrimaryFullBtn: {
    width: '100%',
    height: 48,
    borderRadius: Radius.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheetBtnText: {
    fontSize: 14,
  },
});
