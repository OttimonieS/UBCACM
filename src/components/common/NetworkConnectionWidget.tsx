import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Database,
  Globe,
  RefreshCw,
  Server,
  Settings2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  getConnectivitySnapshot,
  probeServerHealth,
  subscribeConnectivity,
  type ConnectivitySnapshot,
} from '@/services/apiClient';
import { realtimeClient, type RealtimeStatusSnapshot } from '@/services/realtimeClient';
import {
  getCachedTauriServerStatus,
  getClientConfig,
  getResolvedServerUrl,
  refreshTauriServerStatus,
  saveClientConfig,
  testServerConnection,
  updateTauriServerConfig,
  type ServerConnectionTestResult,
  type TauriServerStatus,
} from '@/services/serverConfig';
import { isTauriEnvironment } from '@/services/tauri';
import { Button } from './Button';
import { FormField, Input, Modal } from '@/components/ui';

interface ConnectionStatusPillProps {
  compact?: boolean;
  onClick?: () => void;
  className?: string;
}

export const ConnectionStatusPill: React.FC<ConnectionStatusPillProps> = ({
  compact = false,
  onClick,
  className = '',
}) => {
  const [conn, setConn] = useState<ConnectivitySnapshot>(() => getConnectivitySnapshot());
  const [wsSnap, setWsSnap] = useState<RealtimeStatusSnapshot>(() => realtimeClient.getStatus());

  useEffect(() => {
    const unsubConn = subscribeConnectivity(setConn);
    const unsubWs = realtimeClient.subscribeStatus(setWsSnap);
    if (getConnectivitySnapshot().status !== 'online') {
      void probeServerHealth(2500);
    }
    const timer = setInterval(() => {
      if (getConnectivitySnapshot().status !== 'online' || realtimeClient.getStatus().state !== 'connected') {
        void probeServerHealth(2500);
      }
    }, 5000);
    return () => {
      unsubConn();
      unsubWs();
      clearInterval(timer);
    };
  }, []);

  const isOffline = conn.status === 'offline';
  const isWsLive = wsSnap.state === 'connected';
  const isHttpOnline = conn.status === 'online';
  const resolvedUrl = conn.serverUrl || getResolvedServerUrl();
  const shortHost = resolvedUrl.replace(/^https?:\/\//i, '');

  const dotClass = isOffline
    ? 'bg-red-400 animate-pulse'
    : isWsLive || isHttpOnline
      ? 'bg-[#20B8A0]'
      : 'bg-amber-400 animate-pulse';

  const borderTone = isOffline
    ? 'border-red-500/40 bg-red-950/40 text-red-200 hover:border-red-400/60'
    : isWsLive || isHttpOnline
      ? 'border-[#20B8A0]/35 bg-[#0D243D] text-[#E6F7F4] hover:border-[#20B8A0]/60'
      : 'border-amber-500/35 bg-amber-950/30 text-amber-200 hover:border-amber-400/50';

  const statusText = isOffline
    ? 'Server Offline'
    : isWsLive
      ? 'Live Sync'
      : isHttpOnline
        ? 'Server Online'
        : 'Connecting...';

  return (
    <button
      type="button"
      onClick={onClick}
      title={`Central Server: ${resolvedUrl} (${statusText}${conn.lastLatencyMs != null ? ` • ${conn.lastLatencyMs}ms` : ''}) — Klik untuk pengaturan jaringan`}
      className={`inline-flex items-center gap-2 px-2.5 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer ${borderTone} ${className}`}
    >
      <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} />
      <span>{statusText}</span>
      {!compact && (
        <span className="hidden sm:inline text-[#9BAFC2] font-mono text-[10px]">
          {shortHost}
          {conn.lastLatencyMs != null && !isOffline ? ` (${conn.lastLatencyMs}ms)` : ''}
        </span>
      )}
      {onClick && <Settings2 className="w-3 h-3 text-[#9BAFC2]" />}
    </button>
  );
};

interface OfflineServerBannerProps {
  onOpenSettings?: () => void;
  onRetry?: () => void;
}

