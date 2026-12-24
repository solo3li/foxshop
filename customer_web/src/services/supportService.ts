import { api } from './api';

export interface SupportMessage {
  id: string;
  ticket?: string;
  sender_name: string;
  sender_role: string;
  message_text: string;
  attachment?: string | null;
  attachment_url?: string | null;
  attachment_type?: string | null;
  voice_note?: string | null;
  voice_note_url?: string | null;
  created_at: string;
}

export interface SupportTicketItem {
  id: string;
  ticket_number: string;
  user_name: string;
  order?: string | null;
  order_number?: string | null;
  category: string;
  category_display: string;
  priority: string;
  priority_display: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'WAITING_USER' | 'RESOLVED' | 'CLOSED';
  status_display: string;
  subject: string;
  assigned_agent_name?: string | null;
  last_message?: {
    sender_name: string;
    message_text: string;
    created_at: string;
  } | null;
  messages?: SupportMessage[];
  created_at: string;
  updated_at: string;
}

export const supportService = {
  getTickets: () => api.get<SupportTicketItem[]>('/api/v1/support/tickets/'),
  getTicketDetail: (id: string) =>
    api.get<SupportTicketItem>(`/api/v1/support/tickets/${id}/`),
  createTicket: (data: {
    subject: string;
    category: string;
    priority?: string;
    initial_message: string;
    order?: string;
  }) => api.post<SupportTicketItem>('/api/v1/support/tickets/', data),
  addMessage: (ticketId: string, payload: string | FormData) =>
    typeof payload === 'string'
      ? api.post<SupportMessage>(`/api/v1/support/tickets/${ticketId}/messages/`, {
          message_text: payload,
        })
      : api.post<SupportMessage>(`/api/v1/support/tickets/${ticketId}/messages/`, payload),
  closeTicket: (ticketId: string) =>
    api.patch<SupportTicketItem>(`/api/v1/support/tickets/${ticketId}/status/`, {
      status: 'CLOSED',
    }),
};
