import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  UserCheck,
  Gift,
  Trophy,
  Ticket,
  Monitor,
  Play,
  ArrowRight,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import type {
  CanonicalStageScene,
  DrawRecord,
  OperatorRoute,
  Prize,
} from '@/types';
import { StorageService, type ParticipantStats } from '@/services/storage';
import { realtimeClient } from '@/services/realtimeClient';
import { projectorWindow } from '@/services/projectorWindow';
import { getPrizeTierBadgeMeta, usePrizeTiers } from '@/utils/prizeTierCatalog';
import { Button } from '@/components/common/Button';
import {
  Badge,
  EmptyState,
  LoadingState,
  Panel,
  PanelHeader,
  Table,
  TableWrapper,
  Td,
  Th,
} from '@/components/ui';

export interface OperatorDashboardPageProps {
  preparedPrize: Prize | null;
  currentStageScene: CanonicalStageScene;
  isProjectorConnected: boolean;
  onPrepareDraw: (prize: Prize) => Promise<void>;
  onLaunchStageWindow: () => void;
  onNavigate: (route: OperatorRoute) => void;
}

export const OperatorDashboardPage: React.FC<OperatorDashboardPageProps> = ({
  preparedPrize,
  currentStageScene,
  isProjectorConnected,
  onPrepareDraw,
  onLaunchStageWindow,
  onNavigate,
}) => {
  const { tiers: prizeTiers } = usePrizeTiers();
  const [stats, setStats] = useState<ParticipantStats>({
    total: 0,
    eligible: 0,
    ineligible: 0,
    disqualified: 0,
    winners_count: 0,
  });
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [recentDraws, setRecentDraws] = useState<DrawRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedMonitorName, setSelectedMonitorName] = useState<string>('Primary Display');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [participantStats, prizeRows, draws] = await Promise.all([
        StorageService.getParticipantStats(),
        StorageService.getPrizes(),
        StorageService.getDrawHistory(),
      ]);
      setStats(participantStats);
      setPrizes(prizeRows.filter((p) => p.status !== 'archived'));
      setRecentDraws(draws.slice(0, 6));
      const snap = projectorWindow.getSnapshot();
      const mon = snap.monitors.find((m) => m.id === snap.selectedMonitorId) || snap.monitors[0];
      if (mon) {
        setSelectedMonitorName(`${mon.name} (${mon.width}×${mon.height})`);
      }
    } catch (err) {
      console.error('Failed to load operator dashboard telemetry:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
    const unsub = realtimeClient.subscribeMany(
      [
        'winner.created',
        'winner.confirmed',
        'winner.invalidated',
        'winner.called',
        'draw.completed',
        'prize.updated',
        'participant.updated',
        'receipt.created',
        'receipt.handed_over',
        '__reconnected__',
      ],
      () => {
        void loadDashboard();
      }
    );
    return unsub;
  }, [loadDashboard]);

  const remainingSlots = prizes.reduce((sum, p) => sum + p.remaining_quantity, 0);
  const totalSlots = prizes.reduce((sum, p) => sum + p.quantity, 0);

  if (loading) {
    return <LoadingState label="Loading event telemetry…" />;
  }

  return (
    <div className="space-y-4" data-testid="operator-dashboard-page">
      {/* Compact Header Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#F5F8FC]">Event Operations Overview</h2>
          <p className="text-xs text-[#9BAFC2]">
            Live snapshot of marathon runner pool, prize inventory, and projector output.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={() => void loadDashboard()}
          >
            Refresh
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('/operator/prize-selection')}
          >
            Select Prize
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Play className="w-3.5 h-3.5" />}
            onClick={() => onNavigate('/operator/draw')}
          >
            Live Draw Controls
          </Button>
        </div>
      </div>

      {/* 6 Required Operational Statistics */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Panel className="p-3">
          <div className="flex items-center justify-between text-[#9BAFC2] text-[11px] font-medium">
            <span>Total Participants</span>
            <Users className="w-3.5 h-3.5 text-[#9BAFC2]" />
          </div>
          <div
            className="text-xl font-bold font-mono text-[#F5F8FC] mt-1"
            data-testid="stat-total-participants"
          >
            {stats.total.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#7D95AD] mt-0.5">Registered runners</div>
        </Panel>

        <Panel className="p-3">
          <div className="flex items-center justify-between text-[#9BAFC2] text-[11px] font-medium">
            <span>Eligible Participants</span>
            <UserCheck className="w-3.5 h-3.5 text-[#20B8A0]" />
          </div>
          <div
            className="text-xl font-bold font-mono text-[#20B8A0] mt-1"
            data-testid="stat-eligible-participants"
          >
            {stats.eligible.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#7D95AD] mt-0.5">
            {stats.ineligible + stats.disqualified} excluded
          </div>
        </Panel>

        <Panel className="p-3">
          <div className="flex items-center justify-between text-[#9BAFC2] text-[11px] font-medium">
            <span>Active Prizes</span>
            <Gift className="w-3.5 h-3.5 text-[#F5B942]" />
          </div>
          <div
            className="text-xl font-bold font-mono text-[#F5F8FC] mt-1"
            data-testid="stat-active-prizes"
          >
            {prizes.length}
          </div>
          <div className="text-[11px] text-[#7D95AD] mt-0.5">
            {prizes.filter((p) => p.prize_tier === 'grand').length} Grand tier
          </div>
        </Panel>

        <Panel className="p-3">
          <div className="flex items-center justify-between text-[#9BAFC2] text-[11px] font-medium">
            <span>Completed Winners</span>
            <Trophy className="w-3.5 h-3.5 text-[#20B8A0]" />
          </div>
          <div
            className="text-xl font-bold font-mono text-[#F5F8FC] mt-1"
            data-testid="stat-completed-winners"
          >
            {stats.winners_count}
          </div>
          <div className="text-[11px] text-[#7D95AD] mt-0.5">Confirmed awards</div>
        </Panel>

        <Panel className="p-3">
          <div className="flex items-center justify-between text-[#9BAFC2] text-[11px] font-medium">
            <span>Remaining Slots</span>
            <Ticket className="w-3.5 h-3.5 text-[#7CC4FA]" />
          </div>
          <div
            className="text-xl font-bold font-mono text-[#F5F8FC] mt-1"
            data-testid="stat-remaining-slots"
          >
            {remainingSlots}
          </div>
          <div className="text-[11px] text-[#7D95AD] mt-0.5">of {totalSlots} total slots</div>
        </Panel>

        <Panel className="p-3">
          <div className="flex items-center justify-between text-[#9BAFC2] text-[11px] font-medium">
            <span>Projector Status</span>
            <Monitor
              className={`w-3.5 h-3.5 ${
                isProjectorConnected ? 'text-[#20B8A0]' : 'text-[#9BAFC2]'
              }`}
            />
          </div>
          <div className="mt-1.5 flex items-center gap-1.5" data-testid="stat-projector-status">
            <Badge tone={isProjectorConnected ? 'teal' : 'neutral'} dot>
              {isProjectorConnected ? 'Connected' : 'Standby'}
            </Badge>
          </div>
          <div className="text-[11px] text-[#7D95AD] mt-1 truncate">{selectedMonitorName}</div>
        </Panel>
      </div>

      {/* Main 2-Column Compact Operational Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Active Prize Queue */}
        <Panel className="lg:col-span-7 overflow-hidden">
          <PanelHeader
            title="Active Prize Inventory"
            subtitle="Ready prize tiers ordered for stage presentation and draw execution."
            action={
              <Button
                variant="tertiary"
                size="xs"
                rightIcon={<ArrowRight className="w-3 h-3" />}
                onClick={() => onNavigate('/operator/prizes')}
              >
                Manage All
              </Button>
            }
          />
          {prizes.length === 0 ? (
            <EmptyState
              icon={<Gift className="w-4 h-4" />}
              title="No active prizes configured"
              description="Add prizes in Prize Management before preparing a draw."
              action={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => onNavigate('/operator/prizes')}
                >
                  Open Prize Management
                </Button>
              }
            />
          ) : (
            <TableWrapper>
              <Table>
                <thead>
                  <tr>
                    <Th>Tier</Th>
                    <Th>Prize Name</Th>
                    <Th className="text-right">Remaining</Th>
                    <Th className="text-right">Action</Th>
                  </tr>
                </thead>
                <tbody>
                  {prizes.slice(0, 8).map((prize) => {
                    const isPrepared = preparedPrize?.id === prize.id;
                    return (
                      <tr
                        key={prize.id}
                        className="hover:bg-[#112C4A]/50 transition-colors"
                      >
                        <Td>
                          {(() => {
                            const tierMeta = getPrizeTierBadgeMeta(prize.prize_tier, prizeTiers);
                            return <Badge tone={tierMeta.tone}>{tierMeta.label}</Badge>;
                          })()}
                        </Td>
                        <Td>
                          <div className="font-medium text-[#F5F8FC]">{prize.name}</div>
                          {isPrepared && (
                            <span className="text-[10px] font-mono text-[#20B8A0]">
                              PREPARED ON STAGE
                            </span>
                          )}
                        </Td>
                        <Td className="text-right font-mono">
                          <span
                            className={
                              prize.remaining_quantity > 0 ? 'text-[#F5F8FC]' : 'text-[#6D859E]'
                            }
                          >
                            {prize.remaining_quantity}
                          </span>
                          <span className="text-[#6D859E]"> / {prize.quantity}</span>
                        </Td>
                        <Td className="text-right">
                          <Button
                            variant={isPrepared ? 'success' : 'secondary'}
                            size="xs"
                            disabled={prize.remaining_quantity <= 0}
                            onClick={() => void onPrepareDraw(prize)}
                          >
                            {isPrepared ? 'Open Draw' : 'Prepare'}
                          </Button>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </TableWrapper>
          )}
        </Panel>

        {/* Right Summary Panel: Stage & Recent Winners */}
        <div className="lg:col-span-5 space-y-4">
          <Panel>
            <PanelHeader
              title="Stage & Draw Readiness"
              action={
                <Button
                  variant="secondary"
                  size="xs"
                  leftIcon={<ExternalLink className="w-3 h-3" />}
                  onClick={onLaunchStageWindow}
                >
                  {isProjectorConnected ? 'Focus Stage' : 'Launch Stage'}
                </Button>
              }
            />
            <div className="p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between py-1 border-b border-[#142B47]">
                <span className="text-[#9BAFC2]">Prepared Prize</span>
                <span
                  className={`font-medium ${
                    preparedPrize?.prize_tier === 'grand' ? 'text-[#F5B942]' : 'text-[#F5F8FC]'
                  }`}
                >
                  {preparedPrize ? preparedPrize.name : 'None selected'}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-[#142B47]">
                <span className="text-[#9BAFC2]">Active Stage Scene</span>
                <Badge tone="teal">{currentStageScene}</Badge>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-[#9BAFC2]">Pool Verification</span>
                <span className="font-mono text-[#20B8A0]">
                  {stats.eligible > 0 ? `${stats.eligible.toLocaleString()} Ready` : 'Empty Pool'}
                </span>
              </div>
            </div>
          </Panel>

          <Panel className="overflow-hidden">
            <PanelHeader
              title="Recent Winner Activity"
              action={
                <Button
                  variant="tertiary"
                  size="xs"
                  rightIcon={<ArrowRight className="w-3 h-3" />}
                  onClick={() => onNavigate('/operator/winners')}
                >
                  Full Ledger
                </Button>
              }
            />
            {recentDraws.length === 0 ? (
              <EmptyState
                icon={<Trophy className="w-4 h-4" />}
                title="No draws recorded yet"
                description="Confirmed and invalidated winner draws will appear here."
              />
            ) : (
              <TableWrapper>
                <Table>
                  <thead>
                    <tr>
                      <Th>Bib</Th>
                      <Th>Winner</Th>
                      <Th>Prize</Th>
                      <Th className="text-right">Status</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentDraws.map((draw) => (
                      <tr key={draw.id} className="hover:bg-[#112C4A]/50">
                        <Td className="font-mono font-semibold text-[#F5F8FC]">
                          {draw.bib_number_snapshot}
                        </Td>
                        <Td className="max-w-[140px] truncate">{draw.participant_name_snapshot}</Td>
                        <Td className="max-w-[140px] truncate text-[#9BAFC2]">
                          {draw.prize_name}
                        </Td>
                        <Td className="text-right">
                          <Badge
                            tone={
                              draw.draw_status === 'confirmed'
                                ? 'green'
                                : draw.draw_status === 'invalidated'
                                ? 'danger'
                                : 'gold'
                            }
                          >
                            {draw.draw_status}
                          </Badge>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </TableWrapper>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
};
