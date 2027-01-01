import React from 'react';
import { QueryClient } from '@tanstack/react-query';

export function initMonitoring() {
  // No-op on web dev/preview
}

export function captureException(_error: unknown, _context?: Record<string, any>) {
  // No-op on web dev/preview
}

export function captureMessage(
  _message: string,
  _level?: 'info' | 'warning' | 'error',
  _context?: Record<string, any>
) {
  // No-op on web dev/preview
}

export function addMonitoringBreadcrumb(
  _category: string,
  _message: string,
  _data?: Record<string, any>,
  _level?: 'debug' | 'info' | 'warning' | 'error'
) {
  // No-op on web dev/preview
}

export function setMonitoringUser(_user: { id?: string | number | null; role?: string | null } | null) {
  // No-op on web dev/preview
}

export function clearMonitoringUser() {
  // No-op on web dev/preview
}

export function wrapRootComponent<P extends Record<string, unknown>>(
  Component: React.ComponentType<P>
): React.ComponentType<P> {
  return Component;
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
