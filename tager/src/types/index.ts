export type TagerTab =
  | 'orders'
  | 'all_orders'
  | 'menu'
  | 'fleet'
  | 'hours'
  | 'promotions'
  | 'reviews'
  | 'settlements'
  | 'invoices'
  | 'support'
  | 'analytics'
  | 'settings';

export interface User {
  id: string;
  username: string;
  phone_number?: string;
  role: 'CUSTOMER' | 'MERCHANT' | 'AGENCY_MANAGER' | 'DRIVER' | 'ADMIN';
  first_name?: string;
  last_name?: string;
}

export interface FleetActiveTripBrief {
  id: string;
  order_id: string | null;
  order_number: string;
  order_status: string;
  status: string;
  status_display: string;
  restaurant_id: string | null;
  restaurant_name: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  customer_name: string;
  customer_phone: string;
  delivery_address_text: string;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  driver_id: string | null;
  driver_name: string;
  payment_method: string;
  total_amount: number;
  delivery_sequence: number;
  pickup_sequence: number;
  batch_id: string | null;
  is_picked_up: boolean;
  can_reassign_pre_pickup: boolean;
  accepted_at: string | null;
  offered_at: string | null;
}

export interface PartnerCaptain {
  id: string;
  user_id: string;
  username: string;
  name: string;
  phone_number: string;
  vehicle_type: 'MOTORCYCLE' | 'CAR' | 'BICYCLE' | string;
  vehicle_type_display?: string;
  license_plate?: string;
  is_active: boolean;
  approval_status?: string;
  is_suspended?: boolean;
  suspension_type?: string;
  is_online: boolean;
  is_busy: boolean;
  total_delivered_orders: number;
  rating?: number;
  cash_in_hand?: number;
  latitude?: number | null;
  longitude?: number | null;
  heading?: number;
  speed?: number;
  last_seen_at?: string | null;
  active_trips_count?: number;
  active_trips?: FleetActiveTripBrief[];
}

export interface MerchantFleetActiveOrder {
  id: string;
  order_number: string;
  status: string;
  status_display?: string;
  payment_method?: string;
  total_amount: number;
  customer_name?: string;
  customer_phone?: string;
  delivery_address_text?: string;
  dropoff_lat?: number | null;
  dropoff_lng?: number | null;
  trip_id?: string | null;
  trip_status?: string | null;
  trip_status_display?: string;
  assigned_driver_id: string | null;
  assigned_driver_profile_id?: string | null;
  assigned_driver_name: string;
  delivery_sequence?: number | null;
  batch_id?: string | null;
  is_picked_up?: boolean;
  created_at?: string | null;
}

export interface AgencySettlementInvoice {
  id: string;
  invoice_number: string;
  agency_id: string;
  agency_name: string;
  agency_phone?: string;
  agency_payout_account?: string;
  period_label: string;
  trips_count: number;
  cod_collected: number;
  payout_due: number;
  adjustments: number;
  net_amount: number;
  abs_net_amount: number;
  direction: 'DUE_FROM_AGENCY' | 'PAYABLE_TO_AGENCY' | 'BALANCED';
  direction_display: string;
  status: 'ISSUED' | 'PENDING' | 'UNDER_REVIEW' | 'PAID' | 'REJECTED' | 'CANCELLED' | string;
  status_display: string;
  payment_method_used?: string;
  payment_method_display?: string;
  payment_reference?: string;
  payment_receipt_url?: string | null;
  initiated_by_agency?: boolean;
  submitted_at?: string | null;
  rejection_reason?: string;
  notes: string;
  settled_by_name?: string;
  reviewed_by_name?: string;
  settled_at: string | null;
  created_at: string;
}

