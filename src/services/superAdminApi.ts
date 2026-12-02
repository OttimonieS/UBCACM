import { apiRequest } from './apiClient';
import { normalizeDrawSettings, type ImportResult, type ParticipantInput, type ParticipantStats, type PrizeInput } from './storage';
import type { BackupRecord, ConnectedClientInfo, IntegrityReport } from './serverConfig';
import type {
  AuditLog,
  DrawRecord,
  DrawSettings,
  EligibilityStatus,
  Participant,
  Prize,
  PrizeReceipt,
  PrizeTierDefinition,
  PrizeTierInput,
  UserAccount,
  UserRole,
} from '@/types';

export interface AdminUserSession {
  id: string;
  user_id: string;
  username: string;
  role: UserRole;
  ip: string;
  device_name?: string;
  issued_at: string;
  expires_at: string;
  last_seen_at: string;
  revoked_at?: string;
  revoked_by?: string;
}

export interface AdminOverviewResponse {
  stats: {
    total_participants: number;
    active_participants: number;
    ineligible_participants: number;
    disqualified_participants: number;
    total_categories: number;
    active_categories: number;
    total_prizes: number;
    active_prizes: number;
    total_prize_quantity: number;
    available_prize_quantity: number;
    distributed_prizes: number;
    total_confirmed_winners: number;
    total_pending_draws: number;
    total_invalidated_draws: number;
    total_draw_sessions: number;
    total_users: number;
    active_users: number;
    active_user_sessions: number;
    active_draw_records: DrawRecord[];
    recent_activity: AuditLog[];
  };
  system_status: {
    central_server: string;
    database_status: string;
    websocket_status: string;
    started_at: string;
    uptime_seconds: number;
    revision: number;
    connected_clients: ConnectedClientInfo[];
    connected_clients_count: number;
    projector_clients_count: number;
    operator_clients_count: number;
    stage_scene: string;
    stage_revision: number;
    stage_updated_at?: string | null;
  };
}

export interface AdminCategory {
  id: string;
  name: string;
  description: string;
  is_active: boolean;
  display_order: number;
  participant_count: number;
  eligible_count: number;
  draw_count: number;
  confirmed_winner_count: number;
  created_at: string;
  updated_at: string;
}

export interface AdminCategoryInput {
  name: string;
  description: string;
  is_active?: boolean;
  display_order?: number;
  update_participants?: boolean;
}

export interface AdminPrizeSummary extends Prize {
  distributed_quantity: number;
  pending_draw_count: number;
  total_draw_count: number;
}

export interface AdminDrawSession {
  session_key: string;
  prize_id: string;
  prize_name: string;
  prize_tier: string;
  requested_quantity: number;
  confirmed_count: number;
  pending_count: number;
  invalidated_count: number;
  skipped_count: number;
  session_status: string;
  drawn_at: string;
  confirmed_at?: string;
  draws: DrawRecord[];
}

export interface AdminDatabaseMonitorReport {
  database_type: string;
  driver: string;
  connection_status: string;
  database_name: string;
  journal_mode: string;
  foreign_keys_enabled: boolean;
  database_size_bytes: number;
  wal_size_bytes: number;
  total_tables: number;
  table_counts: Record<string, number>;
  schema_version: number;
  last_successful_connection: string;
  active_config_summary: Record<string, unknown>;
  integrity: IntegrityReport;
  backups: BackupRecord[];
}

export interface AdminSettingsResponse {
  settings: DrawSettings;
  runtime: {
    bind_host: string;
    port: number;
    urls: string[];
    started_at: string;
    uptime_seconds: number;
    connected_clients_count: number;
  };
}

export type TestResetScope =
  | 'unlinked_participants_only'
  | 'bib_range_or_batch'
  | 'all_test_event_data';

export interface TestResetRequest {
  scope: TestResetScope;
  bib_from?: string;
  bib_to?: string;
  created_after?: string;
  include_linked_draws: boolean;
  reset_stage_state: boolean;
  reason: string;
  confirmation_phrase: string;
}

export interface PrizeStockRestorePreview {
  prize_id: string;
  prize_name: string;
  draws_removed: number;
  stock_restored: number;
  current_remaining: number;
  projected_remaining: number;
  total_quantity: number;
}

export interface TestResetPreview {
  scope: TestResetScope;
  target_participants: number;
  blocked_participants_with_draws: number;
  target_draws: number;
  target_receipts: number;
  preserved_participants: number;
  preserved_draws: number;
  preserved_receipts: number;
  preserved_prizes: number;
  preserved_users: number;
  stage_state_will_reset: boolean;
  required_confirmation_phrase: string;
  prize_stock_restorations: PrizeStockRestorePreview[];
  sample_bibs: string[];
}

export interface TestResetResult {
  scope: TestResetScope;
  backup_file_name?: string | null;
  deleted_receipts: number;
  deleted_draws: number;
  deleted_participants: number;
  restored_prize_units: number;
  stage_state_reset: boolean;
  preserved_participants: number;
  preserved_draws: number;
  preserved_receipts: number;
}

