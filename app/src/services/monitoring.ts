import * as Sentry from '@sentry/react-native';
import { QueryClient } from '@tanstack/react-query';

let initialized = false;

export function initMonitoring() {
  if (initialized) return;
  initialized = true;

  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
  if (!dsn) return;

  try {
    Sentry.init({
      dsn,
      tracesSampleRate: 0.2,
      enableAutoSessionTracking: true,
    });
  } catch (e) {
    console.warn('[monitoring] Sentry init skipped:', e);
  }
}

export function captureException(error: unknown, context?: Record<string, any>) {
  if (!process.env.EXPO_PUBLIC_SENTRY_DSN) return;
  try {
    Sentry.captureException(error, context ? { extra: context } : undefined);
  } catch {}
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 2 * 60_000,
      gcTime: 30 * 60_000,
      refetchOnReconnect: true,
      refetchOnWindowFocus: false,
    },
  },
});
