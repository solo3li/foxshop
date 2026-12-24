import { api } from './api';
import { Restaurant, FoodItem, StoreType, PromoBanner } from '../types/models';
import { normalizeMediaUrl } from '../utils/media';
import { roundDeliveryFee } from '../constants/config';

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

export interface BackendModifier {
  id: string;
  name: string;
  price_delta: number;
  is_available: boolean;
}

export interface BackendModifierGroup {
  id: string;
  name: string;
  is_required: boolean;
  min_selections: number;
  max_selections: number;
  modifiers: BackendModifier[];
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
  modifier_groups: BackendModifierGroup[];
  has_required_modifiers?: boolean;
  pricing_unit?: string;
  weight_step?: string | number;
  min_order_quantity?: string | number;
  barcode?: string | null;
  sku?: string | null;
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

export interface UniversalSearchProduct extends BackendMenuItem {
  restaurant_id?: string;
  restaurant_name?: string;
  restaurant_logo?: string | null;
  store_type?: string;
  price?: number;
}

export interface BackendStoreSector {
  id: string;
  code: string;
  name: string;
  short_title: string;
  search_placeholder?: string;
  icon_name?: string;
  icon_svg?: string;
  image?: string | null;
  image_blurhash?: string;
  sort_order: number;
  is_active: boolean;
}

export interface BackendDeliveryZone {
  id: string;
  name: string;
  city: string;
  currency: string;
  polygon_coordinates: [number, number][];
  center?: { latitude: number; longitude: number } | null;
  is_active: boolean;
}

export interface PartnerRegisterPayload {
  username: string;
  password: string;
  first_name: string;
  last_name?: string;
  phone_number: string;
  email?: string;
  store_name: string;
  store_type?: string;
  sector_id?: string;
  description?: string;
  address_text: string;
  latitude: number;
  longitude: number;
  delivery_zone_id?: string | null;
  delivery_mode?: 'PLATFORM_MANAGED' | 'STORE_OWN_FLEET';
}

export interface UniversalSearchResponse {
  query?: string;
  store_type?: string;
  total_stores?: number;
  total_products?: number;
  cached?: boolean;
  stores?: BackendRestaurant[];
  products?: UniversalSearchProduct[];
  items?: UniversalSearchProduct[];
}

export interface HomeFeedResponse {
  sectors: BackendStoreSector[];
  stores: BackendRestaurant[];
  quick_products: UniversalSearchProduct[];
  banners?: PromoBanner[];
  deals?: UniversalSearchProduct[];
  cached?: boolean;
}

export const restaurantService = {
  /**
   * Unified, Redis-cached Home screen feed (sectors + deliverable stores + curated quick products in 1 request).
   */
  async getHomeFeed(coords?: { lat?: number; lng?: number }) {
    const params: Record<string, any> = {};
    if (coords?.lat !== undefined) params.lat = coords.lat;
    if (coords?.lng !== undefined) params.lng = coords.lng;
    return api.get<HomeFeedResponse>('/api/v1/customer/home/', params);
  },

  /**
   * Fetch all active restaurants, optionally filtered by lat, lng, search query, or store_type.
   */
  async getRestaurants(params?: {
    lat?: number;
    lng?: number;
    latitude?: number;
    longitude?: number;
    q?: string;
    store_type?: string;
  }) {
    const lat = params?.lat !== undefined ? params.lat : params?.latitude;
    const lng = params?.lng !== undefined ? params.lng : params?.longitude;
    return api.get<BackendRestaurant[]>('/api/v1/customer/restaurants/', {
      ...params,
      lat,
      lng,
    });
  },

  /**
   * Universal search across stores, products, and barcodes with optional sector filter and geofencing coordinates.
   */
  async searchUniversal(
    query: string,
    options?: {
      store_type?: string;
      lat?: number;
      lng?: number;
      barcode?: string;
    }
  ) {
    const params: Record<string, any> = { q: query };
    if (options?.store_type && options.store_type !== 'ALL') {
      params.store_type = options.store_type;
    }
    if (options?.lat !== undefined) params.lat = options.lat;
    if (options?.lng !== undefined) params.lng = options.lng;
    if (options?.barcode) params.barcode = options.barcode;

    return api.get<UniversalSearchResponse>('/api/v1/customer/restaurants/search/', params);
  },

  /**
   * Fetch single restaurant details, optionally with user coordinates for delivery fee & zone check.
   */
  async getRestaurantDetail(id: string, coords?: { lat?: number; lng?: number }) {
    const params: Record<string, any> = {};
    if (coords?.lat !== undefined) params.lat = coords.lat;
    if (coords?.lng !== undefined) params.lng = coords.lng;
    return api.get<BackendRestaurant>(`/api/v1/customer/restaurants/${id}/`, params);
  },

  /**
   * Fetch menu categories with nested items for a restaurant.
   */
  async getRestaurantMenu(restaurantId: string) {
    return api.get<BackendMenuCategory[]>(`/api/v1/customer/menus/restaurant/${restaurantId}/`);
  },

  /**
   * Fetch single menu item details including modifier groups and store metadata.
   */
  async getMenuItemDetail(id: string) {
    return api.get<BackendMenuItem>(`/api/v1/customer/menus/item/${id}/`);
  },

  /**
   * Fetch dynamic StoreSectors configured in Django Admin.
   */
  async getSectors() {
    return api.get<{ sectors: BackendStoreSector[] }>('/api/v1/customer/sectors/');
  },

  /**
   * Fetch active delivery zones and optionally detect which zone matches (lat, lng).
   */
  async detectZone(lat?: number, lng?: number) {
    const params: Record<string, any> = {};
    if (lat !== undefined && lng !== undefined) {
      params.lat = lat;
      params.lng = lng;
    }
    return api.get<{
      matched_zone: BackendDeliveryZone | null;
      zones: BackendDeliveryZone[];
    }>('/api/v1/customer/zones/detect/', params);
  },

  /**
   * Submit a new Partner / Store or Home-Based Business application (multipart KYC supported).
   */
  async registerPartner(payload: FormData | PartnerRegisterPayload) {
    return api.post<{
      message: string;
      user_id?: string;
      store_id?: string;
      restaurant_id: string;
      store_name: string;
      business_kind?: 'COMMERCIAL_STORE' | 'HOME_BASED';
      approval_status?: 'PENDING' | 'APPROVED' | 'REJECTED';
      pending_token?: string;
      detected_zone: { id: string; name: string; city: string } | null;
      is_pending_approval: boolean;
    }>('/api/v1/auth/partner-register/', payload);
  },
};

export function sanitizeImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  let cleaned = url;
  if (cleaned.includes('/media/http%3A/') || cleaned.includes('/media/https%3A/')) {
    const parts = cleaned.split('/media/');
    if (parts[1]) {
      const decoded = decodeURIComponent(parts[1]);
      cleaned = decoded.replace('https:/images', 'https://images').replace('http:/', 'http://');
    }
  } else if (cleaned.includes('/media/http:/') || cleaned.includes('/media/https:/')) {
    const parts = cleaned.split('/media/');
    if (parts[1]) {
      cleaned = parts[1].replace('https:/', 'https://').replace('http:/', 'http://');
    }
  }
  const normalized = normalizeMediaUrl(cleaned);
  return normalized || null;
}

