import { Platform } from 'react-native';
import { storage } from './storage';
import { addMonitoringBreadcrumb, captureMessage } from './monitoring';

const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const TRANSIENT_HTTP_STATUSES = new Set([502, 503, 504]);
const SERVER_ERROR_REPORT_COOLDOWN_MS = 30_000;
let lastServerErrorReportAt = 0;

function reportServerError(method: string, endpoint: string, status: number) {
  addMonitoringBreadcrumb('api', `HTTP ${status} on ${method} ${endpoint}`, { status, method }, 'error');
  const now = Date.now();
  if (now - lastServerErrorReportAt > SERVER_ERROR_REPORT_COOLDOWN_MS) {
    lastServerErrorReportAt = now;
    captureMessage(`API ${status} on ${method} ${endpoint}`, 'warning', { status, method, endpoint });
  }
}

const getBaseUrl = (): string => {
  if (typeof window !== 'undefined' && window.location && window.location.hostname) {
    const { protocol, hostname } = window.location;
    if (protocol === 'https:' && hostname.endsWith('.nip.io')) {
      const apiHost = hostname.replace(/^(app-nawlny|customer-nawlny)\./, 'api-nawlny.');
      return `https://${apiHost}`;
    }
  }
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, '');
  }
  if (typeof window !== 'undefined' && window.location && window.location.hostname) {
    return `${window.location.protocol}//${window.location.hostname}:8180`;
  }
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:8180';
  }
  return 'http://169.58.32.179:8180';
};

export const API_BASE_URL = getBaseUrl();

export interface ApiResponse<T = any> {
  data: T | null;
  error: string | null;
  status: number;
  errorData?: any;
}

class ApiClient {
  private baseUrl = API_BASE_URL;
  private isRefreshing = false;
  private unauthorizedListeners: (() => void)[] = [];
  private failedQueue: Array<{
    resolve: (token: string) => void;
    reject: (err: any) => void;
  }> = [];

