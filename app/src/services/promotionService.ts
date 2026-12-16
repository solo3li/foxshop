import { api, ApiResponse } from './api';

export interface CouponItem {
  id: string;
  code: string;
  discount_type: 'PERCENT' | 'FLAT' | 'FREE_DELIVERY';
  type_display: string;
  discount_value: string | number;
  min_order_amount: string | number;
  max_discount_amount: string | number | null;
  first_order_only: boolean;
  valid_to: string;
  max_usage_per_user?: number;
  total_usage_limit?: number | null;
  usage_count?: number;
  remaining_total_uses?: number | null;
  funded_by?: string;
  restaurant_name?: string | null;
}

export interface ValidateCouponResponse {
  valid: boolean;
  code: string;
  discount_type?: 'PERCENT' | 'FLAT' | 'FREE_DELIVERY';
  is_free_delivery?: boolean;
  discount_amount: number;
  final_subtotal: number;
  note?: string | null;
  coupon: CouponItem;
}

export const promotionService = {
  async getCoupons(): Promise<ApiResponse<CouponItem[]>> {
    return api.get<CouponItem[]>('/api/v1/customer/promotions/', { include_stores: '1' });
  },

  async validateCoupon(code: string, subtotal: number = 100): Promise<ApiResponse<ValidateCouponResponse>> {
    return api.post<ValidateCouponResponse>('/api/v1/customer/promotions/validate/', {
      code,
      subtotal,
      preview_mode: true,
    });
  },
};
