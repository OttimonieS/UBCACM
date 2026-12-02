import { getAuthToken, markServerOnline, probeServerHealth } from './apiClient';
import { buildWsUrl, getResolvedServerUrl, resolveServerUrlAsync } from './serverConfig';

export interface RealtimeEnvelope<T = unknown> {
  event: string;
  event_id?: string;
  revision?: number;
  actor?: string | null;
  timestamp?: string;
  data: T;
}

export type WsConnectionState = 'disconnected' | 'connecting' | 'connected';

export interface RealtimeStatusSnapshot {
  state: WsConnectionState;
  revision: number;
  lastEventAt: string | null;
  lastError: string | null;
  clientId: string | null;
}

type EventHandler<T = unknown> = (envelope: RealtimeEnvelope<T>) => void;

class RealtimeClientManager {
  private socket: WebSocket | null = null;
  private role = 'projector';
  private started = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private attempt = 0;
  private hasConnectedBefore = false;

  private status: RealtimeStatusSnapshot = {
    state: 'disconnected',
    revision: 0,
    lastEventAt: null,
    lastError: null,
    clientId: null,
  };

  private eventSubscribers = new Map<string, Set<EventHandler>>();
  private statusSubscribers = new Set<(snap: RealtimeStatusSnapshot) => void>();
  private lifecycleBound = false;
  private openSeq = 0;