  public onUnauthorized(callback: () => void): () => void {
    this.unauthorizedListeners.push(callback);
    return () => {
      this.unauthorizedListeners = this.unauthorizedListeners.filter((cb) => cb !== callback);
    };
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
      endpoint.includes('/api/v1/auth/logout/') ||
      endpoint.includes('/api/v1/auth/token/refresh/') ||
      endpoint.includes('/api/v1/auth/register/')
    );
  }

  private async refreshAccessToken(): Promise<{ token: string | null; shouldLogout: boolean }> {
    try {
      const refresh = await storage.getItem('foxshop_refresh_token');
      if (!refresh || refresh === 'undefined' || refresh === 'null') {
        return { token: null, shouldLogout: true };
      }

      const res = await fetch(`${this.baseUrl}/api/v1/auth/token/refresh/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ refresh }),
      });

      if (!res.ok) {
        return { token: null, shouldLogout: res.status === 400 || res.status === 401 };
      }

      const json = await res.json().catch(() => null);
      if (json?.access) {
        await storage.setItem('foxshop_access_token', json.access);
        if (json.refresh) {
          await storage.setItem('foxshop_refresh_token', json.refresh);
        }
        return { token: json.access, shouldLogout: false };
      }
      return { token: null, shouldLogout: false };
    } catch {
      return { token: null, shouldLogout: false };
    }
  }

  private async clearAuthSession() {
    await storage.removeItem('foxshop_access_token');
    await storage.removeItem('foxshop_refresh_token');
    await storage.removeItem('foxshop_user');
    this.unauthorizedListeners.forEach((cb) => {
      try {
        cb();
      } catch (err) {
        console.error('Error in unauthorized listener:', err);
      }
    });
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('auth:unauthorized'));
    }
  }

  private async getHeaders(customHeaders: Record<string, string> = {}, isFormData = false): Promise<Record<string, string>> {
    const token = await storage.getItem('foxshop_access_token');
    const headers: Record<string, string> = {
      'Accept': 'application/json',
      ...customHeaders,
    };
    if (!isFormData) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  private sendMultipartXhr(
    url: string,
    method: string,
    formData: FormData,
    headers: Record<string, string>
  ): Promise<{ status: number; ok: boolean; text: () => Promise<string>; json: () => Promise<any> }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url);
      Object.entries(headers).forEach(([k, v]) => {
        if (k.toLowerCase() !== 'content-type' && v) {
          xhr.setRequestHeader(k, v);
        }
      });
      xhr.onload = () => {
        const bodyText = xhr.responseText || '';
        resolve({
          status: xhr.status,
          ok: xhr.status >= 200 && xhr.status < 300,
          text: async () => bodyText,
          json: async () => JSON.parse(bodyText || '{}'),
        });
      };
      xhr.onerror = () => reject(new Error('تعذر رفع الملف عبر الشبكة'));
      xhr.ontimeout = () => reject(new Error('انتهت مهلة رفع الملف'));
      xhr.timeout = 45000;
      xhr.send(formData as any);
    });
  }

  private async fetchWithTimeout(
    url: string,
    options: RequestInit = {},
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
  ): Promise<Response> {
    if (typeof AbortController === 'undefined') {
      return fetch(url, options);
    }

    const controller = new AbortController();
    const externalSignal = options.signal;
    const onExternalAbort = () => controller.abort();

    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const timeoutId = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    try {
      return await fetch(url, {
        ...options,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  async request<T = any>(
    endpoint: string,
    options: RequestInit = {},
    isRetry = false,
    transientRetryCount = 0
  ): Promise<ApiResponse<T>> {
    try {
      const url = `${this.baseUrl}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
      const method = (options.method || 'GET').toUpperCase();
      const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
      const headers = await this.getHeaders((options.headers as Record<string, string>) || {}, isFormData);

      const res: any =
        isFormData && Platform.OS !== 'web'
          ? await this.sendMultipartXhr(url, method, options.body as FormData, headers)
          : await this.fetchWithTimeout(
              url,
              { ...options, headers },
              isFormData ? 45_000 : DEFAULT_REQUEST_TIMEOUT_MS
            );

      // Single retry with short backoff for idempotent GETs on transient gateway errors (502/503/504)
      if (
        method === 'GET' &&
        TRANSIENT_HTTP_STATUSES.has(res.status) &&
        transientRetryCount < 1
      ) {
        await new Promise((r) => setTimeout(r, 600 + Math.floor(Math.random() * 300)));
        return this.request<T>(endpoint, options, isRetry, transientRetryCount + 1);
      }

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
        let refreshResult: { token: string | null; shouldLogout: boolean } = {
          token: null,
          shouldLogout: false,
        };
        try {
          refreshResult = await this.refreshAccessToken();
          if (refreshResult.token) {
            this.processQueue(null, refreshResult.token);
          } else {
            this.processQueue(new Error('Token refresh failed'));
          }
        } finally {
          this.isRefreshing = false;
        }

        if (refreshResult.token) {
          const retryHeaders = {
            ...headers,
            Authorization: `Bearer ${refreshResult.token}`,
          };
          return this.request<T>(endpoint, { ...options, headers: retryHeaders }, true);
        } else {
          if (refreshResult.shouldLogout) {
            await this.clearAuthSession();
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
        if (res.status >= 500) {
          reportServerError(method, endpoint, res.status);
        }
        let errorMsg = json?.detail || json?.error || json?.message;
        if (!errorMsg && json && typeof json === 'object') {
          const firstKey = Object.keys(json)[0];
          const firstVal = json[firstKey];
          errorMsg = Array.isArray(firstVal) ? firstVal[0] : String(firstVal);
        }
        return {
          data: null,
          error: errorMsg || `فشل الطلب (${res.status})`,
          status: res.status,
          errorData: json,
        };
      }

      return { data: json as T, error: null, status: res.status };
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { data: null, error: 'انتهت مهلة الاتصال بالخادم. تحقق من شبكة الإنترنت.', status: 0 };
      }
      return { data: null, error: err.message || 'فشل الاتصال بالخادم', status: 0 };
    }
  }

  async get<T = any>(endpoint: string, params?: Record<string, any>): Promise<ApiResponse<T>> {
    let finalEndpoint = endpoint;
    if (params) {
      const query = Object.entries(params)
        .filter(([_, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&');
      if (query) {
        finalEndpoint += (finalEndpoint.includes('?') ? '&' : '?') + query;
      }
    }
    return this.request<T>(finalEndpoint, { method: 'GET' });
  }

  async post<T = any>(endpoint: string, body?: any): Promise<ApiResponse<T>> {
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    return this.request<T>(endpoint, {
      method: 'POST',
      body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
    });
  }

  async put<T = any>(endpoint: string, body?: any): Promise<ApiResponse<T>> {
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
    });
  }

  async patch<T = any>(endpoint: string, body?: any): Promise<ApiResponse<T>> {
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    return this.request<T>(endpoint, {
      method: 'PATCH',
      body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
    });
  }

  async delete<T = any>(endpoint: string): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, {
      method: 'DELETE',
    });
  }
}

export const api = new ApiClient();
