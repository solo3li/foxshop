import { api } from './api';
import { roundDeliveryFee } from '@/lib/config';
import { sanitizeImageUrl } from '@/lib/media';
import type {
  DeliveryZone,
  FoodItem,
  MenuCategory,
  PromoBanner,
  Restaurant,
  StoreSector,
  StoreType,
} from '@/types/models';

export interface BackendRestaurant {
  id: string;
  name: string;
  slug: string;
  description: string;
  logo: string | null;
  logo_blurhash?: string;
  cover_image: string | null;
  cover_blurhash?: string;
  rating: number;
  rating_count: number;
  delivery_fee: number;
  estimated_prep_time_minutes?: number;
  min_order_amount?: number | string;
  is_deliverable?: boolean;
  delivery_restriction_message?: string;
  currency: string;
  is_busy: boolean;
  distance_km: number | null;
  store_type?: string;
  delivery_mode?: string;
  business_kind?: 'COMMERCIAL_STORE' | 'HOME_BASED';
  business_kind_display?: string;
  address_text?: string;
  has_active_offers?: boolean;
  max_discount_percent?: number;
}

export interface BackendMenuItem {
  id: string;
  category: string;
  category_name?: string;
  restaurant_id?: string;
  restaurant_name?: string;
  restaurant_logo?: string | null;
  store_type?: string;
  currency?: string;
  name: string;
  description: string;
  base_price: string | number;
  price?: string | number;
  original_price?: number;
  effective_price?: number;
  has_discount?: boolean;
  discount_percent?: number;
  discount_source?: 'ITEM' | 'CATEGORY' | null;
  image: string | null;
  image_blurhash?: string;
  is_available: boolean;
  is_popular: boolean;
  modifier_groups?: Array<{
    id: string;
    name: string;
    is_required: boolean;
    min_selections: number;
    max_selections: number;
    modifiers: Array<{
      id: string;
      name: string;
      price_delta: number;
      is_available: boolean;
    }>;
  }>;
  has_required_modifiers?: boolean;
  pricing_unit?: string;
  weight_step?: string | number;
  min_order_quantity?: string | number;
  stock_quantity?: number;
  is_stock_tracked?: boolean;
}

export interface BackendMenuCategory {
  id: string;
  name: string;
  order: number;
  active_discount_percent?: number;
  items: BackendMenuItem[];
}

export interface HomeFeedResponse {
  sectors: StoreSector[];
  stores: BackendRestaurant[];
  quick_products: BackendMenuItem[];
  banners?: PromoBanner[];
  deals?: BackendMenuItem[];
}

export interface UniversalSearchResponse {
  stores?: BackendRestaurant[];
  products?: BackendMenuItem[];
  items?: BackendMenuItem[];
  total_stores?: number;
  total_products?: number;
}

export function mapRestaurant(r: BackendRestaurant): Restaurant {
  const prep = r.estimated_prep_time_minutes || 25;
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    rating: Number(r.rating) || 0,
    ratingCount: r.rating_count || 0,
    deliveryTime: `${prep}`,
    prepMinutes: prep,
    deliveryFee: roundDeliveryFee(r.delivery_fee),
    minOrderAmount: Number(r.min_order_amount) || 0,
    image:
      sanitizeImageUrl(r.cover_image) ||
      sanitizeImageUrl(r.logo) ||
      'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?q=70&w=600&fm=webp&auto=format&fit=crop',
    coverBlurhash: r.cover_blurhash || undefined,
    logo: sanitizeImageUrl(r.logo),
    logoBlurhash: r.logo_blurhash || undefined,
    isBusy: r.is_busy,
    isDeliverable: r.is_deliverable !== false,
    deliveryRestrictionMessage: r.delivery_restriction_message,
    distanceKm: r.distance_km,
    store_type: (r.store_type as StoreType) || 'RESTAURANT',
    delivery_mode: r.delivery_mode,
    businessKind: r.business_kind || 'COMMERCIAL_STORE',
    businessKindDisplay: r.business_kind_display,
    address: r.address_text,
    hasActiveOffers: Boolean(r.has_active_offers),
    maxDiscountPercent: Number(r.max_discount_percent) || 0,
  };
}

