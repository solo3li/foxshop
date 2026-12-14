import React from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuthStore } from '../store/authStore';
import { useThemeStore } from '../store/themeStore';

export default function RootIndex() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isPendingApproval = useAuthStore((s) => s.isPendingApproval);
  const isInitialized = useAuthStore((s) => s.isInitialized);
  const colors = useThemeStore((s) => s.colors);

  if (!isInitialized) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (isPendingApproval) {
    return <Redirect href="/auth/pending" />;
  }

  if (isAuthenticated) {
    return <Redirect href="/(tabs)" />;
  }

  return <Redirect href="/auth/login" />;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
