import React, { useEffect } from 'react';
import { View, StyleSheet, ViewStyle, DimensionValue } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { useTheme } from '../hooks/use-theme';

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
  const theme = useTheme();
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

  const bg = theme.isDark ? '#1E293B' : '#E2E8F0';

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

export const HomeSkeleton: React.FC = () => (
  <View style={styles.sectionPad}>
    {/* Sectors row */}
    <View style={styles.rowReverseGap}>
      {[1, 2, 3, 4].map((i) => (
        <View key={i} style={styles.sectorItem}>
          <SkeletonBox width={60} height={60} borderRadius={30} />
          <SkeletonBox width={50} height={12} borderRadius={6} style={{ marginTop: 6 }} />
        </View>
      ))}
    </View>

    {/* Restaurant Cards */}
    {[1, 2, 3].map((i) => (
      <View key={i} style={styles.cardWrap}>
        <SkeletonBox height={155} borderRadius={16} />
        <View style={[styles.rowBetween, { marginTop: 10 }]}>
          <SkeletonBox width={60} height={18} borderRadius={9} />
          <SkeletonBox width="55%" height={18} borderRadius={8} />
        </View>
        <View style={[styles.rowBetween, { marginTop: 6 }]}>
          <SkeletonBox width={80} height={13} borderRadius={6} />
          <SkeletonBox width="40%" height={13} borderRadius={6} />
        </View>
      </View>
    ))}
  </View>
);

export const OrdersListSkeleton: React.FC = () => (
  <View style={styles.sectionPad}>
    {[1, 2, 3, 4].map((i) => (
      <View key={i} style={styles.listRowCard}>
        <View style={styles.rowBetween}>
          <SkeletonBox width={76} height={24} borderRadius={12} />
          <SkeletonBox width="50%" height={18} borderRadius={8} />
        </View>
        <SkeletonBox width="38%" height={13} borderRadius={6} style={{ alignSelf: 'flex-end', marginTop: 8 }} />
        <View style={[styles.rowBetween, { marginTop: 12 }]}>
          <SkeletonBox width={90} height={32} borderRadius={10} />
          <SkeletonBox width={75} height={18} borderRadius={8} />
        </View>
      </View>
    ))}
  </View>
);

export const OrderDetailsSkeleton: React.FC = () => {
  const theme = useTheme();
  const lineColor = theme.borderSubtle || '#E2E8F0';
  return (
    <View style={{ paddingBottom: 32 }}>
      <View style={styles.detailBlock}>
        <SkeletonBox width="40%" height={16} borderRadius={8} style={{ alignSelf: 'flex-end', marginBottom: 14 }} />
        <View style={styles.rowReverseGap}>
          {[1, 2, 3, 4].map((i) => (
            <SkeletonBox key={i} width={46} height={46} borderRadius={23} />
          ))}
        </View>
      </View>
      <View style={[styles.hairline, { backgroundColor: lineColor }]} />
      <View style={styles.detailBlock}>
        <SkeletonBox width="55%" height={16} borderRadius={8} style={{ alignSelf: 'flex-end' }} />
        <SkeletonBox width="85%" height={13} borderRadius={6} style={{ alignSelf: 'flex-end', marginTop: 8 }} />
        <SkeletonBox width="100%" height={42} borderRadius={12} style={{ marginTop: 14 }} />
      </View>
      <View style={[styles.hairline, { backgroundColor: lineColor }]} />
      <View style={styles.detailBlock}>
        <SkeletonBox width="45%" height={16} borderRadius={8} style={{ alignSelf: 'flex-end', marginBottom: 12 }} />
        {[1, 2, 3].map((i) => (
          <View key={i} style={[styles.rowBetween, { marginTop: 10 }]}>
            <SkeletonBox width={65} height={14} borderRadius={6} />
            <SkeletonBox width="60%" height={14} borderRadius={6} />
          </View>
        ))}
      </View>
    </View>
  );
};

export const RestaurantDetailsSkeleton: React.FC = () => (
  <View style={{ paddingBottom: 32 }}>
    <SkeletonBox height={200} borderRadius={0} />
    <View style={styles.sectionPad}>
      <SkeletonBox width="55%" height={22} borderRadius={8} style={{ alignSelf: 'flex-end' }} />
      <SkeletonBox width="75%" height={14} borderRadius={6} style={{ alignSelf: 'flex-end', marginTop: 8 }} />
      {[1, 2, 3, 4].map((i) => (
        <View key={i} style={[styles.rowBetween, { marginTop: 18 }]}>
          <SkeletonBox width={76} height={76} borderRadius={12} />
          <View style={{ flex: 1, marginLeft: 12, alignItems: 'flex-end', gap: 8 }}>
            <SkeletonBox width="65%" height={16} borderRadius={8} />
            <SkeletonBox width="90%" height={12} borderRadius={6} />
            <SkeletonBox width={70} height={15} borderRadius={6} />
          </View>
        </View>
      ))}
    </View>
  </View>
);

const styles = StyleSheet.create({
  sectionPad: { padding: 16, gap: 16 },
  rowReverseGap: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' },
  sectorItem: { alignItems: 'center' },
  cardWrap: { marginTop: 4 },
  listRowCard: { paddingVertical: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  detailBlock: { paddingHorizontal: 16, paddingVertical: 16 },
  hairline: { height: StyleSheet.hairlineWidth, marginHorizontal: 16 },
});
