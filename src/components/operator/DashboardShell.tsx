import React, { useState, useEffect } from 'react';
import {
  Users,
  Award,
  PlayCircle,
  History,
  Volume2,
  Tv,
  Settings,
  LayoutDashboard,
  CheckCircle2,
  Sparkles,
  ArrowRight,
} from 'lucide-react';
import { soundEngine } from '@/services/audio';
import { StorageService, type ParticipantStats } from '@/services/storage';
import type { Prize, DrawRecord, StageScene } from '@/types';
import { ParticipantsModule } from './ParticipantsModule';
import { PrizesModule } from './PrizesModule';
import { DrawControlModule } from './DrawControlModule';
import { WinnersModule } from './WinnersModule';
import { AudioModule } from './AudioModule';
import { DisplayModule } from './DisplayModule';
import { SettingsModule } from './SettingsModule';

export type DashboardTab =
  | 'overview'
  | 'participants'
  | 'prizes'
  | 'draw-control'
  | 'history'
  | 'audio'
  | 'display'
  | 'settings';

interface DashboardShellProps {
  onTriggerStagePreview?: () => void;
  onSyncStageScene?: (scene: StageScene, extra?: Record<string, unknown>) => void;
  onOpenStageWindow?: () => void;
  isStageWindowOpen?: boolean;
}

