import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { serverFetch } from '@/services/api';
import { mapMenuItem, type BackendMenuItem, type HomeFeedResponse } from '@/services/catalogService';
import { SITE_URL } from '@/lib/config';
import { ItemDetailClient } from '@/components/catalog/ItemDetailClient';

export const revalidate = 60;

export async function generateStaticParams() {
  const feed = await serverFetch<HomeFeedResponse>('/api/v1/customer/home/', 300);
  const ids = new Set<string>();
  for (const it of feed?.deals || []) {
    if (it?.id) ids.add(String(it.id));
  }
  for (const it of feed?.quick_products || []) {
    if (it?.id) ids.add(String(it.id));
  }
  return Array.from(ids).slice(0, 60).map((id) => ({ id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const raw = await serverFetch<BackendMenuItem>(`/api/v1/customer/menus/item/${id}/`, 60);
  if (!raw) return { title: 'Item Not Found' };
  const item = mapMenuItem(raw);
  return {
    title: item.name,
    description: item.description || `Order ${item.name} from Nawlny`,
    openGraph: {
      title: `${item.name} | ناولني Nawlny`,
      description: item.description,
      images: [item.image],
    },
  };
}

export default async function ItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const raw = await serverFetch<BackendMenuItem>(`/api/v1/customer/menus/item/${id}/`, 60);
  if (!raw) notFound();
  const item = mapMenuItem(raw);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: item.name,
    description: item.description,
    image: item.image,
    offers: {
      '@type': 'Offer',
      price: item.price,
      priceCurrency: item.currency || 'EGP',
      availability: item.is_available
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      url: `${SITE_URL}/item/${item.id}`,
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <ItemDetailClient item={item} />
    </>
  );
}
