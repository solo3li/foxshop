export type TabId =
  | 'radar'
  | 'orders'
  | 'dispatch'
  | 'cash'
  | 'settlements'
  | 'stores'
  | 'users'
  | 'reviews'
  | 'agencies'
  | 'pricing'
  | 'map_settings'
  | 'invoices'
  | 'coupons'
  | 'notifications'
  | 'driver_applications'
  | 'store_applications'
  | 'drivers'
  | 'support'
  | 'team'
  | 'audit'
  | 'approvals'
  | 'analytics';

export const TAB_TO_PATH: Record<TabId, string> = {
  radar: '/radar',
  orders: '/orders',
  dispatch: '/dispatch',
  cash: '/cash',
  settlements: '/settlements',
  stores: '/stores',
  users: '/users',
  reviews: '/reviews',
  agencies: '/agencies',
  pricing: '/pricing',
  map_settings: '/map-settings',
  coupons: '/coupons',
  notifications: '/notifications',
  invoices: '/invoices',
  driver_applications: '/applications/drivers',
  store_applications: '/applications/stores',
  drivers: '/drivers',
  support: '/support',
  approvals: '/approvals',
  team: '/team',
  audit: '/audit',
  analytics: '/analytics',
};

export const TAB_SUBTITLES: Record<TabId, string> = {
  radar: 'متابعة الأسطول والمسارات الحية على الخريطة',
  orders: 'البحث في جميع الطلبات وتفاصيلها وتعيين رحلات الإرجاع',
  dispatch: 'تعيين وتوزيع الطلبات على الكباتن يدوياً وآلياً',
  cash: 'مراقبة ومعالجة الكاش والتسويات المباشرة',
  settlements: 'تتبع رحلات تصفية العهد للمتاجر لحظياً',
  stores: 'دليل ومراقبة المتاجر وإحصائيات المبيعات والعمولات والجودة',
  users: 'دليل كافة مستخدمي المنصة (عملاء، كباتن، تجار، مشرفون) بأسلوب Django Admin مع حماية الصلاحيات',
  reviews: 'مراجعة والرد الرسمي وإخفاء/حذف تقييمات وتعليقات المتاجر والمنتجات والبلاغات',
  agencies: 'إدارة مكاتب التوصيل الخارجية (3PL)، التسعير المرن، والتسويات المالية المجمّعة',
  pricing: 'إدارة مناطق التوصيل والمضلعات الجغرافية والمشرفين وتسعير التوصيل والذروة',
  map_settings: 'التبديل اللحظي بين OpenStreetMap و Google Maps للبلاطات والتوجيه والبحث',
  invoices: 'توليد واعتماد الفواتير الدورية ومراجعة إيصالات السداد للمتاجر',
  coupons: 'إدارة كوبونات المنصة ومراقبة والتحكم في كوبونات المتاجر',
  notifications: 'إنشاء وإرسال إشعارات Push ومركز الإشعارات للعملاء والكباتن والتجار',
  driver_applications: 'مراجعة بيانات والوثائق وصور المركبات لطلبات التحاق الكباتن الجدد',
  store_applications: 'مراجعة مستندات الهوية وصور المتاجر والمشاريع المنزلية واعتمادها',
  drivers: 'سجل الكباتن المعتمدين ومتابعة حالاتهم وعهدهم',
  support: 'محادثات وتذاكر الدعم المباشرة مع العملاء والسائقين والتجار',
  approvals: 'اعتماد أو رفض طلبات تسوية الكاش الكبيرة التي تتجاوز سقف المشرف',
  team: 'إدارة حسابات وصلاحيات فريق المشرفين والزونات',
  audit: 'سجل الرقابة اللحظي والتدقيق لكافة الإجراءات',
  analytics: 'مؤشرات الأداء التشغيلي ولوحة شرف المشرفين',
};

export function pathnameToTab(pathname: string): TabId | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/radar') return 'radar';
  if (clean.startsWith('/orders')) return 'orders';
  if (clean.startsWith('/dispatch')) return 'dispatch';
  if (clean.startsWith('/cash')) return 'cash';
  if (clean.startsWith('/settlements')) return 'settlements';
  if (clean.startsWith('/stores')) return 'stores';
  if (clean.startsWith('/users')) return 'users';
  if (clean.startsWith('/reviews')) return 'reviews';
  if (clean.startsWith('/agencies')) return 'agencies';
  if (clean.startsWith('/pricing')) return 'pricing';
  if (clean.startsWith('/map-settings')) return 'map_settings';
  if (clean.startsWith('/coupons')) return 'coupons';
  if (clean.startsWith('/notifications')) return 'notifications';
  if (clean.startsWith('/invoices')) return 'invoices';
  if (clean.startsWith('/applications/drivers')) return 'driver_applications';
  if (clean.startsWith('/applications/stores')) return 'store_applications';
  if (clean.startsWith('/drivers')) return 'drivers';
  if (clean.startsWith('/support')) return 'support';
  if (clean.startsWith('/approvals')) return 'approvals';
  if (clean.startsWith('/team')) return 'team';
  if (clean.startsWith('/audit')) return 'audit';
  if (clean.startsWith('/analytics')) return 'analytics';
  return null;
}

export function resolveLegacyTabParam(param: string | null): string {
  if (!param) return '/radar';
  if (param === 'drivers') return '/applications/drivers';
  if (param in TAB_TO_PATH) return TAB_TO_PATH[param as TabId];
  return '/radar';
}
