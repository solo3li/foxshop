import type { SectorKey } from '@/types/models';

export const STORE_TYPE_LABELS: Record<string, { ar: string; en: string }> = {
  ALL: { ar: 'الكل', en: 'All' },
  RESTAURANT: { ar: 'مطاعم', en: 'Restaurants' },
  SUPERMARKET: { ar: 'سوبرماركت', en: 'Supermarket' },
  PHARMACY: { ar: 'صيدليات', en: 'Pharmacy' },
  CAFE: { ar: 'كافيهات', en: 'Cafes' },
  SWEETS: { ar: 'حلويات ومخبوزات', en: 'Sweets & Bakery' },
  BUTCHERY_VEG: { ar: 'لحوم وخضار', en: 'Meat & Produce' },
  FLOWERS_GIFTS: { ar: 'زهور وهدايا', en: 'Flowers & Gifts' },
  GENERAL_RETAIL: { ar: 'تجزئة عامة', en: 'Retail' },
};

export const SECTOR_KEYS: SectorKey[] = [
  'ALL',
  'RESTAURANT',
  'SUPERMARKET',
  'PHARMACY',
  'CAFE',
  'SWEETS',
  'BUTCHERY_VEG',
  'FLOWERS_GIFTS',
  'GENERAL_RETAIL',
];

export const SECTOR_EMOJI: Record<string, string> = {
  ALL: '🌐',
  RESTAURANT: '🍔',
  SUPERMARKET: '🛒',
  PHARMACY: '💊',
  CAFE: '☕',
  SWEETS: '🍰',
  BUTCHERY_VEG: '🥩',
  FLOWERS_GIFTS: '🎁',
  GENERAL_RETAIL: '🛍️',
};

export function getSectorLabel(code: string | undefined, locale: 'ar' | 'en' = 'ar'): string {
  const key = (code || 'ALL').toUpperCase();
  return STORE_TYPE_LABELS[key]?.[locale] || key;
}

export const ORDER_STATUS_META: Record<
  string,
  { ar: string; en: string; color: string; bg: string; step: number }
> = {
  PENDING: {
    ar: 'بانتظار الموافقة',
    en: 'Pending',
    color: '#D97706',
    bg: 'rgba(217,119,6,0.12)',
    step: 0,
  },
  CONFIRMED: {
    ar: 'تم تأكيد الطلب',
    en: 'Confirmed',
    color: '#2563EB',
    bg: 'rgba(37,99,235,0.12)',
    step: 1,
  },
  PREPARING: {
    ar: 'جاري التحضير',
    en: 'Preparing',
    color: '#7C3AED',
    bg: 'rgba(124,58,237,0.12)',
    step: 2,
  },
  READY_FOR_PICKUP: {
    ar: 'جاهز للاستلام',
    en: 'Ready for pickup',
    color: '#0891B2',
    bg: 'rgba(8,145,178,0.12)',
    step: 3,
  },
  ON_THE_WAY: {
    ar: 'في الطريق إليك',
    en: 'On the way',
    color: '#D70F64',
    bg: 'rgba(215,15,100,0.12)',
    step: 4,
  },
  OUT_FOR_DELIVERY: {
    ar: 'في الطريق إليك',
    en: 'On the way',
    color: '#D70F64',
    bg: 'rgba(215,15,100,0.12)',
    step: 4,
  },
  DELIVERED: {
    ar: 'تم التسليم',
    en: 'Delivered',
    color: '#059669',
    bg: 'rgba(5,150,105,0.12)',
    step: 5,
  },
  CANCELLED: {
    ar: 'ملغي',
    en: 'Cancelled',
    color: '#DC2626',
    bg: 'rgba(220,38,38,0.12)',
    step: -1,
  },
};
