export interface User {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  email: string;
  phone_number: string | null;
  role: 'ADMIN' | 'OPS_MANAGER' | 'SUPERVISOR' | 'DRIVER' | 'MERCHANT' | 'CUSTOMER';
  is_staff?: boolean;
  is_superuser?: boolean;
}

export type StoreType =
  | 'RESTAURANT'
  | 'SUPERMARKET'
  | 'PHARMACY'
  | 'BUTCHERY_VEG'
  | 'FLOWERS_GIFTS'
  | 'GENERAL_RETAIL';

export type SectorIconKey =
  | 'globe'
  | 'utensils'
  | 'shopping-cart'
  | 'pill'
  | 'beef'
  | 'gift'
  | 'shopping-bag';

export interface SectorMeta {
  id: StoreType | 'ALL';
  label: string;
  iconKey: SectorIconKey;
  badgeClass: string;
}

export const SECTOR_OPTIONS: readonly SectorMeta[] = [
  { id: 'ALL', label: 'جميع القطاعات', iconKey: 'globe', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
  { id: 'RESTAURANT', label: 'مطاعم', iconKey: 'utensils', badgeClass: 'bg-orange-50 text-orange-700 border-orange-200' },
  { id: 'SUPERMARKET', label: 'سوبرماركت', iconKey: 'shopping-cart', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { id: 'PHARMACY', label: 'صيدليات', iconKey: 'pill', badgeClass: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
  { id: 'BUTCHERY_VEG', label: 'لحوم وخضار', iconKey: 'beef', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' },
  { id: 'FLOWERS_GIFTS', label: 'زهور وهدايا', iconKey: 'gift', badgeClass: 'bg-pink-50 text-pink-700 border-pink-200' },
  { id: 'GENERAL_RETAIL', label: 'تجزئة عامة', iconKey: 'shopping-bag', badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
] as const;

export interface FleetStats {
  fleet: {
    total_drivers: number;
    online_drivers: number;
    busy_drivers: number;
    offline_drivers: number;
    pending_approval: number;
    deletion_requests?: number;
    scheduled_deletions?: number;
  };
  stores?: {
    pending_approval: number;
  };
  orders: {
    live_orders: number;
    unassigned_orders: number;
    delivered_today: number;
  };
  cash: {
    total_cash_in_market: number;
    cod_max_ceiling: number;
    drivers_over_ceiling: number;
  };
}

export interface StoreApplicationDocument {
  label: string;
  thumb_url: string;
  full_url: string;
}

export interface StoreApplicationItem {
  id: string;
  name: string;
  description: string;
  store_type: string;
  store_type_display: string;
  sector_name: string;
  business_kind: 'COMMERCIAL_STORE' | 'HOME_BASED';
  business_kind_display: string;
  approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejection_reason: string;
  is_active: boolean;
  delivery_mode: string;
  delivery_mode_display: string;
  commission_rate: number | null;
  default_commission_rate: number;
  address_text: string;
  latitude: number | null;
  longitude: number | null;
  zones: Array<{ id: string; name: string; city: string }>;
  commercial_register: string;
  tax_number: string;
  payout_bank_details: string;
  whatsapp_number: string;
  owner_national_id: string;
  owner_id_document_type: 'NATIONAL_ID' | 'PASSPORT' | 'BIRTH_CERTIFICATE';
  owner_id_document_type_display: string;
  logo_url: string | null;
  documents: Record<string, StoreApplicationDocument>;
  documents_count: number;
  owner: {
    id: string | null;
    username: string;
    full_name: string;
    first_name: string;
    last_name: string;
    phone_number: string;
    email: string;
    is_active: boolean;
  };
  created_at: string | null;
  approved_at: string | null;
}

export interface StoreApplicationsResponse {
  count: number;
  pending_count: number;
  rejected_count: number;
  commercial_count: number;
  home_based_count: number;
  default_commission_rate: number;
  applications: StoreApplicationItem[];
}

export interface DriverRadarItem {
  id: string;
  profile_id: number;
  name: string;
  username: string;
  phone_number: string;
  is_active: boolean;
  approval_status?: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  rejection_reason?: string;
  approved_at?: string | null;
  is_online: boolean;
  is_busy: boolean;
  is_settling_custody?: boolean;
  is_shift_locked?: boolean;
  shift_locked_until?: string | null;
  shift_lock_reason?: string;
  is_suspended?: boolean;
  suspension_type?: 'NONE' | 'TEMPORARY' | 'INDEFINITE' | 'PERMANENT' | string;
  suspended_until?: string | null;
  suspension_reason?: string;
  suspended_at?: string | null;
  pending_suspension?: boolean;
  pending_suspension_type?: 'NONE' | 'TEMPORARY' | 'INDEFINITE' | 'PERMANENT' | string;
  pending_suspension_until?: string | null;
  pending_suspension_reason?: string;
  work_mode?: 'DELIVERING_ORDER' | 'RETURNING_ORDER' | 'SETTLING_CUSTODY' | 'AVAILABLE' | 'OFFLINE' | string;
  active_role?: 'LEADER' | 'ASSISTANT' | null;
  assistant_trip?: {
    assistant_id: string;
    trip_id: string;
    order_number: string;
    status: string;
    status_display: string;
    leader_name: string;
    restaurant_name: string;
  } | null;
  active_return_order_number?: string | null;
  active_return?: {
    id: string;
    order_id: string;
    order_number: string;
    status: string;
    status_display: string;
    refund_amount: number;
    driver_earnings: number;
    customer_name: string;
    customer_phone: string;
    customer_address: string;
    customer_latitude: number | null;
    customer_longitude: number | null;
    restaurant_name: string;
    restaurant_address: string;
    restaurant_latitude: number | null;
    restaurant_longitude: number | null;
    route_polyline?: string;
  } | null;
  settlement_route?: {
    stops: Array<{
      stop_order: number;
      restaurant_id: string;
      restaurant_name: string;
      address_text?: string;
      latitude?: number | null;
      longitude?: number | null;
      orders_count: number;
      total_goods_amount: number;
      distance_from_prev_km: number;
    }>;
    stops_count: number;
    settled_stops?: Array<{
      restaurant_id: string;
      restaurant_name: string;
      address_text?: string;
      latitude?: number | null;
      longitude?: number | null;
      orders_count: number;
      total_goods_amount: number;
      settled_at?: string | null;
      settled?: boolean;
    }>;
    settled_count?: number;
    polyline: string;
    total_distance_km: number;
    duration_mins: number;
  } | null;
  vehicle_type: 'MOTORCYCLE' | 'CAR' | 'BICYCLE' | string;
  vehicle_type_display: string;
  license_plate: string;
  latitude: number;
  longitude: number;
  heading?: number;
  speed?: number;
  cash_in_hand: number;
  cod_max_ceiling: number;
  is_over_limit: boolean;
  limit_percent: number;
  rating: number;
  total_delivered_orders: number;
  active_trip?: {
    trip_id: string;
    order_id: string;
    order_number: string;
    status: string;
    status_display: string;
    restaurant_name: string;
    store_type?: StoreType | string;
    store_type_display?: string;
    restaurant_address?: string;
    restaurant_latitude?: number;
    restaurant_longitude?: number;
    customer_name?: string;
    customer_phone?: string;
    customer_address?: string;
    customer_latitude?: number;
    customer_longitude?: number;
    distance_km?: number;
    driver_earnings?: number;
    delivery_otp?: string;
    route_polyline?: string;
    remaining_route_polyline?: string;
    route_provider?: 'OSRM' | 'GOOGLE' | string;
  } | null;
}

export interface LiveOrderItem {
  id: string;
  order_number: string;
  status: 'PENDING' | 'CONFIRMED' | 'PREPARING' | 'READY_FOR_PICKUP' | 'ON_THE_WAY' | 'DELIVERED' | 'CANCELLED' | string;
  status_display: string;
  payment_method: string;
  payment_method_display: string;
  total_amount: number;
  delivery_fee: number;
  created_at: string;
  elapsed_minutes: number;
  prep_time_minutes: number;
  restaurant: {
    id: string;
    name: string;
    logo?: string | null;
    store_type?: StoreType | string;
    store_type_display?: string;
    phone: string;
    address: string;
    latitude: number;
    longitude: number;
  };
  customer: {
    id: string;
    name: string;
    phone: string;
  };
  delivery_address: {
    text: string;
    latitude: number;
    longitude: number;
  };
  items_count: number;
  is_large_order?: boolean;
  required_assistants?: number;
  needs_manual_assistant_dispatch?: boolean;
  assistants?: Array<{
    id: string;
    driver_id: string;
    name: string;
    phone_number: string;
    status: string;
    status_display: string;
  }>;
  has_assigned_driver: boolean;
  needs_driver: boolean;
  assigned_driver?: {
    id: string;
    name: string;
    phone_number: string;
    vehicle_type: string;
    vehicle_type_display: string;
  } | null;
  trip?: {
    id: string;
    status: string;
    status_display: string;
    delivery_otp: string;
    driver_earnings: number;
    distance_km: number;
  } | null;
  pending_offers_count: number;
  offered_drivers: Array<{
    id: string;
    name: string;
    phone_number: string;
    expires_at: string;
    batch: number;
  }>;
}

export interface SettlementRecord {
  id: string;
  driver_id?: string;
  driver_name: string;
  driver_phone: string;
  supervisor_name: string;
  approved_by_name?: string | null;
  approved_at?: string | null;
  amount: number;
  balance_before: number;
  balance_after: number;
  reference_number?: string;
  receipt_screenshot_url?: string | null;
  rejection_reason?: string;
  notes: string;
  status?: 'APPROVED' | 'PENDING_APPROVAL' | 'REJECTED' | string;
  status_display?: string;
  created_at: string;
}

export interface PayoutRequestRecord {
  id: string;
  driver_id: string;
  driver_name: string;
  driver_phone: string;
  amount: number;
  balance_before: number;
  balance_after: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  status_display: string;
  reference_number: string;
  notes: string;
  rejection_reason?: string;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  created_at: string;
}

export interface CashReconciliationData {
  cod_max_ceiling: number;
  supervisor_max_settlement_limit?: number;
  pending_approvals_count?: number;
  pending_payouts_count?: number;
  pending_payouts_amount?: number;
  total_market_cash: number;
  total_wallet_balances?: number;
  over_limit_count: number;
  total_drivers_count: number;
  drivers: Array<{
    id: string;
    profile_id: number;
    name: string;
    username: string;
    phone_number: string;
    is_active: boolean;
    is_online: boolean;
    is_busy: boolean;
    vehicle_type: string;
    cash_in_hand: number;
    wallet_balance?: number;
    pending_deposits_count?: number;
    pending_payouts_count?: number;
    cod_max_ceiling: number;
    is_over_limit: boolean;
    limit_percent: number;
    total_delivered_orders: number;
    last_settlement?: {
      amount: number;
      date: string;
    } | null;
  }>;
  recent_settlements: SettlementRecord[];
  payout_requests?: PayoutRequestRecord[];
}

export interface DriverRosterItem {
  id: string;
  profile_id: number;
  name: string;
  first_name?: string;
  last_name?: string;
  username: string;
  email?: string;
  phone_number: string;
  zone_name?: string;
  zone_city?: string;
  address?: string;
  is_active: boolean;
  approval_status?: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  rejection_reason?: string;
  approved_at?: string | null;
  is_online: boolean;
  is_busy: boolean;
  is_settling_custody?: boolean;
  is_shift_locked?: boolean;
  shift_locked_until?: string | null;
  shift_lock_reason?: string;
  is_suspended?: boolean;
  suspension_type?: 'NONE' | 'TEMPORARY' | 'INDEFINITE' | 'PERMANENT' | string;
  suspended_until?: string | null;
  suspension_reason?: string;
  suspended_at?: string | null;
  pending_suspension?: boolean;
  pending_suspension_type?: 'NONE' | 'TEMPORARY' | 'INDEFINITE' | 'PERMANENT' | string;
  pending_suspension_until?: string | null;
  pending_suspension_reason?: string;
  work_mode?: 'DELIVERING_ORDER' | 'RETURNING_ORDER' | 'SETTLING_CUSTODY' | 'AVAILABLE' | 'OFFLINE' | string;
  active_role?: 'LEADER' | 'ASSISTANT' | null;
  assistant_trip?: {
    assistant_id: string;
    trip_id: string;
    order_number: string;
    status: string;
    status_display: string;
    leader_name: string;
    restaurant_name: string;
  } | null;
  active_return_order_number?: string | null;
  active_return?: {
    id: string;
    order_id: string;
    order_number: string;
    status: string;
    status_display: string;
    refund_amount: number;
    driver_earnings: number;
    customer_name: string;
    customer_phone: string;
    customer_address: string;
    customer_latitude: number | null;
    customer_longitude: number | null;
    restaurant_name: string;
    restaurant_address: string;
    restaurant_latitude: number | null;
    restaurant_longitude: number | null;
    route_polyline?: string;
  } | null;
  settlement_route?: {
    stops: Array<{
      stop_order: number;
      restaurant_id: string;
      restaurant_name: string;
      address_text?: string;
      latitude?: number | null;
      longitude?: number | null;
      orders_count: number;
      total_goods_amount: number;
      distance_from_prev_km: number;
    }>;
    stops_count: number;
    settled_stops?: Array<{
      restaurant_id: string;
      restaurant_name: string;
      address_text?: string;
      latitude?: number | null;
      longitude?: number | null;
      orders_count: number;
      total_goods_amount: number;
      settled_at?: string | null;
      settled?: boolean;
    }>;
    settled_count?: number;
    polyline: string;
    total_distance_km: number;
    duration_mins: number;
  } | null;
  vehicle_type: string;
  vehicle_type_display: string;
  license_plate: string;
  cash_in_hand: number;
  is_over_limit: boolean;
  rating: number;
  total_delivered_orders: number;
  deletion_requested?: boolean;
  deletion_requested_at?: string | null;
  deletion_reason?: string;
  scheduled_deletion?: boolean;
  scheduled_deletion_at?: string | null;
  days_until_deletion?: number | null;
  created_at: string;
  created_at_full?: string;
  whatsapp_number?: string;
  national_id?: string;
  id_document_type?: 'NATIONAL_ID' | 'PASSPORT' | 'BIRTH_CERTIFICATE' | string;
  id_document_type_display?: string;
  personal_photo_url?: string | null;
  personal_photo_full_url?: string | null;
  id_document_front_url?: string | null;
  id_document_front_full_url?: string | null;
  id_document_back_url?: string | null;
  id_document_back_full_url?: string | null;
  vehicle_photo_url?: string | null;
  vehicle_photo_full_url?: string | null;
  plate_photo_url?: string | null;
  plate_photo_full_url?: string | null;
  selfie_with_vehicle_photo_url?: string | null;
  selfie_with_vehicle_photo_full_url?: string | null;
}

export interface SupervisorMember {
  id: string;
  username: string;
  full_name: string;
  email: string;
  phone_number: string;
  role: 'SUPERVISOR' | 'OPS_MANAGER' | 'ADMIN';
  role_display: string;
  is_active: boolean;
  is_staff: boolean;
  last_login: string | null;
  date_joined: string;
  assigned_zones: Array<{
    id: string;
    name: string;
    code: string;
    city: string;
  }>;
  metrics: {
    dispatches_today: number;
    settlements_today: number;
  };
}

export interface AuditLogEntry {
  id: string;
  action_type: string;
  action_label: string;
  actor_id: string | null;
  actor_name: string;
  actor_role: string;
  target_type: string;
  target_id: string;
  target_name: string;
  details: Record<string, any>;
  ip_address: string | null;
  created_at: string;
}

export interface PendingApprovalItem {
  id: string;
  driver_id: string;
  driver_name: string;
  driver_phone: string;
  supervisor_id: string | null;
  supervisor_name: string;
  amount: number;
  balance_before: number;
  balance_after: number;
  reference_number?: string;
  receipt_screenshot_url?: string | null;
  notes: string;
  created_at: string;
}

export interface DeliveryZoneItem {
  id: string;
  name: string;
  code: string;
  city: string;
  center_latitude: number;
  center_longitude: number;
  radius_km: number;
  is_active: boolean;
  drivers_count: number;
  supervisors: Array<{
    id: string;
    name: string;
  }>;
  created_at: string;
}

export interface OpsAnalyticsData {
  team: {
    total_supervisors: number;
    active_supervisors: number;
    actions_today: number;
  };
  dispatches: {
    manual_dispatches_today: number;
  };
  cash: {
    pending_approvals_count: number;
    approved_settlements_today: number;
  };
  leaderboard: Array<{
    id: string;
    name: string;
    role: string;
    dispatches: number;
    settlements: number;
    approved_drivers: number;
    total_actions: number;
  }>;
  zones: Array<{
    id: string;
    name: string;
    code: string;
    city: string;
    radius_km: number;
    drivers_count: number;
    supervisors_count: number;
  }>;
  recent_events: Array<{
    id: string;
    action_label: string;
    actor_name: string;
    target_name: string;
    created_at: string;
  }>;
}

export type VendorInvoiceDirection = 'PAYABLE_TO_VENDOR' | 'DUE_FROM_VENDOR' | 'BALANCED';
export type VendorInvoiceStatus = 'DRAFT' | 'ISSUED' | 'UNDER_REVIEW' | 'PAID' | 'CANCELLED';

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
  restaurant_store_type?: string;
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
  direction: VendorInvoiceDirection;
  direction_display: string;
  status: VendorInvoiceStatus;
  status_display: string;
  is_visible_to_merchant: boolean;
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

export interface SupervisorStoreZone {
  id: string;
  name: string;
}

export interface SupervisorStoreItem {
  id: string;
  name: string;
  logo_url?: string | null;
  sector_code: string;
  sector_name: string;
  store_type: string;
  owner_id?: string | null;
  owner_name: string;
  owner_username: string;
  owner_phone: string;
  address_text: string;
  latitude?: number | null;
  longitude?: number | null;
  delivery_mode: 'PLATFORM_MANAGED' | 'STORE_OWN_FLEET' | string;
  delivery_mode_display: string;
  pending_delivery_mode?: string;
  delivery_mode_request_note?: string;
  delivery_mode_requested_at?: string | null;
  own_fleet_captains_count?: number;
  assigned_agencies?: Array<{ id: string; name: string; is_active?: boolean }>;
  is_active: boolean;
  is_busy: boolean;
  is_open_now: boolean;
  rating: number;
  rating_count: number;
  estimated_prep_time_minutes: number;
  delivery_fee: number;
  min_order_amount: number;
  currency: string;
  commission_rate: number | null;
  effective_commission_rate: number;
  zones: SupervisorStoreZone[];
  menu_items_count: number;
  available_items_count: number;
  live_orders: number;
  period_orders: number;
  delivered_orders: number;
  cancelled_orders: number;
  cancellation_rate: number;
  gmv_total: number;
  gmv_cod: number;
  gmv_online: number;
  aov: number;
  estimated_commission: number;
  returns_count: number;
  returns_amount: number;
  unbilled_orders_count: number;
  unbilled_sales_total: number;
  open_invoices_count: number;
  due_from_vendor_total: number;
  payable_to_vendor_total: number;
  delivery_subsidy_total?: number;
  service_fees_total?: number;
  customer_delivery_fees_total?: number;
  driver_payouts_total?: number;
  platform_coupons_total?: number;
  created_at?: string | null;
  watch_reasons?: string[];
  severity_score?: number;
}

export interface SupervisorStoresListResponse {
  days: string;
  total_count: number;
  page: number;
  page_size: number;
  has_next: boolean;
  global_counts: {
    total_stores: number;
    active_stores: number;
    busy_stores: number;
    inactive_stores: number;
    default_commission_rate: number;
  };
  sectors: Array<{ code: string; name: string }>;
  zones: SupervisorStoreZone[];
  stores: SupervisorStoreItem[];
}

export interface SupervisorStoresAnalyticsResponse {
  days: string;
  summary: {
    total_stores: number;
    active_stores: number;
    open_now_stores: number;
    busy_stores: number;
    inactive_stores: number;
    platform_fleet_stores: number;
    store_own_fleet_stores: number;
    period_orders: number;
    delivered_orders: number;
    cancelled_orders: number;
    overall_cancellation_rate: number;
    gmv_total: number;
    gmv_cod: number;
    gmv_online: number;
    aov: number;
    total_estimated_commission: number;
    total_unbilled_orders: number;
    total_unbilled_sales: number;
    total_open_due_from_vendors: number;
    total_open_payable_to_vendors: number;
    total_returns_count: number;
    total_returns_amount: number;
  };
  unit_economics?: {
    total_delivery_subsidy: number;
    total_service_fees: number;
    total_heavy_order_fees?: number;
    total_customer_delivery_fees: number;
    total_driver_payouts: number;
    total_assistant_payouts?: number;
    total_return_driver_payouts?: number;
    merchant_billed_return_logistics?: number;
    platform_borne_return_logistics?: number;
    total_platform_coupons: number;
    net_platform_margin: number;
    subsidy_to_commission_ratio: number;
  };
  by_sector: Array<{
    sector_code: string;
    sector_name: string;
    stores_count: number;
    delivered_orders: number;
    cancelled_orders: number;
    gmv_total: number;
    estimated_commission: number;
    share_percent: number;
  }>;
  by_delivery_mode: Array<{
    delivery_mode: string;
    label: string;
    stores_count: number;
    delivered_orders: number;
    gmv_total: number;
    share_percent: number;
  }>;
  top_by_gmv: SupervisorStoreItem[];
  top_by_orders: SupervisorStoreItem[];
  top_rated: SupervisorStoreItem[];
  watchlist: SupervisorStoreItem[];
}

export interface ZoneCurrencyOption {
  code: string;
  name: string;
  symbol: string;
}

export interface ZoneSupervisorOption {
  id: string;
  name: string;
  username: string;
  role: string;
  role_display: string;
}

export interface ZoneMapStorePin {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  zone_ids: string[];
}

export interface ZonePricingItem {
  id: string;
  name: string;
  city: string;
  currency: string;
  is_active: boolean;
  polygon_coordinates: [number, number][];
  stores_count: number;
  orders_count: number;
  operational_zone_id?: string | null;
  operational_zone_code?: string | null;
  operational_zone_drivers_count?: number;
  supervisor_ids: string[];
  base_delivery_fee: number;
  base_distance_km: number;
  per_km_fee: number;
  max_delivery_fee: number;
  min_order_amount: number;
  driver_base_fee: number;
  driver_base_distance_km: number;
  driver_per_km_fee: number;
  driver_min_earnings: number;
  driver_max_earnings: number;
  subsidy_enabled: boolean;
  subsidy_min_order_subtotal: number;
  subsidy_max_commission_share_percent: number;
  customer_min_delivery_fee: number;
  max_subsidy_amount: number;
  protect_platform_coupon_margin: boolean;
  service_fee_fixed: number;
  service_fee_percent: number;
  service_fee_max: number;
  driver_assistant_fee: number;
  heavy_order_fee_per_assistant: number;
  return_trip_payout_percent: number;
  return_trip_min_earnings: number;
  is_manual_surge_active: boolean;
  manual_surge_percent: number;
  is_auto_surge_enabled: boolean;
  auto_surge_percent: number;
  auto_surge_threshold_ratio: number;
}

export interface ZonePricingListResponse {
  default_commission_percent: number;
  count: number;
  zones: ZonePricingItem[];
  currencies?: ZoneCurrencyOption[];
  supervisors?: ZoneSupervisorOption[];
  stores?: ZoneMapStorePin[];
}

export interface SupervisorStoreDetailResponse {
  days: string;
  store: SupervisorStoreItem & {
    description?: string;
    cover_image_url?: string | null;
    delivery_radius_km: number;
    tax_number?: string;
    commercial_register?: string;
    payout_bank_details?: string;
    operating_hours: Array<{
      day: number;
      day_display: string;
      opening_time: string;
      closing_time: string;
      is_closed: boolean;
    }>;
  };
  top_items: Array<{
    item_name: string;
    menu_item_id: string | null;
    total_qty: number;
    total_revenue: number;
    orders_count: number;
  }>;
  recent_orders: Array<{
    id: string;
    order_number: string;
    status: string;
    status_display: string;
    payment_method: string;
    subtotal: number;
    delivery_fee: number;
    total_amount: number;
    customer_name: string;
    driver_name?: string | null;
    created_at?: string | null;
  }>;
  recent_invoices: Array<{
    id: string;
    invoice_number: string;
    start_date: string;
    end_date: string;
    status: string;
    status_display: string;
    direction: string;
    direction_display: string;
    orders_count: number;
    total_gross_sales: number;
    net_amount: number;
    currency: string;
  }>;
  recent_returns: Array<{
    id: string;
    order_number: string;
    return_type: string;
    return_type_display: string;
    status: string;
    status_display: string;
    liability: string;
    liability_display: string;
    refund_amount: number;
    created_at?: string | null;
  }>;
}

export interface SupervisorDriverDetailResponse {
  days: string;
  driver: {
    id: string;
    profile_id: number;
    name: string;
    username: string;
    phone_number: string;
    email: string;
    avatar_url?: string | null;
    whatsapp_number?: string;
    national_id?: string;
    id_document_type?: string;
    id_document_type_display?: string;
    personal_photo_url?: string | null;
    personal_photo_full_url?: string | null;
    id_document_front_url?: string | null;
    id_document_front_full_url?: string | null;
    id_document_back_url?: string | null;
    id_document_back_full_url?: string | null;
    vehicle_photo_url?: string | null;
    vehicle_photo_full_url?: string | null;
    plate_photo_url?: string | null;
    plate_photo_full_url?: string | null;
    selfie_with_vehicle_photo_url?: string | null;
    selfie_with_vehicle_photo_full_url?: string | null;
    is_active: boolean;
    is_online: boolean;
    is_busy: boolean;
    is_settling_custody: boolean;
    is_shift_locked?: boolean;
    shift_locked_until?: string | null;
    shift_lock_reason?: string;
    is_suspended?: boolean;
    suspension_type?: 'NONE' | 'TEMPORARY' | 'INDEFINITE' | 'PERMANENT' | string;
    suspended_until?: string | null;
    suspension_reason?: string;
    suspended_at?: string | null;
    pending_suspension?: boolean;
    pending_suspension_type?: 'NONE' | 'TEMPORARY' | 'INDEFINITE' | 'PERMANENT' | string;
    pending_suspension_until?: string | null;
    pending_suspension_reason?: string;
    work_mode: string;
    active_return_order_number?: string | null;
    vehicle_type: string;
    vehicle_type_display: string;
    license_plate: string;
    zone_id?: string | null;
    zone_name: string;
    current_latitude?: number | null;
    current_longitude?: number | null;
    rating: number;
    total_delivered_orders_lifetime: number;
    cash_in_hand: number;
    cod_max_ceiling: number;
    is_over_limit: boolean;
    wallet_balance: number;
    wallet_currency: string;
    deletion_requested?: boolean;
    deletion_requested_at?: string | null;
    deletion_reason?: string;
    scheduled_deletion?: boolean;
    scheduled_deletion_at?: string | null;
    days_until_deletion?: number | null;
    is_deleted?: boolean;
    joined_at?: string | null;
  };
  performance: {
    total_trips: number;
    completed_trips: number;
    active_trips: number;
    cancelled_trips: number;
    total_distance_km: number;
    total_earnings: number;
    cod_collected_period: number;
    avg_pickup_minutes?: number | null;
    avg_delivery_minutes?: number | null;
    offers_total: number;
    offers_accepted: number;
    offers_rejected: number;
    offers_timed_out: number;
    offers_expired: number;
    offers_pending: number;
    acceptance_rate: number;
    avg_offer_response_sec?: number | null;
    assistant_tasks_count: number;
    assistant_completed_count: number;
    assistant_earnings: number;
    approved_settlements_total: number;
    pending_settlements_count: number;
    pending_settlements_total: number;
    approved_payouts_total: number;
    pending_payouts_count: number;
    pending_payouts_total: number;
  };
  trips: Array<{
    id: string;
    order_id?: string | null;
    order_number: string;
    restaurant_name: string;
    customer_name: string;
    payment_method: string;
    order_total: number;
    driver_earnings: number;
    distance_km: number;
    status: string;
    status_display: string;
    delivery_otp: string;
    offered_at?: string | null;
    accepted_at?: string | null;
    picked_up_at?: string | null;
    completed_at?: string | null;
    pickup_photo_url?: string | null;
    pod_photo_url?: string | null;
  }>;
  settlements: Array<{
    id: string;
    amount: number;
    balance_before: number;
    balance_after: number;
    status: string;
    status_display: string;
    supervisor_name?: string | null;
    approved_by_name?: string | null;
    reference_number: string;
    notes: string;
    rejection_reason?: string;
    receipt_url?: string | null;
    created_at?: string | null;
  }>;
  payout_requests: Array<{
    id: string;
    amount: number;
    balance_before: number;
    balance_after: number;
    status: string;
    status_display: string;
    reference_number: string;
    notes: string;
    rejection_reason?: string;
    reviewed_by_name?: string | null;
    created_at?: string | null;
  }>;
  transactions: Array<{
    id: string;
    amount: number;
    transaction_type: string;
    transaction_type_display: string;
    reference_id: string;
    description: string;
    created_at?: string | null;
  }>;
  returns: Array<{
    id: string;
    order_number: string;
    restaurant_name: string;
    return_type_display: string;
    status: string;
    status_display: string;
    liability_display: string;
    refund_amount: number;
    driver_earnings: number;
    created_at?: string | null;
  }>;
  assistant_assignments: Array<{
    id: string;
    order_number: string;
    restaurant_name: string;
    status: string;
    status_display: string;
    assistant_fee: number;
    accepted_at?: string | null;
    delivered_at?: string | null;
  }>;
  support_tickets: Array<{
    id: string;
    ticket_number: string;
    subject: string;
    status: string;
    status_display: string;
    priority: string;
    priority_display: string;
    category_display: string;
    created_at?: string | null;
  }>;
  audit_logs: Array<{
    id: string;
    action_type: string;
    action_label: string;
    actor_name: string;
    details: Record<string, any>;
    created_at?: string | null;
  }>;
  zones: Array<{ id: string; name: string }>;
}

export interface SupervisorCouponItem {
  id: string;
  code: string;
  discount_type: 'PERCENT' | 'FLAT' | 'FREE_DELIVERY';
  type_display: string;
  discount_value: number;
  min_order_amount: number;
  max_discount_amount: number | null;
  first_order_only: boolean;
  is_active: boolean;
  is_expired: boolean;
  is_exhausted: boolean;
  is_effective_active: boolean;
  funded_by: 'PLATFORM' | 'MERCHANT';
  funded_by_display: string;
  restaurant: string | null;
  restaurant_name: string | null;
  scope: 'PLATFORM' | 'STORE';
  valid_from: string | null;
  valid_to: string | null;
  max_usage_per_user: number;
  total_usage_limit: number | null;
  exclude_discounted_items?: boolean;
  usage_count: number;
  remaining_total_uses: number | null;
  total_discount_given: number;
}

export interface SupervisorCouponsResponse {
  summary: {
    total: number;
    active_effective: number;
    platform_count: number;
    stores_count: number;
    total_usages: number;
    total_discount_given: number;
    expired_or_exhausted: number;
  };
  restaurants: Array<{ id: string; name: string }>;
  coupons: SupervisorCouponItem[];
}

export interface SupervisorOfferItem {
  target_kind: 'ITEM' | 'CATEGORY';
  target_id: string;
  name: string;
  category_name: string;
  restaurant_id: string;
  restaurant_name: string;
  original_price: number | null;
  effective_price: number | null;
  discount_type: string;
  discount_value: number;
  discount_percent: number;
  starts_at: string | null;
  ends_at: string | null;
  is_effective_active: boolean;
  discount_disabled_by_supervisor: boolean;
  is_available: boolean;
}

export interface SupervisorOffersResponse {
  summary: {
    total_offers: number;
    active_item_offers: number;
    active_category_offers: number;
    disabled_offers: number;
    stores_with_offers: number;
  };
  restaurants: Array<{ id: string; name: string }>;
  offers: SupervisorOfferItem[];
}

export interface SupervisorBannerItem {
  id: string;
  title: string;
  subtitle: string;
  image: string | null;
  target_type: 'NONE' | 'STORE' | 'SECTOR' | 'COUPON';
  target_type_display: string;
  target_restaurant: string | null;
  target_restaurant_name: string | null;
  target_sector_code: string;
  coupon_code: string;
  sort_order: number;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  is_currently_active: boolean;
  created_at: string;
}

export interface SupervisorBannersResponse {
  summary: {
    total: number;
    active_now: number;
    inactive: number;
  };
  banners: SupervisorBannerItem[];
  restaurants: Array<{ id: string; name: string }>;
  sectors: Array<{ code: string; name: string }>;
}

export interface SupervisorPushUserOption {
  id: string;
  username: string;
  full_name: string;
  phone_number: string;
  role: 'CUSTOMER' | 'DRIVER' | 'MERCHANT' | string;
}

export interface SupervisorPushCampaignItem {
  id: string;
  audience_type: 'ALL_CUSTOMERS' | 'ALL_DRIVERS' | 'ALL_MERCHANTS' | 'SINGLE_USER';
  audience_display: string;
  target_user: string | null;
  target_user_name: string | null;
  target_user_username: string | null;
  notification_type: 'order' | 'promo' | 'support' | 'system';
  type_display: string;
  title: string;
  body: string;
  target_url: string;
  image_url: string | null;
  recipients_count: number;
  sender_name: string;
  created_at: string;
}

export interface SupervisorPushBroadcastsResponse {
  summary: {
    total_campaigns: number;
    total_recipients: number;
    active_customer_devices: number;
    active_driver_devices: number;
    active_merchant_devices: number;
  };
  campaigns: SupervisorPushCampaignItem[];
}
