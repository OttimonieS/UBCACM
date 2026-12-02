import { invokeCommand, isTauriEnvironment } from './tauri';

const CLIENT_CONFIG_KEY = 'gbd_server_client_config_v1';
const DEVICE_LABEL_KEY = 'gbd_device_label_v1';

export interface ClientServerConfig {
  mode: 'auto' | 'host' | 'client';
  remoteUrl: string;
  deviceLabel: string;
}

export interface ConnectedClientInfo {
  client_id: string;
  role: string;
  username?: string | null;
  device_name?: string | null;
  ip: string;
  connected_at: string;
  last_seen_at: string;
}

export interface BackupRecord {
  id: string;
  file_name: string;
  file_path: string;
  size_bytes: number;
  trigger_type: string;
  integrity_status: string;
  created_at: string;
}

export interface IntegrityReport {
  ok: boolean;
  integrity_check: string;
  foreign_key_violations: number;
  schema_version: number;
  participants_count: number;
  prizes_count: number;
  draws_count: number;
  receipts_count: number;
  users_count: number;
  audit_logs_count: number;
  checked_at: string;
}

export interface TauriServerStatus {
  running: boolean;
  mode: 'host' | 'client';
  bind_host: string;
  port: number;
  remote_url: string;
  backup_interval_secs: number;
  lan_ips: string[];
  lan_urls: string[];
  connected_clients: ConnectedClientInfo[];
  last_error?: string | null;
}

export interface ServerHealthInfo {
  status: string;
  server_time: string;
  started_at: string;
  uptime_seconds: number;
  bind_host: string;
  port: number;
  lan_ips: string[];
  urls: string[];
  revision: number;
  connected_clients: ConnectedClientInfo[];
  connected_clients_count: number;
  database: {
    ok: boolean;
    integrity_check: string;
    foreign_key_violations: number;
    schema_version: number;
    participants_count: number;
    prizes_count: number;
    draws_count: number;
    receipts_count: number;
  };
  latest_backup?: BackupRecord | null;
}

let runtimeUrlOverride: string | null = null;
let cachedTauriStatus: TauriServerStatus | null = null;
let initPromise: Promise<string> | null = null;
const configListeners = new Set<() => void>();

function notifyListeners() {
  configListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function subscribeServerConfig(listener: () => void): () => void {
  configListeners.add(listener);
  return () => {
    configListeners.delete(listener);
  };
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

export function getDefaultDeviceLabel(): string {
  if (typeof window !== 'undefined' && window.localStorage) {
    const saved = window.localStorage.getItem(DEVICE_LABEL_KEY);
    if (saved && saved.trim()) return saved.trim();
  }
  if (isTauriEnvironment()) return 'Desktop App';
  if (typeof navigator !== 'undefined' && navigator.userAgent) {
    if (navigator.userAgent.includes('Edg/')) return 'Edge Browser';
    if (navigator.userAgent.includes('Chrome/')) return 'Chrome Browser';
    if (navigator.userAgent.includes('Firefox/')) return 'Firefox Browser';
  }
  return 'Web Client';
}

export function getClientConfig(): ClientServerConfig {
  const fallback: ClientServerConfig = {
    mode: 'auto',
    remoteUrl: '',
    deviceLabel: getDefaultDeviceLabel(),
  };
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(CLIENT_CONFIG_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ClientServerConfig>;
    return {
      mode: parsed.mode === 'host' || parsed.mode === 'client' ? parsed.mode : 'auto',
      remoteUrl: parsed.remoteUrl ? normalizeServerUrl(parsed.remoteUrl) : '',
      deviceLabel: parsed.deviceLabel?.trim() || getDefaultDeviceLabel(),
    };
  } catch {
    return fallback;
  }
}

export function saveClientConfig(cfg: Partial<ClientServerConfig>): ClientServerConfig {
  const current = getClientConfig();
  const next: ClientServerConfig = {
    mode: cfg.mode ?? current.mode,
    remoteUrl: cfg.remoteUrl !== undefined ? normalizeServerUrl(cfg.remoteUrl) : current.remoteUrl,
    deviceLabel: cfg.deviceLabel?.trim() || current.deviceLabel,
  };
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(CLIENT_CONFIG_KEY, JSON.stringify(next));
    window.localStorage.setItem(DEVICE_LABEL_KEY, next.deviceLabel);
  }
  notifyListeners();
  return next;
}

export function setServerBaseUrlOverride(url: string | null) {
  runtimeUrlOverride = url ? normalizeServerUrl(url) : null;
  notifyListeners();
}

export function getCachedTauriServerStatus(): TauriServerStatus | null {
  return cachedTauriStatus;
}

export async function refreshTauriServerStatus(): Promise<TauriServerStatus | null> {
  if (!isTauriEnvironment()) return null;
  try {
    const status = await invokeCommand<TauriServerStatus>('server_get_status');
    cachedTauriStatus = status;
    notifyListeners();
    return status;
  } catch {
    return cachedTauriStatus;
  }
}

export async function updateTauriServerConfig(params: {
  mode: 'host' | 'client';
  bind_host: string;
  port: number;
  remote_url: string;
  backup_interval_secs?: number;
}): Promise<TauriServerStatus> {
  const updated = await invokeCommand<TauriServerStatus>('server_update_config_and_restart', {
    config: {
      mode: params.mode,
      bind_host: params.bind_host.trim() || '0.0.0.0',
      port: Number(params.port) || 8787,
      remote_url: normalizeServerUrl(params.remote_url),
      backup_interval_secs: params.backup_interval_secs ?? 600,
    },
  });
  cachedTauriStatus = updated;
  if (updated.mode === 'client' && updated.remote_url) {
    saveClientConfig({ mode: 'client', remoteUrl: updated.remote_url });
  } else if (updated.mode === 'host') {
    saveClientConfig({ mode: 'host', remoteUrl: '' });
  }
  notifyListeners();
  return updated;
}

export function getResolvedServerUrl(): string {
  if (runtimeUrlOverride) return runtimeUrlOverride;

  const nodeEnv = (globalThis as unknown as { process?: { env?: Record<string, string> } }).process
    ?.env;
  if (nodeEnv?.GBD_SERVER_URL) {
    return normalizeServerUrl(nodeEnv.GBD_SERVER_URL);
  }

  const clientCfg = getClientConfig();
  if (clientCfg.mode === 'client' && clientCfg.remoteUrl) {
    return clientCfg.remoteUrl;
  }

  if (isTauriEnvironment()) {
    if (cachedTauriStatus) {
      if (cachedTauriStatus.mode === 'client' && cachedTauriStatus.remote_url) {
        return normalizeServerUrl(cachedTauriStatus.remote_url);
      }
      return `http://127.0.0.1:${cachedTauriStatus.port || 8787}`;
    }
    return 'http://127.0.0.1:8787';
  }

  if (typeof window !== 'undefined' && window.location) {
    const origin = window.location.origin;
    if (origin && (origin.startsWith('http://') || origin.startsWith('https://'))) {
      // Note: When running Vite dev server locally on 5173/1420 without override,
      // allow optional VITE_API_BASE_URL; otherwise derive from current origin!
      const envVite = (import.meta as unknown as { env?: Record<string, string> })?.env
        ?.VITE_API_BASE_URL;
      if (envVite) {
        return normalizeServerUrl(envVite);
      }
      return origin;
    }
  }

  return 'http://127.0.0.1:8787';
}

export async function resolveServerUrlAsync(): Promise<string> {
  if (isTauriEnvironment() && !cachedTauriStatus) {
    if (!initPromise) {
      initPromise = refreshTauriServerStatus().then(() => getResolvedServerUrl());
    }
    return initPromise;
  }
  return getResolvedServerUrl();
}

export function buildWsUrl(token?: string | null, role?: string): string {
  const httpBase = getResolvedServerUrl();
  const wsBase = httpBase.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  const url = new URL(`${wsBase}/ws`);
  if (token) {
    url.searchParams.set('token', token);
  }
  if (role) {
    url.searchParams.set('role', role);
  }
  const label = getClientConfig().deviceLabel;
  if (label) {
    url.searchParams.set('device_name', label);
  }
  return url.toString();
}

export interface ServerConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  httpOk?: boolean;
  wsOk?: boolean;
  wsLatencyMs?: number;
  wsError?: string;
  health?: ServerHealthInfo;
  error?: string;
}

