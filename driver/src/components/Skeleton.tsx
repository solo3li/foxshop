import React, { createContext, useContext, useEffect } from 'react';
import { View, StyleSheet, ViewStyle, DimensionValue } from 'react-native';
import Animated, {
  SharedValue,
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  cancelAnimation,
  Easing,
} from 'react-native-reanimated';
import { useThemeStore } from '../store/themeStore';
import { Radius, Spacing } from '../constants/theme';

const SkeletonPulseContext = createContext<SharedValue<number> | null>(null);

export const SkeletonPulseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pulse = useSharedValue(0.42);

  useEffect(() => {
    pulse.value = withRepeat(
      withTiming(0.88, { duration: 750, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );
    return () => {
      cancelAnimation(pulse);
    };
  }, [pulse]);

  return (
    <SkeletonPulseContext.Provider value={pulse}>
      {children}
    </SkeletonPulseContext.Provider>
  );
};

interface SkeletonBoxProps {
  width?: DimensionValue;
  height: number;
  borderRadius?: number;
  style?: ViewStyle;
}

export const SkeletonBox: React.FC<SkeletonBoxProps> = ({
  width = '100%',
  height,
  borderRadius = 10,
  style,
}) => {
  const colors = useThemeStore((s) => s.colors);
  const sharedPulse = useContext(SkeletonPulseContext);
  const fallbackPulse = useSharedValue(0.42);

  useEffect(() => {
    if (sharedPulse) return;
    fallbackPulse.value = withRepeat(
      withTiming(0.88, { duration: 750, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );
    return () => {
      cancelAnimation(fallbackPulse);
    };
  }, [sharedPulse, fallbackPulse]);

  const activePulse = sharedPulse ?? fallbackPulse;

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: activePulse.value,
  }));

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: colors.border,
        },
        animatedStyle,
        style,
      ]}
    />
  );
};

export const TripsListSkeleton: React.FC = () => {
  const colors = useThemeStore((s) => s.colors);
  return (
    <SkeletonPulseProvider>
      <View style={styles.sectionPad}>
        {[1, 2, 3, 4].map((i) => (
          <View
            key={i}
            style={[
              styles.tripCard,
              { backgroundColor: colors.card, borderColor: colors.borderLight },
            ]}
          >
            <View style={styles.rowBetweenRtl}>
              <SkeletonBox width={110} height={16} borderRadius={6} />
              <SkeletonBox width={68} height={22} borderRadius={11} />
            </View>

            <View style={styles.tripMidRtl}>
              <SkeletonBox width={40} height={40} borderRadius={10} />
              <View style={styles.tripMidText}>
                <SkeletonBox width="62%" height={14} borderRadius={6} />
                <SkeletonBox width="45%" height={12} borderRadius={6} />
              </View>
            </View>

            <View style={styles.rowBetweenRtl}>
              <SkeletonBox width={100} height={12} borderRadius={6} />
              <SkeletonBox width={64} height={12} borderRadius={6} />
            </View>

            <View style={[styles.hairlineFull, { backgroundColor: colors.borderLight }]} />

            <View style={styles.rowBetweenRtl}>
              <SkeletonBox width={96} height={16} borderRadius={6} />
              <SkeletonBox width={54} height={14} borderRadius={6} />
            </View>
          </View>
        ))}
      </View>
    </SkeletonPulseProvider>
  );
};

export const TripDetailsSkeleton: React.FC = () => {
  const colors = useThemeStore((s) => s.colors);
  return (
    <SkeletonPulseProvider>
      <View style={styles.detailContainer}>
        <View style={[styles.detailCard, { backgroundColor: colors.card }]}>
          <View style={styles.rowBetweenRtl}>
            <SkeletonBox width="45%" height={20} borderRadius={8} />
            <SkeletonBox width={78} height={24} borderRadius={12} />
          </View>
          <SkeletonBox width="52%" height={13} borderRadius={6} style={styles.alignEnd} />
          <SkeletonBox width="100%" height={76} borderRadius={Radius.lg} style={{ marginTop: 6 }} />
        </View>

        <View style={[styles.detailCard, { backgroundColor: colors.card }]}>
          <View style={styles.tripMidRtl}>
            <SkeletonBox width={44} height={44} borderRadius={Radius.md} />
            <View style={styles.tripMidText}>
              <SkeletonBox width="48%" height={15} borderRadius={6} />
              <SkeletonBox width="72%" height={12} borderRadius={6} />
            </View>
          </View>
          <View style={[styles.rowBetweenRtl, { gap: 10, marginTop: 6 }]}>
            <SkeletonBox width="48%" height={40} borderRadius={Radius.md} />
            <SkeletonBox width="48%" height={40} borderRadius={Radius.md} />
          </View>
        </View>

        <View style={[styles.detailCard, { backgroundColor: colors.card }]}>
          <SkeletonBox width="42%" height={16} borderRadius={6} style={styles.alignEnd} />
          {[1, 2, 3].map((i) => (
            <View key={i} style={[styles.rowBetweenRtl, { marginTop: 8 }]}>
              <SkeletonBox width="58%" height={14} borderRadius={6} />
              <SkeletonBox width={65} height={14} borderRadius={6} />
            </View>
          ))}
        </View>
      </View>
    </SkeletonPulseProvider>
  );
};

