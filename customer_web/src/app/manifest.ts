import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'ناولني Nawlny | توصيل سريع للمطاعم والسوبرماركت والصيدليات',
    short_name: 'ناولني',
    description:
      'اطلب أشهى المأكولات، مقاضي السوبرماركت، أدوية الصيدلية، ومنتجات المشاريع المنزلية مع تتبع مباشر للطلب وتوصيل سريع لباب بيتك.',
    start_url: '/?source=pwa',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#FFFFFF',
    theme_color: '#D70F64',
    dir: 'rtl',
    lang: 'ar',
    categories: ['food', 'shopping', 'lifestyle'],
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512-maskable.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