export function mapBackendRestaurantToModel(r: BackendRestaurant): Restaurant {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    rating: Number(r.rating) || 0,
    ratingCount: r.rating_count,
    deliveryTime: `${r.estimated_prep_time_minutes || 25} دقيقة`,
    deliveryFee: roundDeliveryFee(r.delivery_fee),
    image:
      sanitizeImageUrl(r.cover_image) ||
      sanitizeImageUrl(r.logo) ||
      'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?q=80&w=600&auto=format&fit=crop',
    coverBlurhash: r.cover_blurhash || undefined,
    logo: sanitizeImageUrl(r.logo),
    logoBlurhash: r.logo_blurhash || undefined,
    isBusy: r.is_busy,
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

export function mapBackendMenuItemToFoodItem(
  item: BackendMenuItem | UniversalSearchProduct,
  restaurantId?: string,
  restaurantName?: string
): FoodItem {
  const searchItem = item as UniversalSearchProduct;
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

  const hasRequiredModifiers = Boolean(
    item.has_required_modifiers ||
      modifierGroups?.some((g) => g.is_required || g.min_selections > 0)
  );

  const effectivePrice = Number(item.effective_price ?? item.price ?? item.base_price) || 0;
  const originalPrice = Number(item.original_price ?? item.base_price ?? effectivePrice) || effectivePrice;
  const hasDiscount = Boolean(item.has_discount && originalPrice > effectivePrice);

  return {
    id: item.id,
    name: item.name,
    description: item.description || '',
    price: effectivePrice,
    originalPrice,
    hasDiscount,
    discountPercent: hasDiscount ? (Number(item.discount_percent) || 0) : 0,
    discountSource: item.discount_source ?? null,
    image: sanitizeImageUrl(item.image) || '',
    imageBlurhash: item.image_blurhash || undefined,
    restaurantId: restaurantId || searchItem.restaurant_id,
    restaurantName: restaurantName || searchItem.restaurant_name,
    restaurantLogo: sanitizeImageUrl(item.restaurant_logo || searchItem.restaurant_logo),
    storeType: searchItem.store_type,
    currency: item.currency,
    category_name: item.category_name,
    pricing_unit: item.pricing_unit,
    weight_step: item.weight_step !== undefined ? Number(item.weight_step) : undefined,
    min_order_quantity:
      item.min_order_quantity !== undefined ? Number(item.min_order_quantity) : undefined,
    stock_quantity: item.stock_quantity !== undefined ? Number(item.stock_quantity) : undefined,
    is_stock_tracked: item.is_stock_tracked,
    is_available: item.is_available,
    is_popular: Boolean(item.is_popular),
    modifier_groups: modifierGroups,
    has_required_modifiers: hasRequiredModifiers,
  };
}
