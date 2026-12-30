import type {
  FleetStats,
  DriverRadarItem,
  LiveOrderItem,
  CashReconciliationData,
  DriverRosterItem,
  User,
  SupervisorMember,
  AuditLogEntry,
  PendingApprovalItem,
  DeliveryZoneItem,
  OpsAnalyticsData,
  ZonePricingItem,
  ZonePricingListResponse,
  VendorInvoiceItem,
  PlatformFinanceInfo,
  SupervisorStoresListResponse,
  SupervisorStoresAnalyticsResponse,
  SupervisorStoreDetailResponse,
  SupervisorDriverDetailResponse,
  SupervisorCouponsResponse,
  SupervisorCouponItem,
  SupervisorOffersResponse,
  SupervisorOfferItem,
  SupervisorBannersResponse,
  SupervisorBannerItem,
  SupervisorPushBroadcastsResponse,
  SupervisorPushCampaignItem,
  SupervisorPushUserOption,
} from '../types';

export interface DispatchSettingsData {
  dispatch_mode: 'SINGLE' | 'SMART_BATCH' | 'MANUAL_ONLY';
  batch_scope: 'SAME_STORE' | 'NEARBY_STORES';
  max_orders_per_driver: number;
  max_pickup_distance_km: number;
  max_detour_km: number;
  max_detour_minutes: number;
  max_prep_gap_minutes: number;
  extra_drop_bonus: string;
  allow_supervisor_multi_assign: boolean;
  auto_batch_on_surge: boolean;
  cod_max_ceiling?: string;
  dispatch_config_version?: number;
  effective_mode?: 'SINGLE' | 'SMART_BATCH' | 'MANUAL_ONLY';
  effective_max_orders?: number;
  surge_batch_active?: boolean;
}

function resolveApiBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname } = window.location;
    if (protocol === 'https:' && hostname.endsWith('.nip.io')) {
      const apiHost = hostname.replace(/^supervisor-nawlny\./, 'api-nawlny.');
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
}

export const API_BASE_URL = resolveApiBaseUrl();

const ALLOWED_SUPERVISOR_ROLES = new Set(['SUPERVISOR', 'OPS_MANAGER', 'ADMIN']);

export function isAllowedSupervisorUser(user?: User | null): boolean {
  if (!user) return false;
  return ALLOWED_SUPERVISOR_ROLES.has(user.role) || Boolean(user.is_superuser || user.is_staff);
}

