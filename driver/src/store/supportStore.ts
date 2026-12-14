import { create } from 'zustand';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { appendMediaToFormData } from '../utils/mediaPicker';

const TICKETS_CACHE_KEY = 'foxshop_driver_tickets_cache_v1';

export interface TicketMessage {
  id: string;
  ticket: string;
  sender: string;
  sender_name: string;
  sender_role: string;
  message_text: string;
  attachment?: string | null;
  attachment_type?: 'image' | 'audio' | 'video' | 'file' | null;
  is_internal_note: boolean;
  created_at: string;
}

export interface SupportTicket {
  id: string;
  ticket_number: string;
  user: string;
  user_name: string;
  user_role: string;
  order?: string | null;
  order_number?: string | null;
  category: string;
  category_display: string;
  priority: string;
  priority_display: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'WAITING_USER' | 'RESOLVED' | 'CLOSED';
  status_display: string;
  subject: string;
  assigned_agent?: string | null;
  assigned_agent_name?: string | null;
  last_message?: string | null;
  created_at: string;
  updated_at: string;
  messages?: TicketMessage[];
}

interface CreateTicketPayload {
  subject: string;
  category: string;
  order_id?: string | null;
  initial_message?: string;
  file?: any;
}

interface SupportState {
  tickets: SupportTicket[];
  activeTicket: SupportTicket | null;
  isLoading: boolean;
  isSending: boolean;
  error: string | null;

  hydrateFromCache: () => Promise<void>;
  fetchTickets: () => Promise<void>;
  fetchTicketDetail: (ticketId: string) => Promise<SupportTicket | null>;
  createTicket: (payload: CreateTicketPayload) => Promise<SupportTicket | null>;
  sendMessage: (ticketId: string, messageText: string, file?: any) => Promise<boolean>;
  closeTicket: (ticketId: string) => Promise<boolean>;
  addIncomingMessage: (ticketId: string, message: TicketMessage) => void;
  applyTicketEvent: (data: any) => void;
  clearActiveTicket: () => void;
}

let ticketsCacheHydrated = false;

