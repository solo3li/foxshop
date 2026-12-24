import React, { Suspense } from 'react';
import { serverFetch } from '@/services/api';
import {
  mapMenuItem,
  mapRestaurant,
  type HomeFeedResponse,
} from '@/services/catalogService';
import { HomeClient } from '@/components/home/HomeClient';

export const revalidate = 60;

async function HomeContent() {
  const [sectorsRes, feed] = await Promise.all([
    serverFetch<{ sectors: HomeFeedResponse['sectors'] }>('/api/v1/customer/sectors/', 180),
    serverFetch<HomeFeedResponse>('/api/v1/customer/home/', 60),
  ]);

  return (
    <HomeClient
      initialSectors={feed?.sectors?.length ? feed.sectors : sectorsRes?.sectors || []}
      initialStores={(feed?.stores || []).map(mapRestaurant)}
      initialQuickItems={(feed?.quick_products || []).map((i) => mapMenuItem(i))}
      initialDeals={(feed?.deals || []).map((i) => mapMenuItem(i))}
      initialBanners={feed?.banners || []}
    />
  );
}

function HomeStreamFallback() {
  return (
    <div className="max-w-7xl mx-auto px-4 py-5 md:py-8 space-y-6 animate-pulse">
      <div className="h-44 sm:h-52 rounded-3xl bg-gradient-to-br from-[#D70F64]/20 to-[#7A0839]/20" />
      <div className="flex gap-2 overflow-hidden">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-11 w-28 shrink-0 rounded-2xl bg-surface" />
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="rounded-2xl overflow-hidden border border-subtle bg-card">
            <div className="aspect-[16/10] bg-surface" />
            <div className="p-3.5 space-y-2">
              <div className="h-4 w-2/3 rounded bg-surface" />
              <div className="h-3 w-1/2 rounded bg-surface" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<HomeStreamFallback />}>
      <HomeContent />
    </Suspense>
  );
}
