import React, { Suspense } from 'react';
import { serverFetch } from '@/services/api';
import { mapRestaurant, type BackendRestaurant } from '@/services/catalogService';
import type { StoreSector } from '@/types/models';
import { StoresClient } from '@/components/catalog/StoresClient';

export const revalidate = 60;

export default async function StoresPage() {
  const [storesRes, sectorsRes] = await Promise.all([
    serverFetch<BackendRestaurant[]>('/api/v1/customer/restaurants/', 60),
    serverFetch<{ sectors: StoreSector[] }>('/api/v1/customer/sectors/', 180),
  ]);

  return (
    <Suspense fallback={<div className="max-w-7xl mx-auto p-6 animate-pulse"><div className="h-64 rounded-2xl bg-surface" /></div>}>
      <StoresClient
        initialStores={(storesRes || []).map(mapRestaurant)}
        initialSectors={sectorsRes?.sectors || []}
      />
    </Suspense>
  );
}
