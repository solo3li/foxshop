import React from 'react';
import { Tabs } from 'expo-router';
import { View, Text, StyleSheet, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { useCartStore, getCartDisplayCount } from '../../store/cartStore';
import { useAddressStore } from '../../store/addressStore';
import { useTheme } from '../../hooks/use-theme';
import {
  HomeFoodSvg,
  OrdersHistorySvg,
  CartShoppingSvg,
  AccountUserSvg,
} from '../../components/NavigationIcons';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const bottomPad = Math.max(insets.bottom, Platform.OS === 'ios' ? 14 : 8);
  const cartItemsCount = useCartStore((state) => getCartDisplayCount(state.items));
  const needsMandatoryAddress = useAddressStore(
    (state) => state.isInitialized && !state.selectedAddress
  );

  const barBg = theme.isDark ? '#09090B' : '#FFFFFF';
  const barBorderTop = theme.borderSubtle;

  const baseTabBarStyle = {
    backgroundColor: barBg,
    height: 64 + bottomPad,
    paddingBottom: bottomPad,
    paddingTop: 6,
    paddingHorizontal: 6,
    borderTopWidth: 0.75,
    borderTopColor: barBorderTop,
    elevation: 0,
    shadowOpacity: 0,
  };

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.primary,
        tabBarInactiveTintColor: theme.textMuted,
        tabBarAllowFontScaling: false,
        tabBarItemStyle: {
          paddingHorizontal: 2,
          paddingVertical: 2,
          flex: 1,
          minWidth: 0,
        },
        tabBarStyle: baseTabBarStyle,
        tabBarLabel: ({ color, focused, children }) => (
          <Text
            numberOfLines={1}
            ellipsizeMode="clip"
            allowFontScaling={false}
            style={{
              color,
              fontFamily: focused ? 'Tajawal_700Bold' : 'Tajawal_500Medium',
              fontSize: 11.5,
              lineHeight: 20,
              minHeight: 20,
              textAlign: 'center',
              paddingHorizontal: 2,
              includeFontPadding: false,
            }}
          >
            {children}
          </Text>
        ),
      }}
    >
      {/* ── 1. Discovery Home Tab ── */}
      <Tabs.Screen
        name="index"
        options={{
          title: 'الرئيسية',
          tabBarStyle: needsMandatoryAddress ? { display: 'none' } : baseTabBarStyle,
          tabBarIcon: ({ color, focused }) => (
            <View style={styles.tabIconWrapper}>
              <HomeFoodSvg size={22} color={color} focused={focused} />
            </View>
          ),
        }}
      />

      {/* ── 2. Customer Orders Tab ── */}
      <Tabs.Screen
        name="orders"
        options={{
          title: 'طلباتي',
          tabBarIcon: ({ color, focused }) => (
            <View style={styles.tabIconWrapper}>
              <OrdersHistorySvg size={22} color={color} focused={focused} />
            </View>
          ),
        }}
      />

      {/* ── 3. Shopping Cart Tab ── */}
      <Tabs.Screen
        name="carts"
        options={{
          title: 'السلة',
          tabBarStyle: { display: 'none' },
          tabBarIcon: ({ color, focused }) => (
            <View style={styles.tabIconWrapper}>
              <CartShoppingSvg size={22} color={color} focused={focused} />
              {cartItemsCount > 0 && (
                <Animated.View
                  key={`cart-badge-${cartItemsCount}`}
                  entering={ZoomIn.springify()}
                  style={[styles.cartBadge, { backgroundColor: theme.primary }]}
                >
                  <Text style={styles.cartBadgeText}>
                    {cartItemsCount > 9 ? '+9' : cartItemsCount}
                  </Text>
                </Animated.View>
              )}
            </View>
          ),
        }}
      />

      {/* ── 4. Profile & Account Tab ── */}
      <Tabs.Screen
        name="account"
        options={{
          title: 'حسابي',
          tabBarIcon: ({ color, focused }) => (
            <View style={styles.tabIconWrapper}>
              <AccountUserSvg size={22} color={color} focused={focused} />
            </View>
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabIconWrapper: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 16,
    minWidth: 44,
  },
  activeTabIndicator: {
    borderRadius: 16,
  },
  cartBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 0,
  },
  cartBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontFamily: 'Tajawal_700Bold',
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
});
