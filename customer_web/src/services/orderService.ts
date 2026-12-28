import { api } from './api';
import type { Address } from '@/types/models';

export interface OrderItemInput {
  menu_item_id: string;
  quantity: number;
  requested_weight?: number;
  modifier_ids?: string[];
}

export interface CheckoutPayload {
  restaurant_id: string;
  delivery_address_id: string;
  payment_method?: 'COD' | 'WALLET';
  customer_notes?: string;
  coupon_code?: string;
  delivery_fee?: number;
  items: OrderItemInput[];
}

export interface CustomerWallet {
  id?: string;
  balance: string | number;
  currency: string;
  transactions?: Array<{
    id: string;
    amount: string | number;
    transaction_type: string;
    transaction_type_display?: string;
    description: string;
    created_at: string;
  }>;
}

export interface OrderItemDetail {
  id: string;
  item_name: string;
  unit_price: string | number;
  quantity: number;
  total_price: string | number;
  modifiers?: Array<{ id: string; modifier_name: string; price_delta: string | number }>;
}

export interface DeliveryInfo {
  id: string;
  status: string;
  status_display: string;
  driver_id?: string;
  driver_name?: string;
  driver_phone?: string;
  driver_latitude?: number | null;
  driver_longitude?: number | null;
  driver_heading?: number;
  driver_speed?: number;
  route_polyline?: string;
  stops_ahead?: number;
  batch_delivery_message?: string;
  delivery_otp?: string;
  picked_up_at?: string | null;
  completed_at?: string | null;
  is_large_order?: boolean;
  assistants?: Array<{
    id: string;
    driver_id: string;
    driver_name: string;
    driver_phone?: string;
    status: string;
    status_display: string;
    driver_latitude?: number | null;
    driver_longitude?: number | null;
  }>;
}

export interface OrderResponse {
  id: string;
  order_number: string;
  restaurant?: string;
  restaurant_name: string;
  restaurant_logo?: string;
  restaurant_phone?: string;
  restaurant_latitude?: number | string;
  restaurant_longitude?: number | string;
  restaurant_address?: string;
  status: string;
  status_display: string;
  payment_method?: string;
  payment_status?: string;
  currency?: string;
  total_amount: string | number;
  subtotal: string | number;
  delivery_fee: string | number;
  original_delivery_fee?: string | number | null;
  service_fee?: string | number | null;
  heavy_order_fee?: string | number | null;
  is_large_order?: boolean;
  required_assistants?: number;
  discount_amount?: string | number;
  coupon_code?: string;
  customer_notes?: string;
  delivery_address_snapshot?: {
    title?: string;
    street?: string;
    building_number?: string;
    floor?: string;
    apartment_number?: string;
    delivery_instructions?: string;
    latitude?: number | string;
    longitude?: number | string;
  };
  delivery_info?: DeliveryInfo | null;
  active_return?: {
    id: string;
    return_type: 'REFUND_ONLY' | 'PHYSICAL_RETURN';
    return_type_display?: string;
    status: string;
    status_display: string;
    refund_amount: string;
    reason?: string;
    driver_name?: string | null;
    driver_phone?: string | null;
    is_refund_executed?: boolean;
  } | null;
  items?: OrderItemDetail[];
  status_history?: Array<{ id: string; status: string; note?: string; created_at: string }>;
  created_at: string;
}

export interface OrderQuoteResponse {
  subtotal: string;
  delivery_fee: string;
  original_delivery_fee: string;
  delivery_savings: string;
  service_fee: string;
  heavy_order_fee?: string;
  required_assistants?: number;
  discount_amount: string;
  estimated_total: string;
  is_surge_applied: boolean;
  surge_percent: number;
  driving_distance_km: number;
  currency: string;
  min_order_amount?: string;
  min_order_remaining?: string;
  below_min_order?: boolean;
  zone_name?: string;
  subsidy_hint: {
    unlocked_min_fee: boolean;
    is_free_delivery: boolean;
    stage: string;
    target_subtotal: number;
    remaining_amount: number;
    progress_percent: number;
    message: string;
  } | null;
  coupon_valid: boolean;
  coupon_error: string | null;
  is_estimated_location: boolean;
}

export function isOrderActive(status?: string): boolean {
  if (!status) return false;
  const s = status.toUpperCase();
  return s !== 'DELIVERED' && s !== 'CANCELLED';
}

export const orderService = {
  getAddresses: () => api.get<Address[]>('/api/v1/auth/addresses/'),
  createAddress: (data: Partial<Address>) => api.post<Address>('/api/v1/auth/addresses/', data),
  updateAddress: (id: string, data: Partial<Address>) =>
    api.patch<Address>(`/api/v1/auth/addresses/${id}/`, data),
  deleteAddress: (id: string) => api.delete(`/api/v1/auth/addresses/${id}/`),
  setDefaultAddress: (id: string) =>
    api.patch<Address>(`/api/v1/auth/addresses/${id}/`, { is_default: true }),
  checkout: (payload: CheckoutPayload) =>
    api.post<OrderResponse>('/api/v1/customer/orders/checkout/', payload),
  async getOrderHistory() {
    const res = await api.get<any>('/api/v1/customer/orders/history/');
    if (res.data) {
      const orders = Array.isArray(res.data) ? res.data : res.data.results || [];
      return { ...res, data: orders as OrderResponse[] };
    }
    return { ...res, data: null as OrderResponse[] | null };
  },
  getOrderDetails: (orderId: string) =>
    api.get<OrderResponse>(`/api/v1/customer/orders/${orderId}/`),
  cancelOrder: (orderId: string) =>
    api.post<{ message: string }>(`/api/v1/customer/orders/${orderId}/cancel/`, {}),
  confirmReturnHandover: (returnId: string, otp: string) =>
    api.post<{ message: string }>(
      `/api/v1/customer/orders/returns/${returnId}/confirm-handover/`,
      { otp }
    ),
  getWallet: () => api.get<CustomerWallet>('/api/v1/customer/payments/wallet/'),
  getOrderQuote: (payload: {
    restaurant_id: string;
    address_id?: string;
    latitude?: number;
    longitude?: number;
    subtotal: number;
    total_weight_kg?: number;
    total_items_count?: number;
    coupon_code?: string;
  }) => api.post<OrderQuoteResponse>('/api/v1/customer/orders/quote/', payload),
  validateCoupon: (params: {
    code: string;
    subtotal: number;
    eligible_subtotal?: number;
    delivery_fee?: number;
    restaurant_id?: string;
  }) => api.post<any>('/api/v1/customer/promotions/validate/', params),
};