function testWebSocketHandshake(
  httpBase: string,
  timeoutMs: number
): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  if (typeof WebSocket === 'undefined') {
    return Promise.resolve({ ok: true, latencyMs: 0 });
  }
  const wsBase = httpBase.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  const start = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let socket: WebSocket | null = null;
    const finish = (res: { ok: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try {
        socket?.close();
      } catch {
        // ignore close error
      }
      resolve({ ok: res.ok, latencyMs: Date.now() - start, error: res.error });
    };
    timer = setTimeout(() => {
      finish({ ok: false, error: `WebSocket handshake timeout (${wsBase}/ws)` });
    }, timeoutMs);
    try {
      const probeUrl = `${wsBase}/ws?role=probe&device_name=ConnectionProbe`;
      socket = new WebSocket(probeUrl);
      socket.onmessage = () => finish({ ok: true });
      socket.onerror = () => finish({ ok: false, error: `WebSocket connection failed (${wsBase}/ws)` });
      socket.onclose = (ev) => {
        if (!settled && ev.code !== 1000) {
          finish({ ok: false, error: `WebSocket closed unexpectedly (code ${ev.code})` });
        }
      };
    } catch (err) {
      finish({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
}

export async function testServerConnection(
  candidateUrl: string,
  timeoutMs = 3500
): Promise<ServerConnectionTestResult> {
  const base = normalizeServerUrl(candidateUrl);
  if (!base) {
    return { ok: false, httpOk: false, wsOk: false, latencyMs: 0, error: 'URL server tidak boleh kosong.' };
  }
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/api/health`, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      return {
        ok: false,
        httpOk: false,
        wsOk: false,
        latencyMs,
        error: `Server merespons HTTP ${res.status}`,
      };
    }
    const health = (await res.json()) as ServerHealthInfo;
    const httpOk = health.status === 'ok' && Boolean(health.database?.ok);
    if (!httpOk) {
      return {
        ok: false,
        httpOk: false,
        wsOk: false,
        latencyMs,
        health,
        error: 'Database Central Server belum siap.',
      };
    }
    const wsRes = await testWebSocketHandshake(base, Math.max(2000, timeoutMs));
    return {
      ok: httpOk && wsRes.ok,
      httpOk,
      wsOk: wsRes.ok,
      wsLatencyMs: wsRes.latencyMs,
      wsError: wsRes.error,
      latencyMs,
      health,
      error: wsRes.ok ? undefined : wsRes.error,
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? `Timeout menghubungkan ke ${base}`
        : err instanceof Error
          ? err.message
          : String(err);
    return { ok: false, httpOk: false, wsOk: false, latencyMs, error: msg };
  } finally {
    clearTimeout(timer);
  }
}
