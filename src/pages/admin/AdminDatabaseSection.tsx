import React, { useState } from 'react';
import { CheckCircle2, Database, HardDriveDownload, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/common/Button';
import {
  Badge,
  EmptyState,
  Panel,
  PanelBody,
  PanelHeader,
  Table,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui';
import { superAdminApi, type AdminDatabaseMonitorReport } from '@/services/superAdminApi';
import { AdminTestResetPanel } from './AdminTestResetPanel';
import {
  FeedbackBanner,
  formatBytes,
  formatDateTime,
  type FeedbackState,
} from './adminShared';

interface AdminDatabaseSectionProps {
  report: AdminDatabaseMonitorReport | null;
  onRefresh: () => Promise<void>;
}

export const AdminDatabaseSection: React.FC<AdminDatabaseSectionProps> = ({
  report,
  onRefresh,
}) => {
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [isBackingUp, setIsBackingUp] = useState(false);

  if (!report) {
    return (
      <Panel>
        <PanelBody>
          <EmptyState
            title="Database telemetry unavailable"
            description="Could not load live database metrics from the Central Server."
          />
        </PanelBody>
      </Panel>
    );
  }

  const handleCreateBackup = async () => {
    setIsBackingUp(true);
    try {
      const backup = await superAdminApi.createDatabaseBackup();
      setFeedback({
        type: 'success',
        message: `Snapshot backup created cleanly: ${backup.file_name} (${formatBytes(backup.size_bytes)}) — Integrity: ${backup.integrity_status}.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to create database snapshot backup.',
      });
    } finally {
      setIsBackingUp(false);
    }
  };

  const tableEntries = Object.entries(report.table_counts).sort(([a], [b]) => a.localeCompare(b));
  const safeConfigEntries = Object.entries(report.active_config_summary || {});

  return (
    <div className="space-y-4">
      <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#1B3654] bg-[#071B32] p-4 space-y-1">
          <div className="text-[11px] uppercase tracking-wider text-[#9BAFC2]">Engine & Driver</div>
          <div className="text-base font-bold text-[#F5F8FC]">{report.database_type}</div>
          <div className="text-[11px] font-mono text-[#5EEAD4]">
            {report.driver} · schema v{report.schema_version}
          </div>
        </div>

        <div className="rounded-xl border border-[#1B3654] bg-[#071B32] p-4 space-y-1">
          <div className="text-[11px] uppercase tracking-wider text-[#9BAFC2]">
            Connection & Journal
          </div>
          <div className="flex items-center gap-2 pt-0.5">
            <Badge tone={report.connection_status === 'connected' ? 'teal' : 'danger'}>
              {report.connection_status.toUpperCase()}
            </Badge>
            <Badge tone="blue">{report.journal_mode.toUpperCase()}</Badge>
          </div>
          <div className="text-[11px] text-[#8EA6BF]">
            Foreign keys: {report.foreign_keys_enabled ? 'Enforced (ON)' : 'Disabled'}
          </div>
        </div>

        <div className="rounded-xl border border-[#1B3654] bg-[#071B32] p-4 space-y-1">
          <div className="text-[11px] uppercase tracking-wider text-[#9BAFC2]">
            Storage Footprint
          </div>
          <div className="text-base font-bold text-[#F5F8FC]">
            {formatBytes(report.database_size_bytes)}
          </div>
          <div className="text-[11px] font-mono text-[#9BAFC2]">
            WAL journal: {formatBytes(report.wal_size_bytes)}
          </div>
        </div>

        <div className="rounded-xl border border-[#1B3654] bg-[#071B32] p-4 space-y-1">
          <div className="text-[11px] uppercase tracking-wider text-[#9BAFC2]">
            PRAGMA Integrity
          </div>
          <div className="flex items-center gap-1.5 text-sm font-bold text-[#F5F8FC]">
            <CheckCircle2
              className={`w-4 h-4 ${report.integrity.ok ? 'text-emerald-400' : 'text-rose-400'}`}
            />
            {report.integrity.integrity_check.toUpperCase()}
          </div>
          <div className="text-[11px] text-[#8EA6BF]">
            FK violations: {report.integrity.foreign_key_violations}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Panel>
          <PanelHeader
            title={`Table Row Counts (${report.total_tables} tables)`}
            subtitle={`Database file: ${report.database_name} · Last checked: ${formatDateTime(report.last_successful_connection)}`}
            action={
              <Button
                variant="secondary"
                size="xs"
                leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                onClick={() => void onRefresh()}
              >
                Refresh
              </Button>
            }
          />
          <PanelBody>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {tableEntries.map(([tableName, count]) => (
                <div
                  key={tableName}
                  className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 flex flex-col justify-between gap-1"
                >
                  <span className="font-mono text-[11px] text-[#9BAFC2] truncate">{tableName}</span>
                  <span className="text-lg font-bold text-[#F5F8FC]">
                    {Number(count).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader
            title="Runtime Environment Summary (Sanitized)"
            subtitle="Secret-free connection configuration and MySQL migration readiness"
            action={<ShieldCheck className="w-4 h-4 text-[#20B8A0]" />}
          />
          <PanelBody className="space-y-3">
            <div className="rounded-lg bg-[#091D35] border border-[#1B3654] divide-y divide-[#152D49]">
              <div className="px-3.5 py-2 flex items-center justify-between text-xs">
                <span className="text-[#9BAFC2]">Active Engine</span>
                <span className="font-mono text-[#F5F8FC]">{report.database_type}</span>
              </div>
              <div className="px-3.5 py-2 flex items-center justify-between text-xs">
                <span className="text-[#9BAFC2]">Database Name</span>
                <span className="font-mono text-[#F5F8FC]">{report.database_name}</span>
              </div>
              {safeConfigEntries.map(([key, val]) => (
                <div key={key} className="px-3.5 py-2 flex items-center justify-between text-xs gap-4">
                  <span className="font-mono text-[11px] text-[#9BAFC2]">{key}</span>
                  <span className="font-mono text-[11px] text-[#F5F8FC] truncate">
                    {typeof val === 'object' ? JSON.stringify(val) : String(val)}
                  </span>
                </div>
              ))}
            </div>
            <div className="rounded-lg border border-sky-500/25 bg-sky-950/20 px-3 py-2.5 text-[11px] text-sky-100 leading-relaxed flex items-start gap-2">
              <Database className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
              <span>
                Snapshot-first schema (`draws.prize_name_snapshot`, `prize_tier_snapshot`,
                `categories`, `user_sessions`) and sanitized telemetry are structured for future
                SQLite-to-MySQL migration with zero exposed DSN passwords or token signing keys.
              </span>
            </div>
          </PanelBody>
        </Panel>
      </div>

      <Panel>
        <PanelHeader
          title="Database Snapshot Backups"
          subtitle="Controlled SQLite VACUUM INTO verified snapshot history"
          action={
            <Button
              variant="primary"
              size="sm"
              isLoading={isBackingUp}
              leftIcon={<HardDriveDownload className="w-3.5 h-3.5" />}
              onClick={() => void handleCreateBackup()}
            >
              Create Verified Backup
            </Button>
          }
        />
        <PanelBody>
          {report.backups.length === 0 ? (
            <EmptyState
              title="No snapshot backups recorded yet"
              description="Click 'Create Verified Backup' to capture an atomic snapshot."
            />
          ) : (
            <TableWrapper>
              <Table>
                <thead>
                  <tr>
                    <Th>File Name</Th>
                    <Th>Trigger</Th>
                    <Th>Size</Th>
                    <Th>Integrity</Th>
                    <Th>Created At</Th>
                  </tr>
                </thead>
                <tbody>
                  {report.backups.map((b) => (
                    <tr key={b.id} className="border-t border-[#152D49]">
                      <Td className="font-mono text-xs text-[#F5F8FC]">{b.file_name}</Td>
                      <Td>
                        <Badge tone="blue">{b.trigger_type}</Badge>
                      </Td>
                      <Td className="font-mono text-xs text-[#9BAFC2]">
                        {formatBytes(b.size_bytes)}
                      </Td>
                      <Td>
                        <Badge tone={b.integrity_status === 'ok' ? 'teal' : 'gold'}>
                          {b.integrity_status}
                        </Badge>
                      </Td>
                      <Td className="text-[11px] text-[#9BAFC2]">{formatDateTime(b.created_at)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrapper>
          )}
        </PanelBody>
      </Panel>

      <AdminTestResetPanel onRefresh={onRefresh} />
    </div>
  );
};
