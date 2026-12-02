import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Award,
  Database,
  FileClock,
  Gift,
  Layers,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  Settings,
  Shield,
  Tag,
  Users,
} from 'lucide-react';
import { Button } from '@/components/common/Button';
import {
  StageBrandBackdrop,
  StageBrandLogos,
} from '@/components/common/StageBrandBackdrop';
import { Badge, LoadingState } from '@/components/ui';
import { realtimeClient } from '@/services/realtimeClient';
import {
  superAdminApi,
  type AdminCategory,
  type AdminDatabaseMonitorReport,
  type AdminDrawSession,
  type AdminOverviewResponse,
  type AdminPrizeSummary,
  type AdminSettingsResponse,
  type AdminUserSession,
} from '@/services/superAdminApi';
import { setPrizeTiersCache } from '@/utils/prizeTierCatalog';
import type {
  DrawRecord,
  OperatorRoute,
  PrizeReceipt,
  PrizeTierDefinition,
  UserAccount,
} from '@/types';
import { AdminAuditLogsSection, AdminSettingsSection } from './AdminAuditAndSettingsSection';
import { AdminCategoriesSection } from './AdminCategoriesSection';
import { AdminDatabaseSection } from './AdminDatabaseSection';
import { AdminDrawsSection } from './AdminDrawsSection';
import { AdminOverviewSection, type AdminSectionId } from './AdminOverviewSection';
import { AdminParticipantsSection } from './AdminParticipantsSection';
import { AdminPrizesSection } from './AdminPrizesSection';
import { AdminUsersSection } from './AdminUsersSection';
import { AdminWinnersSection } from './AdminWinnersSection';
import { FeedbackBanner, type FeedbackState } from './adminShared';

interface SuperAdminDashboardPageProps {
  currentUser: UserAccount;
  onNavigate: (route: OperatorRoute) => void;
  onLogout: () => Promise<void> | void;
  onSessionInvalidated: () => Promise<void> | void;
}

const NAV_ITEMS: {
  id: AdminSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'users', label: 'User Management', icon: Shield },
  { id: 'participants', label: 'Participant Management', icon: Users },
  { id: 'categories', label: 'Category Management', icon: Tag },
  { id: 'prizes', label: 'Prize Management', icon: Gift },
  { id: 'draws', label: 'Draw Management', icon: Layers },
  { id: 'winners', label: 'Winner Management', icon: Award },
  { id: 'database', label: 'Database Monitor', icon: Database },
  { id: 'audit-logs', label: 'System Activity Logs', icon: FileClock },
  { id: 'settings', label: 'System Settings', icon: Settings },
];

