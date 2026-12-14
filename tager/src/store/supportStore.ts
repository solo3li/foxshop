import { create } from 'zustand';
import { toast } from 'sonner';
import { api } from '../api/client';
import type { SupportTicket, TicketMessage } from '../types';

interface SupportState {
  tickets: SupportTicket[];
  activeTicket: SupportTicket | null;
  activeFilter: 'ALL' | 'OPEN' | 'CLOSED';
  isLoading: boolean;
  isSending: boolean;
  error: string | null;

  setActiveFilter: (filter: 'ALL' | 'OPEN' | 'CLOSED') => void;
  setActiveTicket: (ticket: SupportTicket | null) => void;
  fetchTickets: () => Promise<void>;
  fetchTicketDetail: (ticketId: string) => Promise<void>;
  createTicket: (
    data: FormData | { subject: string; initial_message: string; category: string; priority: string; order?: string }
  ) => Promise<SupportTicket | null>;
  sendMessage: (ticketId: string, messageText: string, attachment?: File | Blob) => Promise<boolean>;
  closeTicket: (ticketId: string) => Promise<boolean>;
  addIncomingMessage: (ticketId: string, message: TicketMessage) => void;
  applyTicketEvent: (data: any) => void;
}

export const useSupportStore = create<SupportState>((set, get) => ({
  tickets: [],
  activeTicket: null,
  activeFilter: 'ALL',
  isLoading: false,
  isSending: false,
  error: null,

  setActiveFilter: (filter) => {
    set({ activeFilter: filter });
  },

  setActiveTicket: (ticket) => {
    set({ activeTicket: ticket });
    if (ticket) {
      get().fetchTicketDetail(ticket.id);
    }
  },

  fetchTickets: async () => {
    set({ isLoading: true, error: null });
    const res = await api.getSupportTickets();
    if (res.data) {
      set({ tickets: res.data, isLoading: false, error: null });
      const currentActive = get().activeTicket;
      if (currentActive) {
        const updated = res.data.find((t) => t.id === currentActive.id);
        if (updated) {
          set({ activeTicket: { ...currentActive, ...updated } });
        }
      }
    } else {
      const errMsg = res.error || 'تعذر تحميل التذاكر';
      set({ error: errMsg, isLoading: false });
    }
  },

  fetchTicketDetail: async (ticketId) => {
    const res = await api.getTicketDetail(ticketId);
    if (res.data) {
      set({
        activeTicket: res.data,
        tickets: get().tickets.map((t) => (t.id === ticketId ? { ...t, ...res.data! } : t)),
      });
    } else if (res.error) {
      toast.error(res.error);
    }
  },

  createTicket: async (data) => {
    set({ isSending: true, error: null });
    const res = await api.createSupportTicket(data);
    set({ isSending: false });

    if (res.data) {
      set({
        tickets: [res.data, ...get().tickets],
        activeTicket: res.data,
        error: null,
      });
      await get().fetchTicketDetail(res.data.id);
      return res.data;
    } else {
      const errMsg = res.error || 'تعذر إنشاء التذكرة، يرجى المحاولة مرة أخرى';
      set({ error: errMsg });
      toast.error(errMsg);
      return null;
    }
  },

  sendMessage: async (ticketId, messageText, attachment) => {
    set({ isSending: true, error: null });

    let payload: FormData | { message_text: string };
    if (attachment) {
      const fd = new FormData();
      fd.append('message_text', messageText || 'مرفق وسائط');
      fd.append('attachment', attachment);
      payload = fd;
    } else {
      payload = { message_text: messageText };
    }

    const res = await api.sendTicketMessage(ticketId, payload);
    set({ isSending: false });

    if (res.data) {
      const currentActive = get().activeTicket;
      if (currentActive && currentActive.id === ticketId) {
        const existingMessages = currentActive.messages || [];
        const exists = existingMessages.some((m) => m.id === res.data!.id);
        set({
          activeTicket: {
            ...currentActive,
            messages: exists ? existingMessages : [...existingMessages, res.data],
            status: currentActive.status === 'WAITING_USER' ? 'IN_PROGRESS' : currentActive.status,
          },
        });
      }
      return true;
    }

    const errMsg = res.error || 'تعذر إرسال الرسالة، تم الاحتفاظ بالنص للمحاولة مرة أخرى';
    set({ error: errMsg });
    toast.error(errMsg);
    return false;
  },

  closeTicket: async (ticketId) => {
    const res = await api.closeSupportTicket(ticketId);
    if (res.data) {
      set({
        activeTicket: res.data,
        tickets: get().tickets.map((t) => (t.id === ticketId ? res.data! : t)),
      });
      toast.success('تم إغلاق التذكرة بنجاح');
      return true;
    }
    toast.error(res.error || 'تعذر إغلاق التذكرة');
    return false;
  },

  addIncomingMessage: (ticketId, message) => {
    const currentActive = get().activeTicket;
    if (currentActive && currentActive.id === ticketId) {
      const existingMessages = currentActive.messages || [];
      if (!existingMessages.some((m) => m.id === message.id)) {
        set({
          activeTicket: {
            ...currentActive,
            messages: [...existingMessages, message],
          },
        });
      }
    }
  },

  applyTicketEvent: (data) => {
    const ticketId = data?.ticket_id;
    if (!ticketId || !data?.status) return;
    const currentActive = get().activeTicket;
    if (currentActive && currentActive.id === ticketId) {
      set({
        activeTicket: {
          ...currentActive,
          status: data.status,
          status_display: data.status_display || currentActive.status_display,
        },
      });
    }
    set({
      tickets: get().tickets.map((t) =>
        t.id === ticketId
          ? { ...t, status: data.status, status_display: data.status_display || t.status_display }
          : t
      ),
    });
  },
}));
