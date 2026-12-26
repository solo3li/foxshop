import { api } from './api';

export interface BackendNotification {
  id: string;
  title: string;
  message: string;
  notification_type: 'order' | 'promo' | 'support' | 'system';
  order: string | null;
  order_number: string | null;
  ticket_id?: string | null;
  image_url?: string | null;
  data: Record<string, any>;
  is_read: boolean;
  created_at: string;
}

export interface NotificationListResponse {
  unread_count: number;
  notifications: BackendNotification[];
}

export const notificationService = {
  getNotifications: () => api.get<NotificationListResponse>('/api/v1/notifications/'),
  markAsRead: (id: string) =>
    api.post<{ status: string; id: string }>(`/api/v1/notifications/${id}/mark-read/`),
  markAllAsRead: () =>
    api.post<{ status: string; updated_count: number }>('/api/v1/notifications/mark-all-read/'),
  clearAll: () =>
    api.post<{ status: string; deleted_count: number }>('/api/v1/notifications/clear-all/'),
  registerDevice: (token: string) =>
    api.post('/api/v1/notifications/register-device/', {
      token,
      platform: 'web',
      device_name: 'Nawlny Customer Web',
    }),
  unregisterDevice: (token: string) =>
    api.post('/api/v1/notifications/unregister-device/', { token }),
};
