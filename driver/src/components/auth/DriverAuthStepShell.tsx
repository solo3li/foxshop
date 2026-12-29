import React, { useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, {
  FadeInLeft,
  FadeInRight,
  FadeOutLeft,
  FadeOutRight,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Image as ExpoImage } from 'expo-image';
import { ArrowRight, Edit3 } from 'lucide-react-native';
import { useThemeStore } from '../../store/themeStore';
import { Fonts } from '../../constants/theme';

interface DriverAuthStepShellProps {
  step: number;
  totalSteps: number;
  stepDirection?: 'forward' | 'back';
  title: string;
  subtitle?: string;
  showBrand?: boolean;
  onBack?: () => void;
  rightAction?: React.ReactNode;
  footer?: React.ReactNode;
  scrollRef?: React.RefObject<ScrollView | null>;
  children: React.ReactNode;
}

const CARD_WIDTH = 420;
const WIDE_BREAKPOINT = 640;

export const DriverAuthStepShell: React.FC<DriverAuthStepShellProps> = ({
  step,
  totalSteps,
  stepDirection = 'forward',
  title,
  subtitle,
  showBrand = false,
  onBack,
  rightAction,
  footer,
  scrollRef,
  children,
}) => {
  const colors = useThemeStore((st) => st.colors);
  const theme = { ...colors, card: colors.card, borderSubtle: colors.border, error: colors.danger };
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;

  const progress = useSharedValue(step / Math.max(1, totalSteps));
  useEffect(() => {
    progress.value = withTiming(Math.min(1, Math.max(0.08, step / Math.max(1, totalSteps))), { duration: 280 });
  }, [step, totalSteps, progress]);
  const barStyle = useAnimatedStyle(() => ({ width: `${Math.round(progress.value * 100)}%` }));

  const enteringAnim =
    stepDirection === 'forward' ? FadeInLeft.duration(220).springify().damping(24) : FadeInRight.duration(220).springify().damping(24);
  const exitingAnim = stepDirection === 'forward' ? FadeOutRight.duration(140) : FadeOutLeft.duration(140);

  const progressBar = (
    <View style={[styles.progressTrack, { backgroundColor: `${theme.textMuted}26` }]}>
      <Animated.View style={[styles.progressFill, { backgroundColor: theme.primary }, barStyle]} />
    </View>
  );

  const topBar = (
    <View style={styles.topBar}>
      <View style={styles.topStart}>
        {onBack ? (
          <TouchableOpacity
            onPress={onBack}
            activeOpacity={0.7}
            style={styles.backBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="رجوع"
          >
            <ArrowRight size={22} color={theme.text} strokeWidth={2} />
          </TouchableOpacity>
        ) : (
          <View style={styles.backBtn} />
        )}
        {totalSteps > 1 ? (
          <Text style={[styles.stepMeta, { color: theme.textMuted }]}>
            خطوة {step} من {totalSteps}
          </Text>
        ) : null}
      </View>
      {rightAction ? <View>{rightAction}</View> : <View />}
    </View>
  );

  const content = (
    <>
      {showBrand ? (
        <View style={styles.brandRow}>
          <ExpoImage source={require('../../../assets/images/icon.png')} style={styles.logoImg} contentFit="cover" />
          <Text style={[styles.brandName, { color: theme.text }]}>ناولني كابتن</Text>
        </View>
      ) : null}

      <Animated.View key={`step-${step}-${title}`} entering={enteringAnim} exiting={exitingAnim}>
        <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
        {subtitle ? <Text style={[styles.subtitle, { color: theme.textSecondary }]}>{subtitle}</Text> : null}
        <View style={styles.body}>{children}</View>
      </Animated.View>
    </>
  );

  // ── Wide screens (web / tablet): centered neutral canvas + 420px card, CTA right under the fields
  if (isWide) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: theme.surface }]} edges={['top', 'bottom']}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.wideScroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
            {progressBar}
            <View style={styles.cardInner}>
              {topBar}
              <View style={styles.wideContent}>{content}</View>
              {footer ? <View style={styles.inlineFooter}>{footer}</View> : null}
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Phones: full-bleed white, clean inline CTA directly beneath fields (no empty white void)
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]} edges={['top', 'bottom']}>
      {progressBar}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        {topBar}
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.phoneScroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {content}
          {footer ? (
            <View style={[styles.phoneInlineFooter, { borderTopColor: `${theme.textMuted}26` }]}>
              {footer}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

interface DriverIdentityPillProps {
  value: string;
  badge?: string;
  onEdit: () => void;
}

export const DriverIdentityPill: React.FC<DriverIdentityPillProps> = ({ value, badge, onEdit }) => {
  const colors = useThemeStore((st) => st.colors);
  const theme = { ...colors, card: colors.card, borderSubtle: colors.border, error: colors.danger };
  return (
    <TouchableOpacity onPress={onEdit} activeOpacity={0.75} style={[styles.pill, { backgroundColor: theme.surface }]}>
      <View style={styles.pillInfo}>
        {badge ? (
          <View style={[styles.pillBadge, { backgroundColor: theme.primaryLight }]}>
            <Text style={[styles.pillBadgeText, { color: theme.primary }]}>{badge}</Text>
          </View>
        ) : null}
        <Text style={[styles.pillValue, { color: theme.text }]} numberOfLines={1}>
          {value}
        </Text>
      </View>
      <View style={styles.pillEdit}>
        <Edit3 size={13} color={theme.primary} strokeWidth={2.1} />
        <Text style={[styles.pillEditText, { color: theme.primary }]}>تغيير</Text>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  progressTrack: { height: 3, width: '100%', overflow: 'hidden' },
  progressFill: { height: '100%', alignSelf: 'flex-start' },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    paddingBottom: 6,
    paddingHorizontal: 22,
  },
  topStart: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  backBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  stepMeta: { fontSize: 12.5, fontFamily: Fonts.medium },

  phoneScroll: { flexGrow: 1, paddingHorizontal: 22, paddingTop: 10, paddingBottom: 24 },
  wideScroll: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 32, paddingHorizontal: 16 },
  card: {
    width: '100%',
    maxWidth: CARD_WIDTH,
    borderRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
    ...(Platform.OS === 'web' ? ({ boxShadow: '0 8px 30px rgba(15,23,42,0.06)' } as any) : { elevation: 2 }),
  },
  cardInner: { paddingBottom: 26 },
  wideContent: { paddingHorizontal: 22, paddingTop: 6 },
  inlineFooter: { paddingHorizontal: 22, paddingTop: 20, gap: 12 },

  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 18 },
  logoImg: { width: 34, height: 34, borderRadius: 10 },
  brandName: { fontSize: 19, fontFamily: Fonts.extraBold },

  title: { fontSize: 24, fontFamily: Fonts.extraBold, textAlign: 'right', lineHeight: 33, marginBottom: 6 },
  subtitle: { fontSize: 14, fontFamily: Fonts.medium, textAlign: 'right', lineHeight: 21, marginBottom: 14 },
  body: { gap: 4, paddingTop: 6 },

  phoneInlineFooter: {
    marginTop: 20,
    paddingTop: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },

  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    marginBottom: 8,
  },
  pillInfo: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  pillBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 7 },
  pillBadgeText: { fontSize: 11, fontFamily: Fonts.bold },
  pillValue: { fontSize: 14.5, fontFamily: Fonts.bold, writingDirection: 'ltr' },
  pillEdit: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pillEditText: { fontSize: 12.5, fontFamily: Fonts.bold },
});
