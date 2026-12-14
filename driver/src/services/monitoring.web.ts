import { QueryClient } from '@tanstack/react-query';

export function initMonitoring() {
  // No-op on web dev/preview
}

export function captureException(_error: unknown, _context?: Record<string, any>) {
  // No-op on web dev/preview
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
