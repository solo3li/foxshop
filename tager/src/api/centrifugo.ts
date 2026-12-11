import { Centrifuge, Subscription } from 'centrifuge';
import { api } from './client';

type MessageHandler = (data: any) => void;

export class CentrifugoClient {
  private client: Centrifuge | null = null;
  private handlersMap: Map<string, Set<MessageHandler>> = new Map();
  private subsMap: Map<string, Subscription> = new Map();

  private getWsUrl(): string {
    if (typeof window !== 'undefined' && window.location && window.location.hostname) {
      const { protocol, hostname } = window.location;
      if (protocol === 'https:' && hostname.endsWith('.nip.io')) {
        const apiHost = hostname.replace(/^(tager-foxshop|tager|merchant-foxshop)\./, 'api-foxshop.');
        return `wss://${apiHost}/connection/websocket`;
      }
      const wsProto = protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${hostname}:8180/connection/websocket`;
    }
    return 'ws://localhost:8180/connection/websocket';
  }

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
          } catch (e) {
            console.error(`Error in channel ${channel} handler:`, e);
          }
        });
      }
    });
    sub.subscribe();
    this.subsMap.set(channel, sub);
  }

  async connect() {
    if (this.client) {
      this.client.connect();
      return;
    }

    const wsUrl = this.getWsUrl();
    this.client = new Centrifuge(wsUrl, {
      getToken: async () => {
        try {
          const tokenRes = await api.client.get('/api/v1/realtime/token/');
          return tokenRes.data?.token || '';
        } catch (err) {
          console.warn('[Centrifugo] Could not fetch connection token:', err);
          return '';
        }
      },
    });

    for (const channel of this.handlersMap.keys()) {
      this.ensureSubscription(channel);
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
    }

    return () => {
      const handlers = this.handlersMap.get(channel);
      if (handlers) {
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
      }
    };
  }

  close() {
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
    this.handlersMap.clear();
  }
}

export const centrifugo = new CentrifugoClient();