export const SuperAdminDashboardPage: React.FC<SuperAdminDashboardPageProps> = ({
  currentUser,
  onNavigate,
  onLogout,
  onSessionInvalidated,
}) => {
  const [activeSection, setActiveSection] = useState<AdminSectionId>('overview');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [wsConnected, setWsConnected] = useState(realtimeClient.getStatus().state === 'connected');
  const [errorBanner, setErrorBanner] = useState<FeedbackState | null>(null);

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [activeSessions, setActiveSessions] = useState<AdminUserSession[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [prizeTiers, setPrizeTiers] = useState<PrizeTierDefinition[]>([]);
  const [prizes, setPrizes] = useState<AdminPrizeSummary[]>([]);
  const [drawSessions, setDrawSessions] = useState<AdminDrawSession[]>([]);
  const [totalDraws, setTotalDraws] = useState(0);
  const [winners, setWinners] = useState<DrawRecord[]>([]);
  const [receipts, setReceipts] = useState<PrizeReceipt[]>([]);
  const [dbReport, setDbReport] = useState<AdminDatabaseMonitorReport | null>(null);
  const [settingsResponse, setSettingsResponse] = useState<AdminSettingsResponse | null>(null);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    else setIsRefreshing(true);

    try {
      const [
        ov,
        usrRes,
        cats,
        tiers,
        prz,
        drw,
        winRes,
        dbMon,
        setRes,
      ] = await Promise.all([
        superAdminApi.getOverview(),
        superAdminApi.getUsers(),
        superAdminApi.getCategories(),
        superAdminApi.getPrizeTiers(),
        superAdminApi.getPrizes(),
        superAdminApi.getDraws(),
        superAdminApi.getWinners(),
        superAdminApi.getDatabaseMonitor(),
        superAdminApi.getSettings(),
      ]);

      setOverview(ov);
      setUsers(usrRes.users);
      setActiveSessions(usrRes.active_sessions);
      setCategories(cats);
      setPrizeTiers(tiers);
      setPrizeTiersCache(tiers);
      setPrizes(prz);
      setDrawSessions(drw.sessions);
      setTotalDraws(drw.total_draws);
      setWinners(winRes.winners);
      setReceipts(winRes.receipts);
      setDbReport(dbMon);
      setSettingsResponse(setRes);
      setErrorBanner(null);
    } catch (err) {
      setErrorBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to synchronize admin console data.',
      });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  useEffect(() => {
    const unsubStatus = realtimeClient.subscribeStatus((snap) => {
      setWsConnected(snap.state === 'connected');
    });

    const unsubEvents = realtimeClient.subscribeMany(
      [
        'participants.changed',
        'prizes.updated',
        'prize.updated',
        'prize_tier.updated',
        'draw.started',
        'draw.completed',
        'winner.created',
        'winner.called',
        'winner.confirmed',
        'winner.skipped',
        'winner.invalidated',
        'receipt.created',
        'receipt.handed_over',
        'settings.updated',
        'stage.updated',
        'clients.updated',
      ],
      () => {
        void loadAll(true);
      }
    );

    const unsubRevoked = realtimeClient.subscribe('session.revoked', (ev) => {
      const payload = (ev.data || {}) as { user_id?: string };
      if (!payload.user_id || payload.user_id === currentUser.id) {
        void onSessionInvalidated();
      }
    });

    return () => {
      unsubStatus();
      unsubEvents();
      unsubRevoked();
    };
  }, [currentUser.id, loadAll, onSessionInvalidated]);

  const activeNavItem = NAV_ITEMS.find((i) => i.id === activeSection) || NAV_ITEMS[0];

  return (
    <div
      className="relative h-screen overflow-hidden bg-[#002236] text-[#F5F8FC] flex flex-col lg:flex-row"
      data-testid="super-admin-dashboard"
    >
      {/* Stage-identical Rectangle.png + Background_Image.png backdrop */}
      <StageBrandBackdrop position="fixed" />

      {/* Dedicated System Admin Sidebar — strictly separate from OperatorLayout */}
      <aside className="relative z-10 w-full lg:w-64 bg-[#041628]/82 backdrop-blur-md border-b lg:border-b-0 lg:border-r border-[#173252]/85 flex flex-col shrink-0 lg:h-full min-h-0">
        <div className="relative overflow-hidden px-4 py-3.5 border-b border-[#173252]/85 flex flex-col gap-2">
          <div className="relative z-10 flex items-center justify-between gap-2">
            <StageBrandLogos size="xs" />
            <Shield className="w-4 h-4 text-[#F5B942] shrink-0" />
          </div>
          <div className="relative z-10 min-w-0">
            <div className="text-[10px] font-mono uppercase tracking-widest text-[#F5B942]">
              Hidden Route · RBAC
            </div>
            <div className="text-sm font-bold text-[#F5F8FC] truncate">
              System Admin Console
            </div>
          </div>
        </div>

        <nav className="flex-1 p-2.5 space-y-1 overflow-x-auto lg:overflow-x-visible lg:overflow-y-auto flex lg:flex-col gap-1 lg:gap-0">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === activeSection;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                data-testid={`admin-nav-${item.id}`}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-[#005BAC]/30 text-[#F5F8FC] border border-[#20B8A0]/45'
                    : 'text-[#9BAFC2] hover:text-[#F5F8FC] hover:bg-[#0B213B] border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#20B8A0]' : ''}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#173252] space-y-2.5 text-xs">
          <div className="rounded-lg bg-[#091D35] border border-[#1B3654] p-2.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#F5F8FC] truncate">{currentUser.username}</span>
              <Badge tone="gold">SUPER_ADMIN</Badge>
            </div>
            <div className="text-[11px] text-[#8EA6BF] truncate">{currentUser.full_name}</div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="xs"
              className="flex-1"
              onClick={() => onNavigate('/operator/dashboard')}
            >
              Operator Desk
            </Button>
            <Button
              variant="destructive"
              size="xs"
              leftIcon={<LogOut className="w-3 h-3" />}
              onClick={() => void onLogout()}
            >
              Sign Out
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Console Viewport */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 min-h-0">
        <header className="relative overflow-hidden px-6 py-4 bg-[#04182C]/85 backdrop-blur-md border-b border-[#173252]/85 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="relative z-10">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#20B8A0]">
              BCA × CitraLand Marathon 2026 · System Administration
            </div>
            <h1 className="text-lg font-bold text-[#F5F8FC]">{activeNavItem.label}</h1>
          </div>

          <div className="relative z-10 flex items-center gap-2.5">
            <Badge tone={wsConnected ? 'teal' : 'gold'} dot>
              <span className="inline-flex items-center gap-1">
                <Activity className="w-3 h-3" />
                {wsConnected ? 'Live Sync Connected' : 'Sync Reconnecting'}
              </span>
            </Badge>
            <Button
              variant="secondary"
              size="sm"
              isLoading={isRefreshing}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void loadAll(true)}
            >
              Refresh All
            </Button>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-6 overflow-y-auto min-h-0 space-y-4">
          <FeedbackBanner feedback={errorBanner} onDismiss={() => setErrorBanner(null)} />

          {isLoading ? (
            <LoadingState label="Synchronizing Super Admin console telemetry..." />
          ) : (
            <>
              {activeSection === 'overview' && (
                <AdminOverviewSection
                  overview={overview}
                  onSelectSection={(sec) => setActiveSection(sec)}
                />
              )}
              {activeSection === 'users' && (
                <AdminUsersSection
                  users={users}
                  activeSessions={activeSessions}
                  currentUserId={currentUser.id}
                  onChanged={() => loadAll(true)}
                />
              )}
              {activeSection === 'participants' && (
                <AdminParticipantsSection
                  categories={categories}
                  onChanged={() => loadAll(true)}
                />
              )}
              {activeSection === 'categories' && (
                <AdminCategoriesSection
                  categories={categories}
                  onChanged={() => loadAll(true)}
                />
              )}
              {activeSection === 'prizes' && (
                <AdminPrizesSection
                  prizes={prizes}
                  prizeTiers={prizeTiers}
                  onChanged={() => loadAll(true)}
                />
              )}
              {activeSection === 'draws' && (
                <AdminDrawsSection
                  sessions={drawSessions}
                  totalDraws={totalDraws}
                  onChanged={() => loadAll(true)}
                />
              )}
              {activeSection === 'winners' && (
                <AdminWinnersSection
                  winners={winners}
                  prizes={prizes}
                  receipts={receipts}
                  onChanged={() => loadAll(true)}
                />
              )}
              {activeSection === 'database' && (
                <AdminDatabaseSection
                  report={dbReport}
                  onRefresh={() => loadAll(true)}
                />
              )}
              {activeSection === 'audit-logs' && <AdminAuditLogsSection />}
              {activeSection === 'settings' && (
                <AdminSettingsSection
                  settingsResponse={settingsResponse}
                  onChanged={() => loadAll(true)}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
};
