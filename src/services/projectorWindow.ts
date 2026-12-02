/**
 * BCA × CitraLand Marathon — Dedicated Projector Window & Display Monitor Manager
 *
 * Implements Phase 1 & Phase 2:
 * - Native Tauri fullscreen window management (`fullscreen: true`, `decorations: false`)
 * - Multi-monitor discovery, identification, resolution reporting, and operator monitor targeting
 * - Operator-controlled projector lifecycle: Launch, Close, Refresh, Reconnect, Preview
 * - Real projector connection state (`connected` | `launching` | `disconnected` | `closing` | `error`)
 */

import { invokeCommand, isTauriEnvironment } from './tauri';
import { stageSync } from './stageSync';
import type { ProjectorConnectionState, ProjectorMonitorInfo } from '@/types';

const SELECTED_MONITOR_STORAGE_KEY = 'gbd_selected_monitor_v1';

export interface ProjectorStatusSnapshot {
  state: ProjectorConnectionState;
  isFullscreen: boolean;
  isDecorated: boolean;
  selectedMonitorId: string;
  monitors: ProjectorMonitorInfo[];
  errorMessage: string | null;
}

interface RustMonitorDescriptor {
  index: number;
  id: string;
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  scale_factor: number;
  is_primary: boolean;
}

interface RustProjectorStatus {
  is_open: boolean;
  is_fullscreen: boolean;
  is_decorations: boolean;
  monitor_index: number | null;
  width: number;
  height: number;
}

class ProjectorWindowManager {
  private monitors: ProjectorMonitorInfo[] = [];
  private selectedMonitorId: string = 'monitor_0';
  private state: ProjectorConnectionState = 'disconnected';
  private isFullscreen: boolean = true;
  private isDecorated: boolean = false;
  private errorMessage: string | null = null;
  private browserPopupRef: Window | null = null;
  private listeners = new Set<(snapshot: ProjectorStatusSnapshot) => void>();

  constructor() {
    this.selectedMonitorId = this.readPersistedMonitorId();
    this.monitors = this.buildDefaultBrowserMonitors();

    stageSync.subscribeConnection((connected) => {
      if (connected) {
        this.state = 'connected';
        this.errorMessage = null;
      } else if (this.state === 'connected' || this.state === 'closing') {
        this.state = 'disconnected';
      }
      this.emit();
    });

    if (typeof window !== 'undefined') {
      if (stageSync.isProjectorConnected()) {
        this.state = 'connected';
      }
      void this.refreshMonitors();
    }
  }