export function mapMenuItem(
  item: BackendMenuItem,
  restaurantId?: string,
  restaurantName?: string
): FoodItem {
  const modifierGroups = Array.isArray(item.modifier_groups)
    ? item.modifier_groups.map((g) => ({
        id: g.id,
        name: g.name,
        is_required: Boolean(g.is_required),
        min_selections: Number(g.min_selections) || 0,
        max_selections: Number(g.max_selections) || 1,
        modifiers: Array.isArray(g.modifiers)
          ? g.modifiers.map((m) => ({
              id: m.id,
              name: m.name,
              price_delta: Number(m.price_delta) || 0,
              is_available: m.is_available !== false,
            }))
          : [],
      }))
    : undefined;

  const effectivePrice = Number(item.effective_price ?? item.price ?? item.base_price) || 0;
  const originalPrice =
    Number(item.original_price ?? item.base_price ?? effectivePrice) || effectivePrice;
  const hasDiscount = Boolean(item.has_discount && originalPrice > effectivePrice);

  return {
    id: item.id,
    name: item.name,
    description: item.description || '',
    price: effectivePrice,
    originalPrice,
    hasDiscount,
    discountPercent: hasDiscount ? Number(item.discount_percent) || 0 : 0,
    discountSource: item.discount_source ?? null,
    image:
      sanitizeImageUrl(item.image) ||
      'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?q=70&w=480&fm=webp&auto=format&fit=crop',
    imageBlurhash: item.image_blurhash || undefined,
    restaurantId: restaurantId || item.restaurant_id,
    restaurantName: restaurantName || item.restaurant_name,
    restaurantLogo: sanitizeImageUrl(item.restaurant_logo),
    storeType: item.store_type,
    currency: item.currency,
    category_name: item.category_name,
    pricing_unit: item.pricing_unit,
    weight_step: item.weight_step !== undefined ? Number(item.weight_step) : undefined,
    min_order_quantity:
      item.min_order_quantity !== undefined ? Number(item.min_order_quantity) : undefined,
    stock_quantity: item.stock_quantity !== undefined ? Number(item.stock_quantity) : undefined,
    is_stock_tracked: item.is_stock_tracked,
    is_available: item.is_available !== false,
    is_popular: Boolean(item.is_popular),
    modifier_groups: modifierGroups,
    has_required_modifiers: Boolean(
      item.has_required_modifiers ||
        modifierGroups?.some((g) => g.is_required || g.min_selections > 0)
    ),
  };
}

export function mapMenuCategories(
  categories: BackendMenuCategory[],
  restaurantId: string,
  restaurantName?: string
): MenuCategory[] {
  return (categories || []).map((c) => ({
    id: c.id,
    name: c.name,
    order: c.order,
    active_discount_percent: c.active_discount_percent,
    items: (c.items || []).map((it) => mapMenuItem(it, restaurantId, restaurantName)),
  }));
}