export const useSupportStore = create<SupportState>((set, get) => ({
  tickets: [],
  activeTicket: null,
  isLoading: false,
  isSending: false,
  error: null,

  hydrateFromCache: async () => {
    if (ticketsCacheHydrated) return;
    ticketsCacheHydrated = true;
    try {
      const raw = await storage.getItem(TICKETS_CACHE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && get().tickets.length === 0) {
        set({ tickets: parsed });
      }
    } catch {
      // Ignore corrupt cache
    }
  },

  fetchTickets: async () => {
    if (!ticketsCacheHydrated) {
      await get().hydrateFromCache();
    }

    const hasExisting = get().tickets.length > 0;
    if (!hasExisting) {
      set({ isLoading: true, error: null });
    } else {
      set({ error: null });
    }

    const res = await api.get<SupportTicket[] | { results?: SupportTicket[] }>('/api/v1/support/tickets/');
    if (res.data) {
      const list = Array.isArray(res.data) ? res.data : (res.data.results || []);
      set({ tickets: list, isLoading: false });
      void storage.setItem(TICKETS_CACHE_KEY, JSON.stringify(list.slice(0, 50)));
    } else {
      set({ isLoading: false, error: res.error || 'فشل جلب تذاكر الدعم' });
    }
  },

  fetchTicketDetail: async (ticketId: string) => {
    const existingActive = get().activeTicket;
    if (!existingActive || existingActive.id !== ticketId) {
      set({ isLoading: true, error: null });
    } else {
      set({ error: null });
    }

    const res = await api.get<SupportTicket>(`/api/v1/support/tickets/${ticketId}/`);
    if (res.data) {
      set({ activeTicket: res.data, isLoading: false });
      return res.data;
    } else {
      set({ isLoading: false, error: res.error || 'فشل جلب تفاصيل التذكرة' });
      return null;
    }
  },

  createTicket: async (payload: CreateTicketPayload) => {
    set({ isSending: true, error: null });
    const createData: any = {
      subject: payload.subject,
      category: payload.category,
      priority: 'MEDIUM',
    };
    if (payload.order_id) {
      createData.order = payload.order_id;
    }
    if (payload.initial_message) {
      createData.initial_message = payload.initial_message;
    }

    const res = await api.post<SupportTicket>('/api/v1/support/tickets/', createData);
    if (!res.data) {
      set({ isSending: false, error: res.error || 'فشل إنشاء تذكرة الدعم' });
      return null;
    }

    const newTicket = res.data;

    // If an initial media file was attached, send it as message
    if (payload.file) {
      const formData = new FormData();
      formData.append('message_text', payload.initial_message || 'مرفق وسائط');
      if (payload.file.uri) {
        await appendMediaToFormData(formData, 'attachment', payload.file);
      } else {
        formData.append('attachment', payload.file);
      }
      await api.post(`/api/v1/support/tickets/${newTicket.id}/messages/`, formData);
    }

    // Refresh tickets list
    await get().fetchTickets();
    set({ isSending: false, activeTicket: newTicket });
    return newTicket;
  },

  sendMessage: async (ticketId: string, messageText: string, file?: any) => {
    set({ isSending: true, error: null });

    let res: any;
    if (file) {
      const formData = new FormData();
      formData.append('message_text', messageText || '');
      if (file.uri) {
        await appendMediaToFormData(formData, 'attachment', file);
      } else {
        formData.append('attachment', file);
      }
      res = await api.post<TicketMessage>(`/api/v1/support/tickets/${ticketId}/messages/`, formData);
    } else {
      res = await api.post<TicketMessage>(`/api/v1/support/tickets/${ticketId}/messages/`, {
        message_text: messageText,
      });
    }

    set({ isSending: false });

    if (!res.data) {
      set({ error: res.error || 'فشل إرسال الرسالة' });
      return false;
    }

    const newMsg = res.data;
    const currentActive = get().activeTicket;
    if (currentActive && currentActive.id === ticketId) {
      const exists = (currentActive.messages || []).some((m) => m.id === newMsg.id);
      if (!exists) {
        set({
          activeTicket: {
            ...currentActive,
            messages: [...(currentActive.messages || []), newMsg],
          },
        });
      }
    }

    return true;
  },

  closeTicket: async (ticketId: string) => {
    const res = await api.patch(`/api/v1/support/tickets/${ticketId}/status/`, {
      status: 'CLOSED',
    });
    if (res.data) {
      const currentActive = get().activeTicket;
      if (currentActive && currentActive.id === ticketId) {
        set({
          activeTicket: {
            ...currentActive,
            status: 'CLOSED',
            status_display: 'مغلقة',
          },
        });
      }
      await get().fetchTickets();
      return true;
    }
    return false;
  },

  addIncomingMessage: (ticketId: string, message: TicketMessage) => {
    const currentActive = get().activeTicket;
    if (currentActive && currentActive.id === ticketId) {
      const exists = (currentActive.messages || []).some((m) => m.id === message.id);
      if (!exists) {
        set({
          activeTicket: {
            ...currentActive,
            messages: [...(currentActive.messages || []), message],
          },
        });
      }
    }
  },

  applyTicketEvent: (data: any) => {
    const ticketId = data?.ticket_id;
    if (!ticketId) return;
    const currentActive = get().activeTicket;
    if (currentActive && currentActive.id === ticketId && data?.status) {
      set({
        activeTicket: {
          ...currentActive,
          status: data.status,
          status_display: data.status_display || currentActive.status_display,
        },
      });
    }
  },

  clearActiveTicket: () => set({ activeTicket: null }),
}));

// Pre-warm tickets cache in background
void useSupportStore.getState().hydrateFromCache();
