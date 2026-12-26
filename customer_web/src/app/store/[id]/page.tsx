import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { serverFetch } from '@/services/api';
import {
  mapMenuCategories,
  mapRestaurant,
  type BackendMenuCategory,
  type BackendRestaurant,
} from '@/services/catalogService';
import { SITE_URL } from '@/lib/config';
import { StoreDetailClient } from '@/components/catalog/StoreDetailClient';

export const revalidate = 60;

export async function generateStaticParams() {
  const stores = await serverFetch<BackendRestaurant[]>(
    '/api/v1/customer/restaurants/',
    300
  );
  if (!Array.isArray(stores)) return [];
  return stores.slice(0, 50).map((s) => ({ id: String(s.id) }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const raw = await serverFetch<BackendRestaurant>(
    `/api/v1/customer/restaurants/${id}/`,
    60
  );
  if (!raw) return { title: 'Store Not Found' };
  const store = mapRestaurant(raw);
  return {
    title: store.name,
    description: store.description || `Order online from ${store.name} on Nawlny.`,
    openGraph: {
      title: `${store.name} | ناولني Nawlny`,
      description: store.description || `Fast delivery from ${store.name}`,
      images: [store.image],
    },
  };
}

export default async function StorePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [rawStore, rawMenu] = await Promise.all([
    serverFetch<BackendRestaurant>(`/api/v1/customer/restaurants/${id}/`, 60),
    serverFetch<BackendMenuCategory[]>(`/api/v1/customer/menus/restaurant/${id}/`, 60),
  ]);

  if (!rawStore) notFound();
  const restaurant = mapRestaurant(rawStore);
  const categories = mapMenuCategories(rawMenu || [], restaurant.id, restaurant.name);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': restaurant.store_type === 'RESTAURANT' ? 'Restaurant' : 'LocalBusiness',
    name: restaurant.name,
    description: restaurant.description,
    image: restaurant.image,
    url: `${SITE_URL}/store/${restaurant.id}`,
    address: restaurant.address,
    aggregateRating:
      restaurant.rating > 0
        ? {
            '@type': 'AggregateRating',
            ratingValue: restaurant.rating,
            ratingCount: Math.max(1, restaurant.ratingCount || 1),
          }
        : undefined,
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <StoreDetailClient restaurant={restaurant} categories={categories} />
    </>
  );
}