export function normalizeMediaUrl(url?: string | null): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return trimmed;
  }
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
  const base = API_BASE_URL.replace(/\/+$/, '');
  return `${base}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
}

class SupervisorApiClient {
  private token: string | null = typeof window !== 'undefined' ? localStorage.getItem('supervisor_token') : null;
  private refreshToken: string | null = typeof window !== 'undefined' ? localStorage.getItem('supervisor_refresh_token') : null;
  private isRefreshing = false;
  private failedQueue: Array<{
    resolve: (token: string) => void;
    reject: (err: any) => void;
  }> = [];

  public setToken(token: string | null, refreshToken?: string | null) {
    this.token = token;
    if (token) {
      localStorage.setItem('supervisor_token', token);
      if (refreshToken) {
        this.refreshToken = refreshToken;
        localStorage.setItem('supervisor_refresh_token', refreshToken);
      }
    } else {
      this.refreshToken = null;
      localStorage.removeItem('supervisor_token');
      localStorage.removeItem('supervisor_refresh_token');
    }
  }

  public getToken(): string | null {
    return this.token;
  }

  public getRefreshToken(): string | null {
    return this.refreshToken || (typeof window !== 'undefined' ? localStorage.getItem('supervisor_refresh_token') : null);
  }

  public getCurrentUser(): User | null {
    if (!this.getToken()) return null;
    try {
      const stored = typeof window !== 'undefined' ? localStorage.getItem('supervisor_user') : null;
      if (!stored) return null;
      const parsed = JSON.parse(stored) as User;
      if (!isAllowedSupervisorUser(parsed)) {
        this.logout();
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  public async refreshProfile(): Promise<User | null> {
    if (!this.getToken()) return null;
    const res = await this.request<User>('/api/v1/auth/me/');
    if (res.data && isAllowedSupervisorUser(res.data)) {
      try {
        localStorage.setItem('supervisor_user', JSON.stringify(res.data));
      } catch {
        // ignore storage quota errors
      }
      return res.data;
    }
    return null;
  }

  private processQueue(error: any, token: string | null = null) {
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
      endpoint.includes('/api/v1/auth/token/refresh/') ||
      endpoint.includes('/api/v1/auth/register/')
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
    retries: number = 2,
    isRetry: boolean = false
  ): Promise<{ data: T | null; error: string | null; status: number }> {
    const method = (options.method || 'GET').toUpperCase();
    const effectiveRetries = method === 'GET' || method === 'HEAD' ? retries : 0;
    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(!isFormData ? { 'Content-Type': 'application/json' } : {}),
      ...((options.headers as Record<string, string>) || {}),
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    try {
      const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
      const res = await fetch(url, { ...options, headers });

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
            return this.request<T>(endpoint, { ...options, headers: retryHeaders }, 0, true);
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
          return this.request<T>(endpoint, { ...options, headers: retryHeaders }, 0, true);
        } else {
          this.logout(true);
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

      // If server is temporarily restarting (502/503/504), retry idempotent GET/HEAD only
      if ((res.status === 502 || res.status === 503 || res.status === 504) && effectiveRetries > 0) {
        await new Promise((r) => setTimeout(r, 600));
        return this.request<T>(endpoint, options, effectiveRetries - 1, isRetry);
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
          status: res.status,
        };
      }

      return { data: json as T, error: null, status: res.status };
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { data: null, error: null, status: 0 };
      }
      if (effectiveRetries > 0) {
        await new Promise((r) => setTimeout(r, 600));
        return this.request<T>(endpoint, options, effectiveRetries - 1, isRetry);
      }
      return {
        data: null,
        error: err.message || 'تعذر الاتصال بالخادم، يرجى التأكد من تشغيل الخادم',
        status: 0,
      };
    }
  }

  // Auth
  async login(credentials: { username: string; password: string }) {
    const res = await this.request<{ access: string; refresh: string; user?: User }>('/api/v1/auth/login/', {
      method: 'POST',
      body: JSON.stringify({ ...credentials, portal: 'supervisor' }),
    });
    if (res.data?.access && isAllowedSupervisorUser(res.data.user)) {
      this.setToken(res.data.access, res.data.refresh);
      localStorage.setItem('supervisor_user', JSON.stringify(res.data.user));
    }
    return res;
  }

  logout(skipRemote: boolean = false) {
    const access = this.token;
    const refresh = this.refreshToken || (typeof window !== 'undefined' ? localStorage.getItem('supervisor_refresh_token') : null);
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
    localStorage.removeItem('supervisor_user');
  }

  // Dashboard Overview KPIs
  async getStats() {
    return this.request<FleetStats>('/api/v1/supervisor/stats/');
  }

  // Driver Radar / Map
  async getRadar(onlineOnly: boolean = false) {
    const q = onlineOnly ? '?online_only=true' : '';
    return this.request<{ count: number; cod_max_ceiling: number; drivers: DriverRadarItem[] }>(
      `/api/v1/supervisor/radar/${q}`
    );
  }

  // Live Orders Dispatch
  async getLiveOrders(statusFilter?: string, unassignedOnly: boolean = false, storeTypeFilter?: string) {
    const params = new URLSearchParams();
    if (statusFilter && statusFilter !== 'ALL') params.set('status', statusFilter);
    if (unassignedOnly) params.set('unassigned', 'true');
    if (storeTypeFilter && storeTypeFilter !== 'ALL') params.set('store_type', storeTypeFilter);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<{ count: number; orders: LiveOrderItem[] }>(`/api/v1/supervisor/dispatch/orders/${qs}`);
  }

  // Manual Dispatch Action (supports single OR multi-order batched assignment & preview)
  async assignOrder(data: {
    order_id?: string;
    order_ids?: string[];
    driver_id?: string;
    driver_ids?: string[];
    mode: 'offer' | 'direct';
    timeout_seconds?: number;
    preview?: boolean;
  }) {
    return this.request<{
      message?: string;
      mode?: string;
      order_number?: string;
      orders_count?: number;
      batch_id?: string | null;
      driver_name?: string;
      trip_id?: string;
      status?: string;
      offers_sent?: number;
      preview?: boolean;
      detour_km?: number;
      detour_minutes?: number;
      estimated_driver_earnings?: string;
      extra_drop_bonus?: string;
      projected_cod?: string | null;
      cod_max_ceiling?: string;
      cod_warning?: string | null;
      stops?: Array<{
        order_id: string;
        order_number: string;
        restaurant_name: string;
        pickup_sequence: number;
        delivery_sequence: number;
      }>;
    }>('/api/v1/supervisor/dispatch/assign/', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Global Delivery Dispatch & Smart Batching Settings (Admin & Supervisor)
  async getDispatchSettings() {
    return this.request<DispatchSettingsData>('/api/v1/supervisor/dispatch/settings/');
  }

  async updateDispatchSettings(patch: Partial<DispatchSettingsData>) {
    return this.request<DispatchSettingsData & { message: string }>('/api/v1/supervisor/dispatch/settings/', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  // Cash Reconciliation
  async getCashReconciliation() {
    return this.request<CashReconciliationData>('/api/v1/supervisor/cash/reconciliation/');
  }

  // Settle Cash
  async recordSettlement(driver_id: string, amount?: number | string, notes?: string) {
    return this.request<{
      message: string;
      settlement_id: string;
      amount: number;
      balance_before: number;
      balance_after: number;
      driver_name: string;
      created_at: string;
    }>('/api/v1/supervisor/cash/settle/', {
      method: 'POST',
      body: JSON.stringify({ driver_id, amount, notes }),
    });
  }

  async decidePayout(payoutId: string, action: 'approve' | 'reject', reason?: string) {
    return this.request<{
      message: string;
      payout_id: string;
      status: string;
      wallet_balance?: number;
    }>(`/api/v1/supervisor/cash/payouts/${payoutId}/action/`, {
      method: 'POST',
      body: JSON.stringify({ action, reason }),
    });
  }

  // Drivers Roster
  async getDriversRoster(statusFilter: string = 'all', search: string = '') {
    const params = new URLSearchParams();
    if (statusFilter && statusFilter !== 'all') params.set('status', statusFilter);
    if (search) params.set('search', search);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<{ count: number; drivers: DriverRosterItem[] }>(`/api/v1/supervisor/drivers/${qs}`);
  }

  // Driver Action (Approve, Reject, Deactivate, Suspend, Unsuspend, Toggle Online, Toggle Busy, Schedule Delete 30d, Cancel Delete)
  async driverAction(
    driver_id: string,
    action: 'approve' | 'reject' | 'deactivate' | 'suspend' | 'unsuspend' | 'toggle_approve' | 'toggle_online' | 'toggle_busy' | 'lock_shift_today' | 'unlock_shift' | 'delete_account' | 'cancel_delete',
    reason?: string
  ) {
    return this.request<{
      message: string;
      driver_id: string;
      is_active?: boolean;
      approval_status?: string;
      rejection_reason?: string;
      is_suspended?: boolean;
      pending_suspension?: boolean;
      deferred?: boolean;
      suspension_type?: string;
      suspended_until?: string | null;
      is_online?: boolean;
      is_busy?: boolean;
      deleted?: boolean;
      scheduled?: boolean;
      grace_days?: number;
      scheduled_deletion_at?: string;
    }>(`/api/v1/supervisor/drivers/${driver_id}/action/`, {
      method: 'POST',
      body: JSON.stringify({ action, ...(reason ? { reason } : {}) }),
    });
  }

  async suspendDriver(
    driver_id: string,
    payload: {
      suspension_type: 'TEMPORARY' | 'INDEFINITE' | 'PERMANENT';
      reason: string;
      duration_preset?: string;
      suspended_until?: string;
      duration_hours?: number;
    }
  ) {
    return this.request<{
      message: string;
      driver_id: string;
      is_active?: boolean;
      deferred?: boolean;
      is_suspended?: boolean;
      pending_suspension?: boolean;
      suspension_type?: string;
      suspended_until?: string | null;
      suspension_reason?: string;
    }>(`/api/v1/supervisor/drivers/${driver_id}/action/`, {
      method: 'POST',
      body: JSON.stringify({ action: 'suspend', ...payload }),
    });
  }

  // Ops Manager Methods (Nawlny Operations Suite)

  // Team of Supervisors
  async getSupervisors(roleFilter: string = 'all', search: string = '') {
    const params = new URLSearchParams();
    if (roleFilter && roleFilter !== 'all') params.set('role', roleFilter);
    if (search) params.set('search', search);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<{ count: number; members: SupervisorMember[] }>(`/api/v1/supervisor/ops/team/${qs}`);
  }

  async createSupervisor(data: {
    username: string;
    password: string;
    email?: string;
    phone_number?: string;
    first_name?: string;
    last_name?: string;
    role: 'SUPERVISOR' | 'OPS_MANAGER';
    zone_ids?: string[];
  }) {
    return this.request<{
      message: string;
      id: string;
      username: string;
      role: string;
      role_display: string;
    }>('/api/v1/supervisor/ops/team/', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateSupervisor(
    userId: string,
    data: {
      is_active?: boolean;
      role?: string;
      password?: string;
      first_name?: string;
      last_name?: string;
      phone_number?: string;
      zone_ids?: string[];
    }
  ) {
    return this.request<{
      message: string;
      id: string;
      is_active: boolean;
      role: string;
    }>(`/api/v1/supervisor/ops/team/${userId}/`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  // Audit Logs
  async getAuditLogs(params?: {
    action_type?: string;
    actor_id?: string;
    search?: string;
    limit?: number;
    page?: number;
    page_size?: number;
  }) {
    const qp = new URLSearchParams();
    if (params?.action_type && params.action_type !== 'ALL') qp.set('action_type', params.action_type);
    if (params?.actor_id) qp.set('actor_id', params.actor_id);
    if (params?.search) qp.set('search', params.search);
    if (params?.limit) qp.set('limit', String(params.limit));
    if (params?.page) qp.set('page', String(params.page));
    if (params?.page_size) qp.set('page_size', String(params.page_size));
    const qs = qp.toString() ? `?${qp.toString()}` : '';
    return this.request<{
      count: number;
      total_count?: number;
      page?: number;
      page_size?: number;
      has_next?: boolean;
      action_types: Array<{ value: string; label: string }>;
      logs: AuditLogEntry[];
    }>(`/api/v1/supervisor/ops/audit-log/${qs}`);
  }

  // Pending Approvals (Graduated Cash limits)
  async getPendingApprovals() {
    return this.request<{ count: number; pending_approvals: PendingApprovalItem[] }>(
      '/api/v1/supervisor/ops/approvals/'
    );
  }

  async reviewPendingApproval(settlementId: string, action: 'approve' | 'reject', reason?: string) {
    return this.request<{
      message: string;
      settlement_id: string;
      status: string;
      balance_after?: number;
    }>(`/api/v1/supervisor/ops/approvals/${settlementId}/`, {
      method: 'POST',
      body: JSON.stringify({ action, reason }),
    });
  }

  // Ops Analytics & KPIs
  async getOpsAnalytics() {
    return this.request<OpsAnalyticsData>('/api/v1/supervisor/ops/analytics/');
  }

  // Operational Zones
  async getDeliveryZones() {
    return this.request<{ count: number; zones: DeliveryZoneItem[] }>('/api/v1/supervisor/ops/zones/');
  }

  async getZonePricing() {
    return this.request<ZonePricingListResponse>('/api/v1/supervisor/pricing/zones/');
  }

  async createZonePricing(
    payload: Partial<
      Omit<
        ZonePricingItem,
        'id' | 'stores_count' | 'orders_count' | 'operational_zone_id' | 'operational_zone_code' | 'operational_zone_drivers_count'
      >
    > & { name: string; city: string; currency: string; auto_assign_stores?: boolean },
  ) {
    return this.request<{ message: string; zone: ZonePricingItem; linked_stores_count: number }>(
      '/api/v1/supervisor/pricing/zones/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  }

  async updateZonePricing(
    payload: { zone_id: string } & Partial<
      Omit<
        ZonePricingItem,
        'id' | 'stores_count' | 'orders_count' | 'operational_zone_id' | 'operational_zone_code' | 'operational_zone_drivers_count'
      >
    >,
  ) {
    return this.request<{ message: string; zone: ZonePricingItem }>('/api/v1/supervisor/pricing/zones/', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async deleteZonePricing(zoneId: string) {
    return this.request<{ message?: string; can_disable?: boolean; stores_count?: number; orders_count?: number }>(
      `/api/v1/supervisor/pricing/zones/${zoneId}/`,
      { method: 'DELETE' },
    );
  }

  async syncZoneStores(zoneId: string, removeOutside = false) {
    return this.request<{
      message: string;
      matched_count: number;
      added_count: number;
      removed_count: number;
      stores_count: number;
      matched_store_ids: string[];
    }>(`/api/v1/supervisor/pricing/zones/${zoneId}/sync-stores/`, {
      method: 'POST',
      body: JSON.stringify({ remove_outside: removeOutside }),
    });
  }

  async createDeliveryZone(data: {
    name: string;
    code: string;
    city: string;
    center_latitude: number;
    center_longitude: number;
    radius_km?: number;
    supervisor_ids?: string[];
  }) {
    return this.request<{
      message: string;
      id: string;
      name: string;
      code: string;
    }>('/api/v1/supervisor/ops/zones/', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  public get client() {
    return this;
  }

  public async get<T = any>(endpoint: string) {
    return this.request<T>(endpoint, { method: 'GET' });
  }

  async getSupportTickets(params?: { status?: string; category?: string }) {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.category) qs.set('category', params.category);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<any[]>(`/api/v1/support/tickets/${query}`);
  }

  async getSupportTicketDetail(ticketId: string) {
    return this.request<any>(`/api/v1/support/tickets/${ticketId}/`);
  }

  async sendSupportMessage(ticketId: string, payload: FormData | { message_text: string }) {
    const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData;
    return this.request<any>(`/api/v1/support/tickets/${ticketId}/messages/`, {
      method: 'POST',
      body: isFormData ? payload : JSON.stringify(payload),
    });
  }

  async updateSupportTicketStatus(ticketId: string, newStatus: string) {
    return this.request<any>(`/api/v1/support/tickets/${ticketId}/status/`, {
      method: 'PATCH',
      body: JSON.stringify({ status: newStatus }),
    });
  }

  async markSupportTicketRead(ticketId: string) {
    return this.request<any>(`/api/v1/support/tickets/${ticketId}/mark-read/`, {
      method: 'POST',
    });
  }

  async getSettlementRoutes() {
    return this.request<{ active_routes: any[]; recent_settlements: any[] }>('/api/v1/supervisor/settlement-routes/');
  }

  async createTicketReturn(
    ticketId: string,
    payload: {
      return_type: 'REFUND_ONLY' | 'PHYSICAL_RETURN';
      liability: 'MERCHANT' | 'DRIVER' | 'PLATFORM';
      refund_amount: number | string;
      reason?: string;
      driver_id?: string;
    }
  ) {
    return this.request<any>(`/api/v1/support/tickets/${ticketId}/create-return/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async assignReturnDriver(returnId: string, driverId: string) {
    return this.request<any>(`/api/v1/supervisor/returns/${returnId}/assign-driver/`, {
      method: 'POST',
      body: JSON.stringify({ driver_id: driverId }),
    });
  }

  async getOrders(params?: {
    q?: string;
    status?: string;
    payment_method?: string;
    has_return?: string;
    date_from?: string;
    date_to?: string;
  }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.payment_method && params.payment_method !== 'ALL') qs.set('payment_method', params.payment_method);
    if (params?.has_return && params.has_return !== 'ALL') qs.set('has_return', params.has_return);
    if (params?.date_from) qs.set('date_from', params.date_from);
    if (params?.date_to) qs.set('date_to', params.date_to);
    const query = qs.toString();
    return this.request<{ count: number; orders: any[] }>(
      `/api/v1/supervisor/orders/${query ? `?${query}` : ''}`
    );
  }

  async getOrderDetail(orderId: string) {
    return this.request<{ order: any }>(`/api/v1/supervisor/orders/${orderId}/`);
  }

  async toggleLargeOrder(orderId: string, isLargeOrder: boolean, requiredAssistants = 1) {
    return this.request<{ order_id: string; is_large_order: boolean; required_assistants: number }>(
      `/api/v1/supervisor/orders/${orderId}/toggle-large/`,
      {
        method: 'POST',
        body: JSON.stringify({ is_large_order: isLargeOrder, required_assistants: requiredAssistants }),
      }
    );
  }

  async assignTripTeam(
    tripId: string,
    payload: { leader_id?: string; assistant_ids?: string[]; remove_assistant_id?: string }
  ) {
    return this.request<{ message: string }>(`/api/v1/supervisor/trips/${tripId}/assign-team/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async reviewAssistanceRequest(
    reqId: string,
    payload: { action: 'APPROVE' | 'REJECT'; approved_count?: number; review_note?: string }
  ) {
    return this.request<{ message: string; status: string; approved_count?: number }>(
      `/api/v1/supervisor/assistance-requests/${reqId}/review/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  async createOrderReturn(
    orderId: string,
    payload: {
      return_type?: 'REFUND_ONLY' | 'PHYSICAL_RETURN';
      liability: 'MERCHANT' | 'DRIVER' | 'PLATFORM';
      refund_amount: number | string;
      driver_earnings?: number | string;
      reason?: string;
      driver_id?: string;
    }
  ) {
    return this.request<any>(`/api/v1/supervisor/orders/${orderId}/create-return/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async registerPushDevice(token: string, deviceName: string) {
    return this.request<{ status: string; platform: string }>('/api/v1/notifications/register-device/', {
      method: 'POST',
      body: JSON.stringify({
        token,
        platform: 'web',
        device_name: deviceName,
      }),
    });
  }

  async unregisterPushDevice(token?: string) {
    return this.request<{ status: string }>('/api/v1/notifications/unregister-device/', {
      method: 'POST',
      body: JSON.stringify({ token: token || '' }),
    });
  }

  // --- Vendor Accounting & Invoices ---
  async getInvoices(params?: { status?: string; direction?: string; restaurant_id?: string; q?: string }) {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.direction && params.direction !== 'ALL') qs.set('direction', params.direction);
    if (params?.restaurant_id && params.restaurant_id !== 'ALL') qs.set('restaurant_id', params.restaurant_id);
    if (params?.q) qs.set('q', params.q);
    const query = qs.toString();
    return this.request<{
      invoices: VendorInvoiceItem[];
      summary: {
        total_count: number;
        draft_count: number;
        under_review_count: number;
        due_from_vendors_total: number;
        payable_to_vendors_total: number;
      };
      restaurants: Array<{ id: string; name: string; commission_rate: number | null; currency: string; is_active: boolean }>;
      platform_finance: PlatformFinanceInfo;
    }>(`/api/v1/supervisor/invoices/${query ? `?${query}` : ''}`);
  }

  async generateInvoices(payload: {
    start_date: string;
    end_date: string;
    restaurant_id?: string | null;
    commission_rate?: string | number | null;
    vat_rate?: string | number | null;
    is_visible_to_merchant?: boolean;
    admin_notes?: string;
  }) {
    return this.request<{
      message: string;
      created_count: number;
      skipped_count: number;
      invoices: VendorInvoiceItem[];
    }>('/api/v1/supervisor/invoices/generate/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getInvoiceDetail(invoiceId: string) {
    return this.request<{ invoice: VendorInvoiceItem; platform_finance: PlatformFinanceInfo }>(
      `/api/v1/supervisor/invoices/${invoiceId}/`
    );
  }

  async updateDraftInvoice(
    invoiceId: string,
    payload: {
      commission_rate?: number | string;
      vat_rate?: number | string;
      is_visible_to_merchant?: boolean;
      admin_notes?: string;
    }
  ) {
    return this.request<{ message: string; invoice: VendorInvoiceItem }>(
      `/api/v1/supervisor/invoices/${invoiceId}/`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  }

  async deleteDraftInvoice(invoiceId: string) {
    return this.request<{ message: string }>(`/api/v1/supervisor/invoices/${invoiceId}/`, {
      method: 'DELETE',
    });
  }

  async addInvoiceAdjustment(invoiceId: string, payload: { title: string; amount: number | string }) {
    return this.request<{ message: string; invoice: VendorInvoiceItem }>(
      `/api/v1/supervisor/invoices/${invoiceId}/adjustments/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  async deleteInvoiceAdjustment(invoiceId: string, adjId: string) {
    return this.request<{ message: string; invoice: VendorInvoiceItem }>(
      `/api/v1/supervisor/invoices/${invoiceId}/adjustments/${adjId}/`,
      { method: 'DELETE' }
    );
  }

  async issueInvoice(invoiceId: string, isVisibleToMerchant?: boolean) {
    return this.request<{ message: string; invoice: VendorInvoiceItem }>(
      `/api/v1/supervisor/invoices/${invoiceId}/issue/`,
      {
        method: 'POST',
        body: JSON.stringify(
          isVisibleToMerchant !== undefined ? { is_visible_to_merchant: isVisibleToMerchant } : {}
        ),
      }
    );
  }

  async reviewInvoicePayment(invoiceId: string, payload: FormData | Record<string, any>) {
    const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData;
    return this.request<{ message: string; invoice: VendorInvoiceItem }>(
      `/api/v1/supervisor/invoices/${invoiceId}/review-payment/`,
      {
        method: 'POST',
        body: isFormData ? payload : JSON.stringify(payload),
      }
    );
  }

  async getPaymentSettings() {
    return this.request<{ platform_finance: PlatformFinanceInfo; can_edit: boolean }>(
      '/api/v1/supervisor/invoices/payment-settings/'
    );
  }

  async updatePaymentSettings(payload: {
    platform_instapay_name?: string;
    platform_instapay_phone?: string;
    platform_instapay_address?: string;
    platform_bank_name?: string;
    platform_bank_account?: string;
    platform_legal_name?: string;
    platform_tax_number?: string;
  }) {
    return this.request<{ message: string; platform_finance: PlatformFinanceInfo; can_edit: boolean }>(
      '/api/v1/supervisor/invoices/payment-settings/',
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  }

  async getMapSettings() {
    return this.request<{
      map_settings: {
        map_tiles_provider: 'OSM' | 'GOOGLE';
        effective_map_tiles_provider: 'OSM' | 'GOOGLE';
        routing_provider: 'OSRM' | 'GOOGLE';
        geocoding_provider: 'NOMINATIM' | 'GOOGLE';
        map_auto_fallback_to_osm: boolean;
        map_config_version: number;
        customer_show_in_app_map: boolean;
        customer_show_external_google_maps_btn: boolean;
        driver_show_in_app_map: boolean;
        driver_show_external_nav_btn: boolean;
        driver_default_nav_app: 'google' | 'waze' | 'apple';
        google_maps_client_key: string;
        has_google_server_key: boolean;
        google_maps_server_key_masked: string;
        can_edit: boolean;
        updated_at: string | null;
      };
      recent_logs?: Array<{
        id: string;
        actor_name: string;
        actor_role: string;
        details: Record<string, any>;
        created_at: string | null;
      }>;
    }>('/api/v1/supervisor/ops/map-settings/');
  }

  async updateMapSettings(payload: {
    map_tiles_provider?: 'OSM' | 'GOOGLE';
    routing_provider?: 'OSRM' | 'GOOGLE';
    geocoding_provider?: 'NOMINATIM' | 'GOOGLE';
    map_auto_fallback_to_osm?: boolean;
    customer_show_in_app_map?: boolean;
    customer_show_external_google_maps_btn?: boolean;
    driver_show_in_app_map?: boolean;
    driver_show_external_nav_btn?: boolean;
    driver_default_nav_app?: 'google' | 'waze' | 'apple';
    google_maps_client_key?: string;
    google_maps_server_key?: string;
    clear_google_server_key?: boolean;
  }) {
    return this.request<{
      message: string;
      map_settings: {
        map_tiles_provider: 'OSM' | 'GOOGLE';
        effective_map_tiles_provider: 'OSM' | 'GOOGLE';
        routing_provider: 'OSRM' | 'GOOGLE';
        geocoding_provider: 'NOMINATIM' | 'GOOGLE';
        map_auto_fallback_to_osm: boolean;
        map_config_version: number;
        customer_show_in_app_map: boolean;
        customer_show_external_google_maps_btn: boolean;
        driver_show_in_app_map: boolean;
        driver_show_external_nav_btn: boolean;
        driver_default_nav_app: 'google' | 'waze' | 'apple';
        google_maps_client_key: string;
        has_google_server_key: boolean;
        google_maps_server_key_masked: string;
        can_edit: boolean;
        updated_at: string | null;
      };
      recent_logs?: Array<{
        id: string;
        actor_name: string;
        actor_role: string;
        details: Record<string, any>;
        created_at: string | null;
      }>;
    }>('/api/v1/supervisor/ops/map-settings/', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async previewMapRoute(routing_provider?: 'OSRM' | 'GOOGLE') {
    return this.request<{
      origin: { lat: number; lng: number; label: string };
      store: { lat: number; lng: number; label: string };
      customer: { lat: number; lng: number; label: string };
      leg1: { distance_km?: number; duration_mins?: number; polyline?: string; provider?: string } | null;
      leg2: { distance_km?: number; duration_mins?: number; polyline?: string; provider?: string } | null;
      requested_provider: string;
    }>('/api/v1/supervisor/ops/map-settings/', {
      method: 'POST',
      body: JSON.stringify({
        action: 'preview_route',
        ...(routing_provider ? { routing_provider } : {}),
      }),
    });
  }

  async testGoogleMapsKey(google_maps_server_key?: string) {
    return this.request<{
      results: {
        tiles: { ok: boolean; detail: string };
        directions: { ok: boolean; detail: string };
        geocoding: { ok: boolean; detail: string };
      };
    }>('/api/v1/supervisor/ops/map-settings/', {
      method: 'POST',
      body: JSON.stringify({
        action: 'test_google',
        ...(google_maps_server_key ? { google_maps_server_key } : {}),
      }),
    });
  }

  // --- Stores Directory & Analytics ---
  async getStores(params?: {
    days?: string;
    q?: string;
    sector?: string;
    zone_id?: string;
    status?: string;
    delivery_mode?: string;
    sort_by?: string;
    page?: number;
    page_size?: number;
  }) {
    const qs = new URLSearchParams();
    if (params?.days) qs.set('days', params.days);
    if (params?.q) qs.set('q', params.q);
    if (params?.sector && params.sector !== 'ALL') qs.set('sector', params.sector);
    if (params?.zone_id && params.zone_id !== 'ALL') qs.set('zone_id', params.zone_id);
    if (params?.status && params.status !== 'all') qs.set('status', params.status);
    if (params?.delivery_mode && params.delivery_mode !== 'ALL') qs.set('delivery_mode', params.delivery_mode);
    if (params?.sort_by) qs.set('sort_by', params.sort_by);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.page_size) qs.set('page_size', String(params.page_size));
    const query = qs.toString();
    return this.request<SupervisorStoresListResponse>(`/api/v1/supervisor/stores/${query ? `?${query}` : ''}`);
  }

  async getStoresAnalytics(days: string = '30') {
    return this.request<SupervisorStoresAnalyticsResponse>(
      `/api/v1/supervisor/stores/analytics/?days=${encodeURIComponent(days)}`
    );
  }

  async getStoreDetail(storeId: string, days: string = '30') {
    return this.request<SupervisorStoreDetailResponse>(
      `/api/v1/supervisor/stores/${storeId}/?days=${encodeURIComponent(days)}`
    );
  }

  async updateDriverProfile(
    driverId: string,
    payload: {
      zone_id?: string | null;
      vehicle_type?: string;
      license_plate?: string;
      reason?: string;
    }
  ) {
    return this.request<{
      message: string;
      zone_id: string | null;
      zone_name: string;
      vehicle_type: string;
      vehicle_type_display: string;
      license_plate: string;
    }>(`/api/v1/supervisor/drivers/${encodeURIComponent(driverId)}/profile/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async getDriverDetail(driverId: string, days: string = '30', tripStatus: string = 'ALL') {
    const qs = new URLSearchParams({ days, trip_status: tripStatus });
    return this.request<SupervisorDriverDetailResponse>(
      `/api/v1/supervisor/drivers/${encodeURIComponent(driverId)}/detail/?${qs.toString()}`
    );
  }

  async getStoreApplications(params?: { status?: string; business_kind?: string; q?: string }) {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.business_kind && params.business_kind !== 'all') qs.set('business_kind', params.business_kind);
    if (params?.q && params.q.trim()) qs.set('q', params.q.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<import('../types').StoreApplicationsResponse>(
      `/api/v1/supervisor/store-applications/${suffix}`
    );
  }

  async storeAction(
    storeId: string,
    payload: {
      action: 'toggle_busy' | 'toggle_active' | 'update_commercial' | 'approve' | 'reject';
      is_busy?: boolean;
      is_active?: boolean;
      reason?: string;
      commission_rate?: string | number | null;
      delivery_mode?: string;
    }
  ) {
    return this.request<{
      message: string;
      store_id?: string;
      is_busy?: boolean;
      is_active?: boolean;
      owner_is_active?: boolean;
      approval_status?: string;
      rejection_reason?: string;
      commission_rate?: number | null;
      delivery_mode?: string;
      delivery_mode_display?: string;
    }>(`/api/v1/supervisor/stores/${storeId}/action/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Coupons & Promotions (Platform + Stores)
  async getCoupons(params?: {
    scope?: 'all' | 'platform' | 'stores';
    status?: 'all' | 'active' | 'inactive' | 'expired';
    funded_by?: 'all' | 'PLATFORM' | 'MERCHANT';
    restaurant_id?: string;
    search?: string;
  }) {
    const qs = new URLSearchParams();
    if (params?.scope && params.scope !== 'all') qs.set('scope', params.scope);
    if (params?.status && params.status !== 'all') qs.set('status', params.status);
    if (params?.funded_by && params.funded_by !== 'all') qs.set('funded_by', params.funded_by);
    if (params?.restaurant_id) qs.set('restaurant_id', params.restaurant_id);
    if (params?.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<SupervisorCouponsResponse>(`/api/v1/supervisor/promotions/coupons/${suffix}`);
  }

  async createCoupon(payload: {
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
    funded_by?: 'PLATFORM' | 'MERCHANT';
    restaurant?: string | null;
    is_active?: boolean;
  }) {
    return this.request<{ message: string; coupon: SupervisorCouponItem }>(
      '/api/v1/supervisor/promotions/coupons/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  async updateCoupon(
    couponId: string,
    payload: Partial<{
      discount_type: 'PERCENT' | 'FLAT' | 'FREE_DELIVERY';
      discount_value: number;
      min_order_amount: number;
      max_discount_amount: number | null;
      first_order_only: boolean;
      exclude_discounted_items: boolean;
      valid_to: string;
      max_usage_per_user: number;
      total_usage_limit: number | null;
      funded_by: 'PLATFORM' | 'MERCHANT';
      restaurant: string | null;
      is_active: boolean;
    }>
  ) {
    return this.request<{ message: string; coupon: SupervisorCouponItem }>(
      `/api/v1/supervisor/promotions/coupons/${couponId}/`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  }

  async toggleCoupon(couponId: string) {
    return this.request<{ id: string; code: string; is_active: boolean; message: string; coupon: SupervisorCouponItem }>(
      `/api/v1/supervisor/promotions/coupons/${couponId}/toggle/`,
      {
        method: 'POST',
      }
    );
  }

  async getStoreOffers(params?: { restaurant_id?: string; status?: 'all' | 'active' | 'disabled'; search?: string }) {
    const qs = new URLSearchParams();
    if (params?.restaurant_id) qs.set('restaurant_id', params.restaurant_id);
    if (params?.status && params.status !== 'all') qs.set('status', params.status);
    if (params?.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<SupervisorOffersResponse>(`/api/v1/supervisor/promotions/offers/${suffix}`);
  }

  async toggleStoreOffer(payload: { target_kind: 'ITEM' | 'CATEGORY'; target_id: string; disable?: boolean }) {
    return this.request<{ message: string; offer: SupervisorOfferItem }>(
      '/api/v1/supervisor/promotions/offers/toggle/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  async getPromoBanners() {
    return this.request<SupervisorBannersResponse>('/api/v1/supervisor/promotions/banners/');
  }

  async createPromoBanner(payload: FormData) {
    return this.request<{ message: string; banner: SupervisorBannerItem }>(
      '/api/v1/supervisor/promotions/banners/',
      {
        method: 'POST',
        body: payload,
      }
    );
  }

  async updatePromoBanner(bannerId: string, payload: FormData) {
    return this.request<{ message: string; banner: SupervisorBannerItem }>(
      `/api/v1/supervisor/promotions/banners/${bannerId}/`,
      {
        method: 'PATCH',
        body: payload,
      }
    );
  }

  async togglePromoBanner(bannerId: string) {
    return this.request<{ message: string; banner: SupervisorBannerItem }>(
      `/api/v1/supervisor/promotions/banners/${bannerId}/toggle/`,
      {
        method: 'POST',
      }
    );
  }

  async deletePromoBanner(bannerId: string) {
    return this.request<{ message: string }>(
      `/api/v1/supervisor/promotions/banners/${bannerId}/`,
      {
        method: 'DELETE',
      }
    );
  }

  async getPushBroadcasts() {
    return this.request<SupervisorPushBroadcastsResponse>('/api/v1/supervisor/notifications/broadcast/');
  }

  async searchPushUsers(search: string, role?: string) {
    const qs = new URLSearchParams();
    if (search.trim()) qs.set('search', search.trim());
    if (role) qs.set('role', role);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ users: SupervisorPushUserOption[] }>(`/api/v1/supervisor/notifications/users/${suffix}`);
  }

  async sendPushBroadcast(payload: FormData) {
    return this.request<{ message: string; campaign: SupervisorPushCampaignItem }>(
      '/api/v1/supervisor/notifications/broadcast/',
      {
        method: 'POST',
        body: payload,
      }
    );
  }

  // ── Fleet Agencies (3PL) ──
  async getFleetAgencies() {
    return this.request<{
      agencies: any[];
      own_fleet_stores?: any[];
      pending_delivery_mode_requests?: any[];
      restaurants?: Array<{ id: string; name: string }>;
    }>('/api/v1/supervisor/agencies/');
  }

  async decideStoreDeliveryMode(
    storeId: string,
    payload: { action: 'approve' | 'reject' | 'set'; delivery_mode?: string; reason?: string }
  ) {
    return this.request<{
      message: string;
      delivery_mode: string;
      delivery_mode_display: string;
      pending_delivery_mode: string;
    }>(`/api/v1/supervisor/stores/${storeId}/delivery-mode/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async agencyAction(agencyId: string, action: 'approve' | 'reject', reason?: string) {
    return this.request<{ message: string; agency: any }>(`/api/v1/supervisor/agencies/${agencyId}/action/`, {
      method: 'POST',
      body: JSON.stringify({ action, ...(reason ? { reason } : {}) }),
    });
  }

  async createFleetAgency(payload: Record<string, any>) {
    return this.request<{ message: string; agency: any }>('/api/v1/supervisor/agencies/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getFleetAgencyDetail(agencyId: string) {
    return this.request<{
      agency: any;
      tracking_channel?: string;
      kpis?: {
        drivers_count: number;
        online_drivers_count: number;
        busy_drivers_count: number;
        active_trips_count: number;
        trips_today: number;
        trips_week: number;
        trips_total: number;
        completed_total: number;
        cod_utilization_pct: number;
        avg_driver_rating: number;
      };
      drivers: any[];
      available_drivers: any[];
      active_trips?: any[];
      recent_trips?: any[];
      settlements: any[];
      audit_logs?: any[];
      restaurants?: Array<{ id: string; name: string }>;
    }>(`/api/v1/supervisor/agencies/${agencyId}/`);
  }

  async createAgencyDriver(
    agencyId: string,
    payload: {
      name?: string;
      phone_number: string;
      password?: string;
      vehicle_type?: 'MOTORCYCLE' | 'CAR' | 'BICYCLE';
      license_plate?: string;
    }
  ) {
    return this.request<{
      message: string;
      driver: any;
      credentials?: { username: string; phone_number: string; password?: string };
    }>(`/api/v1/supervisor/agencies/${agencyId}/create-driver/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getOwnFleetStoreDetail(storeId: string) {
    return this.request<{
      store: any;
      tracking_channel?: string;
      kpis: {
        captains_count: number;
        online_captains_count: number;
        busy_captains_count: number;
        active_orders_count: number;
        overflow_orders_count: number;
        orders_today: number;
        orders_week: number;
        delivered_total: number;
      };
      captains: any[];
      active_orders: any[];
      recent_orders: any[];
      audit_logs: any[];
    }>(`/api/v1/supervisor/own-fleet-stores/${storeId}/`);
  }

  async updateFleetAgency(agencyId: string, payload: Record<string, any>) {
    return this.request<{ message: string; agency: any }>(`/api/v1/supervisor/agencies/${agencyId}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async assignDriverToAgency(agencyId: string, driverProfileId: string, action: 'assign' | 'remove') {
    return this.request<{ message: string; driver?: any }>(`/api/v1/supervisor/agencies/${agencyId}/assign-driver/`, {
      method: 'POST',
      body: JSON.stringify({ driver_profile_id: driverProfileId, action }),
    });
  }

  async settleFleetAgency(
    agencyId: string,
    payload: FormData | { period_label: string; adjustments: number; notes: string; mode?: 'issue' | 'paid'; payment_method_used?: string; payment_reference?: string }
  ) {
    const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData;
    return this.request<{ message: string; settlement: any }>(`/api/v1/supervisor/agencies/${agencyId}/settle/`, {
      method: 'POST',
      body: isFormData ? payload : JSON.stringify(payload),
    });
  }

  async getAllAgencySettlements(params?: {
    status?: string;
    direction?: string;
    agency_id?: string;
    search?: string;
  }) {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.direction && params.direction !== 'ALL') qs.set('direction', params.direction);
    if (params?.agency_id) qs.set('agency_id', params.agency_id);
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{
      settlements: AgencySettlementRecord[];
      kpis: {
        pending_review_count: number;
        pending_withdrawals_count: number;
        pending_withdrawals_total: number;
        pending_cod_reviews_count: number;
        pending_cod_reviews_total: number;
        issued_count: number;
        issued_total: number;
        paid_count: number;
        paid_payout_total: number;
        paid_cod_total: number;
      };
      can_manage_settlements: boolean;
    }>(`/api/v1/supervisor/agencies/settlements/${suffix}`);
  }

  async reviewAgencySettlement(settlementId: string, payload: FormData | Record<string, any>) {
    const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData;
    return this.request<{ message: string; settlement: AgencySettlementRecord }>(
      `/api/v1/supervisor/agencies/settlements/${settlementId}/review/`,
      {
        method: 'POST',
        body: isFormData ? payload : JSON.stringify(payload),
      }
    );
  }
}

export interface AgencySettlementRecord {
  id: string;
  invoice_number: string;
  agency_id: string;
  agency_name: string;
  agency_phone?: string;
  agency_payout_account?: string;
  period_label: string;
  trips_count: number;
  cod_collected: number;
  payout_due: number;
  adjustments: number;
  net_amount: number;
  abs_net_amount: number;
  direction: 'DUE_FROM_AGENCY' | 'PAYABLE_TO_AGENCY' | 'BALANCED';
  direction_display: string;
  status: 'ISSUED' | 'PENDING' | 'UNDER_REVIEW' | 'PAID' | 'REJECTED' | 'CANCELLED' | string;
  status_display: string;
  payment_method_used?: string;
  payment_method_display?: string;
  payment_reference?: string;
  payment_receipt_url?: string | null;
  initiated_by_agency?: boolean;
  submitted_at?: string | null;
  rejection_reason?: string;
  notes: string;
  settled_by_name?: string;
  reviewed_by_name?: string;
  settled_at: string | null;
  created_at: string | null;
}

export const api = new SupervisorApiClient();
