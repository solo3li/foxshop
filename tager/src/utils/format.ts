/**
 * Formatting helpers standardized for Egypt (ar-EG, EGP / ج.م).
 */

export function formatEGP(val: number | string | null | undefined, decimals: number = 2): string {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) {
    return `${(0).toFixed(decimals)} ج.م`;
  }
  return `${num.toLocaleString('ar-EG', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} ج.م`;
}

export function formatDateEG(
  iso: string | Date | null | undefined,
  options?: Intl.DateTimeFormatOptions
): string {
  if (!iso) return '—';
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(
    'ar-EG',
    options ?? {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }
  );
}

export function formatDateOnlyEG(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatTimeOnlyEG(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('ar-EG', {
    hour: '2-digit',
    minute: '2-digit',
  });
}
