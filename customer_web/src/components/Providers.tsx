'use client';

import React, { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { Toaster, toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { useUiStore, useT } from '@/store/uiStore';
import { useAuthStore } from '@/store/authStore';
import { useCartStore } from '@/store/cartStore';
import { useAddressStore } from '@/store/addressStore';
import { useFavoriteStore } from '@/store/favoriteStore';
import { useMapConfigStore } from '@/store/mapConfigStore';
import { centrifugo } from '@/services/centrifugo';

function RealtimeAlertsBridge() {
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { locale } = useT();

  useEffect(() => {
    if (!isAuthenticated || !user?.id) return;
    centrifugo.connect();

    const unsubSupport = centrifugo.subscribe(`support:user_${user.id}`, (data) => {
      if (!data) return;
      const ticketId = data.ticket_id || data.ticket?.id || data.id;
      const sender = data.sender_name || (locale === 'en' ? 'Nawlny Support' : 'دعم ناولني');
      const text =
        data.message_text ||
        data.message ||
        (locale === 'en' ? 'New reply on your support ticket' : 'رد جديد على تذكرة الدعم الخاصة بك');
      toast(sender, {
        description: text,
        action: ticketId
          ? {
              label: locale === 'en' ? 'Open' : 'عرض',
              onClick: () => router.push(`/support/${ticketId}`),
            }
          : undefined,
      });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['support-tickets'] });
      if (ticketId) {
        queryClient.invalidateQueries({ queryKey: ['support-ticket', ticketId] });
      }
    });

    const unsubNotif = centrifugo.subscribe(`notifications:user_${user.id}`, (data) => {
      if (!data) return;
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      if (data.title && data.notification_type !== 'support') {
        const orderId = data.order || data.order_id;
        toast(data.title, {
          description: data.message || '',
          action: orderId
            ? {
                label: locale === 'en' ? 'Track' : 'تتبع',
                onClick: () => router.push(`/orders/${orderId}/tracking`),
              }
            : undefined,
        });
      }
    });

    return () => {
      unsubSupport();
      unsubNotif();
    };
  }, [isAuthenticated, user?.id, router, queryClient, locale]);

  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      })
  );

  const hydrateUi = useUiStore((s) => s.hydrate);
  const locale = useUiStore((s) => s.locale);
  const theme = useUiStore((s) => s.theme);
  const hydrateAuth = useAuthStore((s) => s.hydrate);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const hydrateCart = useCartStore((s) => s.hydrate);
  const hydrateGuestAddress = useAddressStore((s) => s.hydrateGuest);
  const fetchAddresses = useAddressStore((s) => s.fetchAddresses);
  const hydrateFavorites = useFavoriteStore((s) => s.hydrate);
  const initMapConfig = useMapConfigStore((s) => s.init);

  useEffect(() => {
    hydrateUi();
    hydrateCart();
    hydrateGuestAddress();
    hydrateFavorites();
    // Defer non-critical network calls so first paint, static assets & hero images load first
    const timer = setTimeout(() => {
      initMapConfig();
      void hydrateAuth();
    }, 150);
    // Register static-asset cache Service Worker (separate from firebase-messaging-sw.js)
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      window.addEventListener(
        'load',
        () => {
          navigator.serviceWorker.register('/nawlny-cache-sw.js', { scope: '/' }).catch(() => {});
        },
        { once: true }
      );
    }
    return () => clearTimeout(timer);
  }, [hydrateUi, hydrateCart, hydrateGuestAddress, hydrateFavorites, initMapConfig, hydrateAuth]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const timer = setTimeout(() => {
      void fetchAddresses();
    }, 250);
    return () => clearTimeout(timer);
  }, [isAuthenticated, fetchAddresses]);

  return (
    <QueryClientProvider client={queryClient}>
      <RealtimeAlertsBridge />
      {children}
      <Toaster
        position={locale === 'ar' ? 'top-left' : 'top-right'}
        theme={theme}
        richColors
        dir={locale === 'ar' ? 'rtl' : 'ltr'}
      />
    </QueryClientProvider>
  );
}