export const catalogService = {
  getHomeFeed(coords?: { lat?: number; lng?: number }) {
    return api.get<HomeFeedResponse>('/api/v1/customer/home/', coords);
  },
  getRestaurants(params?: { lat?: number; lng?: number; q?: string; store_type?: string }) {
    return api.get<BackendRestaurant[]>('/api/v1/customer/restaurants/', params);
  },
  searchUniversal(
    q: string,
    opts?: { store_type?: string; lat?: number; lng?: number }
  ) {
    return api.get<UniversalSearchResponse>('/api/v1/customer/restaurants/search/', {
      q,
      store_type: opts?.store_type && opts.store_type !== 'ALL' ? opts.store_type : undefined,
      lat: opts?.lat,
      lng: opts?.lng,
    });
  },
  getRestaurantDetail(id: string, coords?: { lat?: number; lng?: number }) {
    return api.get<BackendRestaurant>(`/api/v1/customer/restaurants/${id}/`, coords);
  },
  getRestaurantMenu(id: string) {
    return api.get<BackendMenuCategory[]>(`/api/v1/customer/menus/restaurant/${id}/`);
  },
  getMenuItemDetail(id: string) {
    return api.get<BackendMenuItem>(`/api/v1/customer/menus/item/${id}/`);
  },
  getSectors() {
    return api.get<{ sectors: StoreSector[] }>('/api/v1/customer/sectors/');
  },
  detectZone(lat?: number, lng?: number) {
    return api.get<{ matched_zone: DeliveryZone | null; zones: DeliveryZone[] }>(
      '/api/v1/customer/zones/detect/',
      lat !== undefined && lng !== undefined ? { lat, lng } : undefined
    );
  },
  getZones() {
    return api.get<DeliveryZone[] | { results?: DeliveryZone[]; zones?: DeliveryZone[] }>(
      '/api/v1/customer/zones/'
    );
  },
  geocodeSearch(q: string, lat?: number, lng?: number) {
    return api.get<{
      results: Array<{
        display_name: string;
        lat: number;
        lng: number;
        is_in_zone?: boolean;
        is_current_zone?: boolean;
        zone_id?: string | null;
        zone_name?: string | null;
      }>;
    }>('/api/v1/auth/geocode-search/', { q, lat, lng });
  },
  reverseGeocode(lat: number, lng: number) {
    return api.get<{ display_name?: string; street?: string; city?: string }>(
      '/api/v1/auth/reverse-geocode/',
      { lat, lng }
    );
  },
  checkIdentifier(payload: { identifier: string; field?: 'any' | 'username' | 'phone'; role?: string }) {
    return api.post<{
      exists: boolean;
      display_hint?: string;
      is_phone?: boolean;
      normalized_phone?: string | null;
    }>('/api/v1/auth/check-identifier/', payload);
  },
  checkPartnerStatus(params?: { phone?: string; username?: string }) {
    return api.get<{
      user_id?: string;
      store_id?: string;
      store_name?: string;
      business_kind?: string;
      is_active?: boolean;
      approval_status?: string;
      rejection_reason?: string;
      status?: 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED';
      message?: string;
    }>('/api/v1/auth/partner/check-status/', params);
  },
  checkDriverStatus(params?: { phone?: string; username?: string }) {
    return api.get<{
      user_id?: string;
      username?: string;
      is_active?: boolean;
      approval_status?: string;
      rejection_reason?: string;
      status?: 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED';
      message?: string;
    }>('/api/v1/auth/driver/check-status/', params);
  },
  registerPartner(payload: FormData) {
    return api.post<{
      message: string;
      restaurant_id?: string;
      store_name?: string;
      detected_zone?: { id: string; name: string; city: string } | null;
    }>('/api/v1/auth/partner-register/', payload);
  },
  getMyStores() {
    return api.get<
      Array<{
        id: string;
        name: string;
        description?: string;
        logo?: string | null;
        cover_image?: string | null;
        store_type?: string;
        business_kind?: string;
        approval_status?: 'PENDING' | 'APPROVED' | 'REJECTED';
        rejection_reason?: string;
        address_text?: string;
        min_order_amount?: string | number;
        estimated_prep_time_minutes?: number;
        is_active: boolean;
        is_busy: boolean;
      }>
    >('/api/v1/merchant/restaurants/');
  },
  updateMyStore(id: string, payload: FormData) {
    return api.patch<any>(`/api/v1/merchant/restaurants/${id}/`, payload);
  },
  updateMyStoreStatus(id: string, status: 'OPEN' | 'BUSY' | 'CLOSED') {
    return api.post<any>(`/api/v1/merchant/restaurants/${id}/update-status/`, { status });
  },
};
