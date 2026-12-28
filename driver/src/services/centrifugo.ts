import { Platform } from 'react-native';
import { Centrifuge, Subscription } from 'centrifuge';
import { api } from './api';

type MessageHandler = (data: any) => void;
type ConnectionChangeHandler = (connected: boolean) => void;

class CentrifugoClient {
  private client: Centrifuge | null = null;
  private connected = false;
  private pendingToken: string | null = null;
  private handlersMap: Map<string, Set<MessageHandler>> = new Map();
  private subsMap: Map<string, Subscription> = new Map();
  private wiredSubs: WeakSet<Subscription> = new WeakSet();
  private connectionListeners: Set<ConnectionChangeHandler> = new Set();

  private setConnectedState(next: boolean) {
    if (this.connected === next) return;
    this.connected = next;
    this.connectionListeners.forEach((cb) => {
      try {
        cb(next);
      } catch (e) {
        console.error('[Centrifugo] Error in connectionChange listener:', e);
      }
    });
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public onConnectionChange(cb: ConnectionChangeHandler): () => void {
    this.connectionListeners.add(cb);
    return () => {
      this.connectionListeners.delete(cb);
    };
  }

  private getWsUrl(): string {
    if (typeof window !== 'undefined' && window.location && window.location.hostname) {
      const { protocol, hostname } = window.location;
      if (protocol === 'https:' && hostname.endsWith('.nip.io')) {
        const apiHost = hostname
          .replace(/^(driver-nawlny|nawlny)\./, 'api-nawlny.')
          .replace(/^(driver-foxshop|driver)\./, 'api-foxshop.');
        return `wss://${apiHost}/connection/websocket`;
      }
    }
    const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '');
    const envWs = process.env.EXPO_PUBLIC_CENTRIFUGO_URL;
    if (apiUrl && apiUrl.startsWith('https://')) {
      if (envWs && envWs.startsWith('wss://')) {
        return envWs;
      }
      return `${apiUrl.replace(/^https:\/\//, 'wss://')}/connection/websocket`;
    }
    if (envWs) {
      return envWs;
    }
    const host = Platform.OS === 'android' ? '10.0.2.2' : 'localhost';
    return `ws://${host}:8180/connection/websocket`;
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

  async connect(_userId?: string, pendingToken?: string) {
    if (pendingToken !== undefined) {
      this.pendingToken = pendingToken || null;
    }
    if (this.client) {
      for (const channel of this.handlersMap.keys()) {
        this.ensureSubscription(channel);
      }
      this.client.connect();
      return;
    }

    const wsUrl = this.getWsUrl();
    const client = new Centrifuge(wsUrl, {
      getToken: async () => {
        try {
          const activePending = this.pendingToken;
          const hasJwt = Boolean(api.getCachedToken());
          const qs = !hasJwt && activePending ? `?pending_token=${encodeURIComponent(activePending)}` : '';
          const headers = !hasJwt && activePending ? { 'X-Pending-Token': activePending } : undefined;
          const tokenRes = await api.request<{ token?: string }>(`/api/v1/realtime/token/${qs}`, {
            method: 'GET',
            ...(headers ? { headers } : {}),
          });
          return tokenRes.data?.token || '';
        } catch (err) {
          console.warn('[Centrifugo] Could not fetch connection token:', err);
          return '';
        }
      },
    });

    client.on('connected', () => {
      if (this.client === client) {
        this.setConnectedState(true);
      }
    });

    client.on('connecting', () => {
      if (this.client === client) {
        this.setConnectedState(false);
      }
    });

    client.on('disconnected', () => {
      if (this.client === client) {
        this.setConnectedState(false);
      }
    });

    this.client = client;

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

  disconnect() {
    if (!this.client) {
      // Not connected: preserve any pre-registered handlers (e.g. pending approval screen)
      return;
    }

    const wasConnected = this.connected;
    const clientToClose = this.client;
    this.client = null;

    this.subsMap.forEach((sub) => {
      try {
        sub.unsubscribe();
        clientToClose.removeSubscription(sub);
      } catch {}
    });
    this.subsMap.clear();

    try {
      clientToClose.disconnect();
    } catch {}

    this.setConnectedState(false);

    if (wasConnected) {
      this.handlersMap.clear();
    }
  }
}

export const centrifugo = new CentrifugoClient();
