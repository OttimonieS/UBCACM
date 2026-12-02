import { useState, useEffect, useCallback } from 'react';
import { OperatorLayout } from '@/components/operator/OperatorLayout';
import { ParticipantsPage } from '@/pages/operator/ParticipantsPage';
import { OperatorDashboardPage } from '@/pages/operator/OperatorDashboardPage';
import { ControlRoomPage } from '@/pages/operator/ControlRoomPage';
import { DisplayManagementPage } from '@/pages/operator/DisplayManagementPage';
import { PrizeSelectionPage } from '@/pages/operator/PrizeSelectionPage';
import { LiveDrawControlPage } from '@/pages/operator/LiveDrawControlPage';
import { WinnersAndSettingsPage } from '@/pages/operator/WinnersAndSettingsPage';
import { AnimationSettingsPage } from '@/pages/operator/AnimationSettingsPage';
import { UserManagementPage } from '@/pages/operator/UserManagementPage';
import { PrizeReceiptManagementPage } from '@/pages/receipts/PrizeReceiptManagementPage';
import { ResultsOverviewBoardPage } from '@/pages/overview/ResultsOverviewBoardPage';
import { LoginPage } from '@/pages/auth/LoginPage';
import { ForcePasswordChangeScreen } from '@/components/auth/ForcePasswordChangeScreen';
import { SuperAdminDashboardPage } from '@/pages/admin/SuperAdminDashboardPage';
import { StageDisplayShell } from '@/components/stage/StageDisplayShell';
import { StorageService } from '@/services/storage';
import { stageSync } from '@/services/stageSync';
import { projectorWindow } from '@/services/projectorWindow';
import { isTauriEnvironment } from '@/services/tauri';
import { authService } from '@/services/auth';
import { realtimeClient } from '@/services/realtimeClient';
import { startOperatorStageBridge } from '@/services/stageLanBridge';
import type { OperatorRoute, Prize, CanonicalStageScene, UserAccount } from '@/types';

const VALID_ROUTES = new Set<OperatorRoute>([
  '/login',
  '/operator/dashboard',
  '/operator/control-room',
  '/operator/participants',
  '/operator/prizes',
  '/operator/prize-selection',
  '/operator/draw',
  '/operator/winners',
  '/operator/settings',
  '/operator/display',
  '/operator/users',
  '/receipt-desk',
  '/overview-board',
  '/stage',
  '/system-admin',
]);

function getTauriWindowLabel(): string | null {
  if (typeof window === 'undefined') return null;
  const winAny = window as unknown as {
    __GBD_STAGE_WINDOW__?: boolean;
    __TAURI_INTERNALS__?: {
      metadata?: {
        currentWindow?: { label?: string };
        currentWebview?: { label?: string };
      };
    };
  };
  if (winAny.__GBD_STAGE_WINDOW__ === true) {
    return 'stage';
  }
  return (
    winAny.__TAURI_INTERNALS__?.metadata?.currentWindow?.label ??
    winAny.__TAURI_INTERNALS__?.metadata?.currentWebview?.label ??
    null
  );
}

function resolveCurrentRoute(): OperatorRoute {
  if (typeof window === 'undefined') return '/operator/participants';

  // 1. Authoritative Tauri Window Label check: the "stage" window always renders /stage
  if (getTauriWindowLabel() === 'stage') {
    return '/stage';
  }

  // 2. Hash route check (#/stage, #stage, #/operator/participants, etc.) — safe for packaged Tauri builds
  const rawHash = window.location.hash.replace(/^#/, '').split('?')[0].replace(/\/+$/, '');
  if (rawHash === 'stage' || rawHash === '/stage') {
    return '/stage';
  }
  if (rawHash) {
    const normalizedHash = (rawHash.startsWith('/') ? rawHash : `/${rawHash}`) as OperatorRoute;
    if (VALID_ROUTES.has(normalizedHash)) {
      return normalizedHash;
    }
  }

  // 3. Query string check (?view=stage or ?route=/stage)
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'stage') {
    return '/stage';
  }
  const routeParam = params.get('route') as OperatorRoute | null;
  if (routeParam && VALID_ROUTES.has(routeParam)) {
    return routeParam;
  }

  // 4. Pathname check (/stage, /operator/participants, etc.)
  const path = window.location.pathname.replace(/\/+$/, '') as OperatorRoute;
  if (VALID_ROUTES.has(path)) {
    return path;
  }

  // 5. Check authenticated state fallback
  const user = authService.getCurrentUser();
  if (!user) {
    return '/login';
  }
  return authService.getDefaultRouteForRole(user.role);
}