export interface AgencyDashboardData {
  agency: {
    id: string;
    name: string;
    contact_person: string;
    phone: string;
    city_area?: string;
    notes?: string;
    payout_bank_details?: string;
    approval_status: string;
    manager_username?: string;
    assigned_restaurants: Array<{ id: string; name: string }>;
    is_store_scoped: boolean;
    payout_model: 'FLAT' | 'TIERED' | 'ZONE' | string;
    payout_model_label: string;
    fixed_payout_per_order: number;
    tiered_rates: Array<{ max_km: number; payout: number }>;
    cod_ceiling: number;
    hide_payout_from_driver: boolean;
    is_active: boolean;
    drivers_count: number;
    online_drivers_count?: number;
    unsettled_trips_count: number;
    unsettled_cod: number;
    unsettled_payout: number;
    unsettled_net: number;
    open_settlement_count?: number;
    pending_review_count?: number;
  };
  tracking_channel?: string;
  platform_finance?: Partial<PlatformFinanceInfo>;
  has_open_settlement?: boolean;
  captains: PartnerCaptain[];
  active_trips?: FleetActiveTripBrief[];
  recent_trips: Array<{
    id: string;
    order_number: string;
    restaurant_name: string;
    driver_name: string;
    status: string;
    status_display: string;
    payment_method: string;
    order_total: number;
    agency_payout: number;
    distance_km: number;
    is_settled: boolean;
    offered_at: string | null;
    completed_at: string | null;
  }>;
  settlements: AgencySettlementInvoice[];
}

export interface Restaurant {
  id: string;
  name: string;
  slug: string;
  description: string;
  logo: string | null;
  cover_image: string | null;
  whatsapp_number?: string;
  store_type?: 'RESTAURANT' | 'SUPERMARKET' | 'PHARMACY' | 'BUTCHERY_VEG' | 'FLOWERS_GIFTS' | 'GENERAL_RETAIL' | string;
  delivery_mode?: 'PLATFORM_MANAGED' | 'STORE_OWN_FLEET' | string;
  pending_delivery_mode?: '' | 'PLATFORM_MANAGED' | 'STORE_OWN_FLEET' | string;
  delivery_mode_request_note?: string;
  delivery_mode_requested_at?: string | null;
  delivery_mode_rejection_reason?: string;
  own_fleet_customer_pricing_mode?: 'PLATFORM_FORMULA' | 'FIXED' | string;
  own_fleet_driver_payout_mode?: 'SAME_AS_CUSTOMER' | 'FIXED' | 'PLATFORM_FORMULA' | string;
  own_fleet_driver_fixed_payout?: number;
  zone_customer_min_delivery_fee?: number;
  zone_min_order_amount?: number;
  business_kind?: string;
  business_kind_display?: string;
  rating: number;
  rating_count: number;
  delivery_fee: number;
  min_order_amount?: number;
  delivery_radius_km?: number;
  estimated_prep_time_minutes: number;
  commission_rate?: number | null;
  tax_number?: string;
  commercial_register?: string;
  payout_bank_details?: string;
  currency: string;
  is_busy: boolean;
  is_active?: boolean;
  status?: 'OPEN' | 'BUSY' | 'CLOSED';
  address_text?: string;
  address?: string;
  latitude?: number | string | null;
  longitude?: number | string | null;
  delivery_zones?: Array<{ id: string; name: string; city?: string }>;
}

export interface OperatingHour {
  day: number;
  day_name?: string;
  opening_time: string;
  closing_time: string;
  is_closed: boolean;
}

export interface OrderItemModifier {
  id: string;
  name: string;
  price_delta: number;
}

export interface OrderItem {
  id: string;
  menu_item?: string;
  item_name?: string;
  menu_item_name: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  requested_weight?: number;
  actual_weight?: number;
  is_weighted?: boolean;
  pricing_unit?: 'PIECE' | 'KG' | 'GRAM' | 'LITER' | string;
  special_instructions?: string;
  modifiers?: OrderItemModifier[];
}

export interface DeliveryInfo {
  id: string;
  status: string;
  status_display?: string;
  driver_name?: string | null;
  driver_phone?: string | null;
  delivery_otp?: string;
  picked_up_at?: string | null;
  completed_at?: string | null;
}

export interface OrderStatusHistoryItem {
  id: string;
  status: string;
  note: string;
  created_at: string;
}

export interface Order {
  id: string;
  order_number?: string;
  pickup_code?: string;
  status: 'PENDING' | 'CONFIRMED' | 'PREPARING' | 'READY_FOR_PICKUP' | 'ASSIGNED' | 'PICKED_UP' | 'OUT_FOR_DELIVERY' | 'ON_THE_WAY' | 'DELIVERED' | 'CANCELLED';
  status_display?: string;
  customer_name: string;
  customer_phone?: string;
  delivery_address_display?: string;
  delivery_address_snapshot?: any;
  delivery_info?: DeliveryInfo | null;
  status_history?: OrderStatusHistoryItem[];
  subtotal: number;
  delivery_fee: number;
  discount_amount: number;
  preauth_hold_amount?: number;
  total_amount: number;
  restaurant_delivery_mode?: string;
  is_platform_overflow?: boolean;
  restaurant_store_type?: string;
  is_weight_confirmed?: boolean;
  is_settled_with_merchant?: boolean;
  payment_method: string;
  payment_status?: string;
  currency?: string;
  is_paid?: boolean;
  notes?: string;
  customer_notes?: string;
  prep_time_minutes?: number;
  created_at: string;
  items: OrderItem[];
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
    return_store_otp?: string | null;
    pickup_photo_url?: string | null;
    store_dropoff_photo_url?: string | null;
  } | null;
}

