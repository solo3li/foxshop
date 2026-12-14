export interface FormatEGPOptions {
  showSymbol?: boolean;
  forceDecimals?: boolean;
}

/**
 * Safely formats a monetary amount in Egyptian Pounds (EGP).
 * - Whole numbers format without trailing decimals unless `forceDecimals` is true (e.g., 15.00 -> "15 ج.م").
 * - Fractional numbers keep up to 2 decimals without trailing zeros unless `forceDecimals` is true (e.g., 15.5 -> "15.5 ج.م" or "15.50 ج.م").
 */
export function formatEGP(
  amount: number | string | null | undefined,
  options?: FormatEGPOptions
): string {
  const raw =
    typeof amount === 'number'
      ? amount
      : typeof amount === 'string'
      ? parseFloat(amount.trim())
      : 0;

  const safeValue = Number.isFinite(raw) ? raw : 0;
  const rounded = Math.round((safeValue + Number.EPSILON) * 100) / 100;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;

  let formatted: string;
  if (options?.forceDecimals) {
    formatted = normalized.toFixed(2);
  } else if (Number.isInteger(normalized)) {
    formatted = String(normalized);
  } else {
    formatted = String(Number(normalized.toFixed(2)));
  }

  return options?.showSymbol === false ? formatted : `${formatted} ج.م`;
}

/**
 * Formats a distance in kilometers into readable Arabic units (e.g. "2.4 كم" or "450 م").
 */
export function formatDistanceKm(km: number | string | null | undefined): string {
  const raw =
    typeof km === 'number'
      ? km
      : typeof km === 'string'
      ? parseFloat(km.trim())
      : 0;

  const safeKm = Number.isFinite(raw) && raw > 0 ? raw : 0;
  if (safeKm === 0) {
    return '0 كم';
  }

  if (safeKm < 1) {
    const meters = Math.round(safeKm * 1000);
    if (meters >= 1000) {
      return '1 كم';
    }
    return `${meters} م`;
  }

  const roundedKm = Number(safeKm.toFixed(1));
  return `${roundedKm} كم`;
}
