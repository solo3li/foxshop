import { Centrifuge, Subscription } from 'centrifuge';
import { api, API_BASE_URL } from './client';

type MessageHandler = (data: any) => void;
type ConnectionListener = (connected: boolean) => void;

export class CentrifugoClient {
  private client: Centrifuge | null = null;
  private handlersMap: Map<string, Set<MessageHandler>> = new Map();
  private subsMap: Map<string, Subscription> = new Map();
  private wiredSubs: WeakSet<Subscription> = new WeakSet();
  private connectionListeners: Set<ConnectionListener> = new Set();
  private connected: boolean = false;
  private connectingOrConnected: boolean = false;

  private getWsUrl(): string {
    const envWs = import.meta.env.VITE_WS_URL;
    if (envWs && typeof envWs === 'string' && envWs.trim()) {
      const cleaned = envWs.trim();
      if (!(API_BASE_URL.startsWith('https://') && cleaned.startsWith('ws://'))) {
        return cleaned;
      }
    }
    try {
      const parsed = new URL(API_BASE_URL);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/connection/websocket`;
    } catch {
      if (typeof window !== 'undefined' && window.location && window.location.hostname) {
        const { protocol, hostname } = window.location;
        if (protocol === 'https:' && hostname.endsWith('.nip.io')) {
          const apiHost = hostname
            .replace(/^(supervisor-nawlny|merchant-nawlny|tager-nawlny|nawlny)\./, 'api-nawlny.')
            .replace(/^(supervisor-foxshop|supervisor)\./, 'api-foxshop.');
          return `wss://${apiHost}/connection/websocket`;
        }
        const wsProto = protocol === 'https:' ? 'wss:' : 'ws:';
        return `${wsProto}//${hostname}:8180/connection/websocket`;
      }
      return 'ws://localhost:8180/connection/websocket';
    }
  }

  private setConnected(next: boolean) {
    if (this.connected === next) return;
    this.connected = next;
    this.connectionListeners.forEach((cb) => {
      try {
        cb(next);
      } catch {
        // ignore listener errors
      }
    });
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public onConnectionChange(listener: ConnectionListener): () => void {
    this.connectionListeners.add(listener);
    listener(this.connected);
    return () => {
      this.connectionListeners.delete(listener);
    };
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

  async connect(_userId?: string) {
    if (this.client) {
      if (!this.connectingOrConnected) {
        this.connectingOrConnected = true;
        this.client.connect();
      }
      return;
    }

    const wsUrl = this.getWsUrl();
    this.connectingOrConnected = true;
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

    this.client.on('connected', () => {
      this.connectingOrConnected = true;
      this.setConnected(true);
    });

    this.client.on('connecting', () => {
      this.connectingOrConnected = true;
      this.setConnected(false);
    });

    this.client.on('disconnected', () => {
      this.connectingOrConnected = false;
      this.setConnected(false);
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
              // ignore cleanup errors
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
          // ignore cleanup errors
        }
      });
      this.subsMap.clear();
      this.client.disconnect();
      this.client = null;
    }
    this.handlersMap.clear();
    this.connectingOrConnected = false;
    this.setConnected(false);
  }
}

export const centrifugo = new CentrifugoClient();
