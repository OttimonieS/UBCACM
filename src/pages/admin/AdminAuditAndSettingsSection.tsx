import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Lock, RefreshCw, Save, Search, Server } from 'lucide-react';
import { Button } from '@/components/common/Button';
import {
  Badge,
  EmptyState,
  FormField,
  Input,
  Modal,
  Panel,
  PanelBody,
  PanelHeader,
  Select,
  Switch,
  Table,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui';
import { superAdminApi, type AdminSettingsResponse } from '@/services/superAdminApi';
import type { AuditLog, DrawSettings } from '@/types';
import {
  FeedbackBanner,
  formatDateTime,
  formatUptime,
  type FeedbackState,
} from './adminShared';

function formatDiffText(raw?: string): string {
  if (!raw) return '— (none)';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export const AdminAuditLogsSection: React.FC = () => {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [limit, setLimit] = useState(100);
  const [inspectLog, setInspectLog] = useState<AuditLog | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await superAdminApi.getAuditLogs({
        search: search.trim() || undefined,
        entity_type: entityFilter !== 'ALL' ? entityFilter : undefined,
        limit,
      });
      setLogs(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit logs.');
    } finally {
      setIsLoading(false);
    }
  }, [search, entityFilter, limit]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-4">
      {error && (
        <FeedbackBanner feedback={{ type: 'error', message: error }} onDismiss={() => setError(null)} />
      )}

      <Panel>
        <PanelHeader
          title="Immutable System Activity Logs"
          subtitle="Append-only forensic ledger capturing actor, timestamp, action, previous/new diffs, and authorization outcomes"
          action={
            <div className="flex items-center gap-2">
              <Badge tone="neutral" dot>
                <span className="inline-flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Read-Only Ledger
                </span>
              </Badge>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                onClick={() => void loadLogs()}
              >
                Refresh
              </Button>
            </div>
          }
        />
        <PanelBody className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8EA6BF] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search actor, action, details, or entity..."
                className="pl-8"
              />
            </div>
            <Select value={entityFilter} onChange={(e) => setEntityFilter(e.target.value)}>
              <option value="ALL">All Entity Types</option>
              <option value="auth">Authentication (auth)</option>
              <option value="user">Users (user)</option>
              <option value="participant">Participants (participant)</option>
              <option value="category">Categories (category)</option>
              <option value="prize">Prizes (prize)</option>
              <option value="draw">Draws & Winners (draw)</option>
              <option value="system">System / Backups (system)</option>
              <option value="settings">Settings (settings)</option>
            </Select>
            <Select value={String(limit)} onChange={(e) => setLimit(Number(e.target.value) || 100)}>
              <option value="50">Latest 50 entries</option>
              <option value="100">Latest 100 entries</option>
              <option value="250">Latest 250 entries</option>
            </Select>
          </div>

          {isLoading ? (
            <div className="py-10 text-center text-xs text-[#9BAFC2]">Loading audit trail...</div>
          ) : logs.length === 0 ? (
            <EmptyState
              title="No matching audit log entries"
              description="System and user actions appear here chronologically."
            />
          ) : (
            <TableWrapper>
              <Table>
                <thead>
                  <tr>
                    <Th>Timestamp</Th>
                    <Th>Actor</Th>
                    <Th>Action</Th>
                    <Th>Entity</Th>
                    <Th>Result</Th>
                    <Th>IP</Th>
                    <Th>Details</Th>
                    <Th className="text-right">Diff</Th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id} className="border-t border-[#152D49]">
                      <Td className="text-[11px] text-[#9BAFC2] whitespace-nowrap">
                        {formatDateTime(log.created_at)}
                      </Td>
                      <Td className="text-xs text-[#F5F8FC]">
                        {log.actor_username || 'system'}
                        {log.actor_role && (
                          <span className="ml-1 text-[10px] text-[#8EA6BF]">
                            ({log.actor_role})
                          </span>
                        )}
                      </Td>
                      <Td className="font-mono text-[11px] text-sky-300">{log.action}</Td>
                      <Td className="text-xs text-[#9BAFC2]">
                        {log.entity_type}
                        {log.entity_id ? ` · ${log.entity_id.slice(0, 8)}` : ''}
                      </Td>
                      <Td>
                        <Badge
                          tone={
                            log.result === 'denied'
                              ? 'danger'
                              : log.result === 'failed'
                                ? 'gold'
                                : 'teal'
                          }
                        >
                          {log.result || 'success'}
                        </Badge>
                      </Td>
                      <Td className="font-mono text-[11px] text-[#9BAFC2]">
                        {log.client_ip || '—'}
                      </Td>
                      <Td className="text-xs text-[#D5E1EC] max-w-sm truncate">{log.details}</Td>
                      <Td className="text-right">
                        {(log.previous_value || log.new_value) && (
                          <Button
                            variant="tertiary"
                            size="xs"
                            onClick={() => setInspectLog(log)}
                            title="Inspect before/after diff"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#20B8A0]" />
                          </Button>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrapper>
          )}
        </PanelBody>
      </Panel>

      <Modal
        open={Boolean(inspectLog)}
        onClose={() => setInspectLog(null)}
        title={`Audit Entry Diff · ${inspectLog?.action || ''}`}
        subtitle={`${inspectLog?.actor_username || 'system'} · ${formatDateTime(inspectLog?.created_at)}`}
        maxWidthClass="max-w-3xl"
      >
        {inspectLog && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3">
              <div className="text-[#9BAFC2]">Summary</div>
              <div className="text-[#F5F8FC] mt-1">{inspectLog.details}</div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="text-[11px] uppercase tracking-wider text-rose-300 font-semibold">
                  Previous Value
                </div>
                <pre className="rounded-lg bg-[#04101E] border border-[#1B3654] p-3 text-[11px] font-mono text-[#D5E1EC] overflow-auto max-h-72 whitespace-pre-wrap">
                  {formatDiffText(inspectLog.previous_value)}
                </pre>
              </div>
              <div className="space-y-1.5">
                <div className="text-[11px] uppercase tracking-wider text-emerald-300 font-semibold">
                  New Value
                </div>
                <pre className="rounded-lg bg-[#04101E] border border-[#1B3654] p-3 text-[11px] font-mono text-[#D5E1EC] overflow-auto max-h-72 whitespace-pre-wrap">
                  {formatDiffText(inspectLog.new_value)}
                </pre>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

interface AdminSettingsSectionProps {
  settingsResponse: AdminSettingsResponse | null;
  onChanged: () => Promise<void>;
}

export const AdminSettingsSection: React.FC<AdminSettingsSectionProps> = ({
  settingsResponse,
  onChanged,
}) => {
  const [draft, setDraft] = useState<DrawSettings | null>(
    settingsResponse?.settings || null
  );
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  useEffect(() => {
    if (settingsResponse?.settings) {
      setDraft(settingsResponse.settings);
    }
  }, [settingsResponse]);

  if (!draft || !settingsResponse) {
    return (
      <Panel>
        <PanelBody>
          <EmptyState
            title="System settings unavailable"
            description="Could not retrieve Central Server draw configuration."
          />
        </PanelBody>
      </Panel>
    );
  }

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    try {
      await superAdminApi.updateSettings(draft);
      setFeedback({
        type: 'success',
        message: 'System settings saved and broadcast to connected workspaces.',
      });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save system settings.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel className="xl:col-span-2">
          <PanelHeader
            title="Global Event & Draw Policy Configuration"
            subtitle="Changes persist to SQLite and broadcast immediately over WebSocket"
          />
          <PanelBody>
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <FormField label="Event Name" htmlFor="admin-set-event-name" required>
                  <Input
                    id="admin-set-event-name"
                    value={draft.event_name}
                    onChange={(e) => setDraft({ ...draft, event_name: e.target.value })}
                    required
                  />
                </FormField>

                <FormField label="Event Subtitle" htmlFor="admin-set-subtitle">
                  <Input
                    id="admin-set-subtitle"
                    value={draft.event_subtitle}
                    onChange={(e) => setDraft({ ...draft, event_subtitle: e.target.value })}
                  />
                </FormField>

                <FormField label="Accent Color (Hex)" htmlFor="admin-set-accent">
                  <Input
                    id="admin-set-accent"
                    value={draft.accent_color}
                    onChange={(e) => setDraft({ ...draft, accent_color: e.target.value })}
                  />
                </FormField>

                <FormField
                  label="Pre-Draw Countdown (0–10s)"
                  htmlFor="admin-set-countdown"
                >
                  <Input
                    id="admin-set-countdown"
                    type="number"
                    min={0}
                    max={10}
                    value={draft.countdown_seconds}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        countdown_seconds: Math.max(0, Math.min(10, Number(e.target.value) || 0)),
                      })
                    }
                  />
                </FormField>

                <FormField
                  label="Base Animation Duration (seconds)"
                  htmlFor="admin-set-anim-duration"
                >
                  <Input
                    id="admin-set-anim-duration"
                    type="number"
                    min={2}
                    max={30}
                    value={draft.animation_duration_seconds}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        animation_duration_seconds: Math.max(
                          2,
                          Math.min(30, Number(e.target.value) || 8)
                        ),
                      })
                    }
                  />
                </FormField>

                <FormField label="BGM / SFX Volumes (0–100)" htmlFor="admin-set-bgm">
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      id="admin-set-bgm"
                      type="number"
                      min={0}
                      max={100}
                      value={draft.bgm_volume}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          bgm_volume: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                        })
                      }
                      title="BGM volume %"
                    />
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      value={draft.sfx_volume}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          sfx_volume: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                        })
                      }
                      title="SFX volume %"
                    />
                  </div>
                </FormField>
              </div>

              <div className="space-y-2.5">
                <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-medium text-[#F5F8FC]">
                      Allow Multiple Wins Per Participant
                    </div>
                    <div className="text-[11px] text-[#9BAFC2]">
                      When disabled, any confirmed winner is permanently disqualified from future
                      draws.
                    </div>
                  </div>
                  <Switch
                    checked={draft.allow_multiple_wins}
                    onChange={(v) => setDraft({ ...draft, allow_multiple_wins: v })}
                  />
                </div>

                <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-medium text-[#F5F8FC]">
                      Stage Presentation Audio Enabled
                    </div>
                    <div className="text-[11px] text-[#9BAFC2]">
                      Controls global sound playback on connected Stage projector windows.
                    </div>
                  </div>
                  <Switch
                    checked={draft.sound_enabled}
                    onChange={(v) => setDraft({ ...draft, sound_enabled: v })}
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={isSaving}
                  leftIcon={<Save className="w-3.5 h-3.5" />}
                >
                  Save System Settings
                </Button>
              </div>
            </form>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader
            title="Central Server Network Runtime"
            subtitle="Read-only listener and endpoint discovery"
            action={<Server className="w-4 h-4 text-sky-300" />}
          />
          <PanelBody className="space-y-3 text-xs">
            <div className="rounded-lg bg-[#091D35] border border-[#1B3654] divide-y divide-[#152D49]">
              <div className="px-3 py-2 flex items-center justify-between">
                <span className="text-[#9BAFC2]">Bind Host</span>
                <span className="font-mono text-[#F5F8FC]">{settingsResponse.runtime.bind_host}</span>
              </div>
              <div className="px-3 py-2 flex items-center justify-between">
                <span className="text-[#9BAFC2]">Port</span>
                <span className="font-mono text-[#F5F8FC]">{settingsResponse.runtime.port}</span>
              </div>
              <div className="px-3 py-2 flex items-center justify-between">
                <span className="text-[#9BAFC2]">Uptime</span>
                <span className="font-mono text-[#F5F8FC]">
                  {formatUptime(settingsResponse.runtime.uptime_seconds)}
                </span>
              </div>
              <div className="px-3 py-2 flex items-center justify-between">
                <span className="text-[#9BAFC2]">Connected Clients</span>
                <span className="font-mono text-[#5EEAD4]">
                  {settingsResponse.runtime.connected_clients_count}
                </span>
              </div>
            </div>

            <div>
              <div className="text-[11px] uppercase tracking-wider text-[#9BAFC2] mb-1.5">
                Accessible LAN URLs
              </div>
              <div className="space-y-1">
                {settingsResponse.runtime.urls.map((url) => (
                  <div
                    key={url}
                    className="rounded bg-[#04101E] border border-[#1B3654] px-2.5 py-1.5 font-mono text-[11px] text-sky-300 break-all"
                  >
                    {url}
                  </div>
                ))}
              </div>
            </div>
          </PanelBody>
        </Panel>
      </div>
    </div>
  );
};