export interface ModifierOption {
  id: string;
  name: string;
  price_delta: number | string;
  is_available: boolean;
  sort_order?: number;
}

export interface ModifierGroup {
  id: string;
  name: string;
  is_required: boolean;
  min_selections?: number;
  max_selections: number;
  sort_order?: number;
  modifiers: ModifierOption[];
}

export interface MerchantModifierGroup extends ModifierGroup {
  menu_item?: string | null;
  category_ids: string[];
  item_ids: string[];
  category_names?: string[];
  item_names?: string[];
  modifiers: ModifierOption[];
}

export interface MenuItem {
  id: string;
  name: string;
  description: string;
  base_price: number | string;
  original_price?: number;
  effective_price?: number;
  has_discount?: boolean;
  discount_percent?: number;
  discount_source?: 'ITEM' | 'CATEGORY' | null;
  discount_type?: 'NONE' | 'PERCENT' | 'FIXED_PRICE' | string;
  discount_value?: number | string;
  discount_starts_at?: string | null;
  discount_ends_at?: string | null;
  discount_disabled_by_supervisor?: boolean;
  pricing_unit?: 'PIECE' | 'KG' | 'GRAM' | 'LITER' | string;
  weight_step?: number | string;
  min_order_quantity?: number | string;
  barcode?: string;
  sku?: string;
  stock_quantity?: number;
  is_stock_tracked?: boolean;
  image: string | null;
  is_available: boolean;
  is_popular: boolean;
  category?: string;
  category_id?: string;
  category_name?: string;
  modifier_groups?: ModifierGroup[];
}

export interface ShiftSettlement {
  id: string;
  restaurant: string;
  restaurant_name?: string;
  restaurant_address?: string;
  driver: string;
  driver_name?: string;
  driver_phone?: string;
  orders_count: number;
  total_goods_amount: number;
  platform_commission_amount: number;
  otp_code: string;
  status: 'PENDING' | 'COMPLETED' | 'CANCELLED';
  status_display?: string;
  settled_at?: string | null;
  created_at: string;
  orders_list?: {
    id: string;
    order_number: string;
    subtotal: number;
    total_amount: number;
    created_at: string;
  }[];
}

export interface UnsettledDriver {
  driver_id: string;
  driver_name: string;
  phone_number: string;
  orders_count: number;
  total_goods_amount: number;
  order_ids: string[];
}

export interface MenuCategory {
  id: string;
  restaurant?: string;
  name: string;
  order: number;
  items_count?: number;
  modifier_group_ids?: string[];
  modifier_groups_count?: number;
  discount_type?: 'NONE' | 'PERCENT' | string;
  discount_value?: number | string;
  discount_starts_at?: string | null;
  discount_ends_at?: string | null;
  discount_disabled_by_supervisor?: boolean;
  active_discount_percent?: number;
  items?: MenuItem[];
}

export interface TicketMessage {
  id: string;
  ticket: string;
  sender: string;
  sender_name: string;
  sender_role: 'CUSTOMER' | 'MERCHANT' | 'DRIVER' | 'ADMIN' | 'STAFF' | string;
  message_text: string;
  attachment?: string | null;
  attachment_type?: 'image' | 'audio' | 'video' | 'file' | null;
  is_internal_note?: boolean;
  created_at: string;
}

export interface SupportTicket {
  id: string;
  ticket_number: string;
  user: string;
  user_name: string;
  user_role: string;
  order?: string | null;
  order_number?: string | null;
  category: 'ORDER_ISSUE' | 'DELIVERY_DELAY' | 'FOOD_QUALITY' | 'PAYMENT_DISPUTE' | 'DRIVER_ISSUE' | 'MERCHANT_INQUIRY' | 'OTHER';
  category_display?: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  priority_display?: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'WAITING_USER' | 'RESOLVED' | 'CLOSED';
  status_display?: string;
  subject: string;
  assigned_agent?: string | null;
  assigned_agent_name?: string | null;
  last_message?: {
    sender_name: string;
    message_text: string;
    created_at: string;
  } | null;
  messages?: TicketMessage[];
  created_at: string;
  updated_at: string;
}

