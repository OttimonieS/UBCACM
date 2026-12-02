import {
  DEFAULT_PRIZE_IMAGE_SETTINGS,
  type AuditLog,
  type DrawRecord,
  type DrawSettings,
  type EligibilityStatus,
  type Participant,
  type Prize,
  type PrizeImageSettings,
  type PrizeReceipt,
  type PrizeReceiptInput,
  type PrizeTier,
  type StageSyncPayload,
  type UserAccount,
  type UserAccountInput,
  type WinnerCallStatus,
  type WinnerReceiptStatus,
} from '@/types';
import { DEFAULT_DRAW_SETTINGS } from '@/constants/theme';
import {
  DEFAULT_ANIMATION_SETTINGS,
  parseAnimationSettingsJson,
  sanitizeAnimationSettings,
} from '@/constants/animationSettings';
import { generateDummyParticipants } from '@/utils/dummyParticipants';
import type { BackupRecord, IntegrityReport, ServerHealthInfo } from './serverConfig';

export interface ParticipantStats {
  total: number;
  eligible: number;
  ineligible: number;
  disqualified: number;
  winners_count: number;
}

export interface ParticipantInput {
  bib_number: string;
  full_name: string;
  category: string;
  eligibility_status?: EligibilityStatus;
}

export interface ImportResult {
  imported_count: number;
  updated_count: number;
  skipped_count: number;
  error_count: number;
  errors: string[];
}

export interface PrizeInput {
  name: string;
  description?: string;
  prize_tier: PrizeTier;
  quantity: number;
  remaining_quantity?: number;
  display_order?: number;
  image_path?: string;
  image_settings?: PrizeImageSettings;
  animation_style?: string;
  status?: 'active' | 'disabled' | 'archived';
}

export interface DeletePrizeResult {
  outcome: 'deleted' | 'archived';
  prizeId: string;
  prizeName: string;
  preservedDrawsCount: number;
}

export interface StagePublicData {
  confirmed_winners: DrawRecord[];
  eligible_pool_count: number;
  sample_bibs: string[];
}

function isIsolatedNodeUnitTest(): boolean {
  if (typeof window !== 'undefined') return false;
  const g = globalThis as unknown as {
    process?: { env?: Record<string, string> };
  };
  return !g.process?.env?.GBD_SERVER_URL;
}

// Keys reserved exclusively for offline Node unit tests
const SIM_PARTICIPANTS_KEY = 'gbd_sim_participants_v1';
const SIM_PRIZES_KEY = 'gbd_sim_prizes_v1';
const SIM_PRIZES_SEEDED_KEY = 'gbd_sim_prizes_seeded_v1';
const SIM_DRAWS_KEY = 'gbd_sim_draws_v1';
const SIM_AUDIT_KEY = 'gbd_sim_audit_v1';
const SIM_SETTINGS_KEY = 'gbd_sim_settings_v1';
const SIM_RECEIPTS_KEY = 'gbd_sim_receipts_v1';
const SIM_USERS_KEY = 'gbd_sim_users_v1';

const DEFAULT_SIM_PRIZES: Omit<Prize, 'id' | 'created_at'>[] = [
  {
    name: 'Grand Prize: Chery Omoda E5 EV',
    description: '100% Electric Performance Crossover SUV — Grand Champion Marathon Prize',
    prize_tier: 'grand',
    quantity: 1,
    remaining_quantity: 1,
    display_order: 1,
    status: 'active',
    animation_style: 'car',
  },
  {
    name: 'Main Prize: Garmin Fenix 8 Titanium',
    description: 'Multisport GPS Smartwatch Solar Sapphire Edition',
    prize_tier: 'main',
    quantity: 2,
    remaining_quantity: 2,
    display_order: 2,
    status: 'active',
    animation_style: 'watch',
  },
  {
    name: 'Special Prize: Carbon Plate Racing Shoes',
    description: 'Limited Edition Marathon Pro Vapor Carbon Footwear',
    prize_tier: 'special',
    quantity: 3,
    remaining_quantity: 3,
    display_order: 3,
    status: 'active',
    animation_style: 'shoes',
  },
  {
    name: 'Lucky Runner Pack',
    description: 'High-Performance Hydration Vest & Running Tech Kit',
    prize_tier: 'lucky',
    quantity: 5,
    remaining_quantity: 5,
    display_order: 4,
    status: 'active',
    animation_style: 'gift',
  },
];

