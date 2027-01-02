import { NativeModules, Platform } from 'react-native';
import { storage } from './storage';
import { addMonitoringBreadcrumb, captureMessage } from './monitoring';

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

// Default API Host - dynamically adapts for Android Emulator, iOS Simulator, and Web
const getBaseUrl = () => {
  if (typeof window !== 'undefined' && window.location && window.location.hostname) {
    const { protocol, hostname } = window.location;
    if (protocol === 'https:' && hostname.endsWith('.nip.io')) {
      const apiHost = hostname.replace(/^driver-nawlny\./, 'api-nawlny.');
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
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

interface ApiResponse<T = any> {
  data?: T;
  error?: string;
  errorData?: any;
  status: number;
}

class ApiService {
  private baseUrl: string = API_BASE_URL;
  private isRefreshing = false;
  private cachedAccessToken: string | null | undefined = undefined;
  private cachedPendingToken: string | null | undefined = undefined;
  private unauthorizedListeners: (() => void)[] = [];
  private isOnlineProvider: (() => boolean) | null = null;
  private failedQueue: Array<{
    resolve: (token: string) => void;
    reject: (err: any) => void;
  }> = [];

  public setIsOnlineProvider(provider: () => boolean): void {
    this.isOnlineProvider = provider;
  }

  public onUnauthorized(callback: () => void): () => void {
    this.unauthorizedListeners.push(callback);
    return () => {
      this.unauthorizedListeners = this.unauthorizedListeners.filter((cb) => cb !== callback);
    };
  }

  public setCachedToken(token: string | null) {
    this.cachedAccessToken = token || null;
  }

  public getCachedToken(): string | null {
    return this.cachedAccessToken || null;
  }

  public setCachedPendingToken(token: string | null) {
    this.cachedPendingToken = token || null;
  }

  public getCachedPendingToken(): string | null {
    return this.cachedPendingToken || null;
  }

  setBaseUrl(url: string) {
    this.baseUrl = url;
  }

  getBaseUrl() {
    return this.baseUrl;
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
      endpoint.includes('/api/v1/auth/driver/register/') ||
      endpoint.includes('/api/v1/auth/driver/check-status/') ||
      endpoint.includes('/api/v1/auth/driver/resubmit/') ||
      endpoint.includes('/api/v1/auth/register/')
    );
  }

  private async refreshAccessToken(): Promise<{ token: string | null; shouldLogout: boolean }> {
    try {
      const refresh = await storage.getItem('foxshop_driver_refresh_token');
      if (!refresh || refresh === 'undefined' || refresh === 'null') {
        return { token: null, shouldLogout: true };
      }

      const res = await this.fetchWithTimeout(`${this.baseUrl}/api/v1/auth/token/refresh/`, {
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
        this.cachedAccessToken = json.access;
        await storage.setItem('foxshop_driver_access_token', json.access);
        if (json.refresh) {
          await storage.setItem('foxshop_driver_refresh_token', json.refresh);
        }
        if (Platform.OS === 'android' && NativeModules.NawlnyOfferService?.updateCredentials) {
          const isOnlineNow = this.isOnlineProvider ? Boolean(this.isOnlineProvider()) : false;
          NativeModules.NawlnyOfferService.updateCredentials(
            this.baseUrl,
            json.access,
            json.refresh || refresh,
            isOnlineNow
          );
        }
        return { token: json.access, shouldLogout: false };
      }
      return { token: null, shouldLogout: false };
    } catch {
      return { token: null, shouldLogout: false };
    }
  }

  private async clearAuthSession() {
    this.cachedAccessToken = null;
    await Promise.all([
      storage.removeItem('foxshop_driver_access_token'),
      storage.removeItem('foxshop_driver_refresh_token'),
      storage.removeItem('foxshop_driver_user'),
    ]);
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

  private async getHeaders(contentType = 'application/json'): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (contentType) {
      headers['Content-Type'] = contentType;
    }
    if (this.cachedAccessToken === undefined) {
      this.cachedAccessToken = await storage.getItem('foxshop_driver_access_token');
    }
    if (this.cachedAccessToken) {
      headers['Authorization'] = `Bearer ${this.cachedAccessToken}`;
    } else {
      if (this.cachedPendingToken === undefined) {
        this.cachedPendingToken = await storage.getItem('foxshop_driver_pending_token');
      }
      if (this.cachedPendingToken) {
        headers['X-Pending-Token'] = this.cachedPendingToken;
      }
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

  async request<T = any>(
    endpoint: string,
    options: RequestInit = {},
    isRetry = false,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    transientRetryCount = 0
  ): Promise<ApiResponse<T>> {
    const url = endpoint.startsWith('http') ? endpoint : `${this.baseUrl}${endpoint}`;
    const method = (options.method || 'GET').toUpperCase();
    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
    const headers = await this.getHeaders(isFormData ? '' : 'application/json');

    try {
      const mergedHeaders = {
        ...headers,
        ...(options.headers as Record<string, string>),
      };
      const response: any =
        isFormData && Platform.OS !== 'web'
          ? await this.sendMultipartXhr(url, method, options.body as FormData, mergedHeaders)
          : await this.fetchWithTimeout(
              url,
              {
                ...options,
                headers: mergedHeaders,
              },
              isFormData ? 45000 : timeoutMs
            );

      // Single retry with short backoff for idempotent GETs on transient gateway errors (502/503/504)
      if (
        method === 'GET' &&
        TRANSIENT_HTTP_STATUSES.has(response.status) &&
        transientRetryCount < 1
      ) {
        await new Promise((r) => setTimeout(r, 600 + Math.floor(Math.random() * 300)));
        return this.request<T>(endpoint, options, isRetry, timeoutMs, transientRetryCount + 1);
      }

      // 401 Unauthorized Interceptor with Mutex & Queue
      if (response.status === 401 && !this.isAuthEndpoint(endpoint) && !isRetry) {
        // Pending drivers use scoped X-Pending-Token (no JWT refresh); don't wipe pending session
        if (!this.cachedAccessToken && this.cachedPendingToken) {
          return {
            error: 'هذا الإجراء متاح فقط بعد اعتماد وتفعيل حسابك من الإدارة.',
            status: 401,
          };
        }
        if (this.isRefreshing) {
          try {
            const newToken = await new Promise<string>((resolve, reject) => {
              this.failedQueue.push({ resolve, reject });
            });
            const retryHeaders = {
              ...headers,
              ...(options.headers as Record<string, string>),
              Authorization: `Bearer ${newToken}`,
            };
            return this.request<T>(endpoint, { ...options, headers: retryHeaders }, true, timeoutMs);
          } catch {
            return {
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
            ...(options.headers as Record<string, string>),
            Authorization: `Bearer ${refreshResult.token}`,
          };
          return this.request<T>(endpoint, { ...options, headers: retryHeaders }, true, timeoutMs);
        } else {
          if (refreshResult.shouldLogout) {
            await this.clearAuthSession();
          }
          return {
            error: 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول',
            status: 401,
          };
        }
      }

      let responseData: any = null;
      const text = await response.text();
      try {
        responseData = text ? JSON.parse(text) : null;
      } catch {
        responseData = text;
      }

      if (!response.ok) {
        if (response.status >= 500) {
          reportServerError(method, endpoint, response.status);
        }
        let errorMsg = 'حدث خطأ غير متوقع';
        if (typeof responseData === 'object' && responseData !== null) {
          if (responseData.error) errorMsg = responseData.error;
          else if (responseData.detail) errorMsg = responseData.detail;
          else if (responseData.message) errorMsg = responseData.message;
          else {
            const firstKey = Object.keys(responseData)[0];
            const val = responseData[firstKey];
            errorMsg = Array.isArray(val) ? val[0] : String(val);
          }
        }
        return {
          error: errorMsg,
          errorData: responseData,
          status: response.status,
        };
      }

      return {
        data: responseData,
        status: response.status,
      };
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return {
          error: 'انتهت مهلة الاتصال بالخادم. تحقق من شبكة الإنترنت.',
          status: 0,
        };
      }
      return {
        error: err?.message || 'تعذر الاتصال بالخادم. تحقق من شبكة الإنترنت.',
        status: 0,
      };
    }
  }

  get<T = any>(endpoint: string) {
    return this.request<T>(endpoint, { method: 'GET' });
  }

  post<T = any>(endpoint: string, body?: any) {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  }

  put<T = any>(endpoint: string, body?: any) {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  }

  patch<T = any>(endpoint: string, body?: any) {
    return this.request<T>(endpoint, {
      method: 'PATCH',
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  }

  delete<T = any>(endpoint: string) {
    return this.request<T>(endpoint, { method: 'DELETE' });
  }
}

export const api = new ApiService();