export const OfflineServerBanner: React.FC<OfflineServerBannerProps> = ({
  onOpenSettings,
  onRetry,
}) => {
  const [conn, setConn] = useState<ConnectivitySnapshot>(() => getConnectivitySnapshot());

  useEffect(() => {
    return subscribeConnectivity(setConn);
  }, []);

  if (conn.status !== 'offline') return null;

  return (
    <div className="bg-red-950/75 border-b border-red-500/40 px-4 py-2 text-xs text-red-100 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <WifiOff className="w-4 h-4 text-red-400 shrink-0" />
        <span>
          <strong>Koneksi ke Central Server Terputus</strong> ({conn.serverUrl || getResolvedServerUrl()}).
          Perubahan data ditolak untuk menjaga keakuratan database terpusat.
          {conn.lastError ? ` [${conn.lastError}]` : ''}
        </span>
      </div>
      <div className="flex items-center gap-2">
        {onRetry && (
          <Button
            variant="secondary"
            size="xs"
            onClick={() => {
              realtimeClient.reconnect();
              onRetry();
            }}
            leftIcon={<RefreshCw className="w-3 h-3" />}
          >
            Hubungkan Ulang
          </Button>
        )}
        {onOpenSettings && (
          <Button
            variant="primary"
            size="xs"
            onClick={onOpenSettings}
            leftIcon={<Settings2 className="w-3 h-3" />}
          >
            Pengaturan Server
          </Button>
        )}
      </div>
    </div>
  );
};

interface ConnectionSettingsModalProps {
  open: boolean;
  onClose: () => void;
  onConnected?: () => void;
}