function sanitizePrizeImageSettings(input?: Partial<PrizeImageSettings> | null): PrizeImageSettings {
  return {
    fit: input?.fit === 'cover' ? 'cover' : 'contain',
    scale:
      typeof input?.scale === 'number' && Number.isFinite(input.scale)
        ? Math.min(200, Math.max(50, Math.round(input.scale)))
        : DEFAULT_PRIZE_IMAGE_SETTINGS.scale,
    positionX:
      typeof input?.positionX === 'number' && Number.isFinite(input.positionX)
        ? Math.min(100, Math.max(0, Math.round(input.positionX)))
        : DEFAULT_PRIZE_IMAGE_SETTINGS.positionX,
    positionY:
      typeof input?.positionY === 'number' && Number.isFinite(input.positionY)
        ? Math.min(100, Math.max(0, Math.round(input.positionY)))
        : DEFAULT_PRIZE_IMAGE_SETTINGS.positionY,
    background: input?.background?.trim() || DEFAULT_PRIZE_IMAGE_SETTINGS.background,
    autoTrimTransparent: Boolean(input?.autoTrimTransparent),
  };
}

function normalizePrizeRecord(raw: Prize): Prize {
  return {
    ...raw,
    status: raw.status === 'archived' ? 'archived' : 'active',
    image_settings: sanitizePrizeImageSettings(raw.image_settings),
  };
}

export function normalizeDrawSettings(raw?: Partial<DrawSettings> | null): DrawSettings {
  const mergedAnim = raw?.animation_settings
    ? sanitizeAnimationSettings(raw.animation_settings)
    : raw?.animation_config_json
      ? parseAnimationSettingsJson(raw.animation_config_json)
      : { ...DEFAULT_ANIMATION_SETTINGS };

  const dur = Math.max(3, Math.min(60, Math.round(raw?.animation_duration_seconds ?? DEFAULT_DRAW_SETTINGS.animation_duration_seconds)));
  const count = Math.max(0, Math.min(15, Math.round(raw?.countdown_seconds ?? DEFAULT_DRAW_SETTINGS.countdown_seconds)));

  return {
    id: raw?.id || 'default',
    event_name: raw?.event_name || DEFAULT_DRAW_SETTINGS.event_name,
    event_subtitle: raw?.event_subtitle || DEFAULT_DRAW_SETTINGS.event_subtitle,
    allow_multiple_wins: Boolean(raw?.allow_multiple_wins ?? DEFAULT_DRAW_SETTINGS.allow_multiple_wins),
    animation_duration_seconds: dur,
    countdown_seconds: count,
    accent_color: raw?.accent_color || DEFAULT_DRAW_SETTINGS.accent_color,
    sound_enabled: raw?.sound_enabled ?? DEFAULT_DRAW_SETTINGS.sound_enabled,
    bgm_volume: raw?.bgm_volume ?? DEFAULT_DRAW_SETTINGS.bgm_volume,
    sfx_volume: raw?.sfx_volume ?? DEFAULT_DRAW_SETTINGS.sfx_volume,
    event_logo_url: raw?.event_logo_url ?? DEFAULT_DRAW_SETTINGS.event_logo_url,
    animation_settings: mergedAnim,
    animation_config_json: JSON.stringify(mergedAnim),
  };
}

function serializeSettingsForBackend(settings: DrawSettings): DrawSettings {
  const normalized = normalizeDrawSettings(settings);
  return {
    ...normalized,
    animation_config_json: JSON.stringify(normalized.animation_settings ?? DEFAULT_ANIMATION_SETTINGS),
  };
}

