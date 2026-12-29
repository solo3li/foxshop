import type { Metadata, Viewport } from 'next';
import { Tajawal } from 'next/font/google';
import './globals.css';
import { SITE_URL } from '@/lib/config';
import { Providers } from '@/components/Providers';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { BottomNav } from '@/components/layout/BottomNav';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { CartDrawer } from '@/components/cart/CartDrawer';
import { AddressPickerModal } from '@/components/address/AddressPickerModal';
import { PwaInstallManager } from '@/components/pwa/PwaInstallManager';

const tajawal = Tajawal({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '700', '800'],
  variable: '--font-tajawal',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#D70F64',
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'ناولني Nawlny | توصيل سريع للمطاعم والسوبرماركت والصيدليات',
    template: '%s | ناولني Nawlny',
  },
  description:
    'اطلب أشهى المأكولات، مقاضي السوبرماركت، أدوية الصيدلية، ومنتجات المشاريع المنزلية مع تتبع مباشر للطلب وتوصيل سريع لباب بيتك عبر ناولني.',
  keywords: [
    'ناولني',
    'Nawlny',
    'توصيل طلبات',
    'مطاعم',
    'سوبرماركت',
    'صيدلية',
    'الشروق',
    'food delivery Egypt',
    'grocery delivery',
  ],
  openGraph: {
    type: 'website',
    locale: 'ar_EG',
    alternateLocale: ['en_US'],
    siteName: 'ناولني Nawlny',
    title: 'ناولني Nawlny | توصيل سريع للمطاعم والسوبرماركت والصيدليات',
    description:
      'اطلب الآن من أفضل المطاعم والمتاجر والمشاريع المنزلية مع تتبع حي للطلب.',
    images: [{ url: '/nawlny-logo.png', width: 512, height: 512, alt: 'Nawlny Logo' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ناولني Nawlny',
    description: 'توصيل سريع للمطاعم والسوبرماركت والصيدليات لباب بيتك.',
    images: ['/nawlny-logo.png'],
  },
  icons: {
    icon: '/favicon.png',
    apple: '/icons/apple-touch-icon.png',
  },
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'ناولني',
    statusBarStyle: 'default',
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const orgJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'Nawlny - ناولني',
    url: SITE_URL,
    logo: `${SITE_URL}/nawlny-logo.png`,
    description:
      'Fast local delivery marketplace for restaurants, supermarkets, pharmacies, and home-based businesses.',
  };

  return (
    <html lang="ar" dir="rtl" className={tajawal.variable} suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://api-nawlny.169.58.32.179.nip.io" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://api-nawlny.169.58.32.179.nip.io" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__nawlnyDeferredPrompt=e;});",
          }}
        />
      </head>
      <body className="min-h-screen flex flex-col bg-app text-main antialiased">
        <Providers>
          <SiteHeader />
          <main className="flex-1 pb-20 md:pb-0">{children}</main>
          <SiteFooter />
          <BottomNav />
          <CartDrawer />
          <AddressPickerModal />
          <PwaInstallManager />
        </Providers>
      </body>
    </html>
  );
}