export interface Coupon {
  id: string;
  code: string;
  discount_type: 'PERCENT' | 'FLAT' | 'FREE_DELIVERY';
  type_display?: string;
  discount_value: number | string;
  min_order_amount: number | string;
  max_discount_amount?: number | string | null;
  first_order_only: boolean;
  exclude_discounted_items?: boolean;
  is_active: boolean;
  valid_from: string;
  valid_to: string;
  max_usage_per_user: number;
  total_usage_limit?: number | null;
  usage_count: number;
  remaining_total_uses?: number | null;
  funded_by: 'PLATFORM' | 'MERCHANT';
  restaurant?: string;
  restaurant_name?: string;
}

export interface PaginatedResponse<T> {
  count: number;
  next?: string | null;
  previous?: string | null;
  results: T[];
}

export interface MerchantAnalyticsSeriesPoint {
  label: string;
  date?: string;
  revenue: number;
  orders: number;
}

export interface MerchantAnalyticsTopItem {
  id?: string;
  name: string;
  image?: string | null;
  quantity: number;
  revenue: number;
}

export interface MerchantAnalyticsPeakHour {
  hour: number;
  label?: string;
  orders: number;
  revenue?: number;
}

export interface MerchantAnalyticsResponse {
  range: 'today' | 'week' | 'month';
  summary: {
    total_revenue: number;
    revenue_growth_pct: number | null;
    completed_orders: number;
    total_orders: number;
    cancelled_orders: number;
    active_orders?: number;
    avg_order_value: number;
    completion_rate: number;
    rating?: number;
    rating_count?: number;
  };
  series: MerchantAnalyticsSeriesPoint[];
  top_items: MerchantAnalyticsTopItem[];
  peak_hours: MerchantAnalyticsPeakHour[];
}

export interface VendorInvoiceAdjustmentItem {
  id: string;
  title: string;
  amount: number;
  created_at?: string | null;
}

export interface VendorInvoiceOrderLine {
  id: string;
  order_number: string;
  payment_method: string;
  subtotal: number;
  delivery_fee: number;
  discount_amount: number;
  coupon_funded_by: string;
  total_amount: number;
  is_commission_deducted: boolean;
  created_at?: string | null;
}

export interface VendorInvoiceItem {
  id: string;
  invoice_number: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_tax_number?: string;
  restaurant_commercial_register?: string;
  restaurant_payout_bank_details?: string;
  start_date: string;
  end_date: string;
  currency: string;
  orders_count: number;
  cod_orders_count: number;
  online_orders_count: number;
  cod_gross_sales: number;
  online_gross_sales: number;
  total_gross_sales: number;
  commission_rate: number;
  commission_amount: number;
  already_deducted_commission: number;
  net_commission: number;
  vat_rate: number;
  vat_amount: number;
  returns_deductions: number;
  return_logistics_deductions?: number;
  platform_coupon_credits: number;
  adjustments_total: number;
  net_amount: number;
  abs_net_amount: number;
  direction: 'PAYABLE_TO_VENDOR' | 'DUE_FROM_VENDOR' | 'BALANCED';
  direction_display: string;
  status: 'DRAFT' | 'ISSUED' | 'UNDER_REVIEW' | 'PAID' | 'CANCELLED';
  status_display: string;
  payment_method_used?: string;
  payment_method_display?: string;
  payment_reference?: string;
  payment_receipt_url?: string | null;
  merchant_notes?: string;
  admin_notes?: string;
  rejection_reason?: string;
  issued_at?: string | null;
  submitted_at?: string | null;
  paid_at?: string | null;
  created_at?: string | null;
  adjustments: VendorInvoiceAdjustmentItem[];
  orders?: VendorInvoiceOrderLine[];
}

export interface PlatformFinanceInfo {
  platform_commission_percent: number;
  commission_vat_percent: number;
  platform_legal_name: string;
  platform_tax_number: string;
  platform_bank_name: string;
  platform_bank_account: string;
  platform_instapay_name: string;
  platform_instapay_phone: string;
  platform_instapay_address: string;
}
