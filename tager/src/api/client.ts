import type {
  Restaurant,
  Order,
  MenuItem,
  MenuCategory,
  OperatingHour,
  SupportTicket,
  TicketMessage,
  Coupon,
  ShiftSettlement,
  UnsettledDriver,
  PaginatedResponse,
  MerchantAnalyticsResponse,
  VendorInvoiceItem,
  PlatformFinanceInfo,
} from '../types';

const resolveApiBaseUrl = (): string => {
  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname } = window.location;
    if (protocol === 'https:' && hostname.endsWith('.nip.io')) {
      const apiHost = hostname.replace(/^tager-nawlny\./, 'api-nawlny.');
      return `https://${apiHost}`;
    }
  }
  const envUrl = import.meta.env.VITE_API_BASE_URL;
  if (envUrl && typeof envUrl === 'string' && envUrl.trim()) {
    const cleaned = envUrl.trim().replace(/\/+$/, '');
    const isPageHttps = typeof window !== 'undefined' && window.location?.protocol === 'https:';
    if (!(isPageHttps && cleaned.startsWith('http://'))) {
      return cleaned;
    }
  }
  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname } = window.location;
    return `${protocol}//${hostname}:8180`;
  }
  return 'http://localhost:8180';
};

export const API_BASE_URL = resolveApiBaseUrl();

