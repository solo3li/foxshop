import { Centrifuge, Subscription } from 'centrifuge';
import { getCentrifugoWsUrl } from '@/lib/config';
import { api } from './api';

type MessageHandler = (data: any) => void;

class CentrifugoClient {
  private client: Centrifuge | null = null;
  private handlersMap = new Map<string, Set<MessageHandler>>();
  private subsMap = new Map<string, Subscription>();

  private ensureSubscription(channel: string) {
    if (!this.client || this.subsMap.has(channel)) return;
    const existing = this.client.getSubscription(channel);
    const sub = existing || this.client.newSubscription(channel);
    sub.on('publication', (ctx) => {
      const handlers = this.handlersMap.get(channel);
      if (handlers && ctx?.data) {
        handlers.forEach((fn) => {
          try {
            fn(ctx.data);
          } catch {}
        });
      }
    });
    sub.subscribe();
    this.subsMap.set(channel, sub);
  }

  connect() {
    if (typeof window === 'undefined') return;
    if (this.client) {
      this.client.connect();
      return;
    }
    this.client = new Centrifuge(getCentrifugoWsUrl(), {
      getToken: async () => {
        try {
          const res = await api.get<{ token?: string }>('/api/v1/realtime/token/');
          return res.data?.token || '';
        } catch {
          return '';
        }
      },
    });
    for (const ch of this.handlersMap.keys()) {
      this.ensureSubscription(ch);
    }
    this.client.connect();
  }

  subscribe(channel: string, callback: MessageHandler): () => void {
    if (!this.handlersMap.has(channel)) {
      this.handlersMap.set(channel, new Set());
    }
    this.handlersMap.get(channel)?.add(callback);
    if (this.client) {
      this.ensureSubscription(channel);
    } else if (typeof window !== 'undefined') {
      this.connect();
    }
    return () => {
      const handlers = this.handlersMap.get(channel);
      if (!handlers) return;
      handlers.delete(callback);
      if (handlers.size === 0) {
        this.handlersMap.delete(channel);
        const sub = this.subsMap.get(channel);
        if (sub && this.client) {
          sub.unsubscribe();
          this.client.removeSubscription(sub);
          this.subsMap.delete(channel);
        }
      }
    };
  }

  disconnect() {
    if (this.client) {
      this.subsMap.forEach((sub) => {
        try {
          sub.unsubscribe();
          this.client?.removeSubscription(sub);
        } catch {}
      });
      this.subsMap.clear();
      this.client.disconnect();
      this.client = null;
    }
  }
}

export const centrifugo = new CentrifugoClient();
