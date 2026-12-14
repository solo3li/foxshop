export function formatEGP(
  value?: number | string | null,
  options?: { decimals?: number; showCurrency?: boolean }
): string {
  const num = typeof value === 'string' ? parseFloat(value) : Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const decimals = options?.decimals ?? (Number.isInteger(safe) ? 0 : 2);
  const formatted = safe.toLocaleString('ar-EG', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return options?.showCurrency === false ? formatted : `${formatted} ج.م`;
}

export function formatDateEG(
  iso?: string | null,
  mode: 'datetime' | 'date' | 'time' = 'datetime'
): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  if (mode === 'date') {
    return parsed.toLocaleDateString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }
  if (mode === 'time') {
    return parsed.toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return parsed.toLocaleString('ar-EG', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatVehicleType(type?: string | null, fallback?: string | null): string {
  if (fallback && /[\u0600-\u06FF]/.test(fallback)) return fallback;
  switch ((type || '').toUpperCase()) {
    case 'MOTORCYCLE':
    case 'MOTO':
      return 'دراجة نارية';
    case 'SCOOTER':
      return 'سكوتر';
    case 'CAR':
      return 'سيارة';
    case 'BICYCLE':
    case 'BIKE':
      return 'دراجة هوائية';
    case 'VAN':
      return 'فان توصيل';
    case 'WALKING':
      return 'سيراً على الأقدام';
    default:
      return fallback || type || 'دراجة نارية';
  }
}

export function formatRoleAr(role?: string | null): string {
  switch ((role || '').toUpperCase()) {
    case 'ADMIN':
      return 'مدير عام النظام';
    case 'OPS_MANAGER':
      return 'مدير العمليات';
    case 'SUPERVISOR':
      return 'مشرف تشغيل';
    case 'DRIVER':
      return 'كابتن';
    case 'MERCHANT':
      return 'تاجر';
    case 'CUSTOMER':
      return 'عميل';
    case 'SYSTEM':
      return 'النظام';
    default:
      return role || 'مستخدم';
  }
}

export function formatPaymentMethodAr(method?: string | null): string {
  switch ((method || '').toUpperCase()) {
    case 'COD':
    case 'CASH':
      return 'الدفع عند الاستلام';
    case 'CARD':
    case 'CREDIT_CARD':
      return 'بطاقة بنكية';
    case 'WALLET':
      return 'المحفظة';
    case 'INSTAPAY':
      return 'إنستاباي';
    default:
      return method || 'غير محدد';
  }
}

export function formatPaymentStatusAr(status?: string | null): string {
  switch ((status || '').toUpperCase()) {
    case 'PAID':
      return 'مدفوع';
    case 'PENDING':
      return 'قيد الانتظار';
    case 'FAILED':
      return 'فشل الدفع';
    case 'REFUNDED':
      return 'مسترد';
    case 'PARTIALLY_REFUNDED':
      return 'مسترد جزئياً';
    default:
      return status || '—';
  }
}

export function escapeHtml(value?: string | number | null): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
