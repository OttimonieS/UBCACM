import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  HardDrive,
  Laptop,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { realtimeClient } from '@/services/realtimeClient';
import { StorageService } from '@/services/storage';
import {
  type BackupRecord,
  type IntegrityReport,
  type ServerHealthInfo,
} from '@/services/serverConfig';
import { Button } from '@/components/common/Button';
import { Badge, Panel, PanelBody, PanelHeader } from '@/components/ui';

export const CentralServerStatusCard: React.FC<{
  onOpenConnectionSettings?: () => void;
}> = ({ onOpenConnectionSettings }) => {
  const [health, setHealth] = useState<ServerHealthInfo | null>(null);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [integrity, setIntegrity] = useState<IntegrityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setErrorMsg(null);
    try {
      const [h, b, i] = await Promise.all([
        StorageService.getHealth(),
        StorageService.getBackups(),
        StorageService.getIntegrityReport(),
      ]);
      setHealth(h);
      setBackups(b);
      setIntegrity(i);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const unsub = realtimeClient.subscribeMany(
      ['clients.updated', 'winner.confirmed', 'receipt.created', 'receipt.handed_over', '__reconnected__'],
      () => {
        void loadAll();
      }
    );
    return unsub;
  }, [loadAll]);

  const handleManualBackup = async () => {
    setCreatingBackup(true);
    setErrorMsg(null);
    try {
      await StorageService.createBackup('manual');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingBackup(false);
    }
  };

  const copyUrl = (key: string, val: string) => {
    if (navigator?.clipboard) {
      void navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    }
  };

  const primaryLanBase =
    health?.urls.find((u) => !u.includes('127.0.0.1')) || health?.urls[0] || '';

  return (
    <Panel>
      <PanelHeader
        title="Central Server & Sinkronisasi Multi-Perangkat (LAN)"
        subtitle="Gunakan tautan LAN di bawah untuk membuka dashboard staf & layar proyektor di laptop lain."
        action={
          <div className="flex items-center gap-2">
            {onOpenConnectionSettings && (
              <Button variant="secondary" size="xs" onClick={onOpenConnectionSettings}>
                Konfigurasi Server
              </Button>
            )}
            <Button
              variant="secondary"
              size="xs"
              onClick={() => void handleManualBackup()}
              isLoading={creatingBackup}
              leftIcon={<HardDrive className="w-3 h-3" />}
            >
              Backup DB Sekarang
            </Button>
            <Button
              variant="tertiary"
              size="xs"
              onClick={() => void loadAll()}
              isLoading={loading}
              leftIcon={<RefreshCw className="w-3 h-3" />}
            >
              Refresh
            </Button>
          </div>
        }
      />

      <PanelBody className="space-y-4">
        {errorMsg && (
          <div className="p-2.5 rounded border border-red-500/40 bg-red-950/40 text-xs text-red-200">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* LAN Access URLs */}
          <div className="lg:col-span-6 p-3 rounded border border-[#1E3A5F] bg-[#071B32] space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F8FC]">
                <Server className="w-3.5 h-3.5 text-[#20B8A0]" />
                <span>Alamat Akses Perangkat LAN</span>
              </div>
              <Badge tone={health?.status === 'ok' ? 'teal' : 'danger'}>
                {health ? `Port ${health.port} • v${health.database.schema_version}` : 'Offline'}
              </Badge>
            </div>

            {primaryLanBase ? (
              <div className="space-y-1.5">
                {[
                  { label: 'Manajemen Tanda Terima Hadiah', path: '/receipt-desk' },
                  { label: 'Proyektor Layar Utama (Read-Only)', path: '/stage' },
                  { label: 'Halaman Login Staff / Operator', path: '/login' },
                ].map((item) => {
                  const full = `${primaryLanBase}${item.path}`;
                  return (
                    <div
                      key={item.path}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#0D243D] border border-[#1E3A5F]"
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-[#F5F8FC]">{item.label}</div>
                        <div className="text-[11px] font-mono text-[#20B8A0] truncate">{full}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyUrl(item.path, full)}
                        className="px-2 py-1 rounded border border-[#1E3A5F] hover:border-[#20B8A0]/60 text-[11px] text-[#9BAFC2] hover:text-white flex items-center gap-1 shrink-0"
                      >
                        {copiedKey === item.path ? (
                          <Check className="w-3 h-3 text-[#20B8A0]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedKey === item.path ? 'Disalin' : 'Salin'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-xs text-[#9BAFC2]">Memuat informasi alamat jaringan LAN...</div>
            )}
          </div>

          {/* Connected Devices & Database Health */}
          <div className="lg:col-span-6 space-y-3">
            <div className="p-3 rounded border border-[#1E3A5F] bg-[#071B32] space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F8FC]">
                  <Laptop className="w-3.5 h-3.5 text-[#005BAC]" />
                  <span>Perangkat Terhubung Live ({health?.connected_clients_count ?? 0})</span>
                </div>
                <span className="text-[11px] text-[#9BAFC2]">WebSocket Sync</span>
              </div>
              {health && health.connected_clients.length > 0 ? (
                <div className="max-h-36 overflow-y-auto space-y-1">
                  {health.connected_clients.map((c) => (
                    <div
                      key={c.client_id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1 rounded bg-[#0D243D] border border-[#1E3A5F] text-[11px]"
                    >
                      <div className="min-w-0 truncate">
                        <span className="text-[#F5F8FC] font-medium">
                          {c.device_name || c.username || 'Client'}
                        </span>
                        <span className="text-[#9BAFC2] ml-2 font-mono">{c.ip}</span>
                      </div>
                      <Badge
                        tone={
                          c.role === 'SUPER_ADMIN'
                            ? 'gold'
                            : c.role === 'crm_operator'
                              ? 'blue'
                              : c.role === 'receipt_officer'
                                ? 'teal'
                                : 'neutral'
                        }
                      >
                        {c.role}
                      </Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-[#9BAFC2]">Belum ada koneksi WebSocket aktif.</div>
              )}
            </div>

            <div className="p-3 rounded border border-[#1E3A5F] bg-[#071B32] space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F8FC]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#20B8A0]" />
                  <span>Integritas Database & Backup ({backups.length})</span>
                </div>
                {integrity && (
                  <Badge tone={integrity.ok ? 'teal' : 'danger'}>
                    <span className="flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      {integrity.integrity_check.toUpperCase()}
                    </span>
                  </Badge>
                )}
              </div>
              {integrity && (
                <div className="text-[11px] text-[#9BAFC2] flex flex-wrap gap-x-3 gap-y-0.5">
                  <span>Peserta: {integrity.participants_count}</span>
                  <span>Hadiah: {integrity.prizes_count}</span>
                  <span>Undian: {integrity.draws_count}</span>
                  <span>Tanda Terima: {integrity.receipts_count}</span>
                  <span>Audit Log: {integrity.audit_logs_count}</span>
                </div>
              )}
              {backups[0] && (
                <div className="text-[11px] text-[#9BAFC2] pt-1 flex items-center gap-1.5">
                  <Database className="w-3 h-3 text-[#20B8A0] shrink-0" />
                  <span className="truncate">
                    Backup terakhir: <strong>{backups[0].file_name}</strong> ({backups[0].trigger_type},{' '}
                    {Math.round(backups[0].size_bytes / 1024)} KB)
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </PanelBody>
    </Panel>
  );
};
