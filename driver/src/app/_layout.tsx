import React, { useCallback, useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppState, Platform, I18nManager, View, ActivityIndicator, StyleSheet } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import {
  useFonts,
  Tajawal_400Regular,
  Tajawal_500Medium,
  Tajawal_700Bold,
  Tajawal_800ExtraBold,
} from '@expo-google-fonts/tajawal';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClientProvider } from '@tanstack/react-query';
import { useAuthStore } from '../store/authStore';
import { useThemeStore } from '../store/themeStore';
import { centrifugo } from '../services/centrifugo';
import {
  registerDriverPushToken,
  presentLocalDriverStatusNotification,
  handleOfferActionResponse,
  startOfferRealtimeListener,
  startFcmForegroundOfferFallback,
  ACTION_ACCEPT_OFFER,
  ACTION_REJECT_OFFER,
} from '../services/pushOfferService';
import { useTripStore } from '../store/tripStore';
import { useShiftStore } from '../store/shiftStore';
import ErrorBoundary from '../components/ErrorBoundary';
import { initMonitoring, queryClient, wrapRootComponent } from '../services/monitoring';
import { OfflineBanner } from '../components/OfflineBanner';
import { SupportReplyBanner } from '../components/SupportReplyBanner';
import { Fonts } from '../constants/theme';

// Configure RTL layout before RootLayout
I18nManager.allowRTL(true);
I18nManager.forceRTL(true);

try {
  SplashScreen.preventAutoHideAsync().catch(() => {});
} catch {
  // Ignore on platforms where splash screen is unavailable
}

initMonitoring();

