import React from 'react';
import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';
import { QueryClient } from '@tanstack/react-query';

let initialized = false;

function getMonitoringRelease(): { release?: string; dist?: string } {
  const version = Constants?.expoConfig?.version || '1.0.0';
  const build =
    Constants?.expoConfig?.android?.versionCode?.toString() ||
    Constants?.expoConfig?.ios?.buildNumber?.toString() ||
    '';
  const appName = Constants?.expoConfig?.slug || 'nawlny-captain';
  return {
    release: build ? `${appName}@${version}+${build}` : `${appName}@${version}`,
    ...(build ? { dist: build } : {}),
  };
}

export function initMonitoring() {
  if (initialized) return;
  initialized = true;

  // Silence noisy debug logs in production builds while preserving warn/error
  if (typeof __DEV__ !== 'undefined' && !__DEV__) {
    const noop = () => {};
    console.log = noop;
    console.debug = noop;
    console.info = noop;
  }

  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
  if (!dsn) return;

  try {
    const { release, dist } = getMonitoringRelease();
    Sentry.init({
      dsn,
      environment: __DEV__ ? 'development' : 'production',
      release,
      dist,
      tracesSampleRate: 0.1,
      enableAutoSessionTracking: true,
      enableNativeCrashHandling: true,
      attachStacktrace: true,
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

export function captureMessage(
  message: string,
  level: 'info' | 'warning' | 'error' = 'info',
  context?: Record<string, any>
) {
  if (!process.env.EXPO_PUBLIC_SENTRY_DSN) return;
  try {
    Sentry.captureMessage(message, {
      level,
      ...(context ? { extra: context } : {}),
    });
  } catch {}
}

export function addMonitoringBreadcrumb(
  category: string,
  message: string,
  data?: Record<string, any>,
  level: 'debug' | 'info' | 'warning' | 'error' = 'info'
) {
  if (!process.env.EXPO_PUBLIC_SENTRY_DSN) return;
  try {
    Sentry.addBreadcrumb({ category, message, data, level });
  } catch {}
}

export function setMonitoringUser(user: { id?: string | number | null; role?: string | null } | null) {
  if (!process.env.EXPO_PUBLIC_SENTRY_DSN) return;
  try {
    if (!user || !user.id) {
      Sentry.setUser(null);
      return;
    }
    Sentry.setUser({
      id: String(user.id),
      ...(user.role ? { segment: String(user.role) } : {}),
    });
  } catch {}
}

export function clearMonitoringUser() {
  setMonitoringUser(null);
}

export function wrapRootComponent<P extends Record<string, unknown>>(
  Component: React.ComponentType<P>
): React.ComponentType<P> {
  if (!process.env.EXPO_PUBLIC_SENTRY_DSN) {
    return Component;
  }
  try {
    return Sentry.wrap(Component);
  } catch {
    return Component;
  }
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 30 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
  },
});