export const WalletTransactionsSkeleton: React.FC = () => {
  const colors = useThemeStore((s) => s.colors);
  return (
    <SkeletonPulseProvider>
      <View style={styles.walletList}>
        {[1, 2, 3, 4].map((i) => (
          <View
            key={i}
            style={[
              styles.walletRowCard,
              { backgroundColor: colors.card, borderColor: colors.borderLight },
            ]}
          >
            <SkeletonBox width={38} height={38} borderRadius={Radius.md} />
            <View style={styles.walletRowText}>
              <SkeletonBox width="58%" height={14} borderRadius={6} />
              <SkeletonBox width="42%" height={11} borderRadius={6} />
            </View>
            <View style={styles.walletRowAmount}>
              <SkeletonBox width={68} height={15} borderRadius={6} />
              <SkeletonBox width={52} height={16} borderRadius={Radius.sm} />
            </View>
          </View>
        ))}
      </View>
    </SkeletonPulseProvider>
  );
};

export const TransactionDetailSkeleton: React.FC = () => {
  const colors = useThemeStore((s) => s.colors);
  return (
    <SkeletonPulseProvider>
      <View style={styles.detailContainer}>
        <View style={[styles.txHeroSkeleton, { backgroundColor: colors.card }]}>
          <SkeletonBox width={60} height={60} borderRadius={30} />
          <SkeletonBox width="48%" height={18} borderRadius={8} />
          <SkeletonBox width="36%" height={28} borderRadius={8} />
          <SkeletonBox width={108} height={26} borderRadius={Radius.full} />
        </View>

        <View style={[styles.detailCard, { backgroundColor: colors.card }]}>
          {[1, 2, 3, 4].map((i) => (
            <View key={i} style={styles.rowBetweenRtl}>
              <SkeletonBox width="38%" height={14} borderRadius={6} />
              <SkeletonBox width="34%" height={14} borderRadius={6} />
            </View>
          ))}
        </View>
      </View>
    </SkeletonPulseProvider>
  );
};

export const NotificationsSkeleton: React.FC = () => {
  const colors = useThemeStore((s) => s.colors);
  return (
    <SkeletonPulseProvider>
      <View style={styles.sectionPad}>
        {[1, 2, 3, 4, 5].map((i) => (
          <View
            key={i}
            style={[
              styles.notificationCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <SkeletonBox width={40} height={40} borderRadius={20} />
            <View style={styles.notificationText}>
              <View style={styles.rowBetweenRtl}>
                <SkeletonBox width="56%" height={14} borderRadius={6} />
                <SkeletonBox width={48} height={11} borderRadius={5} />
              </View>
              <SkeletonBox width="92%" height={12} borderRadius={6} />
              <SkeletonBox width="66%" height={12} borderRadius={6} />
            </View>
          </View>
        ))}
      </View>
    </SkeletonPulseProvider>
  );
};

export const SupportListSkeleton: React.FC = () => {
  const colors = useThemeStore((s) => s.colors);
  return (
    <SkeletonPulseProvider>
      <View style={styles.sectionPad}>
        {[1, 2, 3, 4].map((i) => (
          <View
            key={i}
            style={[
              styles.tripCard,
              { backgroundColor: colors.card, borderColor: colors.borderLight },
            ]}
          >
            <View style={styles.rowBetweenRtl}>
              <SkeletonBox width="55%" height={15} borderRadius={6} />
              <SkeletonBox width={70} height={22} borderRadius={Radius.full} />
            </View>
            <SkeletonBox width="88%" height={12} borderRadius={6} style={styles.alignEnd} />
            <View style={styles.rowBetweenRtl}>
              <SkeletonBox width={88} height={11} borderRadius={5} />
              <SkeletonBox width={64} height={11} borderRadius={5} />
            </View>
          </View>
        ))}
      </View>
    </SkeletonPulseProvider>
  );
};

const styles = StyleSheet.create({
  sectionPad: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  tripCard: {
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    gap: Spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rowBetweenRtl: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tripMidRtl: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.md,
  },
  tripMidText: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 6,
  },
  alignEnd: {
    alignSelf: 'flex-end',
  },
  hairlineFull: {
    height: 1,
    marginVertical: 2,
  },
  detailContainer: {
    padding: Spacing.lg,
    gap: Spacing.md,
    paddingBottom: Spacing.xxxl,
  },
  detailCard: {
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  txHeroSkeleton: {
    borderRadius: Radius.xl,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.md,
  },
  walletList: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
  },
  walletRowCard: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    gap: Spacing.sm,
  },
  walletRowText: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 6,
  },
  walletRowAmount: {
    alignItems: 'flex-start',
    gap: 6,
  },
  notificationCard: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.md,
  },
  notificationText: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 8,
  },
});