// Minimal Node-only simulation store strictly for isolated unit tests (never used in browser/Tauri)
class WebSimulationStore {
  private static readJson<T>(key: string, fallback: T): T {
    try {
      const storage = (globalThis as unknown as { localStorage?: Storage }).localStorage;
      if (!storage) return fallback;
      const raw = storage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  private static writeJson(key: string, value: unknown) {
    try {
      const storage = (globalThis as unknown as { localStorage?: Storage }).localStorage;
      storage?.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota errors in Node mock
    }
  }

  static ensurePrizes(): Prize[] {
    const seeded = this.readJson<boolean>(SIM_PRIZES_SEEDED_KEY, false);
    const existing = this.readJson<Prize[]>(SIM_PRIZES_KEY, []);
    if (seeded) return existing.map(normalizePrizeRecord);
    const now = new Date().toISOString();
    const initial = DEFAULT_SIM_PRIZES.map((p, idx) =>
      normalizePrizeRecord({
        ...p,
        id: `sim-prize-${idx + 1}`,
        created_at: now,
        updated_at: now,
      })
    );
    this.writeJson(SIM_PRIZES_KEY, initial);
    this.writeJson(SIM_PRIZES_SEEDED_KEY, true);
    return initial;
  }

  static getParticipants(search?: string, category?: string, eligibility?: string): Participant[] {
    let rows = this.readJson<Participant[]>(SIM_PARTICIPANTS_KEY, []);
    if (rows.length === 0 && !this.readJson<boolean>(`${SIM_PARTICIPANTS_KEY}_seeded`, false)) {
      const generated = generateDummyParticipants(20).map((p, idx) => ({
        id: `sim-p-${idx + 1}`,
        bib_number: p.bib_number,
        full_name: p.full_name,
        category: p.category,
        eligibility_status: (p.eligibility_status || 'eligible') as EligibilityStatus,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }));
      this.writeJson(SIM_PARTICIPANTS_KEY, generated);
      this.writeJson(`${SIM_PARTICIPANTS_KEY}_seeded`, true);
      rows = generated;
    }
    const q = search?.trim().toLowerCase();
    return rows.filter((r) => {
      if (category && category !== 'all' && r.category !== category) return false;
      if (eligibility && eligibility !== 'all' && r.eligibility_status !== eligibility) return false;
      if (q && !r.bib_number.toLowerCase().includes(q) && !r.full_name.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  static insertPrize(input: PrizeInput): Prize {
    const prizes = this.ensurePrizes();
    const now = new Date().toISOString();
    const created = normalizePrizeRecord({
      id: `sim-prize-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: input.name.trim(),
      description: input.description?.trim() ?? '',
      prize_tier: input.prize_tier,
      quantity: Math.max(1, Number(input.quantity) || 1),
      remaining_quantity: Math.max(0, Number(input.remaining_quantity ?? input.quantity) || 1),
      display_order: Number(input.display_order) || prizes.length + 1,
      status: 'active',
      image_path: input.image_path,
      image_settings: sanitizePrizeImageSettings(input.image_settings),
      animation_style: input.animation_style || 'gift',
      created_at: now,
      updated_at: now,
    });
    prizes.push(created);
    this.writeJson(SIM_PRIZES_KEY, prizes);
    return created;
  }

  static updatePrize(id: string, input: Partial<PrizeInput>): void {
    const prizes = this.ensurePrizes();
    const idx = prizes.findIndex((p) => p.id === id);
    if (idx < 0) return;
    const prev = prizes[idx];
    prizes[idx] = normalizePrizeRecord({
      ...prev,
      ...input,
      image_settings: sanitizePrizeImageSettings(input.image_settings ?? prev.image_settings),
      updated_at: new Date().toISOString(),
    });
    this.writeJson(SIM_PRIZES_KEY, prizes);
  }

  static deletePrizeWithOutcome(id: string): DeletePrizeResult {
    const prizes = this.ensurePrizes();
    const target = prizes.find((p) => p.id === id);
    if (!target) throw new Error('Prize not found');
    const draws = this.readJson<DrawRecord[]>(SIM_DRAWS_KEY, []);
    if (draws.some((d) => d.prize_id === id && d.draw_status === 'pending_confirmation')) {
      throw new Error('Cannot delete prize while an active draw is pending confirmation.');
    }
    const relatedCount = draws.filter((d) => d.prize_id === id).length;
    if (relatedCount > 0) {
      this.writeJson(
        SIM_PRIZES_KEY,
        prizes.map((p) => (p.id === id ? { ...p, status: 'archived' as const } : p))
      );
      return { outcome: 'archived', prizeId: id, prizeName: target.name, preservedDrawsCount: relatedCount };
    }
    this.writeJson(
      SIM_PRIZES_KEY,
      prizes.filter((p) => p.id !== id)
    );
    return { outcome: 'deleted', prizeId: id, prizeName: target.name, preservedDrawsCount: 0 };
  }

  static reorderPrizes(orderedIds: string[]): Prize[] {
    const prizes = this.ensurePrizes();
    const orderMap = new Map(orderedIds.map((id, i) => [id, i + 1]));
    const updated = prizes
      .map((p) => (orderMap.has(p.id) ? { ...p, display_order: orderMap.get(p.id)! } : p))
      .sort((a, b) => a.display_order - b.display_order);
    this.writeJson(SIM_PRIZES_KEY, updated);
    return updated;
  }

  static getSettings(): DrawSettings {
    return normalizeDrawSettings(this.readJson<Partial<DrawSettings> | null>(SIM_SETTINGS_KEY, null));
  }

  static updateSettings(settings: DrawSettings): void {
    this.writeJson(SIM_SETTINGS_KEY, serializeSettingsForBackend(settings));
  }

  static getDraws(): DrawRecord[] {
    return this.readJson<DrawRecord[]>(SIM_DRAWS_KEY, []);
  }

  static getAuditLogs(): AuditLog[] {
    return this.readJson<AuditLog[]>(SIM_AUDIT_KEY, []);
  }

  static getReceipts(): PrizeReceipt[] {
    return this.readJson<PrizeReceipt[]>(SIM_RECEIPTS_KEY, []);
  }

  static getUsers(): UserAccount[] {
    return this.readJson<UserAccount[]>(SIM_USERS_KEY, []);
  }
}

export class StorageService {
  private static async callApi<T>(
    path: string,
    options?: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      body?: unknown;
      skipAuth?: boolean;
      skipIdempotency?: boolean;
      idempotencyKey?: string;
    }
  ): Promise<T> {
    const { apiRequest } = await import('./apiClient');
    return apiRequest<T>(path, options);
  }

  private static async hasToken(): Promise<boolean> {
    const { getAuthToken } = await import('./apiClient');
    return Boolean(getAuthToken());
  }

  // =========================================================================
  // SYSTEM HEALTH, BACKUPS & INTEGRITY
  // =========================================================================

  static async getHealth(): Promise<ServerHealthInfo> {
    return this.callApi<ServerHealthInfo>('/api/health', { skipAuth: true });
  }

  static async getBackups(): Promise<BackupRecord[]> {
    return this.callApi<BackupRecord[]>('/api/backups');
  }

  static async createBackup(reason = 'manual'): Promise<BackupRecord> {
    return this.callApi<BackupRecord>('/api/backups', {
      method: 'POST',
      body: { reason },
    });
  }

  static async getIntegrityReport(): Promise<IntegrityReport> {
    return this.callApi<IntegrityReport>('/api/system/integrity');
  }

  // =========================================================================
  // STAGE PUBLIC DATA & PERSISTENT STAGE STATE
  // =========================================================================

  static async getStagePublicData(): Promise<StagePublicData> {
    if (isIsolatedNodeUnitTest()) {
      const participants = WebSimulationStore.getParticipants();
      const eligible = participants.filter((p) => p.eligibility_status === 'eligible');
      return {
        confirmed_winners: WebSimulationStore.getDraws().filter((d) => d.draw_status === 'confirmed'),
        eligible_pool_count: eligible.length,
        sample_bibs: eligible.map((p) => p.bib_number),
      };
    }
    return this.callApi<StagePublicData>('/api/stage/public-data', { skipAuth: true });
  }

  static async getStageState(): Promise<{
    payload: StageSyncPayload | null;
    revision: number;
    updated_at: string | null;
  }> {
    if (isIsolatedNodeUnitTest()) {
      return { payload: null, revision: 0, updated_at: null };
    }
    return this.callApi('/api/stage/state', { skipAuth: true });
  }

  static async saveStageState(
    payload: StageSyncPayload
  ): Promise<{ ok: boolean; revision: number; updated_at: string }> {
    if (isIsolatedNodeUnitTest()) {
      return { ok: true, revision: 1, updated_at: new Date().toISOString() };
    }
    return this.callApi('/api/stage/state', {
      method: 'POST',
      body: { payload },
      skipIdempotency: true,
    });
  }

  // =========================================================================
  // PARTICIPANTS
  // =========================================================================

  static async getParticipants(
    search?: string,
    category?: string,
    eligibility?: string,
    limit?: number,
    offset?: number
  ): Promise<Participant[]> {
    if (isIsolatedNodeUnitTest()) {
      return WebSimulationStore.getParticipants(search, category, eligibility);
    }
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (category && category !== 'all') params.set('category', category);
    if (eligibility && eligibility !== 'all') params.set('eligibility', eligibility);
    if (typeof limit === 'number') params.set('limit', String(limit));
    if (typeof offset === 'number') params.set('offset', String(offset));
    const qs = params.toString();
    return this.callApi<Participant[]>(`/api/participants${qs ? `?${qs}` : ''}`);
  }

  static async getParticipantStats(): Promise<ParticipantStats> {
    if (isIsolatedNodeUnitTest()) {
      const all = WebSimulationStore.getParticipants();
      return {
        total: all.length,
        eligible: all.filter((p) => p.eligibility_status === 'eligible').length,
        ineligible: all.filter((p) => p.eligibility_status === 'ineligible').length,
        disqualified: all.filter((p) => p.eligibility_status === 'disqualified').length,
        winners_count: new Set(
          WebSimulationStore.getDraws()
            .filter((d) => d.draw_status === 'confirmed')
            .map((d) => d.participant_id)
        ).size,
      };
    }
    return this.callApi<ParticipantStats>('/api/participants/stats');
  }

  static async getCategories(): Promise<string[]> {
    if (isIsolatedNodeUnitTest()) {
      return Array.from(new Set(WebSimulationStore.getParticipants().map((p) => p.category)));
    }
    return this.callApi<string[]>('/api/participants/categories');
  }

  static async insertParticipant(input: ParticipantInput): Promise<Participant> {
    return this.callApi<Participant>('/api/participants', {
      method: 'POST',
      body: input,
    });
  }

  static async updateParticipant(id: string, input: ParticipantInput): Promise<void> {
    await this.callApi(`/api/participants/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: input,
    });
  }

  static async setParticipantEligibility(id: string, status: EligibilityStatus): Promise<void> {
    await this.callApi(`/api/participants/${encodeURIComponent(id)}/eligibility`, {
      method: 'PATCH',
      body: { status },
    });
  }

  static async deleteParticipant(id: string): Promise<void> {
    await this.callApi(`/api/participants/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  static async clearAllParticipants(
    mode: 'all' | 'unlinked' = 'all'
  ): Promise<{ deleted_count: number; preserved_linked_count?: number; mode?: string }> {
    const qs = mode === 'unlinked' ? '?mode=unlinked' : '';
    return this.callApi<{ deleted_count: number; preserved_linked_count?: number; mode?: string }>(
      `/api/participants${qs}`,
      {
        method: 'DELETE',
      }
    );
  }

  static async batchImportParticipants(
    participants: ParticipantInput[],
    onDuplicateUpdate: boolean
  ): Promise<ImportResult> {
    return this.callApi<ImportResult>('/api/participants/batch-import', {
      method: 'POST',
      body: { participants, on_duplicate_update: onDuplicateUpdate },
    });
  }

  // =========================================================================
  // PRIZES
  // =========================================================================

  static async getPrizes(): Promise<Prize[]> {
    if (isIsolatedNodeUnitTest()) {
      return WebSimulationStore.ensurePrizes();
    }
    const authed = await this.hasToken();
    const path = authed ? '/api/prizes' : '/api/prizes/active';
    const rows = await this.callApi<Prize[]>(path, { skipAuth: !authed });
    return rows.map(normalizePrizeRecord);
  }

  static async getActiveShowcasePrizes(): Promise<Prize[]> {
    if (isIsolatedNodeUnitTest()) {
      return WebSimulationStore.ensurePrizes()
        .filter((p) => p.status !== 'archived' && p.remaining_quantity > 0)
        .sort((a, b) => a.display_order - b.display_order);
    }
    const rows = await this.callApi<Prize[]>('/api/prizes/active', { skipAuth: true });
    return rows.map(normalizePrizeRecord);
  }

  static async insertPrize(input: PrizeInput): Promise<Prize> {
    if (isIsolatedNodeUnitTest()) {
      return WebSimulationStore.insertPrize(input);
    }
    const created = await this.callApi<Prize>('/api/prizes', {
      method: 'POST',
      body: {
        ...input,
        description: input.description ?? '',
      },
    });
    return normalizePrizeRecord(created);
  }

  static async updatePrize(id: string, input: Partial<PrizeInput>): Promise<void> {
    if (isIsolatedNodeUnitTest()) {
      WebSimulationStore.updatePrize(id, input);
      return;
    }
    await this.callApi(`/api/prizes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: {
        ...input,
        description: input.description ?? '',
      },
    });
  }

  static async deletePrize(id: string): Promise<void> {
    await this.deletePrizeWithOutcome(id);
  }

  static async deletePrizeWithOutcome(id: string): Promise<DeletePrizeResult> {
    if (isIsolatedNodeUnitTest()) {
      return WebSimulationStore.deletePrizeWithOutcome(id);
    }
    return this.callApi<DeletePrizeResult>(`/api/prizes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  static async reorderPrizes(orderedIds: string[]): Promise<Prize[]> {
    if (isIsolatedNodeUnitTest()) {
      return WebSimulationStore.reorderPrizes(orderedIds);
    }
    const updated = await this.callApi<Prize[]>('/api/prizes/reorder', {
      method: 'POST',
      body: { ordered_ids: orderedIds },
    });
    return updated.map(normalizePrizeRecord);
  }

  // =========================================================================
  // DRAWS & WINNER CALLING
  // =========================================================================

  static async executeSecureDraw(prizeId: string): Promise<DrawRecord> {
    const results = await this.executeMultiDraw(prizeId, 1);
    return results[0];
  }

  static async executeMultiDraw(prizeId: string, quantity: number): Promise<DrawRecord[]> {
    return this.callApi<DrawRecord[]>('/api/draws/execute', {
      method: 'POST',
      body: { prize_id: prizeId, quantity },
    });
  }

  static async confirmWinner(drawId: string): Promise<void> {
    await this.callApi(`/api/draws/${encodeURIComponent(drawId)}/confirm`, {
      method: 'POST',
    });
  }

  static async invalidateWinner(drawId: string, reason: string): Promise<void> {
    await this.callApi(`/api/draws/${encodeURIComponent(drawId)}/invalidate`, {
      method: 'POST',
      body: { reason },
    });
  }

  static async updateWinnerCallStatus(
    drawId: string,
    callStatus: WinnerCallStatus,
    notes?: string,
    skipReason?: string
  ): Promise<void> {
    await this.callApi(`/api/draws/${encodeURIComponent(drawId)}/call-status`, {
      method: 'PATCH',
      body: {
        status: callStatus,
        notes: notes ?? null,
        skip_reason: skipReason ?? null,
      },
    });
  }

  static async getDrawHistory(): Promise<DrawRecord[]> {
    if (isIsolatedNodeUnitTest()) {
      return WebSimulationStore.getDraws();
    }
    return this.callApi<DrawRecord[]>('/api/draws');
  }

  static async getDraws(): Promise<DrawRecord[]> {
    return this.getDrawHistory();
  }

  // =========================================================================
  // PRIZE RECEIPTS
  // =========================================================================

  static async getReceipts(): Promise<PrizeReceipt[]> {
    if (isIsolatedNodeUnitTest()) {
      return WebSimulationStore.getReceipts();
    }
    return this.callApi<PrizeReceipt[]>('/api/receipts');
  }

  static async createReceipt(input: PrizeReceiptInput): Promise<PrizeReceipt> {
    return this.callApi<PrizeReceipt>('/api/receipts', {
      method: 'POST',
      body: input,
    });
  }

  static async updateReceipt(
    id: string,
    status: WinnerReceiptStatus,
    notes?: string,
    recipientSignature?: string,
    authorizedStaffSignature?: string,
    extra?: {
      authorized_staff?: string;
      participant_name?: string;
      recipient_id_card?: string;
      handover_date?: string;
    }
  ): Promise<void> {
    await this.callApi(`/api/receipts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: {
        status,
        notes: notes ?? null,
        recipient_signature: recipientSignature ?? null,
        authorized_staff_signature: authorizedStaffSignature ?? null,
        authorized_staff: extra?.authorized_staff ?? authorizedStaffSignature ?? null,
        participant_name: extra?.participant_name ?? null,
        recipient_id_card: extra?.recipient_id_card ?? null,
        handover_date: extra?.handover_date ?? null,
      },
    });
  }

  // =========================================================================
  // SETTINGS, USERS & AUDIT LOGS
  // =========================================================================

  static async getSettings(): Promise<DrawSettings> {
    if (isIsolatedNodeUnitTest()) {
      return WebSimulationStore.getSettings();
    }
    const raw = await this.callApi<DrawSettings>('/api/settings', { skipAuth: true });
    return normalizeDrawSettings(raw);
  }

  static async updateSettings(settings: DrawSettings): Promise<void> {
    if (isIsolatedNodeUnitTest()) {
      WebSimulationStore.updateSettings(settings);
      return;
    }
    await this.callApi('/api/settings', {
      method: 'PUT',
      body: serializeSettingsForBackend(settings),
    });
  }

  static async getAuditLogs(limit = 200): Promise<AuditLog[]> {
    if (isIsolatedNodeUnitTest()) {
      return WebSimulationStore.getAuditLogs().slice(0, limit);
    }
    return this.callApi<AuditLog[]>(`/api/audit-logs?limit=${encodeURIComponent(String(limit))}`);
  }

  static async getUsers(): Promise<UserAccount[]> {
    if (isIsolatedNodeUnitTest()) {
      return WebSimulationStore.getUsers();
    }
    return this.callApi<UserAccount[]>('/api/users');
  }

  static async createUser(input: UserAccountInput): Promise<UserAccount> {
    return this.callApi<UserAccount>('/api/users', {
      method: 'POST',
      body: input,
    });
  }

  static async updateUser(id: string, input: Partial<UserAccountInput>): Promise<void> {
    await this.callApi(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: input,
    });
  }

  static async deleteUser(id: string): Promise<void> {
    await this.callApi(`/api/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }
}
