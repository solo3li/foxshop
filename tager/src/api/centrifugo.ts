import { Centrifuge, Subscription, State } from 'centrifuge';
import { api, API_BASE_URL } from './client';

type MessageHandler = (data: any) => void;

export class CentrifugoClient {
  private client: Centrifuge | null = null;
  private handlersMap: Map<string, Set<MessageHandler>> = new Map();
  private subsMap: Map<string, Subscription> = new Map();
  private wiredSubs: WeakSet<Subscription> = new WeakSet();

  private getWsUrl(): string {
    const explicitWs = import.meta.env.VITE_CENTRIFUGO_WS_URL;
    if (explicitWs && typeof explicitWs === 'string' && explicitWs.trim()) {
      const cleaned = explicitWs.trim();
      if (!(API_BASE_URL.startsWith('https://') && cleaned.startsWith('ws://'))) {
        return cleaned;
      }
    }
    try {
      const parsed = new URL(API_BASE_URL);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/connection/websocket`;
    } catch {
      return 'ws://localhost:8180/connection/websocket';
    }
  }

  private ensureSubscription(channel: string) {
    if (!this.client || this.subsMap.has(channel)) return;
    const existing = this.client.getSubscription(channel);
    const sub = existing || this.client.newSubscription(channel);
    if (!this.wiredSubs.has(sub)) {
      this.wiredSubs.add(sub);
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
    }
    sub.subscribe();
    this.subsMap.set(channel, sub);
  }

  private pendingToken: string | null = null;

  connect(pendingToken?: string) {
    const nextPending = pendingToken || null;
    if (this.client && this.pendingToken !== nextPending) {
      this.close();
    }
    this.pendingToken = nextPending;

    if (this.client) {
      if (this.client.state === State.Disconnected) {
        this.client.connect();
      }
      for (const channel of this.handlersMap.keys()) {
        this.ensureSubscription(channel);
      }
      return;
    }

    const wsUrl = this.getWsUrl();
    this.client = new Centrifuge(wsUrl, {
      getToken: async () => {
        try {
          const headers = this.pendingToken ? { 'X-Pending-Token': this.pendingToken } : undefined;
          const tokenRes = await api.get<{ token?: string }>('/api/v1/realtime/token/', headers);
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
            try {
              sub.unsubscribe();
              this.client.removeSubscription(sub);
            } catch {
              // ignore cleanup error
            }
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
        } catch {
          // ignore cleanup error
        }
      });
      this.subsMap.clear();
      this.client.disconnect();
      this.client = null;
    }
    this.handlersMap.clear();
  }
}

export const centrifugo = new CentrifugoClient();
