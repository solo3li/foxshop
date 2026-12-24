export const isWeightedUnit = (pricingUnit?: string): boolean =>
  pricingUnit === 'KG' || pricingUnit === 'GRAM' || pricingUnit === 'LITER';

export const getDefaultStepForUnit = (pricingUnit?: string): number => {
  switch (pricingUnit) {
    case 'KG':
      return 0.25;
    case 'GRAM':
      return 250;
    case 'LITER':
      return 0.5;
    default:
      return 1;
  }
};

export const roundQty = (value: number): number => Math.round(value * 1000) / 1000;

export const getQuantityStep = (item?: {
  pricing_unit?: string;
  weight_step?: number;
}): number => {
  const custom = Number(item?.weight_step);
  if (Number.isFinite(custom) && custom > 0) return roundQty(custom);
  return getDefaultStepForUnit(item?.pricing_unit);
};

export const getMinOrderQuantity = (item?: {
  pricing_unit?: string;
  weight_step?: number;
  min_order_quantity?: number;
}): number => {
  const customMin = Number(item?.min_order_quantity);
  if (Number.isFinite(customMin) && customMin > 0) return roundQty(customMin);
  return getQuantityStep(item);
};

export const getUnitShortSuffix = (
  pricingUnit?: string,
  locale: 'ar' | 'en' = 'ar'
): string => {
  switch (pricingUnit) {
    case 'KG':
      return locale === 'en' ? 'kg' : 'كجم';
    case 'GRAM':
      return locale === 'en' ? 'g' : 'جم';
    case 'LITER':
      return locale === 'en' ? 'L' : 'لتر';
    default:
      return '';
  }
};

export const formatQuantityDisplay = (
  quantity: number,
  pricingUnit?: string,
  locale: 'ar' | 'en' = 'ar'
): string => {
  const clean = roundQty(quantity);
  const suffix = getUnitShortSuffix(pricingUnit, locale);
  return suffix ? `${clean} ${suffix}` : String(clean);
};

export const computeLineTotal = (
  basePrice: number,
  modifiersDelta: number,
  quantity: number,
  pricingUnit?: string
): number => {
  if (pricingUnit === 'GRAM') {
    return Number(((basePrice / 1000) * quantity + modifiersDelta).toFixed(2));
  }
  if (isWeightedUnit(pricingUnit)) {
    return Number((basePrice * quantity + modifiersDelta).toFixed(2));
  }
  return Number(((basePrice + modifiersDelta) * quantity).toFixed(2));
};
