import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  History,
  Save,
  Search,
  Sliders,
  Trophy,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/common/Button';
import {
  Badge,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  Panel,
  PanelBody,
  PanelHeader,
  Select,
  Switch,
  Table,
  TableWrapper,
  Tabs,
  Td,
  Th,
} from '@/components/ui';
import { StorageService } from '@/services/storage';
import { realtimeClient } from '@/services/realtimeClient';
import { ImportExportService } from '@/services/importExport';
import { stageSync } from '@/services/stageSync';
import { DEFAULT_ANIMATION_SETTINGS } from '@/constants/animationSettings';
import { usePrizeTiers } from '@/utils/prizeTierCatalog';
import type { DrawRecord, DrawSettings, OperatorRoute } from '@/types';

interface WinnersAndSettingsPageProps {
  onSettingsUpdated?: () => void;
  onNavigate?: (route: OperatorRoute) => void;
}

type WinnerTab = 'history' | 'rules';

export const WinnersAndSettingsPage: React.FC<WinnersAndSettingsPageProps> = ({
  onSettingsUpdated,
  onNavigate,
}) => {
  const { tiers: prizeTiers } = usePrizeTiers();
  const [activeTab, setActiveTab] = useState<WinnerTab>('history');
  const [draws, setDraws] = useState<DrawRecord[]>([]);
  const [settings, setSettings] = useState<DrawSettings | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [tierFilter, setTierFilter] = useState<string>('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const loadAll = async () => {
    setIsLoading(true);
    try {
      const [allDraws, dbSettings] = await Promise.all([
        StorageService.getDraws(),
        StorageService.getSettings(),
      ]);
      setDraws(allDraws);
      setSettings(dbSettings);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load winner history & settings',
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    const unsub = realtimeClient.subscribeMany(
      [
        'winner.created',
        'winner.called',
        'winner.confirmed',
        'winner.skipped',
        'winner.invalidated',
        'draw.completed',
        'receipt.created',
        'receipt.issued',
        'receipt.handed_over',
        'settings.updated',
        '__reconnected__',
      ],
      () => {
        void loadAll();
      }
    );
    return unsub;
  }, []);

  const stats = useMemo(() => {
    const confirmed = draws.filter((d) => d.draw_status === 'confirmed').length;
    const invalidated = draws.filter((d) => d.draw_status === 'invalidated').length;
    const pending = draws.filter((d) => d.draw_status === 'pending_confirmation').length;
    const grandConfirmed = draws.filter(
      (d) => d.draw_status === 'confirmed' && d.prize_tier === 'grand'
    ).length;
    return { total: draws.length, confirmed, invalidated, pending, grandConfirmed };
  }, [draws]);

  const filteredDraws = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return draws.filter((d) => {
      if (statusFilter !== 'all' && d.draw_status !== statusFilter) return false;
      if (tierFilter !== 'all' && d.prize_tier !== tierFilter) return false;
      if (!q) return true;
      return (
        d.bib_number_snapshot.toLowerCase().includes(q) ||
        d.participant_name_snapshot.toLowerCase().includes(q) ||
        d.prize_name.toLowerCase().includes(q) ||
        (d.draw_batch_id ?? '').toLowerCase().includes(q)
      );
    });
  }, [draws, searchQuery, statusFilter, tierFilter]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      await StorageService.updateSettings(settings);
      if (settings.animation_settings) {
        stageSync.publishAnimationSettings(settings.animation_settings);
      }
      setFeedback({ type: 'success', message: 'Draw rules & event settings saved.' });
      onSettingsUpdated?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save settings',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportExcel = () => {
    if (draws.length === 0) {
      setFeedback({ type: 'error', message: 'No draw records to export yet.' });
      return;
    }
    ImportExportService.exportDrawHistoryExcel(
      filteredDraws.length > 0 ? filteredDraws : draws,
      `bca_citraland_winners_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
    setFeedback({ type: 'success', message: 'Winner history exported to Excel (.xlsx).' });
  };

  const updateAnimTiming = (
    key: 'orbitDuration' | 'digitSpinDuration' | 'prizePreviewHoldDuration',
    value: number
  ) => {
    setSettings((prev) => {
      if (!prev) return prev;
      const baseAnim = prev.animation_settings ?? DEFAULT_ANIMATION_SETTINGS;
      return {
        ...prev,
        animation_settings: {
          ...baseAnim,
          [key]: value,
        },
      };
    });
  };

  if (isLoading) {
    return (
      <div className="max-w-[1600px] mx-auto">
        <LoadingState label="Loading Winner History & Audit Trail..." />
      </div>
    );
  }

  return (
    <div className="max-w-[1600px] mx-auto space-y-4">
      {/* Header + Summary Metrics */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-[#F5F8FC] tracking-tight">
            Winner History & Draw Audit
          </h1>
          <p className="text-xs text-[#9BAFC2] mt-0.5">
            Complete verified ledger of confirmed, invalidated, and pending marathon draw results.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded bg-[#0D243D] border border-[#1B3654] px-2.5 py-1.5 text-xs">
            <span className="text-[#9BAFC2]">Confirmed</span>
            <span className="font-mono font-semibold text-[#34D399] tabular-nums">
              {stats.confirmed}
            </span>
            <span className="text-[#1B3654]">|</span>
            <span className="text-[#9BAFC2]">Invalidated</span>
            <span className="font-mono font-semibold text-red-400 tabular-nums">
              {stats.invalidated}
            </span>
            <span className="text-[#1B3654]">|</span>
            <span className="text-[#9BAFC2]">Grand</span>
            <span className="font-mono font-semibold text-[#F5B942] tabular-nums">
              {stats.grandConfirmed}
            </span>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={handleExportExcel}
            leftIcon={<Download className="w-3.5 h-3.5" />}
            data-testid="export-winners-btn"
          >
            Export XLSX
          </Button>
        </div>
      </div>

      {/* Tab Bar */}
      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-md border flex items-center justify-between gap-2 text-xs ${
            feedback.type === 'success'
              ? 'bg-[#007A53]/20 border-[#007A53]/50 text-[#6EE7B7]'
              : 'bg-red-500/10 border-red-500/40 text-red-200'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current/70 hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs<WinnerTab>
          activeId={activeTab}
          onChange={setActiveTab}
          items={[
            {
              id: 'history',
              label: 'Winner History',
              icon: History,
              badge: stats.total,
            },
            {
              id: 'rules',
              label: 'Draw Rules & Timing',
              icon: Sliders,
            },
          ]}
        />

        {onNavigate && (
          <Button
            variant="tertiary"
            size="xs"
            onClick={() => onNavigate('/operator/settings')}
            rightIcon={<ExternalLink className="w-3 h-3" />}
          >
            Full Presentation & Animation Settings
          </Button>
        )}
      </div>

      {activeTab === 'history' ? (
        <Panel>
          <PanelHeader
            title={`Draw Records (${filteredDraws.length})`}
            subtitle="Search by bib number, participant name, prize, or draw batch ID."
            action={
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-60">
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search bib, winner, prize..."
                    leftIcon={<Search className="w-3.5 h-3.5" />}
                    data-testid="winner-search-input"
                  />
                </div>
                <div className="w-40">
                  <Select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    data-testid="winner-status-filter"
                  >
                    <option value="all">All Statuses</option>
                    <option value="confirmed">Confirmed</option>
                    <option value="invalidated">Invalidated</option>
                    <option value="pending_confirmation">Pending</option>
                  </Select>
                </div>
                <div className="w-36">
                  <Select
                    value={tierFilter}
                    onChange={(e) => setTierFilter(e.target.value)}
                  >
                    <option value="all">All Tiers</option>
                    {prizeTiers.map((t) => (
                      <option key={t.id} value={t.code}>
                        {t.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            }
          />

          {filteredDraws.length === 0 ? (
            <EmptyState
              icon={<Trophy className="w-5 h-5" />}
              title={draws.length === 0 ? 'No draws recorded yet' : 'No matching draw records'}
              description={
                draws.length === 0
                  ? 'Run a live draw from Live Draw Control to populate the verified winner ledger.'
                  : 'Clear or adjust your search query and status filters.'
              }
              action={
                draws.length === 0 && onNavigate ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onNavigate('/operator/draw')}
                  >
                    Go to Live Draw Control
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <TableWrapper className="border-0 rounded-none">
              <Table>
                <thead>
                  <tr>
                    <Th>Bib Number</Th>
                    <Th>Participant Name</Th>
                    <Th>Prize</Th>
                    <Th>Draw Batch</Th>
                    <Th>Winner Status</Th>
                    <Th>Call / Receipt</Th>
                    <Th align="right">Draw Timestamp</Th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDraws.map((draw) => {
                    const timestamp = draw.confirmed_at || draw.drawn_at;
                    const batchText = draw.draw_batch_id
                      ? `${draw.draw_batch_id.slice(0, 8)}${
                          draw.batch_index && draw.batch_total
                            ? ` (${draw.batch_index}/${draw.batch_total})`
                            : ''
                        }`
                      : 'Single Draw';

                    return (
                      <tr
                        key={draw.id}
                        className="border-b border-[#1B3654]/60 hover:bg-[#132F4C]/50 transition-colors"
                      >
                        <Td>
                          <span className="font-mono font-semibold text-sm text-[#20B8A0] tabular-nums">
                            {draw.bib_number_snapshot}
                          </span>
                        </Td>
                        <Td>
                          <div className="font-medium text-[#F5F8FC]">
                            {draw.participant_name_snapshot}
                          </div>
                          <div className="text-[11px] text-[#9BAFC2]">{draw.category_snapshot}</div>
                        </Td>
                        <Td>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[#F5F8FC] font-medium">{draw.prize_name}</span>
                            {draw.prize_tier === 'grand' && (
                              <Badge tone="gold">Grand</Badge>
                            )}
                          </div>
                        </Td>
                        <Td>
                          <span className="font-mono text-xs text-[#9BAFC2]">{batchText}</span>
                        </Td>
                        <Td>
                          {draw.draw_status === 'confirmed' ? (
                            <Badge tone="green">
                              <CheckCircle2 className="w-3 h-3" /> Confirmed
                            </Badge>
                          ) : draw.draw_status === 'invalidated' ? (
                            <div className="space-y-0.5">
                              <Badge tone="danger">
                                <XCircle className="w-3 h-3" /> Invalidated
                              </Badge>
                              {draw.invalidation_reason && (
                                <div className="text-[11px] text-[#9BAFC2] truncate max-w-[180px]">
                                  {draw.invalidation_reason}
                                </div>
                              )}
                            </div>
                          ) : (
                            <Badge tone="gold">Pending</Badge>
                          )}
                        </Td>
                        <Td>
                          <div className="flex items-center gap-1">
                            <Badge tone={draw.call_status === 'confirmed' ? 'teal' : 'neutral'}>
                              {draw.call_status || 'pending_call'}
                            </Badge>
                            <Badge tone={draw.receipt_status === 'handed_over' ? 'green' : 'neutral'}>
                              {draw.receipt_status || 'pending'}
                            </Badge>
                          </div>
                        </Td>
                        <Td align="right">
                          <span className="font-mono text-xs text-[#9BAFC2] tabular-nums">
                            {new Date(timestamp).toLocaleString()}
                          </span>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </TableWrapper>
          )}
        </Panel>
      ) : (
        settings && (
          <form onSubmit={handleSaveSettings}>
            <Panel>
              <PanelHeader
                title="Event & Draw Rule Configuration"
                subtitle="Operational rules governing participant eligibility, draw countdowns, and baseline timing."
              />
              <PanelBody className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <FormField label="Event Name" htmlFor="settings-event-name">
                    <Input
                      id="settings-event-name"
                      value={settings.event_name}
                      onChange={(e) =>
                        setSettings({ ...settings, event_name: e.target.value })
                      }
                    />
                  </FormField>

                  <FormField label="Event Subtitle" htmlFor="settings-event-subtitle">
                    <Input
                      id="settings-event-subtitle"
                      value={settings.event_subtitle}
                      onChange={(e) =>
                        setSettings({ ...settings, event_subtitle: e.target.value })
                      }
                    />
                  </FormField>

                  <FormField
                    label="Pre-Draw Countdown (seconds)"
                    htmlFor="settings-countdown"
                    hint="Range: 0 to 10 seconds prior to gift box intake."
                  >
                    <Input
                      id="settings-countdown"
                      type="number"
                      min={0}
                      max={10}
                      value={settings.countdown_seconds}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          countdown_seconds: Math.max(0, Math.min(10, Number(e.target.value) || 0)),
                        })
                      }
                    />
                  </FormField>

                  <FormField
                    label="Prize Preview Duration (seconds)"
                    htmlFor="settings-prize-preview-duration"
                    hint="Range: 0 to 15 seconds (0 skips prize preview)."
                  >
                    <Input
                      id="settings-prize-preview-duration"
                      type="number"
                      step={0.5}
                      min={0}
                      max={15}
                      value={
                        settings.animation_settings?.prizePreviewHoldDuration ??
                        DEFAULT_ANIMATION_SETTINGS.prizePreviewHoldDuration ??
                        5
                      }
                      onChange={(e) =>
                        updateAnimTiming(
                          'prizePreviewHoldDuration',
                          Math.max(0, Math.min(15, Number(e.target.value) || 0))
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="Bib Orbit Duration (seconds)"
                    htmlFor="settings-orbit-duration"
                    hint="Range: 4 to 20 seconds."
                  >
                    <Input
                      id="settings-orbit-duration"
                      type="number"
                      min={4}
                      max={20}
                      value={
                        settings.animation_settings?.orbitDuration ??
                        DEFAULT_ANIMATION_SETTINGS.orbitDuration
                      }
                      onChange={(e) =>
                        updateAnimTiming(
                          'orbitDuration',
                          Math.max(4, Math.min(20, Number(e.target.value) || 8))
                        )
                      }
                    />
                  </FormField>

                  <FormField
                    label="Digit Spin Duration (seconds)"
                    htmlFor="settings-digit-spin"
                    hint="Range: 0.4 to 3.5 seconds."
                  >
                    <Input
                      id="settings-digit-spin"
                      type="number"
                      step={0.1}
                      min={0.4}
                      max={3.5}
                      value={
                        settings.animation_settings?.digitSpinDuration ??
                        DEFAULT_ANIMATION_SETTINGS.digitSpinDuration
                      }
                      onChange={(e) =>
                        updateAnimTiming(
                          'digitSpinDuration',
                          Math.max(0.4, Math.min(3.5, Number(e.target.value) || 1.1))
                        )
                      }
                    />
                  </FormField>
                </div>

                <div className="rounded bg-[#091D35] border border-[#1B3654] px-3.5 py-2.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-medium text-[#F5F8FC]">
                      Allow Multiple Wins Per Participant
                    </div>
                    <div className="text-[11px] text-[#9BAFC2]">
                      When disabled (recommended), confirmed winners are excluded from subsequent draws.
                    </div>
                  </div>
                  <Switch
                    checked={settings.allow_multiple_wins}
                    onChange={(val) => setSettings({ ...settings, allow_multiple_wins: val })}
                    data-testid="toggle-allow-multiple-wins"
                  />
                </div>

                <div className="flex justify-end pt-2 border-t border-[#1B3654]">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    isLoading={isSaving}
                    leftIcon={<Save className="w-3.5 h-3.5" />}
                  >
                    Save Draw Rules
                  </Button>
                </div>
              </PanelBody>
            </Panel>
          </form>
        )
      )}
    </div>
  );
};
