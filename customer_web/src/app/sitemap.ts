import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/config';
import { serverFetch } from '@/services/api';
import type { BackendRestaurant } from '@/services/catalogService';

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticRoutes: MetadataRoute.Sitemap = [
    '',
    '/stores',
    '/search',
    '/vouchers',
    '/partner',
    '/privacy-policy',
    '/account-deletion',
  ].map((path) => ({
    url: `${SITE_URL}${path}`,
    lastModified: new Date(),
    changeFrequency: path === '' ? 'hourly' : 'daily',
    priority: path === '' ? 1 : 0.8,
  }));

  const stores = await serverFetch<BackendRestaurant[]>(
    '/api/v1/customer/restaurants/',
    3600
  );
  const storeRoutes: MetadataRoute.Sitemap = (stores || []).map((s) => ({
    url: `${SITE_URL}/store/${s.id}`,
    lastModified: new Date(),
    changeFrequency: 'daily',
    priority: 0.9,
  }));

  return [...staticRoutes, ...storeRoutes];
}
