// Central type definitions for the Hatly customer app
// All data is fetched from the backend — no mock data here.

export type StoreType =
  | 'RESTAURANT'
  | 'SUPERMARKET'
  | 'PHARMACY'
  | 'CAFE'
  | 'SWEETS'
  | 'BUTCHERY_VEG'
  | 'FLOWERS_GIFTS'
  | 'GENERAL_RETAIL';

export type FoodCategory = {
  id: string;
  name: string;
  image: string;
  imageBlurhash?: string;
};

export type Modifier = {
  id: string;
  name: string;
  price_delta: number;
  is_available: boolean;
};

export type ModifierGroup = {
  id: string;
  name: string;
  is_required: boolean;
  min_selections: number;
  max_selections: number;
  modifiers: Modifier[];
};

export type FoodItem = {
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
};

export type Restaurant = {
  id: string;
  name: string;
  description?: string;
  rating: number;
  ratingCount?: number;
  deliveryTime: string;
  deliveryFee: number;
  image: string;
  coverBlurhash?: string;
  logo?: string | null;
  logoBlurhash?: string;
  isBusy?: boolean;
  distanceKm?: number | null;
  store_type?: StoreType;
  delivery_mode?: string;
  businessKind?: 'COMMERCIAL_STORE' | 'HOME_BASED';
  businessKindDisplay?: string;
  address?: string;
  hasActiveOffers?: boolean;
  maxDiscountPercent?: number;
};

export type PromoBanner = {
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
};
