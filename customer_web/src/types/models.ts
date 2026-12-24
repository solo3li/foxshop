export type StoreType =
  | 'RESTAURANT'
  | 'SUPERMARKET'
  | 'PHARMACY'
  | 'CAFE'
  | 'SWEETS'
  | 'BUTCHERY_VEG'
  | 'FLOWERS_GIFTS'
  | 'GENERAL_RETAIL';

export type SectorKey = StoreType | 'ALL';

export interface Modifier {
  id: string;
  name: string;
  price_delta: number;
  is_available: boolean;
}

export interface ModifierGroup {
  id: string;
  name: string;
  is_required: boolean;
  min_selections: number;
  max_selections: number;
  modifiers: Modifier[];
}

export interface FoodItem {
  id: string;
  name: string;
  description: string;
  price: number;
  originalPrice?: number;
  hasDiscount?: boolean;
  discountPercent?: number;
  discountSource?: 'ITEM' | 'CATEGORY' | null;
  image: string;
  imageBlurhash?: string;
  restaurantId?: string;
  restaurantName?: string;
  restaurantLogo?: string | null;
  storeType?: StoreType | string;
  currency?: string;
  category_name?: string;
  pricing_unit?: string;
  weight_step?: number;
  min_order_quantity?: number;
  stock_quantity?: number;
  is_stock_tracked?: boolean;
  is_available?: boolean;
  is_popular?: boolean;
  modifier_groups?: ModifierGroup[];
  has_required_modifiers?: boolean;
}

export interface Restaurant {
  id: string;
  name: string;
  slug?: string;
  description?: string;
  rating: number;
  ratingCount?: number;
  deliveryTime: string;
  prepMinutes?: number;
  deliveryFee: number;
  minOrderAmount?: number;
  image: string;
  coverBlurhash?: string;
  logo?: string | null;
  logoBlurhash?: string;
  isBusy?: boolean;
  isDeliverable?: boolean;
  deliveryRestrictionMessage?: string;
  distanceKm?: number | null;
  store_type?: StoreType;
  delivery_mode?: string;
  businessKind?: 'COMMERCIAL_STORE' | 'HOME_BASED';
  businessKindDisplay?: string;
  address?: string;
  hasActiveOffers?: boolean;
  maxDiscountPercent?: number;
}

export interface PromoBanner {
  id: string;
  title: string;
  subtitle?: string;
  image?: string | null;
  image_blurhash?: string;
  target_type: 'NONE' | 'STORE' | 'SECTOR' | 'COUPON';
  target_restaurant?: string | null;
  target_restaurant_name?: string | null;
  target_sector_code?: string;
  coupon_code?: string;
}

export interface UserProfile {
  id: string;
  username: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  phone_number?: string;
  role?: string;
  avatar?: string | null;
  profile_image?: string | null;
}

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

export interface SelectedModifier {
  id: string;
  name: string;
  price_delta: number;
}

export interface CartItem extends FoodItem {
  quantity: number;
  cartKey: string;
  basePrice?: number;
  selectedModifiers?: SelectedModifier[];
}

export interface DeliveryZone {
  id: string;
  name: string;
  city: string;
  currency: string;
  polygon_coordinates: [number, number][];
  center?: { latitude: number; longitude: number } | null;
  is_active: boolean;
}

export interface StoreSector {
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

export interface MenuCategory {
  id: string;
  name: string;
  order: number;
  active_discount_percent?: number;
  items: FoodItem[];
}

export interface LiveMapConfig {
  effective_map_tiles_provider: 'OSM' | 'GOOGLE';
  map_tiles_provider: 'OSM' | 'GOOGLE';
  routing_provider: 'OSRM' | 'GOOGLE';
  geocoding_provider: 'NOMINATIM' | 'GOOGLE';
  map_config_version: number;
  customer_show_in_app_map: boolean;
  customer_show_external_google_maps_btn: boolean;
  google_maps_client_key?: string | null;
}