export const DashboardShell: React.FC<DashboardShellProps> = ({
  onTriggerStagePreview,
  onSyncStageScene,
  onOpenStageWindow,
  isStageWindowOpen,
}) => {
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [stats, setStats] = useState<ParticipantStats>({
    total: 0,
    eligible: 0,
    ineligible: 0,
    disqualified: 0,
    winners_count: 0,
  });
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [recentDraws, setRecentDraws] = useState<DrawRecord[]>([]);

  useEffect(() => {
    const fetchOverviewData = async () => {
      try {
        const [currentStats, prizeList, history] = await Promise.all([
          StorageService.getParticipantStats(),
          StorageService.getPrizes(),
          StorageService.getDrawHistory(),
        ]);
        setStats(currentStats);
        setPrizes(prizeList);
        setRecentDraws(history.slice(0, 5));
      } catch (err) {
        console.error('Failed to load overview data:', err);
      }
    };

    fetchOverviewData();
  }, [activeTab]);

  const navItems = [
    { id: 'overview' as DashboardTab, label: 'Overview', icon: LayoutDashboard },
    { id: 'participants' as DashboardTab, label: 'Participants', icon: Users, count: stats.total },
    { id: 'prizes' as DashboardTab, label: 'Prize Management', icon: Award, count: prizes.length },
    { id: 'draw-control' as DashboardTab, label: 'Draw Control', icon: PlayCircle },
    { id: 'history' as DashboardTab, label: 'Winner History', icon: History, count: recentDraws.length },
    { id: 'audio' as DashboardTab, label: 'Audio & SFX', icon: Volume2 },
    { id: 'display' as DashboardTab, label: 'Stage & Displays', icon: Tv },
    { id: 'settings' as DashboardTab, label: 'Event Settings', icon: Settings },
  ];

  const totalRemainingPrizes = prizes.reduce((acc, p) => acc + p.remaining_quantity, 0);

  return (
    <div className="flex h-[calc(100vh-4rem)] w-full overflow-hidden bg-[#07080c]">
      {/* Sidebar Navigation */}
      <aside className="w-64 flex-shrink-0 bg-[#0a0d14] border-r border-[#1a2030] flex flex-col justify-between p-4">
        <div className="space-y-6">
          {/* System Status Capsule */}
          <div className="p-3.5 rounded-xl bg-gradient-to-b from-[#121624] to-[#0c0f18] border border-[#232b40] relative overflow-hidden">
            <div className="absolute top-0 right-0 w-24 h-24 bg-[#d4af37]/5 rounded-full blur-2xl pointer-events-none" />
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-mono tracking-wider uppercase text-neutral-400">
                SYSTEM STATUS
              </span>
              <span className="flex items-center gap-1.5 text-[11px] font-mono text-emerald-400 font-semibold">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                SQLITE & CSPRNG ONLINE
              </span>
            </div>
            <p className="font-serif font-bold text-sm text-neutral-200">GRAND BIB DRAW</p>
            <p className="text-[11px] text-neutral-400 truncate">Live Arena Control Center</p>
          </div>

          {/* Navigation Links */}
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    soundEngine.playClick();
                    setActiveTab(item.id);
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-medium transition-all ${
                    isActive
                      ? 'bg-gradient-to-r from-[#d4af37]/20 via-[#d4af37]/10 to-transparent text-[#ffd54f] border-l-2 border-[#d4af37] font-semibold'
                      : 'text-neutral-400 hover:text-white hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon className={`w-4 h-4 ${isActive ? 'text-[#fed22d]' : 'text-neutral-500'}`} />
                    <span>{item.label}</span>
                  </div>
                  {item.count !== undefined && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#161c2a] text-neutral-300 border border-[#27324c]">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Quick Action */}
        <div className="pt-4 border-t border-[#1a2030] space-y-2">
          {onTriggerStagePreview && (
            <button
              onClick={() => {
                soundEngine.playClick();
                onTriggerStagePreview();
              }}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#aa820a] text-black font-semibold text-xs tracking-wide shadow-[0_0_20px_rgba(212,175,55,0.2)] hover:brightness-110 active:scale-[0.99] transition-all"
            >
              <Sparkles className="w-3.5 h-3.5 text-black" />
              <span>Audience Stage View</span>
            </button>
          )}
          <div className="text-[10px] text-center text-neutral-500 font-mono">
            Offline Production Ready • Tauri 2
          </div>
        </div>
      </aside>

      {/* Main Content Pane */}
      <main className="flex-1 overflow-y-auto p-8 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#0c0f18] via-[#07080c] to-[#040507]">
        {activeTab === 'overview' && (
          <div className="max-w-6xl mx-auto space-y-8">
            {/* Header Hero */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-[#1b2234]">
              <div>
                <h2 className="text-2xl font-serif font-bold text-white tracking-wide">
                  Event Operations Center
                </h2>
                <p className="text-xs text-neutral-400 mt-1">
                  High-stakes marathon draw administration with real-time multi-screen synchronization.
                </p>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={() => {
                    soundEngine.playClick();
                    setActiveTab('draw-control');
                  }}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#aa820a] text-black font-semibold text-xs tracking-wide shadow-[0_0_25px_rgba(212,175,55,0.3)] hover:brightness-110 active:scale-[0.98] transition-all flex items-center gap-2"
                >
                  <PlayCircle className="w-4 h-4 text-black" />
                  <span>Launch Live Draw Console</span>
                </button>
              </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div
                onClick={() => setActiveTab('participants')}
                className="p-5 rounded-2xl bg-[#0c101a] border border-[#1d2538] hover:border-[#d4af37]/50 cursor-pointer transition-all"
              >
                <div className="flex items-center justify-between text-neutral-400 mb-3">
                  <span className="text-xs font-medium">Registered Participants</span>
                  <Users className="w-4 h-4 text-[#ffd54f]" />
                </div>
                <div className="text-3xl font-serif font-bold text-white mb-1">
                  {stats.total.toLocaleString()}
                </div>
                <div className="text-[11px] text-emerald-400 flex items-center gap-1.5 font-mono">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  <span>{stats.eligible.toLocaleString()} Eligible for draw</span>
                </div>
              </div>

              <div
                onClick={() => setActiveTab('prizes')}
                className="p-5 rounded-2xl bg-[#0c101a] border border-[#1d2538] hover:border-[#d4af37]/50 cursor-pointer transition-all"
              >
                <div className="flex items-center justify-between text-neutral-400 mb-3">
                  <span className="text-xs font-medium">Remaining Prizes</span>
                  <Award className="w-4 h-4 text-[#ffd54f]" />
                </div>
                <div className="text-3xl font-serif font-bold text-white mb-1">
                  {totalRemainingPrizes}
                </div>
                <div className="text-[11px] text-neutral-400 flex items-center gap-1.5 font-mono">
                  <span>Across {prizes.length} prize tiers</span>
                </div>
              </div>

              <div
                onClick={() => setActiveTab('history')}
                className="p-5 rounded-2xl bg-[#0c101a] border border-[#1d2538] hover:border-[#d4af37]/50 cursor-pointer transition-all"
              >
                <div className="flex items-center justify-between text-neutral-400 mb-3">
                  <span className="text-xs font-medium">Completed Draws</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="text-3xl font-serif font-bold text-emerald-400 mb-1">
                  {stats.winners_count}
                </div>
                <div className="text-[11px] text-neutral-400 flex items-center gap-1.5 font-mono">
                  <span>Confirmed Champions</span>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-[#0c101a] border border-[#1d2538]">
                <div className="flex items-center justify-between text-neutral-400 mb-3">
                  <span className="text-xs font-medium">Randomization Engine</span>
                  <Sparkles className="w-4 h-4 text-[#fed22d]" />
                </div>
                <div className="text-lg font-serif font-bold text-[#ffd54f] mb-1">
                  OS CSPRNG Active
                </div>
                <div className="text-[11px] text-emerald-400/90 font-mono flex items-center gap-1">
                  <span>Zero-Bias Security</span>
                </div>
              </div>
            </div>

            {/* Quick Actions & Recent Winners Section */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Prize Tiers Quick View */}
              <div className="p-6 rounded-2xl bg-[#0c101a] border border-[#1d2538] space-y-4">
                <div className="flex items-center justify-between border-b border-[#1e2538] pb-3">
                  <h4 className="font-serif font-bold text-sm text-white flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#fed22d]" />
                    <span>Active Prizes</span>
                  </h4>
                  <button
                    onClick={() => setActiveTab('prizes')}
                    className="text-xs text-[#ffd54f] hover:underline flex items-center gap-1 font-mono"
                  >
                    <span>Manage</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>

                <div className="space-y-2.5 text-xs">
                  {prizes.slice(0, 4).map((p) => (
                    <div
                      key={p.id}
                      className="p-3 rounded-xl bg-[#121622] border border-[#212a3d] flex items-center justify-between"
                    >
                      <div>
                        <div className="font-serif font-bold text-neutral-200">{p.name}</div>
                        <div className="text-[10px] text-neutral-400 uppercase font-mono tracking-wider">
                          Tier: {p.prize_tier}
                        </div>
                      </div>
                      <span className="font-mono font-bold text-emerald-400">
                        {p.remaining_quantity} / {p.quantity} left
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recent Winners Ledger */}
              <div className="lg:col-span-2 p-6 rounded-2xl bg-[#0c101a] border border-[#1d2538] space-y-4">
                <div className="flex items-center justify-between border-b border-[#1e2538] pb-3">
                  <h4 className="font-serif font-bold text-sm text-white flex items-center gap-2">
                    <History className="w-4 h-4 text-[#fed22d]" />
                    <span>Recent Draw Records</span>
                  </h4>
                  <button
                    onClick={() => setActiveTab('history')}
                    className="text-xs text-[#ffd54f] hover:underline flex items-center gap-1 font-mono"
                  >
                    <span>Full History</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  {recentDraws.length === 0 ? (
                    <div className="py-8 text-center text-neutral-500 font-mono">
                      No draws conducted yet. Head to "Draw Control" to initiate the first draw.
                    </div>
                  ) : (
                    recentDraws.map((d) => (
                      <div
                        key={d.id}
                        className="p-3 rounded-xl bg-[#121622] border border-[#212a3d] flex items-center justify-between"
                      >
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-bold text-sm text-[#ffd54f]">
                            #{d.bib_number_snapshot}
                          </span>
                          <div>
                            <div className="font-semibold text-neutral-200">
                              {d.participant_name_snapshot}
                            </div>
                            <div className="text-[10px] text-neutral-400">
                              Won: {d.prize_name} ({d.category_snapshot})
                            </div>
                          </div>
                        </div>

                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                            d.draw_status === 'confirmed'
                              ? 'bg-emerald-950/40 text-emerald-300 border-emerald-600/30'
                              : 'bg-red-950/40 text-red-300 border-red-600/30'
                          }`}
                        >
                          {d.draw_status.toUpperCase()}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'participants' && <ParticipantsModule />}
        {activeTab === 'prizes' && <PrizesModule />}
        {activeTab === 'draw-control' && <DrawControlModule onSyncStageScene={onSyncStageScene} />}
        {activeTab === 'history' && <WinnersModule />}
        {activeTab === 'audio' && <AudioModule />}
        {activeTab === 'display' && (
          <DisplayModule
            onSyncStageScene={onSyncStageScene}
            onOpenStageWindow={onOpenStageWindow}
            isStageWindowOpen={isStageWindowOpen}
          />
        )}
        {activeTab === 'settings' && <SettingsModule />}
      </main>
    </div>
  );
};
