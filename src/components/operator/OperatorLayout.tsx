import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Users,
  Gift,
  Award,
  Play,
  History,
  Sliders,
  SlidersHorizontal,
  Monitor,
  Shield,
  LogOut,
  FileCheck,
  PanelLeftClose,
  PanelLeftOpen,
  ExternalLink,
  XCircle,
  ChevronRight,
} from 'lucide-react';
import type { OperatorRoute, CanonicalStageScene } from '@/types';
import { Button } from '@/components/common/Button';
import { Badge } from '@/components/ui';
import { authService } from '@/services/auth';
import {
  ConnectionSettingsModal,
  ConnectionStatusPill,
  OfflineServerBanner,
} from '@/components/common/NetworkConnectionWidget';
import {
  StageBrandBackdrop,
  StageBrandLogos,
} from '@/components/common/StageBrandBackdrop';

export interface OperatorLayoutProps {
  currentRoute: OperatorRoute;
  onNavigate: (route: OperatorRoute) => void;
  onLogout?: () => void;
  onLaunchStageWindow: () => void;
  onCloseStageWindow?: () => void;
  isProjectorConnected: boolean;
  currentStageScene: CanonicalStageScene;
  preparedPrizeName?: string | null;
  totalParticipants: number;
  eligibleParticipants: number;
  children: React.ReactNode;
}

const ROUTE_META: Record<string, { title: string; section: string }> = {
  '/operator/dashboard': { title: 'Dashboard', section: 'Operations' },
  '/operator/control-room': { title: 'Control Room', section: 'Command Center' },
  '/operator/participants': { title: 'Participants', section: 'Registry' },
  '/operator/prizes': { title: 'Prize Management', section: 'Catalog' },
  '/operator/prize-selection': { title: 'Prize Selection', section: 'Draw Prep' },
  '/operator/draw': { title: 'Live Draw Control', section: 'Execution' },
  '/operator/winners': { title: 'Winner History', section: 'Ledger' },
  '/operator/settings': { title: 'Presentation Settings', section: 'Stage Config' },
  '/operator/display': { title: 'Display Management', section: 'Output' },
  '/operator/users': { title: 'Staff Accounts', section: 'Administration' },
};

const STAGE_LABELS: Record<CanonicalStageScene, string> = {
  WELCOME: 'Welcome',
  DRAW_PREPARATION: 'Prize Preview',
  READY: 'Box Ready',
  COUNTDOWN: 'Countdown',
  BOX_ANIMATION: 'Drawing',
  NUMBER_SELECTION: 'Digit Reveal',
  BOX_REVEAL: 'Box Open',
  WINNER_REVEAL: 'Revealed',
  WINNER_CONFIRMED: 'Confirmed',
  NEXT_DRAW: 'Next Draw',
  FINAL_CELEBRATION: 'Ceremony',
};

const COLLAPSE_STORAGE_KEY = 'crm_sidebar_collapsed_v1';

