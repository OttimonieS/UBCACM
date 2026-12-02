import { resolveServerUrlAsync, testServerConnection } from './serverConfig';

export const AUTH_TOKEN_KEY = 'gbd_auth_token_v1';

export type ServerConnectivityStatus = 'connecting' | 'online' | 'offline';

export interface ConnectivitySnapshot {
  status: ServerConnectivityStatus;
  serverUrl: string;
  lastError: string | null;
  lastSuccessAt: string | null;
  lastLatencyMs: number | null;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly payload?: unknown;

  constructor(status: number, message: string, payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

export class NetworkOfflineError extends Error {
  public readonly serverUrl: string;

  constructor(serverUrl: string, causeMessage?: string) {
    super(
      `Tidak dapat terhubung ke Central Server (${serverUrl})${causeMessage ? `: ${causeMessage}` : ''}. Perubahan tidak disimpan ke database lokal untuk mencegah data tidak sinkron.`
    );
    this.name = 'NetworkOfflineError';
    this.serverUrl = serverUrl;
  }
}

let memoryToken: string | null = null;
let connectivityState: ConnectivitySnapshot = {
  status: 'connecting',
  serverUrl: '',
  lastError: null,
  lastSuccessAt: null,
  lastLatencyMs: null,
};

const connectivityListeners = new Set<(snap: ConnectivitySnapshot) => void>();

function notifyConnectivity() {
  const snap = { ...connectivityState };
  connectivityListeners.forEach((fn) => {
    try {
      fn(snap);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function getConnectivitySnapshot(): ConnectivitySnapshot {
  return { ...connectivityState };
}

export function subscribeConnectivity(listener: (snap: ConnectivitySnapshot) => void): () => void {
  connectivityListeners.add(listener);
  listener({ ...connectivityState });
  return () => {
    connectivityListeners.delete(listener);
  };
}

export function markServerConnecting(serverUrl?: string) {
  connectivityState = {
    ...connectivityState,
    status: 'connecting',
    serverUrl: serverUrl ?? connectivityState.serverUrl,
  };
  notifyConnectivity();
}

export function markServerOnline(serverUrl: string, latencyMs?: number) {
  connectivityState = {
    status: 'online',
    serverUrl,
    lastError: null,
    lastSuccessAt: new Date().toISOString(),
    lastLatencyMs: latencyMs ?? connectivityState.lastLatencyMs,
  };
  notifyConnectivity();
}

export function markServerOffline(serverUrl: string, errorMessage: string) {
  connectivityState = {
    ...connectivityState,
    status: 'offline',
    serverUrl,
    lastError: errorMessage,
  };
  notifyConnectivity();
}

let inflightHealthProbe: Promise<boolean> | null = null;

export async function probeServerHealth(timeoutMs = 2500): Promise<boolean> {
  if (inflightHealthProbe) return inflightHealthProbe;
  inflightHealthProbe = (async () => {
    const baseUrl = await resolveServerUrlAsync();
    const res = await testServerConnection(baseUrl, timeoutMs);
    if (res.ok) {
      markServerOnline(baseUrl, res.latencyMs);
      return true;
    }
    markServerOffline(baseUrl, res.error || 'Server tidak merespons');
    return false;
  })().finally(() => {
    inflightHealthProbe = null;
  });
  return inflightHealthProbe;
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

let unauthorizedHandler: (() => void) | null = null;

export function getAuthToken(): string | null {
  if (memoryToken) return memoryToken;
  if (typeof window !== 'undefined' && window.localStorage) {
    const stored = window.localStorage.getItem(AUTH_TOKEN_KEY);
    if (stored) {
      memoryToken = stored;
      return stored;
    }
  }
  return null;
}

export function setAuthToken(token: string | null) {
  memoryToken = token;
  if (typeof window !== 'undefined' && window.localStorage) {
    if (token) {
      window.localStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_KEY);
    }
  }
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  skipIdempotency?: boolean;
  skipAuth?: boolean;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const baseUrl = await resolveServerUrlAsync();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const fullUrl = `${baseUrl}${normalizedPath}`;
  const method = options.method ?? 'GET';

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.headers ?? {}),
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (!options.skipAuth) {
    const token = getAuthToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  if (
    !options.skipIdempotency &&
    (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE')
  ) {
    headers['X-Idempotency-Key'] = options.idempotencyKey ?? createIdempotencyKey();
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 15000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();

  try {
    const response = await fetch(fullUrl, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const latencyMs = Date.now() - start;
    markServerOnline(baseUrl, latencyMs);

    const contentType = response.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const parsedBody = isJson
      ? await response.json().catch(() => null)
      : await response.text().catch(() => '');

    if (!response.ok) {
      const msg =
        (parsedBody && typeof parsedBody === 'object' && 'error' in parsedBody
          ? String((parsedBody as { error?: unknown }).error)
          : typeof parsedBody === 'string' && parsedBody
            ? parsedBody
            : `HTTP ${response.status}`) || `HTTP ${response.status}`;

      if (response.status === 401 && !options.skipAuth) {
        if (normalizedPath !== '/api/auth/logout' && unauthorizedHandler) {
          try {
            unauthorizedHandler();
          } catch {
            // Ignore handler failure
          }
        }
        throw new ApiError(401, msg, parsedBody);
      }

      throw new ApiError(response.status, msg, parsedBody);
    }

    return parsedBody as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    const reason =
      err instanceof Error && err.name === 'AbortError'
        ? `Request timeout (${timeoutMs}ms)`
        : err instanceof Error
          ? err.message
          : String(err);
    markServerOffline(baseUrl, reason);
    throw new NetworkOfflineError(baseUrl, reason);
  } finally {
    clearTimeout(timer);
  }
}
