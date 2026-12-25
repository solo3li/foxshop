import React, { Suspense } from 'react';
import { serverFetch } from '@/services/api';
import type { StoreSector } from '@/types/models';
import { SearchPageClient } from '@/components/search/SearchPageClient';

export const revalidate = 180;

export default async function SearchPage() {
  const sectorsRes = await serverFetch<{ sectors: StoreSector[] }>('/api/v1/customer/sectors/', 180);
  return (
    <Suspense fallback={<div className="max-w-7xl mx-auto p-6 animate-pulse"><div className="h-12 rounded-2xl bg-surface" /></div>}>
      <SearchPageClient initialSectors={sectorsRes?.sectors || []} />
    </Suspense>
  );
}
