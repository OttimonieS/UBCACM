import type { OperatorRoute, UserAccount, UserRole } from '@/types';
import {
  ApiError,
  apiRequest,
  getAuthToken,
  setAuthToken,
  setUnauthorizedHandler,
} from './apiClient';
import { realtimeClient } from './realtimeClient';

export const SESSION_KEY = 'gbd_auth_session_v1';

export type AuthChangeReason =
  | 'login'
  | 'password_changed'
  | 'refresh'
  | 'logout'
  | 'session_expired';

export interface AuthChangeEvent {
  user: UserAccount | null;
  reason: AuthChangeReason;
  previousUserId?: string | null;
}

interface LoginResponse {
  token: string;
  user: UserAccount;
}

/**
 * Centralized role-based landing page resolver.
 * Determines the authoritative initial dashboard strictly from the authenticated user's role & active status.
 */
export function resolveLandingRouteForRole(role?: UserRole | null): OperatorRoute {
  switch (role) {
    case 'SUPER_ADMIN':
      return '/system-admin';
    case 'crm_operator':
      return '/operator/dashboard';
    case 'receipt_officer':
      return '/receipt-desk';
    case 'overview_viewer':
      return '/overview-board';
    default:
      return '/login';
  }
}

export function resolveLandingRoute(user: UserAccount | null | undefined): OperatorRoute {
  if (!user || !user.is_active) {
    return '/login';
  }
  return resolveLandingRouteForRole(user.role);
}

class AuthService {
  private currentUser: UserAccount | null = null;
  private listeners = new Set<(user: UserAccount | null, meta?: AuthChangeEvent) => void>();

  constructor() {
    this.restoreFromStorage();
    setUnauthorizedHandler(() => {
      if (this.currentUser || getAuthToken()) {
        setAuthToken(null);
        this.persistUser(null, 'session_expired');
        realtimeClient.disconnect();
      }
    });
  }

  private restoreFromStorage() {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const token = getAuthToken();
      const raw = window.localStorage.getItem(SESSION_KEY);
      if (raw && token) {
        const parsed = JSON.parse(raw) as UserAccount;
        if (parsed && parsed.id && parsed.role) {
          this.currentUser = parsed;
          return;
        }
      }
      if (!token && raw) {
        window.localStorage.removeItem(SESSION_KEY);
      }
    } catch {
      this.currentUser = null;
    }
  }

  private persistUser(user: UserAccount | null, reason: AuthChangeReason) {
    const previousUserId = this.currentUser?.id ?? null;
    this.currentUser = user;
    if (typeof window !== 'undefined' && window.localStorage) {
      if (user) {
        window.localStorage.setItem(SESSION_KEY, JSON.stringify(user));
      } else {
        window.localStorage.removeItem(SESSION_KEY);
      }
    }
    this.notify({ user, reason, previousUserId });
  }

  private notify(event: AuthChangeEvent) {
    this.listeners.forEach((fn) => {
      try {
        fn(this.currentUser, event);
      } catch {
        // Ignore subscriber error
      }
    });
  }

  public getCurrentUser(): UserAccount | null {
    return this.currentUser;
  }

  public subscribe(
    listener: (user: UserAccount | null, meta?: AuthChangeEvent) => void
  ): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public async login(username: string, password: string): Promise<UserAccount> {
    const cleanUsername = username.trim();
    const res = await apiRequest<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: { username: cleanUsername, password },
      skipAuth: true,
      skipIdempotency: true,
    });

    if (!res?.token || !res?.user) {
      throw new Error('Respons login tidak valid dari server.');
    }

    setAuthToken(res.token);
    this.persistUser(res.user, 'login');
    if (!res.user.must_change_password) {
      realtimeClient.reconnect(res.user.role);
    } else {
      realtimeClient.disconnect();
    }
    return res.user;
  }

  public async changeOwnPassword(
    currentPassword: string,
    newPassword: string
  ): Promise<UserAccount> {
    const res = await apiRequest<{ ok: boolean; user: UserAccount; token: string }>(
      '/api/auth/change-password',
      {
        method: 'POST',
        body: {
          current_password: currentPassword,
          new_password: newPassword,
        },
        skipIdempotency: true,
      }
    );
    if (!res?.token || !res?.user) {
      throw new Error('Invalid response while updating password.');
    }
    setAuthToken(res.token);
    this.persistUser(res.user, 'password_changed');
    realtimeClient.reconnect(res.user.role);
    return res.user;
  }

  public async refreshSession(): Promise<UserAccount | null> {
    const token = getAuthToken();
    if (!token) {
      if (this.currentUser) {
        this.persistUser(null, 'session_expired');
        realtimeClient.disconnect();
      }
      return null;
    }

    try {
      const res = await apiRequest<{ user: UserAccount }>('/api/auth/me', {
        method: 'GET',
      });
      if (res?.user) {
        this.persistUser(res.user, 'refresh');
        if (!res.user.must_change_password) {
          realtimeClient.connect(res.user.role);
        }
        return res.user;
      }
      return this.currentUser;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setAuthToken(null);
        this.persistUser(null, 'session_expired');
        realtimeClient.disconnect();
        return null;
      }
      // Network offline: keep UI session state so user sees clear offline alert rather than silent boot-out
      if (this.currentUser && !this.currentUser.must_change_password) {
        realtimeClient.connect(this.currentUser.role);
      }
      return this.currentUser;
    }
  }

  public logout() {
    const token = getAuthToken();
    if (!token && !this.currentUser) {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(SESSION_KEY);
      }
      realtimeClient.disconnect();
      return;
    }
    if (token) {
      // Best-effort notify central server before clearing client credentials
      void apiRequest('/api/auth/logout', {
        method: 'POST',
        skipIdempotency: true,
        timeoutMs: 2500,
      }).catch(() => {});
    }
    setAuthToken(null);
    this.persistUser(null, 'logout');
    realtimeClient.disconnect();
  }

  public resolveLandingRoute(user: UserAccount | null | undefined = this.currentUser): OperatorRoute {
    return resolveLandingRoute(user);
  }

  public getDefaultRouteForRole(role?: UserRole | null): OperatorRoute {
    return resolveLandingRouteForRole(role);
  }

  public canAccessRoute(route: OperatorRoute, user: UserAccount | null): boolean {
    if (route === '/stage' || route === '/login') {
      return true;
    }
    if (!user || !user.is_active) {
      return false;
    }
    if (route === '/system-admin') {
      return user.role === 'SUPER_ADMIN';
    }
    if (user.role === 'SUPER_ADMIN' || user.role === 'crm_operator') {
      return true;
    }
    if (user.role === 'receipt_officer') {
      return route === '/receipt-desk';
    }
    if (user.role === 'overview_viewer') {
      return route === '/overview-board';
    }
    return false;
  }
}

export const authService = new AuthService();
