import React, { useEffect } from 'react';
import { View, StyleSheet, ViewStyle, DimensionValue } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { useThemeStore } from '../store/themeStore';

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
  const { colors } = useThemeStore();
  const opacity = useSharedValue(0.42);

  useEffect(() => {
    opacity.value = withRepeat(
      withTiming(0.88, { duration: 750, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );
  }, [opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  const bg = colors.border || '#E2E8F0';

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: bg,
        },
        animatedStyle,
        style,
      ]}
    />
  );
};

export const TripsListSkeleton: React.FC = () => (
  <View style={styles.sectionPad}>
    {[1, 2, 3, 4].map((i) => (
      <View key={i} style={styles.rowCard}>
        <View style={styles.rowBetween}>
          <SkeletonBox width={70} height={22} borderRadius={11} />
          <SkeletonBox width="48%" height={18} borderRadius={8} />
        </View>
        <SkeletonBox width="65%" height={13} borderRadius={6} style={{ alignSelf: 'flex-end', marginTop: 10 }} />
        <View style={[styles.rowBetween, { marginTop: 12 }]}>
          <SkeletonBox width={80} height={16} borderRadius={6} />
          <SkeletonBox width={95} height={14} borderRadius={6} />
        </View>
      </View>
    ))}
  </View>
);

export const TripDetailsSkeleton: React.FC = () => {
  const { colors } = useThemeStore();
  const lineColor = colors.border || '#E2E8F0';
  return (
    <View style={{ paddingBottom: 32 }}>
      <View style={styles.detailBlock}>
        <View style={styles.rowBetween}>
          <SkeletonBox width={80} height={24} borderRadius={12} />
          <SkeletonBox width="45%" height={20} borderRadius={8} />
        </View>
        <SkeletonBox width="50%" height={13} borderRadius={6} style={{ alignSelf: 'flex-end', marginTop: 10 }} />
        <SkeletonBox width="40%" height={32} borderRadius={8} style={{ alignSelf: 'flex-end', marginTop: 14 }} />
      </View>
      <View style={[styles.hairline, { backgroundColor: lineColor }]} />
      <View style={styles.detailBlock}>
        <SkeletonBox width="38%" height={16} borderRadius={8} style={{ alignSelf: 'flex-end' }} />
        <SkeletonBox width="65%" height={14} borderRadius={6} style={{ alignSelf: 'flex-end', marginTop: 8 }} />
        <View style={[styles.rowBetween, { marginTop: 14, gap: 10 }]}>
          <SkeletonBox width="48%" height={38} borderRadius={10} />
          <SkeletonBox width="48%" height={38} borderRadius={10} />
        </View>
      </View>
      <View style={[styles.hairline, { backgroundColor: lineColor }]} />
      <View style={styles.detailBlock}>
        <SkeletonBox width="45%" height={16} borderRadius={8} style={{ alignSelf: 'flex-end', marginBottom: 10 }} />
        {[1, 2, 3].map((i) => (
          <View key={i} style={[styles.rowBetween, { marginTop: 10 }]}>
            <SkeletonBox width={65} height={14} borderRadius={6} />
            <SkeletonBox width="58%" height={14} borderRadius={6} />
          </View>
        ))}
      </View>
    </View>
  );
};

export const WalletTransactionsSkeleton: React.FC = () => (
  <View style={{ gap: 14, paddingVertical: 8 }}>
    {[1, 2, 3, 4].map((i) => (
      <View key={i} style={styles.rowBetween}>
        <SkeletonBox width={75} height={18} borderRadius={6} />
        <View style={{ flex: 1, marginLeft: 12, alignItems: 'flex-end', gap: 6 }}>
          <SkeletonBox width="55%" height={15} borderRadius={6} />
          <SkeletonBox width="38%" height={12} borderRadius={6} />
        </View>
      </View>
    ))}
  </View>
);

const styles = StyleSheet.create({
  sectionPad: { padding: 16, gap: 16 },
  rowCard: { paddingVertical: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  detailBlock: { paddingHorizontal: 16, paddingVertical: 18 },
  hairline: { height: StyleSheet.hairlineWidth, marginHorizontal: 16 },
});