  private ensureLifecycleHooks() {
    if (this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = true;
    const handleUnload = () => {
      this.cleanupSocket();
    };
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pageshow', (evt) => {
      if ((evt as PageTransitionEvent).persisted && this.started && !this.socket) {
        this.attempt = 0;
        void this.openSocket();
      }
    });
  }

  public getStatus(): RealtimeStatusSnapshot {
    return { ...this.status };
  }

  public subscribeStatus(listener: (snap: RealtimeStatusSnapshot) => void): () => void {
    this.statusSubscribers.add(listener);
    listener({ ...this.status });
    return () => {
      this.statusSubscribers.delete(listener);
    };
  }

  public subscribe<T = unknown>(eventName: string, handler: EventHandler<T>): () => void {
    let set = this.eventSubscribers.get(eventName);
    if (!set) {
      set = new Set();
      this.eventSubscribers.set(eventName, set);
    }
    const wrapped = handler as EventHandler;
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  }

  public subscribeMany<T = unknown>(eventNames: string[], handler: EventHandler<T>): () => void {
    const unsubs = eventNames.map((name) => this.subscribe<T>(name, handler));
    return () => {
      unsubs.forEach((u) => u());
    };
  }

  private hasStatusChanged(prev: RealtimeStatusSnapshot, next: RealtimeStatusSnapshot): boolean {
    return (
      prev.state !== next.state ||
      prev.clientId !== next.clientId ||
      prev.lastError !== next.lastError
    );
  }

  private emitStatus() {
    const snap = { ...this.status };
    this.statusSubscribers.forEach((fn) => {
      try {
        fn(snap);
      } catch {
        // Ignore subscriber error
      }
    });
  }

  private emitEvent(envelope: RealtimeEnvelope) {
    const exact = this.eventSubscribers.get(envelope.event);
    if (exact) {
      exact.forEach((fn) => {
        try {
          fn(envelope);
        } catch {
          // Ignore handler error
        }
      });
    }
    const wildcard = this.eventSubscribers.get('*');
    if (wildcard) {
      wildcard.forEach((fn) => {
        try {
          fn(envelope);
        } catch {
          // Ignore handler error
        }
      });
    }
  }

  public connect(role?: string) {
    this.ensureLifecycleHooks();
    const targetRole = role || this.role;
    const sameRoleActive =
      this.started &&
      targetRole === this.role &&
      (this.status.state === 'connecting' ||
        this.status.state === 'connected' ||
        (this.socket !== null && (this.socket.readyState === 0 || this.socket.readyState === 1)));
    if (sameRoleActive) {
      return;
    }
    if (role) {
      this.role = role;
    }
    this.started = true;
    void this.openSocket();
  }

  public reconnect(role?: string) {
    this.ensureLifecycleHooks();
    if (role) {
      this.role = role;
    }
    this.cleanupSocket();
    this.attempt = 0;
    if (this.started || role) {
      this.started = true;
      this.openSocket();
    }
  }

  public disconnect() {
    this.started = false;
    this.hasConnectedBefore = false;
    this.cleanupSocket();
    this.status = {
      ...this.status,
      state: 'disconnected',
      clientId: null,
    };
    this.emitStatus();
  }

  public send(type: string, data?: unknown): boolean {
    if (!this.socket || this.socket.readyState !== 1) {
      return false;
    }
    try {
      this.socket.send(JSON.stringify({ type, data: data ?? null }));
      return true;
    } catch {
      return false;
    }
  }

  private cleanupSocket() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.onopen = null;
        this.socket.onmessage = null;
        this.socket.onerror = null;
        this.socket.onclose = null;
        this.socket.close();
      } catch {
        // Ignore close error
      }
      this.socket = null;
    }
  }

  private async openSocket() {
    if (!this.started) return;
    const WsCtor =
      typeof WebSocket !== 'undefined'
        ? WebSocket
        : (globalThis as unknown as { WebSocket?: typeof WebSocket }).WebSocket;
    if (!WsCtor) {
      return;
    }

    this.cleanupSocket();
    const seq = ++this.openSeq;
    this.status = { ...this.status, state: 'connecting' };
    this.emitStatus();

    await resolveServerUrlAsync();
    if (!this.started || seq !== this.openSeq) return;

    const token = this.role === 'projector' ? null : getAuthToken();
    const url = buildWsUrl(token, this.role);

    try {
      const ws = new WsCtor(url);
      this.socket = ws;

      ws.onopen = () => {
        if (this.socket !== ws || seq !== this.openSeq) return;
        const isReconnect = this.hasConnectedBefore;
        this.hasConnectedBefore = true;
        this.attempt = 0;
        markServerOnline(getResolvedServerUrl());
        this.status = {
          ...this.status,
          state: 'connected',
          lastError: null,
        };
        this.emitStatus();

        this.heartbeatTimer = setInterval(() => {
          this.send('ping');
        }, 15000);

        if (isReconnect) {
          this.emitEvent({
            event: '__reconnected__',
            timestamp: new Date().toISOString(),
            data: { role: this.role },
          });
        }
      };

      ws.onmessage = (evt) => {
        if (this.socket !== ws || seq !== this.openSeq) return;
        try {
          const parsed = JSON.parse(String(evt.data)) as RealtimeEnvelope;
          if (!parsed || typeof parsed.event !== 'string') return;

          const prevSnap = { ...this.status };
          if (typeof parsed.revision === 'number') {
            this.status.revision = Math.max(this.status.revision, parsed.revision);
          }
          this.status.lastEventAt = parsed.timestamp || new Date().toISOString();

          if (parsed.event === 'connection.welcome' && parsed.data && typeof parsed.data === 'object') {
            const d = parsed.data as { client_id?: string; stage_revision?: number };
            if (d.client_id) {
              this.status.clientId = d.client_id;
            }
          }

          if (this.hasStatusChanged(prevSnap, this.status)) {
            this.emitStatus();
          }
          this.emitEvent(parsed);
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onerror = () => {
        if (this.socket !== ws || seq !== this.openSeq) return;
        const prevSnap = { ...this.status };
        this.status = {
          ...this.status,
          lastError: 'Koneksi WebSocket terganggu',
        };
        if (this.hasStatusChanged(prevSnap, this.status)) {
          this.emitStatus();
        }
      };

      ws.onclose = () => {
        if (this.socket !== ws || seq !== this.openSeq) return;
        this.cleanupSocket();
        this.status = {
          ...this.status,
          state: 'disconnected',
        };
        this.emitStatus();
        if (this.started) {
          void probeServerHealth(2000);
          this.scheduleReconnect();
        }
      };
    } catch (err) {
      this.status = {
        ...this.status,
        state: 'disconnected',
        lastError: err instanceof Error ? err.message : String(err),
      };
      this.emitStatus();
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (!this.started || this.reconnectTimer) return;
    const baseDelay = Math.min(6000, 750 * Math.pow(2, this.attempt));
    const jitter = Math.floor(Math.random() * 250);
    this.attempt = Math.min(this.attempt + 1, 5);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, baseDelay + jitter);
  }
}

export const realtimeClient = new RealtimeClientManager();
