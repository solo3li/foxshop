import { getPublicApiBaseUrl } from '@/lib/config';

export interface ApiResponse<T = any> {
  data: T | null;
  error: string | null;
  status: number;
  errorData?: any;
}

const ACCESS_KEY = 'nawlny_web_access_token';
const REFRESH_KEY = 'nawlny_web_refresh_token';
const USER_KEY = 'nawlny_web_user';

export function getStoredToken(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function setStoredToken(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {}
}

export function removeStoredToken(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {}
}

export const AUTH_KEYS = {
  ACCESS: ACCESS_KEY,
  REFRESH: REFRESH_KEY,
  USER: USER_KEY,
} as const;

class ApiClient {
  private isRefreshing = false;
  private unauthorizedListeners: (() => void)[] = [];
  private failedQueue: Array<{
    resolve: (token: string) => void;
    reject: (err: unknown) => void;
  }> = [];

  public onUnauthorized(cb: () => void): () => void {
    this.unauthorizedListeners.push(cb);
    return () => {
      this.unauthorizedListeners = this.unauthorizedListeners.filter((x) => x !== cb);
    };
  }

  private processQueue(error: unknown, token: string | null = null) {
    this.failedQueue.forEach((p) => {
      if (error) p.reject(error);
      else if (token) p.resolve(token);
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
      const refresh = getStoredToken(REFRESH_KEY);
      if (!refresh || refresh === 'undefined' || refresh === 'null') {
        return { token: null, shouldLogout: true };
      }
      const res = await fetch(`${getPublicApiBaseUrl()}/api/v1/auth/token/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refresh }),
      });
      if (!res.ok) {
        return { token: null, shouldLogout: res.status === 400 || res.status === 401 };
      }
      const json = await res.json().catch(() => null);
      if (json?.access) {
        setStoredToken(ACCESS_KEY, json.access);
        if (json.refresh) setStoredToken(REFRESH_KEY, json.refresh);
        return { token: json.access, shouldLogout: false };
      }
      return { token: null, shouldLogout: false };
    } catch {
      return { token: null, shouldLogout: false };
    }
  }

  private clearAuthSession() {
    removeStoredToken(ACCESS_KEY);
    removeStoredToken(REFRESH_KEY);
    removeStoredToken(USER_KEY);
    this.unauthorizedListeners.forEach((cb) => {
      try {
        cb();
      } catch {}
    });
  }

  async request<T = any>(
    endpoint: string,
    options: RequestInit = {},
    isRetry = false
  ): Promise<ApiResponse<T>> {
    try {
      const base = getPublicApiBaseUrl();
      const url = `${base}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
      const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
      const token = getStoredToken(ACCESS_KEY);

      const headers: Record<string, string> = {
        Accept: 'application/json',
        ...((options.headers as Record<string, string>) || {}),
      };
      if (!isFormData && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
      if (token && !headers['Authorization']) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch(url, { ...options, headers });

      if (res.status === 401 && !this.isAuthEndpoint(endpoint) && !isRetry && typeof window !== 'undefined') {
        if (this.isRefreshing) {
          try {
            const newToken = await new Promise<string>((resolve, reject) => {
              this.failedQueue.push({ resolve, reject });
            });
            return this.request<T>(
              endpoint,
              { ...options, headers: { ...headers, Authorization: `Bearer ${newToken}` } },
              true
            );
          } catch {
            return { data: null, error: 'Session expired, please sign in again', status: 401 };
          }
        }

        this.isRefreshing = true;
        let result: { token: string | null; shouldLogout: boolean } = {
          token: null,
          shouldLogout: false,
        };
        try {
          result = await this.refreshAccessToken();
          if (result.token) this.processQueue(null, result.token);
          else this.processQueue(new Error('Refresh failed'));
        } finally {
          this.isRefreshing = false;
        }

        if (result.token) {
          return this.request<T>(
            endpoint,
            { ...options, headers: { ...headers, Authorization: `Bearer ${result.token}` } },
            true
          );
        }
        if (result.shouldLogout) this.clearAuthSession();
        return { data: null, error: 'Session expired, please sign in again', status: 401 };
      }

      const json = await res.json().catch(() => null);
      if (!res.ok) {
        let errorMsg = json?.detail || json?.error || json?.message;
        if (!errorMsg && json && typeof json === 'object') {
          const firstKey = Object.keys(json)[0];
          const firstVal = json[firstKey];
          errorMsg = Array.isArray(firstVal) ? firstVal[0] : String(firstVal);
        }
        return {
          data: null,
          error: errorMsg || `Request failed (${res.status})`,
          status: res.status,
          errorData: json,
        };
      }

      return { data: json as T, error: null, status: res.status };
    } catch (err: any) {
      return { data: null, error: err?.message || 'Network error', status: 0 };
    }
  }

  get<T = any>(endpoint: string, params?: Record<string, any>) {
    let finalEndpoint = endpoint;
    if (params) {
      const qs = Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&');
      if (qs) finalEndpoint += (finalEndpoint.includes('?') ? '&' : '?') + qs;
    }
    return this.request<T>(finalEndpoint, { method: 'GET' });
  }

  post<T = any>(endpoint: string, body?: any) {
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    return this.request<T>(endpoint, {
      method: 'POST',
      body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
    });
  }

  put<T = any>(endpoint: string, body?: any) {
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
    });
  }

  patch<T = any>(endpoint: string, body?: any) {
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    return this.request<T>(endpoint, {
      method: 'PATCH',
      body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
    });
  }

  delete<T = any>(endpoint: string) {
    return this.request<T>(endpoint, { method: 'DELETE' });
  }
}

export const api = new ApiClient();

/**
 * Server-side fetch helper for Next.js SSR/ISR pages (no browser auth needed).
 */
export async function serverFetch<T = any>(
  endpoint: string,
  revalidate = 60
): Promise<T | null> {
  try {
    const base =
      process.env.INTERNAL_API_URL?.replace(/\/$/, '') ||
      process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') ||
      'http://127.0.0.1:8180';
    const url = `${base}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      next: { revalidate },
    });
    if (!res.ok) return null;
    const rawText = await res.text();
    const publicBase =
      process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') || '';
    const fixedText = publicBase
      ? rawText.replace(
          /http:\/\/(?:web:8000|127\.0\.0\.1:8180|localhost:8180|127\.0\.0\.1:8000|localhost:8000)/g,
          publicBase
        )
      : rawText;
    return JSON.parse(fixedText) as T;
  } catch {
    return null;
  }
}