export const superAdminApi = {
  getOverview(): Promise<AdminOverviewResponse> {
    return apiRequest<AdminOverviewResponse>('/api/admin/overview');
  },

  getUsers(): Promise<{ users: UserAccount[]; active_sessions: AdminUserSession[] }> {
    return apiRequest<{ users: UserAccount[]; active_sessions: AdminUserSession[] }>(
      '/api/admin/users'
    );
  },

  createUser(input: {
    username: string;
    password?: string;
    full_name: string;
    role: UserRole;
    is_active?: boolean;
    must_change_password?: boolean;
    generate_temp_password?: boolean;
  }): Promise<{ user: UserAccount; temporary_password?: string | null }> {
    return apiRequest('/api/admin/users', {
      method: 'POST',
      body: input,
      skipIdempotency: true,
    });
  },

  updateUser(
    id: string,
    input: {
      username: string;
      full_name: string;
      role: UserRole;
      is_active?: boolean;
      password?: string;
      must_change_password?: boolean;
    }
  ): Promise<{ ok: boolean; user: UserAccount }> {
    return apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: input,
      skipIdempotency: true,
    });
  },

  deleteUser(id: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      skipIdempotency: true,
    });
  },

  resetUserPassword(
    id: string,
    body: {
      new_password?: string;
      generate_temp_password: boolean;
      require_change_on_login: boolean;
      revoke_sessions: boolean;
    }
  ): Promise<{ ok: boolean; user: UserAccount; temporary_password?: string | null }> {
    return apiRequest(`/api/admin/users/${encodeURIComponent(id)}/reset-password`, {
      method: 'POST',
      body,
      skipIdempotency: true,
    });
  },

  revokeUserSessions(id: string): Promise<{ ok: boolean; revoked_count: number }> {
    return apiRequest(`/api/admin/users/${encodeURIComponent(id)}/revoke-sessions`, {
      method: 'POST',
      skipIdempotency: true,
    });
  },

  getUserActivity(id: string): Promise<AuditLog[]> {
    return apiRequest(`/api/admin/users/${encodeURIComponent(id)}/activity`);
  },

  getCategories(): Promise<AdminCategory[]> {
    return apiRequest('/api/admin/categories');
  },

  createCategory(input: AdminCategoryInput): Promise<AdminCategory> {
    return apiRequest('/api/admin/categories', {
      method: 'POST',
      body: input,
      skipIdempotency: true,
    });
  },

  updateCategory(
    id: string,
    input: AdminCategoryInput
  ): Promise<{ ok: boolean; category: AdminCategory }> {
    return apiRequest(`/api/admin/categories/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: input,
      skipIdempotency: true,
    });
  },

  deleteCategory(id: string, reassignToCategoryId?: string): Promise<{ ok: boolean }> {
    const qs = reassignToCategoryId
      ? `?reassign_to=${encodeURIComponent(reassignToCategoryId)}`
      : '';
    return apiRequest(`/api/admin/categories/${encodeURIComponent(id)}${qs}`, {
      method: 'DELETE',
      skipIdempotency: true,
    });
  },

  getPrizes(): Promise<AdminPrizeSummary[]> {
    return apiRequest('/api/admin/prizes');
  },

  createPrize(input: PrizeInput): Promise<Prize> {
    return apiRequest('/api/admin/prizes', {
      method: 'POST',
      body: { ...input, description: input.description ?? '' },
      skipIdempotency: true,
    });
  },

  updatePrize(id: string, input: PrizeInput): Promise<{ ok: boolean; prize: Prize }> {
    return apiRequest(`/api/admin/prizes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: { ...input, description: input.description ?? '' },
      skipIdempotency: true,
    });
  },

  deletePrize(
    id: string
  ): Promise<{ ok: boolean; outcome: 'deleted' | 'archived'; preservedDrawsCount: number }> {
    return apiRequest(`/api/admin/prizes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      skipIdempotency: true,
    });
  },

  getPrizeTiers(): Promise<PrizeTierDefinition[]> {
    return apiRequest<PrizeTierDefinition[]>('/api/admin/prize-tiers');
  },

  createPrizeTier(input: PrizeTierInput): Promise<PrizeTierDefinition> {
    return apiRequest<PrizeTierDefinition>('/api/admin/prize-tiers', {
      method: 'POST',
      body: { ...input, description: input.description ?? '' },
      skipIdempotency: true,
    });
  },

  updatePrizeTier(
    id: string,
    input: PrizeTierInput
  ): Promise<{ ok: boolean; tier: PrizeTierDefinition }> {
    return apiRequest(`/api/admin/prize-tiers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: { ...input, description: input.description ?? '' },
      skipIdempotency: true,
    });
  },

  deletePrizeTier(id: string, reassignToTierId?: string): Promise<{ ok: boolean }> {
    const qs = reassignToTierId
      ? `?reassign_to=${encodeURIComponent(reassignToTierId)}`
      : '';
    return apiRequest(`/api/admin/prize-tiers/${encodeURIComponent(id)}${qs}`, {
      method: 'DELETE',
      skipIdempotency: true,
    });
  },

  getParticipants(params?: {
    search?: string;
    category?: string;
    eligibility?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ participants: Participant[]; stats: ParticipantStats }> {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.category && params.category !== 'ALL') qs.set('category', params.category);
    if (params?.eligibility && params.eligibility !== 'ALL') {
      qs.set('eligibility', params.eligibility);
    }
    if (typeof params?.limit === 'number') qs.set('limit', String(params.limit));
    if (typeof params?.offset === 'number') qs.set('offset', String(params.offset));
    const q = qs.toString();
    return apiRequest(`/api/admin/participants${q ? `?${q}` : ''}`);
  },

  createParticipant(input: ParticipantInput): Promise<Participant> {
    return apiRequest('/api/admin/participants', {
      method: 'POST',
      body: input,
      skipIdempotency: true,
    });
  },

  updateParticipant(
    id: string,
    input: ParticipantInput
  ): Promise<{ ok: boolean; participant: Participant }> {
    return apiRequest(`/api/admin/participants/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: input,
      skipIdempotency: true,
    });
  },

  setParticipantEligibility(id: string, status: EligibilityStatus): Promise<{ ok: boolean }> {
    return apiRequest(`/api/admin/participants/${encodeURIComponent(id)}/eligibility`, {
      method: 'PATCH',
      body: { status },
      skipIdempotency: true,
    });
  },

  deleteParticipant(id: string): Promise<{ ok: boolean }> {
    return apiRequest(`/api/admin/participants/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      skipIdempotency: true,
    });
  },

  batchImportParticipants(
    participants: ParticipantInput[],
    onDuplicateUpdate: boolean
  ): Promise<ImportResult> {
    return apiRequest('/api/admin/participants/batch-import', {
      method: 'POST',
      body: { participants, on_duplicate_update: onDuplicateUpdate },
      skipIdempotency: true,
    });
  },

  getDraws(): Promise<{ sessions: AdminDrawSession[]; total_draws: number }> {
    return apiRequest('/api/admin/draws');
  },

  correctWinner(
    drawId: string,
    action: 'confirm_pending' | 'invalidate_or_revoke',
    reason: string
  ): Promise<{ ok: boolean; draw: DrawRecord }> {
    return apiRequest(`/api/admin/draws/${encodeURIComponent(drawId)}/correct`, {
      method: 'POST',
      body: { action, reason },
      skipIdempotency: true,
    });
  },

  getWinners(): Promise<{
    winners: DrawRecord[];
    prizes: AdminPrizeSummary[];
    receipts: PrizeReceipt[];
  }> {
    return apiRequest('/api/admin/winners');
  },

  getDatabaseMonitor(): Promise<AdminDatabaseMonitorReport> {
    return apiRequest('/api/admin/database');
  },

  createDatabaseBackup(): Promise<BackupRecord> {
    return apiRequest('/api/admin/database/backup', {
      method: 'POST',
      skipIdempotency: true,
    });
  },

  previewTestReset(body: TestResetRequest): Promise<TestResetPreview> {
    return apiRequest('/api/admin/maintenance/test-reset/preview', {
      method: 'POST',
      body,
      skipIdempotency: true,
    });
  },

  executeTestReset(body: TestResetRequest): Promise<TestResetResult> {
    return apiRequest('/api/admin/maintenance/test-reset/execute', {
      method: 'POST',
      body,
      skipIdempotency: true,
    });
  },

  getAuditLogs(params?: {
    action?: string;
    entity_type?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<AuditLog[]> {
    const qs = new URLSearchParams();
    if (params?.action && params.action !== 'ALL') qs.set('action', params.action);
    if (params?.entity_type && params.entity_type !== 'ALL') {
      qs.set('entity_type', params.entity_type);
    }
    if (params?.search) qs.set('search', params.search);
    if (typeof params?.limit === 'number') qs.set('limit', String(params.limit));
    if (typeof params?.offset === 'number') qs.set('offset', String(params.offset));
    const q = qs.toString();
    return apiRequest(`/api/admin/audit-logs${q ? `?${q}` : ''}`);
  },

  async getSettings(): Promise<AdminSettingsResponse> {
    const res = await apiRequest<AdminSettingsResponse>('/api/admin/settings');
    return { ...res, settings: normalizeDrawSettings(res.settings) };
  },

  updateSettings(settings: DrawSettings): Promise<{ ok: boolean; settings: DrawSettings }> {
    const normalized = normalizeDrawSettings(settings);
    return apiRequest('/api/admin/settings', {
      method: 'PUT',
      body: {
        ...normalized,
        animation_config_json: JSON.stringify(normalized.animation_settings),
      },
      skipIdempotency: true,
    });
  },
};