export const OperatorLayout: React.FC<OperatorLayoutProps> = ({
  currentRoute,
  onNavigate,
  onLogout,
  onLaunchStageWindow,
  onCloseStageWindow,
  isProjectorConnected,
  currentStageScene,
  preparedPrizeName,
  totalParticipants,
  eligibleParticipants,
  children,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSE_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  }, [collapsed]);

  const primaryNavItems: {
    route: OperatorRoute;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
    badgeGold?: boolean;
  }[] = [
    {
      route: '/operator/dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
    },
    {
      route: '/operator/control-room',
      label: 'Control Room',
      icon: SlidersHorizontal,
      badge: 'LIVE',
      badgeGold: true,
    },
    {
      route: '/operator/participants',
      label: 'Participants',
      icon: Users,
      badge: totalParticipants > 0 ? totalParticipants.toLocaleString() : undefined,
    },
    {
      route: '/operator/prizes',
      label: 'Prize Management',
      icon: Gift,
    },
    {
      route: '/operator/prize-selection',
      label: 'Prize Selection',
      icon: Award,
    },
    {
      route: '/operator/draw',
      label: 'Live Draw Control',
      icon: Play,
      badge: preparedPrizeName ? 'READY' : undefined,
      badgeGold: Boolean(preparedPrizeName),
    },
    {
      route: '/operator/winners',
      label: 'Winner History',
      icon: History,
    },
    {
      route: '/operator/settings',
      label: 'Presentation Settings',
      icon: Sliders,
    },
    {
      route: '/operator/display',
      label: 'Display Management',
      icon: Monitor,
    },
  ];

  const adminNavItems: {
    route: OperatorRoute;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { route: '/operator/users', label: 'Staff Accounts', icon: Shield },
    { route: '/receipt-desk', label: 'Receipt Desk', icon: FileCheck },
  ];

  const [connModalOpen, setConnModalOpen] = useState(false);
  const currentUser = authService.getCurrentUser();
  const routeInfo = ROUTE_META[currentRoute] ?? { title: 'Console', section: 'Operations' };

  return (
    <div
      className="relative flex h-screen w-screen overflow-hidden bg-[#002236] text-[#F5F8FC]"
      data-testid="crm-operator-shell"
    >
      {/* Stage-identical Rectangle.png + Background_Image.png backdrop */}
      <StageBrandBackdrop position="fixed" />

      {/* Collapsible Compact Sidebar */}
      <aside
        data-testid="crm-sidebar"
        className={`relative z-10 flex-shrink-0 bg-[#041628]/82 backdrop-blur-md border-r border-[#1B3654]/85 flex flex-col justify-between transition-[width] duration-150 ${
          collapsed ? 'w-14' : 'w-56'
        }`}
      >
        {/* Top Brand + Collapse Control */}
        <div className="flex flex-col min-h-0 flex-1">
          <div
            className={`relative overflow-hidden h-12 px-3 border-b border-[#1B3654]/85 flex items-center ${
              collapsed ? 'justify-center' : 'justify-between'
            }`}
          >
            {!collapsed && (
              <div className="relative z-10 flex items-center gap-2 min-w-0">
                <StageBrandLogos size="xs" />
              </div>
            )}
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              data-testid="sidebar-collapse-toggle"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="relative z-10 p-1.5 rounded text-[#9BAFC2] hover:text-[#F5F8FC] hover:bg-[#0D243D] transition-colors cursor-pointer"
            >
              {collapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Primary Navigation */}
          <nav
            aria-label="CRM Operator Navigation"
            className="p-2 space-y-0.5 overflow-y-auto flex-1"
          >
            {!collapsed && (
              <div className="px-2 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#6D859E]">
                Operations
              </div>
            )}
            {primaryNavItems.map((item) => {
              const Icon = item.icon;
              const active = currentRoute === item.route;
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => onNavigate(item.route)}
                  title={collapsed ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  data-testid={`nav-${item.route.replace(/\//g, '-').slice(1)}`}
                  className={`relative w-full h-8 px-2.5 rounded-md flex items-center gap-2.5 text-xs font-medium transition-colors cursor-pointer ${
                    collapsed ? 'justify-center px-0' : 'justify-between'
                  } ${
                    active
                      ? 'bg-[#0D243D] text-[#F5F8FC]'
                      : 'text-[#9BAFC2] hover:text-[#F5F8FC] hover:bg-[#0B2038]'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#20B8A0]"
                    />
                  )}
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 flex-shrink-0 ${
                        active ? 'text-[#20B8A0]' : 'text-[#7D95AD]'
                      }`}
                    />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!collapsed && item.badge && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono leading-none ${
                        item.badgeGold
                          ? 'bg-[#261D09] text-[#F5B942] border border-[#F5B942]/40'
                          : 'bg-[#091D35] text-[#9BAFC2] border border-[#1B3654]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Secondary Staff & Desk Access */}
            <div className="pt-2 mt-2 border-t border-[#1B3654]/80 space-y-0.5">
              {!collapsed && (
                <div className="px-2 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#6D859E]">
                  Staff & Desks
                </div>
              )}
              {adminNavItems.map((item) => {
                const Icon = item.icon;
                const active = currentRoute === item.route;
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => onNavigate(item.route)}
                    title={collapsed ? item.label : undefined}
                    data-testid={`nav-${item.route.replace(/\//g, '-').slice(1)}`}
                    className={`relative w-full h-8 px-2.5 rounded-md flex items-center gap-2.5 text-xs font-medium transition-colors cursor-pointer ${
                      collapsed ? 'justify-center px-0' : ''
                    } ${
                      active
                        ? 'bg-[#0D243D] text-[#F5F8FC]'
                        : 'text-[#9BAFC2] hover:text-[#F5F8FC] hover:bg-[#0B2038]'
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#20B8A0]"
                      />
                    )}
                    <Icon
                      className={`w-4 h-4 flex-shrink-0 ${
                        active ? 'text-[#20B8A0]' : 'text-[#7D95AD]'
                      }`}
                    />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </div>
          </nav>
        </div>

        {/* Bottom User Profile & Logout */}
        <div className="p-2 border-t border-[#1B3654] bg-[#06162A]">
          {!collapsed ? (
            <div className="space-y-2">
              <div className="px-2 py-1.5 rounded-md bg-[#0D243D] border border-[#1B3654]">
                <div className="text-xs font-semibold text-[#F5F8FC] truncate">
                  {currentUser?.full_name || 'CRM Operator'}
                </div>
                <div className="text-[10px] font-mono text-[#20B8A0] uppercase tracking-wider">
                  @{currentUser?.username || 'operator'} · CRM
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (onLogout) {
                    onLogout();
                  } else {
                    authService.logout();
                    onNavigate('/login');
                  }
                }}
                data-testid="sidebar-logout-btn"
                className="w-full h-8 px-2.5 rounded-md flex items-center gap-2 text-xs font-medium text-[#FCA5A5] hover:bg-[#2B1014] border border-transparent hover:border-[#DC2626]/40 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (onLogout) {
                  onLogout();
                } else {
                  authService.logout();
                  onNavigate('/login');
                }
              }}
              title="Sign Out"
              aria-label="Sign Out"
              data-testid="sidebar-logout-btn"
              className="w-full h-8 rounded-md flex items-center justify-center text-[#FCA5A5] hover:bg-[#2B1014] transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Right Main Column: Compact Top Bar + Content */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 min-h-0">
        {/* Compact Top Bar (48px) */}
        <header
          data-testid="crm-topbar"
          className="relative overflow-hidden h-12 flex-shrink-0 bg-[#04182C]/85 backdrop-blur-md border-b border-[#1B3654]/85 px-4 flex items-center justify-between gap-3"
        >
          {/* Breadcrumb & Page Title */}
          <div className="relative z-10 flex items-center gap-2 min-w-0">
            {collapsed && <StageBrandLogos size="xs" className="mr-1.5" />}
            <span className="text-[11px] font-medium text-[#9BAFC2] hidden sm:inline">
              BCA × CitraLand Marathon 2026
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[#4E6985] hidden sm:inline flex-shrink-0" />
            <span className="text-[11px] text-[#9BAFC2] hidden md:inline">{routeInfo.section}</span>
            <ChevronRight className="w-3.5 h-3.5 text-[#4E6985] hidden md:inline flex-shrink-0" />
            <h1 className="text-sm font-semibold text-[#F5F8FC] truncate" data-testid="topbar-page-title">
              {routeInfo.title}
            </h1>
          </div>

          {/* Right Operational Telemetry + Relevant Page Actions */}
          <div className="relative z-10 flex items-center gap-2 flex-shrink-0">
            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#0D243D] border border-[#1B3654] text-[11px]">
              <span className="text-[#9BAFC2]">Eligible:</span>
              <span className="font-mono font-semibold text-[#F5F8FC]">
                {eligibleParticipants.toLocaleString()}
              </span>
            </div>

            <ConnectionStatusPill compact onClick={() => setConnModalOpen(true)} />

            <Badge
              tone={isProjectorConnected ? 'teal' : 'neutral'}
              dot
              data-testid="topbar-projector-status"
            >
              <span>{isProjectorConnected ? 'Projector Live' : 'Projector Standby'}</span>
              <span className="text-[#6D859E]">·</span>
              <span>{STAGE_LABELS[currentStageScene]}</span>
            </Badge>

            <Button
              variant="primary"
              size="xs"
              leftIcon={<ExternalLink className="w-3 h-3" />}
              onClick={onLaunchStageWindow}
              data-testid="header-launch-projector-btn"
            >
              Launch Stage
            </Button>

            {onCloseStageWindow && isProjectorConnected && (
              <Button
                variant="secondary"
                size="xs"
                leftIcon={<XCircle className="w-3 h-3" />}
                onClick={onCloseStageWindow}
                data-testid="header-close-projector-btn"
              >
                Close
              </Button>
            )}

            <div className="hidden xl:flex items-center gap-1.5 pl-2 ml-1 border-l border-[#1B3654]">
              <span className="text-xs font-medium text-[#F5F8FC]">
                {currentUser?.full_name || 'Operator'}
              </span>
              <Badge tone="blue">CRM</Badge>
            </div>
          </div>
        </header>

        <OfflineServerBanner
          onOpenSettings={() => setConnModalOpen(true)}
          onRetry={() => window.location.reload()}
        />
        <ConnectionSettingsModal
          open={connModalOpen}
          onClose={() => setConnModalOpen(false)}
          onConnected={() => window.location.reload()}
        />

        {/* Scrollable Content Surface */}
        <main className="flex-1 overflow-y-auto bg-transparent p-4">
          <div className="max-w-[1560px] mx-auto">{children}</div>
        </main>
      </div>
    </div>
  );
};