function RootLayout() {
  const router = useRouter();
  const segments = useSegments();

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isPendingApproval = useAuthStore((s) => s.isPendingApproval);
  const pendingToken = useAuthStore((s) => s.pendingToken);
  const isInitialized = useAuthStore((s) => s.isInitialized);
  const loadStoredAuth = useAuthStore((s) => s.loadStoredAuth);
  const userId = useAuthStore((s) => s.user?.id);

  const mode = useThemeStore((s) => s.mode);
  const colors = useThemeStore((s) => s.colors);
  const loadTheme = useThemeStore((s) => s.loadTheme);

  const [fontsLoaded] = useFonts({
    Tajawal_400Regular,
    Tajawal_500Medium,
    Tajawal_700Bold,
    Tajawal_800ExtraBold,
  });

  useEffect(() => {
    loadStoredAuth();
    loadTheme();
  }, [loadStoredAuth, loadTheme]);

  useEffect(() => {
    if (isInitialized) {
      try {
        SplashScreen.hideAsync().catch(() => {});
      } catch {
        // Ignore splash hide errors
      }
    }
  }, [isInitialized]);

  useEffect(() => {
    if (isAuthenticated && userId) {
      centrifugo.connect(userId);
      registerDriverPushToken();
      const stopRealtimeListener = startOfferRealtimeListener(userId);
      const stopFcmFallback = startFcmForegroundOfferFallback(() => {
        useTripStore.getState().fetchCurrentTrip();
      });
      const unsubStatusEvents = centrifugo.subscribe(`orders:driver_${userId}`, (data) => {
        if (data?.event === 'DRIVER_SUSPENDED') {
          void presentLocalDriverStatusNotification(
            data?.suspension_type === 'PERMANENT'
              ? 'تم تعطيل حساب الكابتن نهائياً'
              : 'تم إيقاف حسابك عن العمل',
            data?.message || 'تم إيقاف حسابك عن العمل من قِبل الإدارة.'
          );
          void useAuthStore.getState().setSuspended({
            suspensionType: data?.suspension_type || 'INDEFINITE',
            suspendedUntil: data?.suspended_until || null,
            reason: data?.suspension_reason || '',
            pendingToken: data?.pending_token || null,
          }).then(() => {
            router.replace('/(tabs)');
          });
        } else if (data?.event === 'DRIVER_SUSPENSION_SCHEDULED') {
          void presentLocalDriverStatusNotification(
            'تنبيه إداري بخصوص حسابك',
            data?.message || 'سيتم إيقاف حسابك تلقائياً فور إنهاء الطلب الحالي.'
          );
        }
      });
      const appStateSub = AppState.addEventListener('change', (nextState) => {
        if (nextState === 'active') {
          centrifugo.connect(userId);
          useShiftStore.getState().syncStatus();
          useTripStore.getState().fetchCurrentTrip();
        }
      });
      return () => {
        stopRealtimeListener();
        stopFcmFallback();
        unsubStatusEvents();
        appStateSub.remove();
      };
    } else if (isPendingApproval && userId) {
      if (pendingToken) {
        void registerDriverPushToken(pendingToken);
      }
      centrifugo.connect(userId, pendingToken || undefined);
      const channel = `orders:driver_${userId}`;
      const unsub = centrifugo.subscribe(channel, (data) => {
        if (data?.event === 'DRIVER_APPROVED' || data?.event === 'DRIVER_UNSUSPENDED') {
          void presentLocalDriverStatusNotification(
            data?.event === 'DRIVER_UNSUSPENDED'
              ? 'تم رفع الإيقاف وإعادة تفعيل حسابك'
              : 'تم قبول وتفعيل حساب الكابتن',
            data?.message || 'تهانينا! حسابك الآن مفعّل ويمكنك بدء العمل واستقبال الطلبات.'
          );
          void useAuthStore.getState().setApproved().then(() => {
            const state = useAuthStore.getState();
            if (state.isAuthenticated) {
              router.replace('/(tabs)');
            } else if (!state.isPendingApproval) {
              router.replace('/auth/login');
            }
          });
        } else if (data?.event === 'DRIVER_SUSPENDED') {
          void useAuthStore.getState().setSuspended({
            suspensionType: data?.suspension_type || 'INDEFINITE',
            suspendedUntil: data?.suspended_until || null,
            reason: data?.suspension_reason || '',
            pendingToken: data?.pending_token || pendingToken || null,
          });
        } else if (data?.event === 'DRIVER_REJECTED') {
          void presentLocalDriverStatusNotification(
            'تحديث بخصوص طلب الانضمام',
            data?.message || 'تعذر قبول طلب انضمامك حالياً، يرجى مراجعة التفاصيل في التطبيق.'
          );
          void useAuthStore.getState().setRejected(data?.rejection_reason || '');
        }
      });

      const isOnPendingScreen = segments[0] === 'auth' && segments[1] === 'pending';
      if (isOnPendingScreen) {
        return () => {
          unsub();
        };
      }

      const appStateSub = AppState.addEventListener('change', (nextState) => {
        if (nextState === 'active') {
          centrifugo.connect(userId, pendingToken || undefined);
          void useAuthStore.getState().checkApprovalStatus();
        }
      });

      const intervalId = setInterval(() => {
        void useAuthStore.getState().checkApprovalStatus();
      }, 15000);

      void useAuthStore.getState().checkApprovalStatus();

      return () => {
        unsub();
        appStateSub.remove();
        clearInterval(intervalId);
      };
    } else {
      centrifugo.disconnect();
    }
  }, [isAuthenticated, isPendingApproval, pendingToken, userId, router, segments]);

  useEffect(() => {
    if (Platform.OS === 'web' || (!isAuthenticated && !isPendingApproval)) return;
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const actionId = response.actionIdentifier;
      const data = response.notification.request.content.data as Record<string, any>;
      const notifId = response.notification.request.identifier;
      if (data?.event === 'DRIVER_APPROVED' && isPendingApproval) {
        void useAuthStore.getState().setApproved();
        return;
      }
      if (actionId === ACTION_ACCEPT_OFFER || actionId === ACTION_REJECT_OFFER) {
        handleOfferActionResponse(actionId, data, notifId, () => {
          useTripStore.getState().fetchCurrentTrip();
        });
      } else if (data?.ticket_id) {
        router.push(`/support/${data.ticket_id}` as any);
      } else if (data?.offer_id || data?.return_id || data?.trip_id) {
        useTripStore.getState().fetchCurrentTrip();
        router.replace('/(tabs)' as any);
      } else if (data?.url && data.url !== '/') {
        router.push(String(data.url) as any);
      }
    });
    return () => sub.remove();
  }, [isAuthenticated, isPendingApproval, router]);

  useEffect(() => {
    if (!isInitialized) return;

    const firstSegment = segments[0];
    const secondSegment = segments[1];
    const inAuthGroup = firstSegment === 'auth';

    if (isPendingApproval) {
      // Model B: Pending/rejected drivers enter the app in Locked Mode.
      // Allowed routes: /(tabs) (locked home/settings/trips/wallet), /support, /auth/resubmit.
      const allowedPendingRoute =
        firstSegment === '(tabs)' ||
        firstSegment === 'support' ||
        (firstSegment === 'auth' && secondSegment === 'resubmit');
      if (!allowedPendingRoute) {
        router.replace('/(tabs)');
      }
    } else if (!isAuthenticated && !inAuthGroup) {
      router.replace('/auth/login');
    } else if (isAuthenticated && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [isAuthenticated, isPendingApproval, isInitialized, segments, router]);

  const handleReconnect = useCallback(() => {
    if (isAuthenticated && userId) {
      centrifugo.connect(userId);
      useShiftStore.getState().syncStatus();
      useTripStore.getState().fetchCurrentTrip();
    }
  }, [isAuthenticated, userId]);

  if (!isInitialized) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider>
          <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
          <OfflineBanner onReconnect={handleReconnect} />
          {isAuthenticated && userId ? <SupportReplyBanner userId={String(userId)} /> : null}
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.background },
              headerTitleStyle: { fontFamily: Fonts.bold },
            }}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="auth/login" />
            <Stack.Screen name="auth/register" />
            <Stack.Screen name="auth/pending" />
            <Stack.Screen name="notifications" />
            <Stack.Screen name="edit-profile" />
            <Stack.Screen name="wallet/transaction/[id]" />
            <Stack.Screen name="trip/[id]" options={{ headerShown: false }} />
          </Stack>
        </SafeAreaProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default wrapRootComponent(RootLayout);

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