export const ConnectionSettingsModal: React.FC<ConnectionSettingsModalProps> = ({
  open,
  onClose,
  onConnected,
}) => {
  const inTauri = isTauriEnvironment();
  const [clientCfg, setClientCfg] = useState(() => getClientConfig());
  const [tauriStatus, setTauriStatus] = useState<TauriServerStatus | null>(() =>
    getCachedTauriServerStatus()
  );
  const [mode, setMode] = useState<'host' | 'client'>('client');
  const [bindHost, setBindHost] = useState('0.0.0.0');
  const [port, setPort] = useState('8787');
  const [remoteUrl, setRemoteUrl] = useState('');
  const [clientHost, setClientHost] = useState('');
  const [clientPort, setClientPort] = useState('8787');
  const [deviceLabel, setDeviceLabel] = useState(clientCfg.deviceLabel);

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<ServerConnectionTestResult | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const syncRemoteParts = (urlStr: string) => {
    setRemoteUrl(urlStr);
    try {
      const parsed = new URL(urlStr.startsWith('http') ? urlStr : `http://${urlStr}`);
      setClientHost(parsed.hostname || '');
      setClientPort(parsed.port || (parsed.protocol === 'https:' ? '443' : '8787'));
    } catch {
      setClientHost('');
      setClientPort('8787');
    }
  };

  useEffect(() => {
    if (!open) return;
    const cfg = getClientConfig();
    setClientCfg(cfg);
    setDeviceLabel(cfg.deviceLabel);
    setTestResult(null);
    setSaveError(null);

    if (inTauri) {
      void refreshTauriServerStatus().then((st) => {
        if (!st) return;
        setTauriStatus(st);
        setMode(st.mode);
        setBindHost(st.bind_host || '0.0.0.0');
        setPort(String(st.port || 8787));
        syncRemoteParts(st.remote_url || cfg.remoteUrl || '');
      });
    } else {
      setMode('client');
      syncRemoteParts(cfg.remoteUrl || getResolvedServerUrl());
    }
  }, [open, inTauri]);

  const handleTest = async () => {
    const targetUrl =
      inTauri && mode === 'host'
        ? `http://127.0.0.1:${Number(port) || 8787}`
        : remoteUrl || getResolvedServerUrl();
    setTesting(true);
    setTestResult(null);
    const res = await testServerConnection(targetUrl);
    setTestResult(res);
    setTesting(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setSaving(true);
    try {
      if (inTauri) {
        const nextStatus = await updateTauriServerConfig({
          mode,
          bind_host: bindHost.trim() || '0.0.0.0',
          port: Number(port) || 8787,
          remote_url: mode === 'client' ? remoteUrl.trim() : '',
          backup_interval_secs: tauriStatus?.backup_interval_secs ?? 600,
        });
        setTauriStatus(nextStatus);
        saveClientConfig({
          mode,
          remoteUrl: mode === 'client' ? remoteUrl : '',
          deviceLabel,
        });
      } else {
        const cleanUrl = remoteUrl.trim();
        saveClientConfig({
          mode: cleanUrl && cleanUrl !== window.location.origin ? 'client' : 'auto',
          remoteUrl: cleanUrl,
          deviceLabel,
        });
      }

      realtimeClient.reconnect();
      void probeServerHealth(2500);
      onConnected?.();
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const copyText = (val: string) => {
    if (navigator?.clipboard) {
      void navigator.clipboard.writeText(val);
      setCopiedUrl(val);
      setTimeout(() => setCopiedUrl(null), 1800);
    }
  };

  return (
    <Modal
      open={open}
      title={
        <span className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-[#20B8A0]" />
          <span>Pengaturan Koneksi Central Server (LAN)</span>
        </span>
      }
      subtitle="Semua perangkat (Operator, Pemanggilan, Hadiah, Proyektor) wajib terhubung ke 1 Central Server."
      onClose={onClose}
      maxWidthClass="max-w-xl"
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Tutup
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleTest}
            isLoading={testing}
            leftIcon={<Wifi className="w-3.5 h-3.5" />}
            data-testid="server-config-test-btn"
          >
            Tes Koneksi (HTTP + WS)
          </Button>
          <Button
            type="submit"
            form="server-connection-form"
            variant="primary"
            size="sm"
            isLoading={saving}
            data-testid="server-config-save-btn"
          >
            Simpan & Hubungkan
          </Button>
        </>
      }
    >
      <form id="server-connection-form" onSubmit={handleSave} className="space-y-4">
        {saveError && (
          <div className="p-2.5 rounded border border-red-500/40 bg-red-950/40 text-xs text-red-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{saveError}</span>
          </div>
        )}

        {inTauri && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('host')}
              className={`p-3 rounded border text-left transition-colors ${
                mode === 'host'
                  ? 'border-[#20B8A0] bg-[#20B8A0]/10 text-[#F5F8FC]'
                  : 'border-[#1E3A5F] bg-[#071B32] text-[#9BAFC2] hover:text-[#F5F8FC]'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Server className="w-3.5 h-3.5 text-[#20B8A0]" />
                Host Server Utama
              </div>
              <div className="text-[11px] opacity-80 mt-1">
                Laptop ini menjalankan Central Server & database MySQL terpusat.
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMode('client')}
              className={`p-3 rounded border text-left transition-colors ${
                mode === 'client'
                  ? 'border-[#20B8A0] bg-[#20B8A0]/10 text-[#F5F8FC]'
                  : 'border-[#1E3A5F] bg-[#071B32] text-[#9BAFC2] hover:text-[#F5F8FC]'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Globe className="w-3.5 h-3.5 text-[#005BAC]" />
                Perangkat Klien (Remote)
              </div>
              <div className="text-[11px] opacity-80 mt-1">
                Hubungkan aplikasi ke Central Server di laptop lain via LAN IP.
              </div>
            </button>
          </div>
        )}

        {inTauri && mode === 'host' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Bind IP Address">
                <Input
                  value={bindHost}
                  onChange={(e) => setBindHost(e.target.value)}
                  placeholder="0.0.0.0"
                />
              </FormField>
              <FormField label="Server Port">
                <Input
                  type="number"
                  min={1024}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  placeholder="8787"
                />
              </FormField>
            </div>

            {tauriStatus && (
              <div className="p-3 rounded border border-[#1E3A5F] bg-[#071B32] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#F5F8FC]">
                    Status Embedded Central Server:
                  </span>
                  <span
                    className={
                      tauriStatus.running
                        ? 'text-[#20B8A0] font-semibold'
                        : 'text-red-400 font-semibold'
                    }
                  >
                    {tauriStatus.running ? `AKTIF (Port ${tauriStatus.port})` : 'TIDAK AKTIF'}
                  </span>
                </div>
                {tauriStatus.last_error && (
                  <p className="text-[11px] text-red-300">{tauriStatus.last_error}</p>
                )}
                {tauriStatus.lan_urls.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] text-[#9BAFC2]">
                      Alamat URL LAN untuk laptop lain (buka di Chrome / Edge):
                    </div>
                    {tauriStatus.lan_urls.map((url) => (
                      <div
                        key={url}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#0D243D] border border-[#1E3A5F]"
                      >
                        <code className="text-[11px] text-[#20B8A0] font-mono">{url}</code>
                        <button
                          type="button"
                          onClick={() => copyText(url)}
                          className="text-[11px] text-[#9BAFC2] hover:text-white flex items-center gap-1"
                        >
                          {copiedUrl === url ? (
                            <Check className="w-3 h-3 text-[#20B8A0]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedUrl === url ? 'Disalin' : 'Salin'}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <FormField label="Central Server LAN IPv4 / Host">
                  <Input
                    data-testid="server-config-host-input"
                    value={clientHost}
                    onChange={(e) => {
                      const nextHost = e.target.value.trim();
                      setClientHost(nextHost);
                      const cleanPort = clientPort.trim() || '8787';
                      setRemoteUrl(nextHost ? `http://${nextHost}:${cleanPort}` : '');
                    }}
                    placeholder="192.168.1.10"
                  />
                </FormField>
              </div>
              <div>
                <FormField label="API & WS Port">
                  <Input
                    data-testid="server-config-port-input"
                    type="number"
                    min={1}
                    max={65535}
                    value={clientPort}
                    onChange={(e) => {
                      const nextPort = e.target.value.trim();
                      setClientPort(nextPort);
                      if (clientHost.trim()) {
                        setRemoteUrl(`http://${clientHost.trim()}:${nextPort || '8787'}`);
                      }
                    }}
                    placeholder="8787"
                  />
                </FormField>
              </div>
            </div>
            <FormField
              label="URL Central Server (LAN IP & Port)"
              hint="Disinkronkan otomatis dari IPv4 & Port di atas (terpisah dari akun login)"
            >
              <Input
                data-testid="server-config-url-input"
                value={remoteUrl}
                onChange={(e) => syncRemoteParts(e.target.value)}
                placeholder="http://192.168.1.10:8787"
              />
            </FormField>
          </div>
        )}

        <FormField
          label="Nama / Identitas Perangkat"
          hint="Ditampilkan pada daftar perangkat aktif di CRM Operator"
        >
          <Input
            value={deviceLabel}
            onChange={(e) => setDeviceLabel(e.target.value)}
            placeholder="Misal: Laptop Meja Hadiah 1"
          />
        </FormField>

        {testResult && (
          <div
            data-testid="server-connection-test-result"
            className={`p-3 rounded border text-xs ${
              testResult.ok
                ? 'border-[#20B8A0]/40 bg-[#20B8A0]/10 text-[#E6F7F4]'
                : 'border-red-500/40 bg-red-950/40 text-red-200'
            }`}
          >
            {testResult.ok && testResult.health ? (
              <div className="space-y-1">
                <div className="font-semibold flex items-center gap-1.5 text-[#20B8A0]">
                  <Database className="w-3.5 h-3.5" />
                  HTTP Health ({testResult.latencyMs}ms) & WebSocket Sync ({testResult.wsLatencyMs ?? 0}ms) Siap
                </div>
                <div className="text-[11px] text-[#9BAFC2]">
                  Peserta: {testResult.health.database.participants_count} • Hadiah:{' '}
                  {testResult.health.database.prizes_count} • Pemenang:{' '}
                  {testResult.health.database.draws_count} • Tanda Terima:{' '}
                  {testResult.health.database.receipts_count} • Perangkat Terhubung:{' '}
                  {testResult.health.connected_clients_count}
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <div>
                  <strong>Gagal terhubung:</strong> {testResult.error || 'Server tidak merespons'}
                </div>
                {testResult.httpOk && testResult.wsError && (
                  <div className="text-[11px] text-amber-200">
                    HTTP /api/health berhasil ({testResult.latencyMs}ms), namun WebSocket /ws gagal: {testResult.wsError}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
};
