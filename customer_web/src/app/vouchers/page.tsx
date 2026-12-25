import React from 'react';
import { serverFetch } from '@/services/api';
import type { CouponItem } from '@/services/promotionService';
import { VouchersClient } from '@/components/catalog/VouchersClient';

export const revalidate = 60;

export default async function VouchersPage() {
  const coupons = await serverFetch<CouponItem[]>('/api/v1/customer/promotions/', 60);
  return <VouchersClient initialCoupons={Array.isArray(coupons) ? coupons : []} />;
}