export function App() {
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => authService.getCurrentUser());
  const [route, setRoute] = useState<OperatorRoute>(() => resolveCurrentRoute());
  const [preparedPrize, setPreparedPrize] = useState<Prize | null>(() => {
    const r = resolveCurrentRoute();
    const user = authService.getCurrentUser();
    return r !== '/stage' && user ? stageSync.initOperatorSession().prize : null;
  });
  const [drawMode, setDrawMode] = useState<'single' | 'multiple'>('single');
  const [multiDrawQuantity, setMultiDrawQuantity] = useState<number>(2);
  const [currentStageScene, setCurrentStageScene] = useState<CanonicalStageScene>(() => {
    const r = resolveCurrentRoute();
    return r !== '/stage' ? stageSync.initOperatorSession().scene : 'WELCOME';
  });
  const [isProjectorConnected, setIsProjectorConnected] = useState<boolean>(() =>
    stageSync.isProjectorConnected()
  );
  const [totalParticipants, setTotalParticipants] = useState<number>(0);
  const [eligibleParticipants, setEligibleParticipants] = useState<number>(0);

  const navigate = useCallback((nextRoute: OperatorRoute, replace = false) => {
    setRoute(nextRoute);
    if (typeof window !== 'undefined') {
      try {
        if (isTauriEnvironment() || import.meta.env.PROD) {
          window.history.replaceState(null, '', `#${nextRoute}`);
        } else if (replace) {
          window.history.replaceState(null, '', nextRoute);
        } else {
          window.history.pushState(null, '', nextRoute);
        }
      } catch {
        // Fallback for sandboxed webviews
      }
    }
  }, []);

  const resetUserSessionUiState = useCallback(() => {
    setPreparedPrize(null);
    setTotalParticipants(0);
    setEligibleParticipants(0);
    setDrawMode('single');
    setMultiDrawQuantity(2);
  }, []);

  const handleLogout = useCallback(() => {
    resetUserSessionUiState();
    authService.logout();
    navigate('/login', true);
  }, [resetUserSessionUiState, navigate]);

  // Subscribe to auth session updates & validate JWT token against Central Server on mount
  useEffect(() => {
    if (getTauriWindowLabel() === 'stage') {
      return;
    }
    void authService.refreshSession();
    const unsub = authService.subscribe((user, meta) => {
      setCurrentUser(user);
      if (!user) {
        resetUserSessionUiState();
        return;
      }
      if (meta?.previousUserId && meta.previousUserId !== user.id) {
        resetUserSessionUiState();
      }
    });
    const unsubRevoked = realtimeClient.subscribe('session.revoked', (ev) => {
      const payload = (ev.data || {}) as { user_id?: string };
      const activeUser = authService.getCurrentUser();
      if (activeUser && (!payload.user_id || payload.user_id === activeUser.id)) {
        void authService.refreshSession();
      }
    });
    return () => {
      unsub();
      unsubRevoked();
    };
  }, [resetUserSessionUiState]);

  const refreshHeaderCounts = useCallback(async () => {
    if (currentUser?.role !== 'crm_operator') return;
    try {
      const stats = await StorageService.getParticipantStats();
      setTotalParticipants(stats.total);
      setEligibleParticipants(stats.eligible);
    } catch (err) {
      console.error('Failed to refresh header participant counts:', err);
    }
  }, [currentUser?.role]);

  useEffect(() => {
    if (route === '/stage' || currentUser?.role !== 'crm_operator') return;
    void refreshHeaderCounts();
    return realtimeClient.subscribeMany(
      ['participant.updated', 'winner.confirmed', 'winner.invalidated', 'draw.completed', '__reconnected__'],
      () => {
        void refreshHeaderCounts();
      }
    );
  }, [route, currentUser?.role, refreshHeaderCounts]);

  // Synchronize projector connectivity, scene transitions & Central Server LAN bridge
  useEffect(() => {
    if (route === '/stage' || !currentUser) return;

    const unsubState = stageSync.subscribe((payload) => {
      setCurrentStageScene((prev) => (prev === payload.scene ? prev : payload.scene));
      if (payload.prize) {
        const nextPrize = payload.prize;
        setPreparedPrize((prev) =>
          prev &&
          prev.id === nextPrize.id &&
          prev.name === nextPrize.name &&
          prev.prize_tier === nextPrize.prize_tier &&
          prev.quantity === nextPrize.quantity &&
          prev.remaining_quantity === nextPrize.remaining_quantity &&
          prev.status === nextPrize.status &&
          prev.display_order === nextPrize.display_order
            ? prev
            : nextPrize
        );
      }
    });

    const unsubConn = stageSync.subscribeConnection((connected) => {
      setIsProjectorConnected(connected);
    });

    const unsubBridge =
      currentUser?.role === 'crm_operator' ? startOperatorStageBridge() : undefined;

    return () => {
      unsubState();
      unsubConn();
      unsubBridge?.();
    };
  }, [route, currentUser]);

  // Handle browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      setRoute(resolveCurrentRoute());
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handlePopState);
    };
  }, []);

  // Launch dedicated projector window
  const handleLaunchStageWindow = useCallback(async () => {
    try {
      await projectorWindow.launch();
      setIsProjectorConnected(true);
    } catch (err) {
      console.error('Failed to launch projector stage window:', err);
    }
  }, []);

  // Close projector window
  const handleCloseStageWindow = useCallback(async () => {
    try {
      await projectorWindow.close();
      setIsProjectorConnected(false);
    } catch (err) {
      console.error('Failed to close projector stage window:', err);
    }
  }, []);

  // Handle Prepare Draw
  const handlePrepareDraw = useCallback(
    async (prize: Prize) => {
      const [draws, eligibleList, cfg] = await Promise.all([
        StorageService.getDrawHistory(),
        StorageService.getParticipants(undefined, undefined, 'eligible'),
        StorageService.getSettings(),
      ]);

      const confirmedIds = new Set(
        draws.filter((d) => d.draw_status === 'confirmed').map((d) => d.participant_id)
      );
      const validPool = cfg.allow_multiple_wins
        ? eligibleList
        : eligibleList.filter((p) => !confirmedIds.has(p.id));

      const completedCount = Math.max(0, prize.quantity - prize.remaining_quantity);
      const nextDrawNum = Math.min(prize.quantity, completedCount + 1);
      const sampleBibs = validPool.slice(0, 36).map((p) => p.bib_number);

      setPreparedPrize(prize);
      setEligibleParticipants(validPool.length);

      stageSync.publish('DRAW_PREPARATION', {
        prize,
        upcomingPrize: prize,
        poolSize: validPool.length,
        countdown: 0,
        drawNumber: nextDrawNum,
        totalDrawsForPrize: prize.quantity,
        completedDrawsForPrize: completedCount,
        winner: null,
        sampleBibs,
      });

      navigate('/operator/draw');
    },
    [navigate]
  );

  // Unified Auth & Role-Based Route Guard
  useEffect(() => {
    if (route === '/stage' || getTauriWindowLabel() === 'stage') {
      return;
    }

    const syncHistory = (target: OperatorRoute) => {
      if (
        typeof window !== 'undefined' &&
        (isTauriEnvironment() || import.meta.env.PROD) &&
        window.location.hash !== `#${target}`
      ) {
        try {
          window.history.replaceState(null, '', `#${target}`);
        } catch {
          // Ignore history error
        }
      }
    };

    if (!currentUser) {
      if (route !== '/login') {
        navigate('/login', true);
      } else {
        syncHistory('/login');
      }
      return;
    }

    if (currentUser.must_change_password) {
      return;
    }

    // Never keep an authenticated user on /login; resolve landing page strictly from role
    if (route === '/login') {
      const landing = authService.resolveLandingRoute(currentUser);
      if (landing !== '/login') {
        navigate(landing, true);
      }
      return;
    }

    // Redirect unauthorized routes automatically to the user's authorized default dashboard
    if (!authService.canAccessRoute(route, currentUser)) {
      const fallback = authService.resolveLandingRoute(currentUser);
      if (fallback !== route) {
        navigate(fallback, true);
      }
      return;
    }

    syncHistory(route);
  }, [currentUser, route, navigate]);

  // 1. Audience-facing 4K Projector Display Route (Pure borderless stage; zero admin controls)
  if (route === '/stage') {
    return (
      <div className="w-screen h-screen overflow-hidden bg-[#07111f] text-white">
        <StageDisplayShell />
      </div>
    );
  }

  // 2. Authentication Route Guard: If not authenticated, always show Login Page
  if (!currentUser) {
    return (
      <LoginPage
        onLoginSuccess={(targetRoute) => {
          navigate(targetRoute, true);
        }}
      />
    );
  }

  // 2B. Mandatory Password Rotation Gate (temporary or admin-reset passwords)
  if (currentUser.must_change_password) {
    return (
      <ForcePasswordChangeScreen
        currentUser={currentUser}
        onPasswordChanged={(updated) => {
          setCurrentUser(updated);
          navigate(authService.resolveLandingRoute(updated), true);
        }}
        onLogout={handleLogout}
      />
    );
  }

  // 3. Role-Based Navigation & Workspaces:

  // 3A. HIDDEN SUPER ADMIN ROUTE (/system-admin)
  if (route === '/system-admin') {
    if (currentUser.role !== 'SUPER_ADMIN') {
      return null;
    }

    return (
      <SuperAdminDashboardPage
        key={currentUser.id}
        currentUser={currentUser}
        onNavigate={navigate}
        onLogout={handleLogout}
        onSessionInvalidated={async () => {
          await authService.refreshSession();
        }}
      />
    );
  }

  // Block unauthorized route flashes while guard redirects to authorized default dashboard
  if (!authService.canAccessRoute(route, currentUser)) {
    return null;
  }

  // B. PRIZE RECEIPT OFFICER ROLE
  if (currentUser.role === 'receipt_officer') {
    return (
      <PrizeReceiptManagementPage
        key={currentUser.id}
        onNavigate={navigate}
        onLogout={handleLogout}
      />
    );
  }

  // B2. HASIL UNDIAN DISPLAY BOARD ROLE
  if (currentUser.role === 'overview_viewer') {
    return (
      <ResultsOverviewBoardPage
        key={currentUser.id}
        onNavigate={navigate}
        onLogout={handleLogout}
      />
    );
  }

  // C. CRM OPERATOR / SUPER_ADMIN DESK ACCESS
  if (route === '/overview-board') {
    return (
      <ResultsOverviewBoardPage
        key={currentUser.id}
        onNavigate={navigate}
        onLogout={handleLogout}
      />
    );
  }

  if (route === '/receipt-desk') {
    return (
      <PrizeReceiptManagementPage
        key={currentUser.id}
        onNavigate={navigate}
        onLogout={handleLogout}
      />
    );
  }

  // Fallback to /operator/dashboard if on /login while authenticated as CRM Operator
  const activeOperatorRoute =
    route.startsWith('/operator') ? route : '/operator/dashboard';

  return (
    <OperatorLayout
      key={currentUser.id}
      currentRoute={activeOperatorRoute}
      onNavigate={navigate}
      onLogout={handleLogout}
      onLaunchStageWindow={handleLaunchStageWindow}
      onCloseStageWindow={handleCloseStageWindow}
      isProjectorConnected={isProjectorConnected}
      currentStageScene={currentStageScene}
      preparedPrizeName={preparedPrize?.name ?? null}
      totalParticipants={totalParticipants}
      eligibleParticipants={eligibleParticipants}
    >
      {activeOperatorRoute === '/operator/dashboard' && (
        <OperatorDashboardPage
          currentStageScene={currentStageScene}
          isProjectorConnected={isProjectorConnected}
          preparedPrize={preparedPrize}
          onNavigate={navigate}
          onPrepareDraw={handlePrepareDraw}
          onLaunchStageWindow={handleLaunchStageWindow}
        />
      )}

      {activeOperatorRoute === '/operator/control-room' && (
        <ControlRoomPage
          preparedPrize={preparedPrize}
          currentStageScene={currentStageScene}
          isProjectorConnected={isProjectorConnected}
          drawMode={drawMode}
          multiDrawQuantity={multiDrawQuantity}
          onChangeDrawMode={setDrawMode}
          onChangeMultiDrawQuantity={setMultiDrawQuantity}
          onSelectPreparedPrize={setPreparedPrize}
          onLaunchStageWindow={handleLaunchStageWindow}
          onCloseStageWindow={handleCloseStageWindow}
          onNavigate={navigate}
          onDataChanged={refreshHeaderCounts}
        />
      )}

      {activeOperatorRoute === '/operator/participants' && (
        <ParticipantsPage onDataChanged={refreshHeaderCounts} />
      )}

      {activeOperatorRoute === '/operator/prizes' && (
        <PrizeSelectionPage
          mode="management"
          preparedPrizeId={preparedPrize?.id ?? null}
          currentStageScene={currentStageScene}
          onPrepareDraw={handlePrepareDraw}
          onPrizesChanged={refreshHeaderCounts}
        />
      )}

      {activeOperatorRoute === '/operator/prize-selection' && (
        <PrizeSelectionPage
          mode="selection"
          preparedPrizeId={preparedPrize?.id ?? null}
          currentStageScene={currentStageScene}
          drawMode={drawMode}
          multiDrawQuantity={multiDrawQuantity}
          onChangeDrawMode={setDrawMode}
          onChangeMultiDrawQuantity={setMultiDrawQuantity}
          onPrepareDraw={handlePrepareDraw}
          onPrizesChanged={refreshHeaderCounts}
        />
      )}

      {activeOperatorRoute === '/operator/draw' && (
        <LiveDrawControlPage
          preparedPrize={preparedPrize}
          currentStageScene={currentStageScene}
          isProjectorConnected={isProjectorConnected}
          drawMode={drawMode}
          multiDrawQuantity={multiDrawQuantity}
          onChangeDrawMode={setDrawMode}
          onChangeMultiDrawQuantity={setMultiDrawQuantity}
          onSelectPreparedPrize={setPreparedPrize}
          onLaunchStageWindow={handleLaunchStageWindow}
          onNavigate={navigate}
          onDataChanged={refreshHeaderCounts}
        />
      )}

      {activeOperatorRoute === '/operator/winners' && (
        <WinnersAndSettingsPage
          onSettingsUpdated={() => void refreshHeaderCounts()}
          onNavigate={navigate}
        />
      )}

      {activeOperatorRoute === '/operator/settings' && (
        <AnimationSettingsPage onSettingsSaved={() => void refreshHeaderCounts()} />
      )}

      {activeOperatorRoute === '/operator/display' && (
        <DisplayManagementPage
          currentStageScene={currentStageScene}
          activePrize={preparedPrize}
          onNavigate={navigate}
        />
      )}

      {activeOperatorRoute === '/operator/users' && (
        <UserManagementPage />
      )}
    </OperatorLayout>
  );
}

export default App;