  private readPersistedMonitorId(): string {
    if (typeof window === 'undefined') return 'monitor_0';
    try {
      return localStorage.getItem(SELECTED_MONITOR_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  }

  private persistMonitorId(id: string) {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(SELECTED_MONITOR_STORAGE_KEY, id);
    } catch {
      // Ignore storage quota
    }
  }

  private buildDefaultBrowserMonitors(): ProjectorMonitorInfo[] {
    if (typeof window === 'undefined') {
      return [
        {
          index: 0,
          id: 'monitor_0',
          name: 'Display 1 — Operator Console (1920 × 1080)',
          width: 1920,
          height: 1080,
          x: 0,
          y: 0,
          scaleFactor: 1,
          isPrimary: true,
        },
        {
          index: 1,
          id: 'monitor_1',
          name: 'Display 2 — 4K Stage Projector Output (3840 × 2160)',
          width: 3840,
          height: 2160,
          x: 1920,
          y: 0,
          scaleFactor: 1,
          isPrimary: false,
        },
      ];
    }

    const dpr = window.devicePixelRatio || 1;
    const physW = Math.round((window.screen?.width || 1920) * dpr);
    const physH = Math.round((window.screen?.height || 1080) * dpr);

    return [
      {
        index: 0,
        id: 'monitor_0',
        name: `Display 1 — Primary Display (${physW} × ${physH})`,
        width: physW,
        height: physH,
        x: 0,
        y: 0,
        scaleFactor: dpr,
        isPrimary: true,
      },
      {
        index: 1,
        id: 'monitor_1',
        name: 'Display 2 — External 4K Stage Projector (3840 × 2160)',
        width: 3840,
        height: 2160,
        x: window.screen?.width || 1920,
        y: 0,
        scaleFactor: 1,
        isPrimary: false,
      },
    ];
  }

  public async refreshMonitors(): Promise<ProjectorMonitorInfo[]> {
    if (isTauriEnvironment()) {
      try {
        const rawList = await invokeCommand<RustMonitorDescriptor[]>('projector_list_monitors');
        if (Array.isArray(rawList) && rawList.length > 0) {
          this.monitors = rawList.map((m) => ({
            index: m.index,
            id: m.id,
            name: m.name,
            width: m.width,
            height: m.height,
            x: m.x,
            y: m.y,
            scaleFactor: m.scale_factor,
            isPrimary: m.is_primary,
          }));
        }
      } catch {
        try {
          const { availableMonitors, primaryMonitor } = await import('@tauri-apps/api/window');
          const [avail, primary] = await Promise.all([availableMonitors(), primaryMonitor()]);
          if (avail && avail.length > 0) {
            this.monitors = avail.map((m, idx) => ({
              index: idx,
              id: `monitor_${idx}`,
              name: m.name || `Display ${idx + 1}`,
              width: m.size.width,
              height: m.size.height,
              x: m.position.x,
              y: m.position.y,
              scaleFactor: m.scaleFactor,
              isPrimary: primary
                ? primary.position.x === m.position.x && primary.position.y === m.position.y
                : idx === 0,
            }));
          }
        } catch {
          // Keep default fallback list
        }
      }
    } else {
      this.monitors = this.buildDefaultBrowserMonitors();
    }

    // Ensure selectedMonitorId points to a valid monitor; prefer secondary monitor if none persisted yet
    const validIds = new Set(this.monitors.map((m) => m.id));
    if (!this.selectedMonitorId || !validIds.has(this.selectedMonitorId)) {
      const secondary = this.monitors.find((m) => !m.isPrimary);
      this.selectedMonitorId = (secondary || this.monitors[0])?.id || 'monitor_0';
      this.persistMonitorId(this.selectedMonitorId);
    }

    this.emit();
    return this.monitors;
  }

  public setSelectedMonitor(monitorId: string): void {
    const found = this.monitors.find((m) => m.id === monitorId);
    if (found) {
      this.selectedMonitorId = found.id;
      this.persistMonitorId(found.id);
      this.emit();
    }
  }

  public getSelectedMonitor(): ProjectorMonitorInfo {
    return (
      this.monitors.find((m) => m.id === this.selectedMonitorId) ||
      this.monitors[0] || {
        index: 0,
        id: 'monitor_0',
        name: 'Primary Display',
        width: 1920,
        height: 1080,
        x: 0,
        y: 0,
        scaleFactor: 1,
        isPrimary: true,
      }
    );
  }

  public async launch(overrideMonitorId?: string): Promise<boolean> {
    return this.launchProjector(overrideMonitorId);
  }

  public async close(): Promise<boolean> {
    return this.closeProjector();
  }

  /**
   * Launches the dedicated borderless fullscreen projector on the operator-selected monitor.
   * Never navigates the operator's own CRM window away from the dashboard.
   */
  public async launchProjector(overrideMonitorId?: string): Promise<boolean> {
    if (overrideMonitorId) {
      this.setSelectedMonitor(overrideMonitorId);
    }

    const targetMonitor = this.getSelectedMonitor();
    this.state = 'launching';
    this.errorMessage = null;
    this.emit();

    if (isTauriEnvironment()) {
      try {
        const status = await invokeCommand<RustProjectorStatus>('projector_launch_window', {
          monitorIndex: targetMonitor.index,
          fullscreen: true,
        });
        this.isFullscreen = status.is_fullscreen;
        this.isDecorated = status.is_decorations;
        this.state = 'connected';
        stageSync.markProjectorOpened();
        stageSync.requestStageRefresh();
        this.emit();
        return true;
      } catch {
        // Fallback to @tauri-apps/api/webviewWindow if Rust command is unavailable
        try {
          const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
          const { PhysicalPosition, PhysicalSize } = await import('@tauri-apps/api/dpi');
          const existing = await WebviewWindow.getByLabel('stage');
          if (existing) {
            await existing.setDecorations(false);
            await existing.setFullscreen(false);
            await existing.setPosition(new PhysicalPosition(targetMonitor.x, targetMonitor.y));
            await existing.setSize(new PhysicalSize(targetMonitor.width, targetMonitor.height));
            await existing.setFullscreen(true);
            await existing.setFocus();
            this.isFullscreen = true;
            this.isDecorated = false;
            this.state = 'connected';
            stageSync.markProjectorOpened();
            stageSync.requestStageRefresh();
            this.emit();
            return true;
          }

          const stageWin = new WebviewWindow('stage', {
            url: 'index.html#/stage',
            title: 'BCA × CitraLand Marathon — Stage Projector',
            decorations: false,
            fullscreen: true,
            resizable: true,
            x: Math.round(targetMonitor.x / Math.max(0.5, targetMonitor.scaleFactor)),
            y: Math.round(targetMonitor.y / Math.max(0.5, targetMonitor.scaleFactor)),
            width: Math.round(targetMonitor.width / Math.max(0.5, targetMonitor.scaleFactor)),
            height: Math.round(targetMonitor.height / Math.max(0.5, targetMonitor.scaleFactor)),
          });

          stageWin.once('tauri://created', () => {
            this.isFullscreen = true;
            this.isDecorated = false;
            this.state = 'connected';
            stageSync.markProjectorOpened();
            stageSync.requestStageRefresh();
            this.emit();
          });

          stageWin.once('tauri://error', (err) => {
            this.state = 'error';
            this.errorMessage = String(err?.payload || 'Failed to launch native projector window.');
            this.emit();
          });

          return true;
        } catch (err) {
          this.state = 'error';
          this.errorMessage =
            err instanceof Error ? err.message : 'Unable to open native projector window.';
          this.emit();
          return false;
        }
      }
    }

    // Browser / WebView fallback: open dedicated popup window on target display coordinates
    try {
      if (this.browserPopupRef && !this.browserPopupRef.closed) {
        this.browserPopupRef.focus();
        this.state = 'connected';
        this.isFullscreen = true;
        this.isDecorated = false;
        stageSync.markProjectorOpened();
        stageSync.requestStageRefresh();
        this.emit();
        return true;
      }

      const features = [
        `left=${targetMonitor.x}`,
        `top=${targetMonitor.y}`,
        `width=${targetMonitor.width}`,
        `height=${targetMonitor.height}`,
        'menubar=no',
        'toolbar=no',
        'location=no',
        'status=no',
        'resizable=yes',
        'scrollbars=no',
      ].join(',');

      const win = window.open('/#/stage', 'bca_marathon_stage', features);
      if (win) {
        this.browserPopupRef = win;
        this.state = 'connected';
        this.isFullscreen = true;
        this.isDecorated = false;
        stageSync.markProjectorOpened();
        stageSync.requestStageRefresh();
        this.emit();
        return true;
      }

      this.state = 'error';
      this.errorMessage =
        'Projector window was blocked by browser popup settings. Allow popups or use Tauri desktop mode.';
      this.emit();
      return false;
    } catch (err) {
      this.state = 'error';
      this.errorMessage =
        err instanceof Error ? err.message : 'Failed to open projector display.';
      this.emit();
      return false;
    }
  }

  /**
   * Closes the dedicated stage projector window from the CRM without terminating the application
   * or affecting any draw records.
   */
  public async closeProjector(): Promise<boolean> {
    this.state = 'closing';
    this.errorMessage = null;
    this.emit();

    stageSync.requestStageClose();

    if (isTauriEnvironment()) {
      try {
        await invokeCommand<boolean>('projector_close_window');
      } catch {
        try {
          const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
          const existing = await WebviewWindow.getByLabel('stage');
          if (existing) {
            await existing.setFullscreen(false).catch(() => {});
            await existing.close().catch(() => existing.destroy());
          }
        } catch {
          // Ignore if already closed
        }
      }
    }

    if (this.browserPopupRef && !this.browserPopupRef.closed) {
      try {
        this.browserPopupRef.close();
      } catch {
        // Ignore cross-window close restrictions
      }
    }
    this.browserPopupRef = null;

    this.state = 'disconnected';
    stageSync.markProjectorClosed();
    this.emit();
    return true;
  }

  public refreshDisplay(): void {
    stageSync.requestStageRefresh();
    this.emit();
  }

  public async reconnectDisplay(): Promise<void> {
    stageSync.pingProjector();
    if (isTauriEnvironment()) {
      try {
        const status = await invokeCommand<RustProjectorStatus>('projector_get_status');
        if (status.is_open) {
          this.isFullscreen = status.is_fullscreen;
          this.isDecorated = status.is_decorations;
          this.state = 'connected';
          this.errorMessage = null;
          stageSync.markProjectorOpened();
          stageSync.requestStageRefresh();
          this.emit();
          return;
        }
      } catch {
        // Ignore
      }
    }

    if (this.browserPopupRef && !this.browserPopupRef.closed) {
      this.state = 'connected';
      this.errorMessage = null;
      stageSync.markProjectorOpened();
      stageSync.requestStageRefresh();
      this.emit();
      return;
    }

    if (stageSync.isProjectorConnected()) {
      this.state = 'connected';
      this.errorMessage = null;
    } else {
      this.state = 'disconnected';
    }
    this.emit();
  }

  public getSnapshot(): ProjectorStatusSnapshot {
    const connected = stageSync.isProjectorConnected();
    let effectiveState = this.state;
    if (
      connected &&
      effectiveState !== 'closing' &&
      effectiveState !== 'launching'
    ) {
      effectiveState = 'connected';
    } else if (
      !connected &&
      effectiveState === 'connected'
    ) {
      effectiveState = 'disconnected';
    }

    return {
      state: effectiveState,
      isFullscreen: this.isFullscreen,
      isDecorated: this.isDecorated,
      selectedMonitorId: this.selectedMonitorId,
      monitors: [...this.monitors],
      errorMessage: this.errorMessage,
    };
  }

  public subscribe(listener: (snapshot: ProjectorStatusSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((cb) => cb(snap));
  }
}

export const projectorWindow = new ProjectorWindowManager();
