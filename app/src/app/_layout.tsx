import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { I18nManager, LogBox, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useFonts } from 'expo-font';
import { Tajawal_400Regular, Tajawal_500Medium, Tajawal_700Bold } from '@expo-google-fonts/tajawal';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useAuthStore } from '../store/authStore';
import { useFavoriteStore } from '../store/favoriteStore';
import {
  registerCustomerPushToken,
  startCustomerForegroundNotificationFeedback,
} from '../services/pushNotifications';

// Ignore non-fatal development navigation and deprecation warnings
LogBox.ignoreLogs([
  "The action 'GO_BACK' was not handled by any navigator",
  'shadow* style props are deprecated',
  'props.pointerEvents is deprecated',
]);

// Force RTL layout
I18nManager.allowRTL(true);
I18nManager.forceRTL(true);

// Polyfill clipboard for web over HTTP and filter console warnings
if (typeof window !== 'undefined') {
  if (!window.navigator.clipboard || !window.navigator.clipboard.writeText) {
    (window.navigator as any).clipboard = {
      writeText: async (text: string) => {
        try {
          const textArea = document.createElement('textarea');
          textArea.value = text;
          textArea.style.position = 'fixed';
          textArea.style.left = '-9999px';
          document.body.appendChild(textArea);
          textArea.select();
          document.execCommand('copy');
          document.body.removeChild(textArea);
        } catch {}
      },
      readText: async () => '',
    };
  }

  const originalWarn = console.warn;
  console.warn = (...args: any[]) => {
    const msg = typeof args[0] === 'string' ? args[0] : '';
    if (
      msg.includes('"shadow*" style props are deprecated') ||
      msg.includes('props.pointerEvents is deprecated') ||
      msg.includes('[Reanimated] Property [transform] may be overwritten')
    ) {
      return;
    }
    originalWarn(...args);
  };
}

import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClientProvider } from '@tanstack/react-query';
import ErrorBoundary from '../components/ErrorBoundary';
import { initMonitoring, queryClient, wrapRootComponent } from '../services/monitoring';
import { OfflineBanner } from '../components/OfflineBanner';
import { SupportReplyBanner } from '../components/SupportReplyBanner';
import { centrifugo } from '../services/centrifugo';

initMonitoring();

// Keep the splash screen visible while we fetch resources
try {
  SplashScreen.preventAutoHideAsync().catch(() => {});
} catch {
  // Ignore on platforms where splash screen is unavailable
}

function RootLayout() {
  const [loaded, error] = useFonts({
    Tajawal_400Regular,
    Tajawal_500Medium,
    Tajawal_700Bold,
  });

  const router = useRouter();
  const loadStoredAuth = useAuthStore((state) => state.loadStoredAuth);
  const loadFavorites = useFavoriteStore((state) => state.loadFavorites);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const userId = useAuthStore((state) => state.user?.id);

  useEffect(() => {
    loadStoredAuth();
    loadFavorites();
  }, [loadStoredAuth, loadFavorites]);

  useEffect(() => {
    if (isAuthenticated && userId) {
      registerCustomerPushToken();
    }
  }, [isAuthenticated, userId]);

  useEffect(() => {
    if (Platform.OS === 'web' || !isAuthenticated) return;
    return startCustomerForegroundNotificationFeedback();
  }, [isAuthenticated]);

  useEffect(() => {
    if (Platform.OS === 'web' || !isAuthenticated) return;
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as Record<string, any> | undefined;
      if (data?.ticket_id) {
        router.push(`/support/${data.ticket_id}` as any);
      } else if (data?.order_id) {
        router.replace('/(tabs)/orders' as any);
      } else {
        router.push('/notifications' as any);
      }
    });
    return () => sub.remove();
  }, [isAuthenticated, router]);

  useEffect(() => {
    // Hide splash immediately after mount so UI shell renders with system fallback font without blocking
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  useEffect(() => {
    if (loaded || error) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [loaded, error]);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider>
          <StatusBar style="dark" />
          <OfflineBanner
            onReconnect={() => {
              const uid = useAuthStore.getState().user?.id;
              if (uid) centrifugo.connect(uid);
            }}
          />
          {isAuthenticated && userId ? <SupportReplyBanner userId={String(userId)} /> : null}
        <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="search" options={{ presentation: 'card', animation: 'fade' }} />
          <Stack.Screen name="restaurant/[id]" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
          <Stack.Screen name="item/[id]" options={{ presentation: 'card', animation: 'slide_from_right' }} />
          <Stack.Screen name="vouchers" options={{ presentation: 'card', animation: 'slide_from_right' }} />
          <Stack.Screen name="favorites" options={{ presentation: 'card', animation: 'slide_from_right' }} />
          <Stack.Screen name="notifications" options={{ presentation: 'card', animation: 'slide_from_right' }} />
          <Stack.Screen name="partner-apply" options={{ presentation: 'card', animation: 'slide_from_right' }} />
          <Stack.Screen name="help" options={{ presentation: 'card', animation: 'slide_from_right' }} />
          <Stack.Screen name="support/[id]" options={{ presentation: 'card', animation: 'slide_from_right' }} />
          <Stack.Screen name="profile/edit" options={{ presentation: 'card', animation: 'slide_from_right' }} />
          <Stack.Screen name="stores" options={{ presentation: 'card', animation: 'slide_from_right' }} />
          <Stack.Screen name="settings" options={{ presentation: 'card', animation: 'slide_from_right' }} />
          <Stack.Screen name="addresses/index" options={{ presentation: 'card', animation: 'slide_from_right' }} />
          <Stack.Screen name="addresses/pick" options={{ presentation: 'card', animation: 'slide_from_bottom' }} />
          <Stack.Screen name="auth/login" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
          <Stack.Screen name="auth/register" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        </Stack>
      </SafeAreaProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default wrapRootComponent(RootLayout);