export const normalizeMediaUrl = (url: string | null | undefined): string => {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^(data:|blob:)/i.test(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    if (API_BASE_URL.startsWith('https://') && trimmed.startsWith('http://')) {
      try {
        const parsed = new URL(trimmed);
        if (parsed.port === '8180' || parsed.hostname.startsWith('api-nawlny.')) {
          return `${API_BASE_URL}${parsed.pathname}${parsed.search}${parsed.hash}`;
        }
      } catch {
        // ignore URL parse failure
      }
    }
    return trimmed;
  }
  return `${API_BASE_URL}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
};

class ApiClient {
  private token: string | null = typeof window !== 'undefined' ? localStorage.getItem('tager_token') : null;
  private refreshToken: string | null = typeof window !== 'undefined' ? localStorage.getItem('tager_refresh_token') : null;
  private isRefreshing = false;
  private failedQueue: Array<{
    resolve: (token: string) => void;
    reject: (err: unknown) => void;
  }> = [];

  public setToken(token: string | null, refreshToken?: string | null) {
    this.token = token;
    if (token) {
      if (typeof window !== 'undefined') localStorage.setItem('tager_token', token);
      if (refreshToken) {
        this.refreshToken = refreshToken;
        if (typeof window !== 'undefined') localStorage.setItem('tager_refresh_token', refreshToken);
      }
    } else {
      this.refreshToken = null;
      if (typeof window !== 'undefined') {
        localStorage.removeItem('tager_token');
        localStorage.removeItem('tager_refresh_token');
      }
    }
  }

  public getToken(): string | null {
    return this.token;
  }

  public getRefreshToken(): string | null {
    return this.refreshToken || (typeof window !== 'undefined' ? localStorage.getItem('tager_refresh_token') : null);
  }

  private processQueue(error: unknown, token: string | null = null) {
    this.failedQueue.forEach((prom) => {
      if (error) {
        prom.reject(error);
      } else if (token) {
        prom.resolve(token);
      }
    });
    this.failedQueue = [];
  }

  private isAuthEndpoint(endpoint: string): boolean {
    return (
      endpoint.includes('/api/v1/auth/login/') ||
      endpoint.includes('/api/v1/auth/logout/') ||
      endpoint.includes('/api/v1/auth/token/refresh/') ||
      endpoint.includes('/api/v1/auth/register/') ||
      endpoint.includes('/api/v1/auth/partner-register/') ||
      endpoint.includes('/api/v1/auth/partner/check-status/')
    );
  }

  private async refreshAccessToken(): Promise<string | null> {
    try {
      const refresh = this.getRefreshToken();
      if (!refresh) {
        return null;
      }

      const res = await fetch(`${API_BASE_URL}/api/v1/auth/token/refresh/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ refresh }),
      });

      if (!res.ok) {
        return null;
      }

      const json = await res.json().catch(() => null);
      if (json?.access) {
        this.setToken(json.access, json.refresh || refresh);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('auth:token-refreshed', { detail: json.access }));
        }
        return json.access;
      }
      return null;
    } catch {
      return null;
    }
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {},
    isRetry: boolean = false
  ): Promise<{ data: T | null; error: string | null; errorData?: any; status: number }> {
    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...((options.headers as Record<string, string>) || {}),
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    try {
      const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
      const res = await fetch(url, {
        ...options,
        cache: 'no-store',
        headers,
      });

      // 401 Unauthorized Interceptor with Mutex & Queue
      if (res.status === 401 && !this.isAuthEndpoint(endpoint) && !isRetry) {
        if (this.isRefreshing) {
          try {
            const newToken = await new Promise<string>((resolve, reject) => {
              this.failedQueue.push({ resolve, reject });
            });
            const retryHeaders = {
              ...headers,
              Authorization: `Bearer ${newToken}`,
            };
            return this.request<T>(endpoint, { ...options, headers: retryHeaders }, true);
          } catch {
            return {
              data: null,
              error: 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول',
              status: 401,
            };
          }
        }

        this.isRefreshing = true;
        let newAccessToken: string | null = null;
        try {
          newAccessToken = await this.refreshAccessToken();
          if (newAccessToken) {
            this.processQueue(null, newAccessToken);
          } else {
            this.processQueue(new Error('Token refresh failed'));
          }
        } finally {
          this.isRefreshing = false;
        }

        if (newAccessToken) {
          const retryHeaders = {
            ...headers,
            Authorization: `Bearer ${newAccessToken}`,
          };
          return this.request<T>(endpoint, { ...options, headers: retryHeaders }, true);
        } else {
          this.setToken(null);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('auth:unauthorized'));
          }
          return {
            data: null,
            error: 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول',
            status: 401,
          };
        }
      }

      const json = await res.json().catch(() => null);

      if (!res.ok) {
        let msg = json?.detail || json?.error || json?.message;
        if (!msg && json && typeof json === 'object') {
          const firstKey = Object.keys(json)[0];
          const val = json[firstKey];
          msg = Array.isArray(val) ? val[0] : String(val);
        }
        return {
          data: null,
          error: msg || `خطأ في الخادم (${res.status})`,
          errorData: json,
          status: res.status,
        };
      }

      return { data: json as T, error: null, status: res.status };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      return {
        data: null,
        error: message || 'تعذر الاتصال بالخادم، يرجى التحقق من اتصالك بالإنترنت',
        status: 0,
      };
    }
  }

  // --- Auth ---
  async login(credentials: { username: string; password: string }) {
    const res = await this.request<{ access: string; refresh: string; user?: any }>('/api/v1/auth/login/', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
    if (res.data?.access) {
      this.setToken(res.data.access, res.data.refresh);
    }
    return res;
  }

  logout(skipRemote: boolean = false) {
    const access = this.token;
    const refresh = this.getRefreshToken();
    if (!skipRemote && (access || refresh) && typeof fetch !== 'undefined') {
      try {
        void fetch(`${API_BASE_URL}/api/v1/auth/logout/`, {
          method: 'POST',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(access ? { Authorization: `Bearer ${access}` } : {}),
          },
          body: JSON.stringify(refresh ? { refresh } : {}),
        }).catch(() => {});
      } catch {
        // ignore logout network failure
      }
    }
    this.setToken(null);
  }

  async getProfile() {
    return this.request<any>('/api/v1/auth/profile/');
  }

  // --- Merchant Restaurant & Status ---
  async getMyRestaurants() {
    return this.request<Restaurant[]>('/api/v1/merchant/restaurants/');
  }

  async toggleStoreBusy(restaurantId: string) {
    return this.request<{ is_busy: boolean; message: string }>(`/api/v1/merchant/restaurants/${restaurantId}/toggle-busy/`, {
      method: 'POST',
    });
  }

  async updateStoreStatus(restaurantId: string, status: 'OPEN' | 'BUSY' | 'CLOSED') {
    return this.request<{ message: string; is_active: boolean; is_busy: boolean; status: 'OPEN' | 'BUSY' | 'CLOSED' }>(
      `/api/v1/merchant/restaurants/${restaurantId}/update-status/`,
      {
        method: 'POST',
        body: JSON.stringify({ status }),
      }
    );
  }

  async updateRestaurantSettings(
    restaurantId: string,
    data: FormData | Record<string, unknown>
  ) {
    const body = data instanceof FormData ? data : JSON.stringify(data);
    return this.request<Restaurant>(`/api/v1/merchant/restaurants/${restaurantId}/`, {
      method: 'PATCH',
      body,
    });
  }

  async requestDeliveryModeChange(
    restaurantId: string,
    payload: { target_mode?: 'PLATFORM_MANAGED' | 'STORE_OWN_FLEET'; note?: string; cancel?: boolean }
  ) {
    return this.request<{ message: string; restaurant: Restaurant }>(
      `/api/v1/merchant/restaurants/${restaurantId}/request-delivery-mode-change/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  async detectCoverageZone(lat: number, lng: number) {
    return this.request<{
      matched_zone?: {
        id: string;
        name: string;
        city?: string;
        center?: { latitude: number; longitude: number };
        polygon_coordinates?: [number, number][];
      } | null;
      in_zone?: boolean;
      covered?: boolean;
      zone?: { id: string; name: string; city?: string } | null;
      zones?: Array<{
        id: string;
        name: string;
        city?: string;
        center?: { latitude: number; longitude: number };
        polygon_coordinates?: [number, number][];
      }>;
    }>(`/api/v1/customer/zones/detect/?lat=${lat}&lng=${lng}`);
  }

  async getCoverageZones() {
    return this.request<{
      matched_zone?: any;
      zones?: Array<{
        id: string;
        name: string;
        city?: string;
        center?: { latitude: number; longitude: number };
        polygon_coordinates?: [number, number][];
      }>;
    }>('/api/v1/customer/zones/');
  }

  // --- Operating Hours ---
  async getOperatingHours(restaurantId: string) {
    return this.request<OperatingHour[]>(`/api/v1/merchant/restaurants/${restaurantId}/operating-hours/`);
  }

  async saveOperatingHours(restaurantId: string, operatingHours: OperatingHour[]) {
    return this.request<{ message: string; operating_hours: OperatingHour[] }>(
      `/api/v1/merchant/restaurants/${restaurantId}/operating-hours/`,
      {
        method: 'POST',
        body: JSON.stringify({ operating_hours: operatingHours }),
      }
    );
  }

  // --- Analytics ---
  async getMerchantAnalytics(range: 'today' | 'week' | 'month') {
    return this.request<MerchantAnalyticsResponse>(`/api/v1/merchant/analytics/?range=${range}`);
  }

  // --- Live & All Orders ---
  async getLiveOrders() {
    return this.request<Order[]>('/api/v1/merchant/orders/live/');
  }

  async getAllOrders(params?: {
    search?: string;
    status?: string;
    payment_method?: string;
    date_from?: string;
    date_to?: string;
    page?: number;
    page_size?: number;
  }) {
    const query = new URLSearchParams();
    if (params?.search) query.append('search', params.search);
    if (params?.status && params.status !== 'ALL') query.append('status', params.status);
    if (params?.payment_method && params.payment_method !== 'ALL') query.append('payment_method', params.payment_method);
    if (params?.date_from) query.append('date_from', params.date_from);
    if (params?.date_to) query.append('date_to', params.date_to);
    if (params?.page) query.append('page', String(params.page));
    if (params?.page_size) query.append('page_size', String(params.page_size));

    const qs = query.toString();
    return this.request<Order[] | PaginatedResponse<Order>>(`/api/v1/merchant/orders/${qs ? `?${qs}` : ''}`);
  }

  async getOrderDetail(orderId: string) {
    return this.request<Order>(`/api/v1/merchant/orders/${orderId}/`);
  }

  async updateOrderStatus(
    orderId: string,
    status: 'CONFIRMED' | 'PREPARING' | 'READY_FOR_PICKUP' | 'ON_THE_WAY' | 'DELIVERED' | 'CANCELLED',
    extra?: { delivery_otp?: string }
  ) {
    return this.request<{ message?: string; order?: Order } | Order>(`/api/v1/merchant/orders/${orderId}/status/`, {
      method: 'POST',
      body: JSON.stringify({ status, ...(extra || {}) }),
    });
  }

  async requestPlatformDriver(orderId: string) {
    return this.request<{ message: string; is_platform_overflow: boolean }>(
      `/api/v1/merchant/orders/${orderId}/request-platform-driver/`,
      { method: 'POST' }
    );
  }

  async getStoreCaptains() {
    return this.request<{
      delivery_mode: string;
      captains: Array<{
        id: string;
        user_id: string;
        name: string;
        phone_number: string;
        is_online: boolean;
        is_busy: boolean;
        total_delivered_orders: number;
      }>;
    }>('/api/v1/merchant/orders/store-captains/');
  }

  async addStoreCaptain(payload: { name: string; phone_number: string; password?: string }) {
    return this.request<{ message: string; captain: any }>('/api/v1/merchant/orders/store-captains/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async confirmOrderWeights(orderId: string, items: { item_id: string; actual_weight: number }[]) {
    return this.request<{ message: string; order: Order }>(`/api/v1/merchant/orders/${orderId}/confirm-weights/`, {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  }

  // --- Driver Shift Settlements ---
  async getSettlements() {
    return this.request<{
      settlements: ShiftSettlement[];
      unsettled_drivers: UnsettledDriver[];
    }>('/api/v1/merchant/settlements/');
  }

  async getPendingSettlements() {
    return this.request<ShiftSettlement[]>('/api/v1/merchant/settlements/pending/');
  }

  async createSettlementOTP(driverId: string) {
    return this.request<{
      message: string;
      settlement: ShiftSettlement;
      otp_code: string;
    }>('/api/v1/merchant/settlements/create/', {
      method: 'POST',
      body: JSON.stringify({ driver_id: driverId }),
    });
  }

  // --- Categories Management ---
  async getCategories() {
    return this.request<MenuCategory[]>('/api/v1/merchant/menus/categories/');
  }

  async createCategory(data: {
    name: string;
    order?: number;
    discount_type?: string;
    discount_value?: number | string;
    discount_starts_at?: string | null;
    discount_ends_at?: string | null;
  }) {
    return this.request<MenuCategory>('/api/v1/merchant/menus/categories/', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateCategory(
    id: string,
    data: {
      name?: string;
      order?: number;
      discount_type?: string;
      discount_value?: number | string;
      discount_starts_at?: string | null;
      discount_ends_at?: string | null;
    }
  ) {
    return this.request<MenuCategory>(`/api/v1/merchant/menus/categories/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteCategory(id: string) {
    return this.request<unknown>(`/api/v1/merchant/menus/categories/${id}/`, {
      method: 'DELETE',
    });
  }

  // --- Menu Items Management ---
  async getMenuItems() {
    return this.request<MenuItem[]>('/api/v1/merchant/menus/items/');
  }

  async uploadMenuItemImage(file: File) {
    const formData = new FormData();
    formData.append('image', file);
    return this.request<{ url: string; path: string; filename: string; message: string }>(
      '/api/v1/merchant/menus/items/upload-image/',
      {
        method: 'POST',
        body: formData,
      }
    );
  }

  async createMenuItem(data: Partial<MenuItem> | FormData) {
    return this.request<MenuItem>('/api/v1/merchant/menus/items/', {
      method: 'POST',
      body: data instanceof FormData ? data : JSON.stringify(data),
    });
  }

  async updateMenuItem(id: string, data: Partial<MenuItem> | FormData) {
    return this.request<MenuItem>(`/api/v1/merchant/menus/items/${id}/`, {
      method: 'PATCH',
      body: data instanceof FormData ? data : JSON.stringify(data),
    });
  }

  async deleteMenuItem(id: string) {
    return this.request<unknown>(`/api/v1/merchant/menus/items/${id}/`, {
      method: 'DELETE',
    });
  }

  async toggleItemAvailability(itemId: string) {
    return this.request<{ item_id?: string; is_available: boolean; message: string }>(
      `/api/v1/merchant/menus/items/${itemId}/toggle-availability/`,
      {
        method: 'POST',
      }
    );
  }

  async quickUpdateStock(itemId: string, data: { stock_quantity?: number; is_stock_tracked?: boolean }) {
    return this.request<import('../types').MenuItem>(
      `/api/v1/merchant/menus/items/${itemId}/stock/`,
      {
        method: 'PATCH',
        body: JSON.stringify(data),
      }
    );
  }

  async getModifierGroups() {
    return this.request<import('../types').MerchantModifierGroup[]>(
      '/api/v1/merchant/menus/modifier-groups/'
    );
  }

  async createModifierGroup(data: {
    name: string;
    is_required?: boolean;
    max_selections?: number;
    sort_order?: number;
    category_ids?: string[];
    item_ids?: string[];
    modifiers: Array<{ id?: string; name: string; price_delta: number; is_available?: boolean; sort_order?: number }>;
  }) {
    return this.request<import('../types').MerchantModifierGroup>(
      '/api/v1/merchant/menus/modifier-groups/',
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    );
  }

  async updateModifierGroup(
    groupId: string,
    data: Partial<{
      name: string;
      is_required: boolean;
      max_selections: number;
      sort_order: number;
      category_ids: string[];
      item_ids: string[];
      modifiers: Array<{ id?: string; name: string; price_delta: number; is_available?: boolean; sort_order?: number }>;
    }>
  ) {
    return this.request<import('../types').MerchantModifierGroup>(
      `/api/v1/merchant/menus/modifier-groups/${groupId}/`,
      {
        method: 'PATCH',
        body: JSON.stringify(data),
      }
    );
  }

  async deleteModifierGroup(groupId: string) {
    return this.request<void>(`/api/v1/merchant/menus/modifier-groups/${groupId}/`, {
      method: 'DELETE',
    });
  }

  async toggleModifierAvailability(groupId: string, modifierId: string) {
    return this.request<{ modifier_id: string; is_available: boolean; message: string }>(
      `/api/v1/merchant/menus/modifier-groups/${groupId}/toggle-modifier/${modifierId}/`,
      {
        method: 'POST',
      }
    );
  }

  async updateCategoryModifiers(categoryId: string, modifierGroupIds: string[]) {
    return this.request<import('../types').MenuCategory>(
      `/api/v1/merchant/menus/categories/${categoryId}/modifiers/`,
      {
        method: 'PATCH',
        body: JSON.stringify({ modifier_group_ids: modifierGroupIds }),
      }
    );
  }

  async updateItemModifiers(itemId: string, modifierGroupIds: string[]) {
    return this.request<import('../types').MenuItem>(
      `/api/v1/merchant/menus/items/${itemId}/modifiers/`,
      {
        method: 'PATCH',
        body: JSON.stringify({ modifier_group_ids: modifierGroupIds }),
      }
    );
  }

  // --- Support Tickets ---
  async getSupportTickets(status?: string) {
    const query = status ? `?status=${status}` : '';
    return this.request<SupportTicket[]>(`/api/v1/support/tickets/${query}`);
  }

  async getTicketDetail(ticketId: string) {
    return this.request<SupportTicket>(`/api/v1/support/tickets/${ticketId}/`);
  }

  async createSupportTicket(formData: FormData | object) {
    const isFormData = typeof FormData !== 'undefined' && formData instanceof FormData;
    return this.request<SupportTicket>('/api/v1/support/tickets/', {
      method: 'POST',
      body: isFormData ? formData : JSON.stringify(formData),
    });
  }

  async sendTicketMessage(ticketId: string, formData: FormData | object) {
    const isFormData = typeof FormData !== 'undefined' && formData instanceof FormData;
    return this.request<TicketMessage>(`/api/v1/support/tickets/${ticketId}/messages/`, {
      method: 'POST',
      body: isFormData ? formData : JSON.stringify(formData),
    });
  }

  async markSupportTicketRead(ticketId: string) {
    return this.request<{ status?: string }>(`/api/v1/support/tickets/${ticketId}/mark-read/`, {
      method: 'POST',
    });
  }

  async closeSupportTicket(ticketId: string) {
    return this.request<SupportTicket>(`/api/v1/support/tickets/${ticketId}/status/`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'CLOSED' }),
    });
  }

  // --- Promotions & Coupons ---
  async getCoupons() {
    return this.request<Coupon[]>('/api/v1/merchant/promotions/coupons/');
  }

  async createCoupon(data: {
    code: string;
    discount_type: 'PERCENT' | 'FLAT' | 'FREE_DELIVERY';
    discount_value: number;
    min_order_amount: number;
    max_discount_amount?: number | null;
    first_order_only?: boolean;
    exclude_discounted_items?: boolean;
    valid_from?: string;
    valid_to: string;
    max_usage_per_user?: number;
    total_usage_limit?: number | null;
  }) {
    return this.request<Coupon>('/api/v1/merchant/promotions/coupons/', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async toggleCoupon(id: string) {
    return this.request<{ id: string; code: string; is_active: boolean; message: string }>(
      `/api/v1/merchant/promotions/coupons/${id}/toggle/`,
      { method: 'POST' }
    );
  }

  public get client() {
    return this;
  }

  public async get<T = any>(endpoint: string, headers?: Record<string, string>) {
    return this.request<T>(endpoint, { method: 'GET', ...(headers ? { headers } : {}) });
  }

  public async registerPartner(formData: FormData) {
    return this.request<{
      message: string;
      user_id: string;
      store_id: string;
      restaurant_id: string;
      store_name: string;
      business_kind: 'COMMERCIAL_STORE' | 'HOME_BASED';
      approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
      pending_token: string;
      detected_zone?: { id: string; name: string; city: string } | null;
      is_pending_approval: boolean;
    }>('/api/v1/auth/partner-register/', {
      method: 'POST',
      body: formData,
    });
  }

  public async checkPartnerStatus(pendingToken: string) {
    return this.request<{
      user_id: string;
      store_id: string;
      store_name: string;
      business_kind: 'COMMERCIAL_STORE' | 'HOME_BASED';
      is_active: boolean;
      approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
      rejection_reason: string;
      status: string;
      message: string;
      access?: string;
      refresh?: string;
      user?: any;
    }>('/api/v1/auth/partner/check-status/', {
      method: 'GET',
      headers: { 'X-Pending-Token': pendingToken },
    });
  }

  public async getSectors() {
    return this.request<{
      sectors: Array<{
        id: string;
        code: string;
        name: string;
        short_title?: string;
        icon_name?: string;
        image?: string | null;
      }>;
    }>('/api/v1/customer/restaurants/sectors/');
  }

  public async getDeliveryZones() {
    return this.request<{
      zones: Array<{
        id: string;
        name: string;
        city: string;
        polygon_coordinates?: number[][];
        center?: { latitude: number; longitude: number } | null;
      }>;
    }>('/api/v1/customer/restaurants/zones/');
  }

  public async detectZone(lat: number, lng: number) {
    return this.request<{
      matched_zone?: { id: string; name: string; city: string; polygon_coordinates?: number[][]; center?: { latitude: number; longitude: number } | null } | null;
      zones?: Array<{ id: string; name: string; city: string; polygon_coordinates?: number[][]; center?: { latitude: number; longitude: number } | null }>;
    }>(`/api/v1/customer/restaurants/zones/detect/?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`);
  }

  public async reverseGeocode(lat: number, lng: number) {
    return this.request<{ display_name?: string }>(
      `/api/v1/auth/reverse-geocode/?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
    );
  }

  public async registerPushDevice(token: string, deviceName: string, pendingToken?: string) {
    return this.request<{ status: string; platform: string }>('/api/v1/notifications/register-device/', {
      method: 'POST',
      headers: pendingToken ? { 'X-Pending-Token': pendingToken } : undefined,
      body: JSON.stringify({
        token,
        platform: 'web',
        device_name: deviceName,
        ...(pendingToken ? { pending_token: pendingToken } : {}),
      }),
    });
  }

  public async unregisterPushDevice(token?: string) {
    return this.request<{ status: string }>('/api/v1/notifications/unregister-device/', {
      method: 'POST',
      body: JSON.stringify({ token: token || '' }),
    });
  }

  // --- Merchant Accounting & Invoices ---
  async getMerchantInvoices(statusFilter?: string) {
    const qs = statusFilter && statusFilter !== 'ALL' ? `?status=${encodeURIComponent(statusFilter)}` : '';
    return this.request<{
      invoices: VendorInvoiceItem[];
      summary: {
        total_due_from_vendor: number;
        total_payable_to_vendor: number;
        total_paid: number;
        pending_count: number;
      };
      platform_finance: PlatformFinanceInfo;
    }>(`/api/v1/merchant/invoices/${qs}`);
  }

  async getMerchantInvoiceDetail(invoiceId: string) {
    return this.request<{ invoice: VendorInvoiceItem; platform_finance: PlatformFinanceInfo }>(
      `/api/v1/merchant/invoices/${invoiceId}/`
    );
  }

  async submitInvoicePayment(invoiceId: string, formData: FormData | Record<string, any>) {
    const isFormData = typeof FormData !== 'undefined' && formData instanceof FormData;
    return this.request<{ message: string; invoice: VendorInvoiceItem }>(
      `/api/v1/merchant/invoices/${invoiceId}/submit-payment/`,
      {
        method: 'POST',
        body: isFormData ? formData : JSON.stringify(formData),
      }
    );
  }

  // --- Agency Manager Onboarding & Isolated Portal ---
  async registerAgency(payload: {
    agency_name: string;
    contact_person: string;
    phone_number: string;
    username: string;
    password: string;
    city_area?: string;
    notes?: string;
  }) {
    return this.request<{
      message: string;
      user: import('../types').User;
      user_id: string;
      agency_id: string;
      agency_name: string;
      approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
      pending_token: string;
      is_pending_approval: boolean;
    }>('/api/v1/auth/agency-register/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async checkAgencyStatus(pendingToken: string) {
    return this.request<{
      user_id: string;
      agency_id: string;
      agency_name: string;
      is_active: boolean;
      approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
      rejection_reason?: string;
      access?: string;
      refresh?: string;
      user?: import('../types').User;
    }>(`/api/v1/auth/agency/check-status/?pending_token=${encodeURIComponent(pendingToken)}`, {
      method: 'GET',
      headers: { 'X-Pending-Token': pendingToken },
    });
  }

  async getAgencyDashboard() {
    return this.request<import('../types').AgencyDashboardData>('/api/v1/agency/dashboard/');
  }

  async addAgencyCaptain(payload: {
    name?: string;
    phone_number: string;
    password?: string;
    vehicle_type?: 'MOTORCYCLE' | 'CAR' | 'BICYCLE';
    license_plate?: string;
  }) {
    return this.request<{
      message: string;
      captain: import('../types').PartnerCaptain;
      credentials?: { username: string; phone_number: string; password?: string };
    }>('/api/v1/agency/captains/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateAgencyCaptain(
    profileId: string,
    payload: {
      name?: string;
      vehicle_type?: string;
      license_plate?: string;
      password?: string;
      is_active?: boolean;
    }
  ) {
    return this.request<{ message: string; captain: import('../types').PartnerCaptain }>(
      `/api/v1/agency/captains/${profileId}/`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  }

  async removeAgencyCaptain(profileId: string) {
    return this.request<{ message: string }>(`/api/v1/agency/captains/${profileId}/`, {
      method: 'DELETE',
    });
  }

  async reassignAgencyTrip(tripId: string, driverProfileId: string, reason?: string) {
    return this.request<{
      message: string;
      trip: import('../types').FleetActiveTripBrief;
    }>(`/api/v1/agency/trips/${tripId}/reassign/`, {
      method: 'POST',
      body: JSON.stringify({
        driver_profile_id: driverProfileId,
        reason: reason || '',
      }),
    });
  }

  async updateAgencyPayoutSettings(payoutBankDetails: string) {
    return this.request<{ message: string; payout_bank_details: string }>(
      '/api/v1/agency/payout-settings/',
      {
        method: 'PATCH',
        body: JSON.stringify({ payout_bank_details: payoutBankDetails }),
      }
    );
  }

  async requestAgencySettlement(formData: FormData) {
    return this.request<{
      message: string;
      settlement: import('../types').AgencySettlementInvoice;
    }>('/api/v1/agency/settlements/request/', {
      method: 'POST',
      body: formData,
    });
  }

  async submitAgencySettlementPayment(settlementId: string, formData: FormData) {
    return this.request<{
      message: string;
      settlement: import('../types').AgencySettlementInvoice;
    }>(`/api/v1/agency/settlements/${settlementId}/submit-payment/`, {
      method: 'POST',
      body: formData,
    });
  }

  // --- Merchant Own-Fleet Management ---
  async getMerchantFleet() {
    return this.request<{
      delivery_mode: string;
      max_orders_per_captain?: number;
      tracking_channel?: string;
      store?: {
        id: string;
        name: string;
        latitude: number | null;
        longitude: number | null;
      };
      captains: import('../types').PartnerCaptain[];
      active_orders: import('../types').MerchantFleetActiveOrder[];
    }>('/api/v1/merchant/orders/store-captains/');
  }

  async addMerchantCaptain(payload: {
    name?: string;
    phone_number: string;
    password?: string;
    vehicle_type?: 'MOTORCYCLE' | 'CAR' | 'BICYCLE';
    license_plate?: string;
  }) {
    return this.request<{
      message: string;
      captain: import('../types').PartnerCaptain;
      credentials?: { username: string; phone_number: string; password?: string };
    }>('/api/v1/merchant/orders/store-captains/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateMerchantCaptain(
    profileId: string,
    payload: {
      name?: string;
      vehicle_type?: string;
      license_plate?: string;
      password?: string;
      is_active?: boolean;
    }
  ) {
    return this.request<{ message: string; captain: import('../types').PartnerCaptain }>(
      `/api/v1/merchant/orders/store-captains/${profileId}/`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  }

  async removeMerchantCaptain(profileId: string) {
    return this.request<{ message: string }>(`/api/v1/merchant/orders/store-captains/${profileId}/`, {
      method: 'DELETE',
    });
  }

  async assignOrderToOwnCaptain(
    orderId: string,
    driverProfileId: string,
    opts?: { force_after_pickup?: boolean; reason?: string }
  ) {
    return this.request<{
      message: string;
      trip_id: string;
      batch_id?: string | null;
      total_active_on_captain?: number;
      warning?: string | null;
    }>(`/api/v1/merchant/orders/${orderId}/assign-own-captain/`, {
      method: 'POST',
      body: JSON.stringify({
        driver_profile_id: driverProfileId,
        force_after_pickup: Boolean(opts?.force_after_pickup),
        reason: opts?.reason || '',
      }),
    });
  }

  async batchAssignOwnFleetOrders(payload: {
    order_ids: string[];
    driver_profile_id: string;
    force_after_pickup?: boolean;
    reason?: string;
  }) {
    return this.request<{
      message: string;
      trip_id: string;
      trip_ids: string[];
      batch_id?: string | null;
      total_active_on_captain?: number;
      warning?: string | null;
    }>('/api/v1/merchant/orders/assign-own-fleet/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async unassignOwnFleetOrder(
    orderId: string,
    opts?: { force_after_pickup?: boolean; reason?: string }
  ) {
    return this.request<{ message: string }>(
      `/api/v1/merchant/orders/${orderId}/unassign-own-captain/`,
      {
        method: 'POST',
        body: JSON.stringify({
          force_after_pickup: Boolean(opts?.force_after_pickup),
          reason: opts?.reason || '',
        }),
      }
    );
  }
}

export const api = new ApiClient();
