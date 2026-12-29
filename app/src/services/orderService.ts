import { api, ApiResponse } from './api';

export interface Address {
  id: string;
  title: string;
  street: string;
  building_number?: string;
  floor?: string;
  apartment_number?: string;
  delivery_instructions?: string;
  latitude: number;
  longitude: number;
  is_default: boolean;
}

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
  delivery_otp?: string;
  picked_up_at?: string | null;
  completed_at?: string | null;
  is_large_order?: boolean;
  stops_ahead?: number;
  batch_delivery_message?: string;
  assistants?: Array<{
    id: string;
    driver_id: string;
    driver_name: string;
    driver_phone?: string;
    status: string;
    status_display: string;
    driver_latitude?: number | null;
    driver_longitude?: number | null;
    driver_heading?: number;
    driver_speed?: number;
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
  coupon_funded_by?: string;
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

export const orderService = {
  // Get all user addresses
  async getAddresses(): Promise<ApiResponse<Address[]>> {
    return api.get<Address[]>('/api/v1/auth/addresses/');
  },

  // Create a new address
  async createAddress(addressData: Partial<Address>): Promise<ApiResponse<Address>> {
    return api.post<Address>('/api/v1/auth/addresses/', addressData);
  },

  // Update an address
  async updateAddress(id: string, addressData: Partial<Address>): Promise<ApiResponse<Address>> {
    return api.patch<Address>(`/api/v1/auth/addresses/${id}/`, addressData);
  },

  // Delete an address
  async deleteAddress(id: string): Promise<ApiResponse<any>> {
    return api.delete(`/api/v1/auth/addresses/${id}/`);
  },

  // Set address as default
  async setDefaultAddress(id: string): Promise<ApiResponse<Address>> {
    return api.patch<Address>(`/api/v1/auth/addresses/${id}/`, { is_default: true });
  },

  // Ensure customer has at least one valid address in delivery range
  async ensureDefaultAddress(): Promise<Address | null> {
    const res = await this.getAddresses();
    if (res.data && res.data.length > 0) {
      const defaultAddr = res.data.find(a => a.is_default) || res.data[0];
      return defaultAddr;
    }

    // Auto-create a default address in central delivery zone
    const created = await this.createAddress({
      title: 'المنزل',
      street: 'شارع التحرير، الدقي، الجيزة',
      building_number: '12',
      floor: '3',
      apartment_number: '10',
      delivery_instructions: 'يرجى ترك الطلب عند الباب',
      latitude: 30.0384,
      longitude: 31.2119,
      is_default: true,
    });

    return created.data;
  },

  // Submit checkout order
  async checkout(payload: CheckoutPayload): Promise<ApiResponse<OrderResponse>> {
    return api.post<OrderResponse>('/api/v1/customer/orders/checkout/', payload);
  },

  // Alias for createOrder
  async createOrder(payload: CheckoutPayload): Promise<ApiResponse<OrderResponse>> {
    return this.checkout(payload);
  },

  // Get customer order history
  async getOrderHistory(): Promise<ApiResponse<OrderResponse[]>> {
    const res = await api.get<any>('/api/v1/customer/orders/history/');
    if (res.data) {
      const orders = Array.isArray(res.data) ? res.data : (res.data.results || []);
      return { ...res, data: orders };
    }
    return res;
  },

  // Alias for getMyOrders
  async getMyOrders(): Promise<ApiResponse<OrderResponse[]>> {
    return this.getOrderHistory();
  },

  // Get order tracking details
  async getOrderDetails(orderId: string): Promise<ApiResponse<OrderResponse>> {
    return api.get<OrderResponse>(`/api/v1/customer/orders/${orderId}/`);
  },

  // Cancel order
  async cancelOrder(orderId: string): Promise<ApiResponse<{ message: string }>> {
    return api.post<{ message: string }>(`/api/v1/customer/orders/${orderId}/cancel/`, {});
  },

  // Confirm handing returned order to driver using driver's OTP
  async confirmReturnHandover(returnId: string, otp: string): Promise<ApiResponse<{ message: string }>> {
    return api.post<{ message: string }>(`/api/v1/customer/orders/returns/${returnId}/confirm-handover/`, { otp });
  },

  // Get customer refunded wallet balance & ledger
  async getWallet(): Promise<ApiResponse<CustomerWallet>> {
    return api.get<CustomerWallet>('/api/v1/customer/payments/wallet/');
  },

  // Get live customer-safe pricing quote (delivery fee, subsidy hint, service fee)
  async getOrderQuote(payload: {
    restaurant_id: string;
    address_id?: string;
    latitude?: number;
    longitude?: number;
    subtotal: number;
    total_weight_kg?: number;
    total_items_count?: number;
    coupon_code?: string;
  }): Promise<ApiResponse<OrderQuoteResponse>> {
    return api.post<OrderQuoteResponse>('/api/v1/customer/orders/quote/', payload);
  },

  // Validate coupon code
  async validateCoupon(params: {
    code: string;
    subtotal: number;
    eligible_subtotal?: number;
    delivery_fee?: number;
    restaurant_id?: string;
  }): Promise<ApiResponse<ValidateCouponResult>> {
    return api.post<ValidateCouponResult>('/api/v1/customer/promotions/validate/', params);
  },
};

export function isOrderActive(status?: string): boolean {
  if (!status) return false;
  const s = status.toUpperCase();
  return s !== 'DELIVERED' && s !== 'CANCELLED';
}

export interface ValidateCouponResult {
  valid: boolean;
  code: string;
  discount_type: 'PERCENT' | 'FLAT' | 'FREE_DELIVERY';
  discount_amount: number | string;
  final_subtotal: number | string;
  coupon: {
    id: string;
    code: string;
    discount_type: string;
    discount_value: number | string;
    min_order_amount: number | string;
    max_discount_amount?: number | string | null;
    first_order_only: boolean;
    valid_to: string;
    funded_by?: string;
    restaurant_name?: string | null;
  };
}

export interface OrderQuoteSubsidyHint {
  unlocked_min_fee: boolean;
  is_free_delivery: boolean;
  stage: 'UNLOCK_SUBSIDY' | 'UNLOCK_FREE' | 'MAX_DISCOUNT' | string;
  target_subtotal: number;
  remaining_amount: number;
  progress_percent: number;
  message: string;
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
  subsidy_hint: OrderQuoteSubsidyHint | null;
  coupon_valid: boolean;
  coupon_error: string | null;
  is_estimated_location: boolean;
}
