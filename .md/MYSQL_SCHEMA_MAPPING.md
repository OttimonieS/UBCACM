# MySQL Schema Mapping — BCA × CitraLand Marathon 2026 (`app_lib`)

**Status:** Phase 2 Design Deliverable (Read-Only against SQLite — No Production Changes Applied)  
**Target Database:** MySQL 8.0+ (InnoDB, `utf8mb4`, `utf8mb4_unicode_ci`)  
**Migration DDL Files:**
- [20261116000001_initial_schema.sql](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/migrations/mysql/20261116000001_initial_schema.sql)
- [20261116000002_admin_governance_and_sequences.sql](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/migrations/mysql/20261116000002_admin_governance_and_sequences.sql)

---

## 1. Reconciliation: Phase 1 Audit (`11` Tables, Schema v2) vs Current Inspected Source (`13` Tables, Schema v3)

Re-inspecting [db.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/db.rs), [admin_db.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/admin_db.rs), and the authoritative live SQLite database (`C:\Users\zeusd\AppData\Roaming\com.drawing.app\grand_bib_draw.sqlite`) confirmed that `LATEST_SCHEMA_VERSION` is now **`3`** (`13` active SQLite tables):

| Scope | Tables | Notes |
|---|---|---|
| **11 Phase 1 Baseline Tables (Schema v1–v2)** | `participants`, `prizes`, `draws`, `draw_settings`, `audit_logs`, `users`, `prize_receipts`, `schema_migrations`, `idempotency_keys`, `stage_state`, `backup_history` | All 11 preserved with full column coverage plus v3 extensions on `users`, `draws`, and `audit_logs`. |
| **2 Schema v3 Governance Tables (Added After Phase 1 Audit)** | `categories`, `user_sessions` | Added in `db.rs` / `admin_db.rs` (`LATEST_SCHEMA_VERSION = 3`). Mapped in full so cutover loses zero v3 functionality. |
| **1 MySQL Concurrency Helper Table** | `receipt_sequences` | Added only in MySQL (`0002`) to eliminate `SELECT COUNT(*) + 1` race conditions when generating `REC-2026-NNNN`. |

---

## 2. Global Type, Encoding & Semantics Decisions

1. **Engine, Charset & Case-Insensitive Collations:**
   - Every table uses `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`.
   - `participants.bib_number`, `users.username`, and `categories.name` carry explicit `COLLATE utf8mb4_unicode_ci` with `UNIQUE KEY`, preserving SQLite `UNIQUE COLLATE NOCASE` and enabling direct equality matches (`participants.category = categories.name`) without `COLLATE NOCASE`.
   - Rust application code MUST continue trimming whitespace on `bib_number`, `username`, and `categories.name` before SQL binds (avoiding trailing-space discrepancy across MySQL `_ci` collations).
2. **Primary & Foreign Keys (InnoDB Key Byte Limits):**
   - SQLite UUID strings (`36 B`) map to `VARCHAR(36)` (exact matching type & collation on every referencing FK column: `draws.prize_id`, `draws.participant_id`, `prize_receipts.draw_id`, `user_sessions.user_id`).
   - All indexed `VARCHAR` columns are `<= 255` characters (`max <= 128` for `UNIQUE` / composite keys under strict `utf8mb4` byte limits).
3. **Large Payloads & Base64 Assets (`> 64 KB` Hazard):**
   - Live SQLite byte measurements verified `stage_state.payload_json` (**318,475 B**), `idempotency_keys.response_json` (**156,176 B**), and `prizes.image_path` (**155,710 B**). Standard MySQL `TEXT` (65,535 B max) would truncate or raise MySQL `1406 Data too long`.
   - **`LONGTEXT` (max 4 GB):** Used for `stage_state.payload_json`, `idempotency_keys.response_json`, `draw_settings.animation_config_json`, `audit_logs.previous_value`, and `audit_logs.new_value`. Using `LONGTEXT` instead of native `JSON` preserves exact key order, avoids JSON re-canonicalization overhead when proxied straight to/from `serde_json`, and allows empty/arbitrary snapshots without `JSON_VALID` strict rejection edge cases.
   - **`MEDIUMTEXT` (max 16 MB):** Used for `prizes.image_path`, `draw_settings.event_logo_url`, `prize_receipts.recipient_signature`, and `prize_receipts.authorized_staff_signature` (canvas PNG data URLs can easily exceed 64 KB).
   - MySQL server setting `max_allowed_packet` MUST be `>= 64M` (`67108864`).
4. **Reserved Identifier Quoting (`idempotency_keys.key`):**
   - `KEY` is a reserved keyword in MySQL 8.0. All DDL and SQLx queries MUST backtick `` `key` `` (e.g. ``idempotency_keys.`key` ``).
5. **Timestamps & Booleans:**
   - System UTC timestamps (written by `Utc::now()` in Rust) map to **`DATETIME(6)`** so range comparisons (`user_sessions.expires_at > UTC_TIMESTAMP(6)`), TTL prunes, and `ORDER BY ... DESC` are fast and immune to variable fractional-second formatting in RFC 3339 strings. Rust converts `DateTime<Utc>` back to `to_rfc3339()` when serializing API/WS JSON DTOs so frontend contracts stay identical.
   - Exception: `prize_receipts.handover_date` can receive freeform date strings from `PrizeReceiptInput`, so it remains `VARCHAR(64) NOT NULL` to guarantee zero parse failures.
   - SQLite `INTEGER` booleans (`0`/`1`) map to `TINYINT(1) NOT NULL`.

---

## 3. Complete Table-by-Table Column Mapping

### Table 1: `participants` (Live rows: `1,000`)
| SQLite Column | SQLite Type | Observed Max | MySQL Column & Type | Nullable | Default | Keys / Indexes | Notes |
|---|---|---|---|---|---|---|---|
| `id` | `TEXT` | 36 B | `id VARCHAR(36)` | No | — | `PRIMARY KEY` | UUID v4 |
| `bib_number` | `TEXT` | 6 B | `bib_number VARCHAR(64) COLLATE utf8mb4_unicode_ci` | No | — | `UNIQUE KEY uq_participants_bib_number` | Leading zeros preserved strictly as string (`'000001'`) |
| `full_name` | `TEXT` | 19 B | `full_name VARCHAR(255)` | No | — | — | Runner full name |
| `category` | `TEXT` | 17 B | `category VARCHAR(128) COLLATE utf8mb4_unicode_ci` | No | — | `KEY idx_participants_category` | Synced logically with `categories.name` |
| `eligibility_status` | `TEXT` | 8 B | `eligibility_status VARCHAR(32)` | No | `'eligible'` | `KEY idx_participants_eligibility`, `KEY idx_participants_pool_scan (eligibility_status, bib_number)` | `'eligible'`, `'ineligible'`, `'disqualified'` |
| `created_at` | `TEXT` | 35 B | `created_at DATETIME(6)` | No | — | — | UTC timestamp -> RFC 3339 on JSON |
| `updated_at` | `TEXT` | 35 B | `updated_at DATETIME(6)` | No | — | — | UTC timestamp -> RFC 3339 on JSON |

### Table 2: `prizes` (Live rows: `5`)
| SQLite Column | SQLite Type | Observed Max | MySQL Column & Type | Nullable | Default | Keys / Indexes | Notes |
|---|---|---|---|---|---|---|---|
| `id` | `TEXT` | 36 B | `id VARCHAR(36)` | No | — | `PRIMARY KEY` | UUID v4 |
| `name` | `TEXT` | 34 B | `name VARCHAR(255)` | No | — | — | Prize display title |
| `description` | `TEXT` | 66 B | `description VARCHAR(1024)` | No | `''` | — | `VARCHAR(1024)` supports MySQL `DEFAULT ''` (unlike `TEXT`) |
| `image_path` | `TEXT` | 155,710 B | `image_path MEDIUMTEXT` | Yes | `NULL` | — | Base64 `data:image/...` or URL (16 MB max) |
| `image_settings_json` | `TEXT` | 114 B | `image_settings_json TEXT` | Yes | `NULL` | — | JSON `PrizeImageSettings` |
| `prize_tier` | `TEXT` | 7 B | `prize_tier VARCHAR(32)` | No | `'lucky'` | — | `'lucky'`, `'special'`, `'main'`, `'grand'` |
| `quantity` | `INTEGER` | 1 B | `quantity INT` | No | `1` | — | Signed `INT` simplifies `LEAST`/`GREATEST` arithmetic |
| `remaining_quantity` | `INTEGER` | 1 B | `remaining_quantity INT` | No | `1` | — | Guarded with `FOR UPDATE` + `GREATEST(0, remaining_quantity - 1)` |
| `display_order` | `INTEGER` | 1 B | `display_order INT` | No | `0` | `KEY idx_prizes_order` | Presentation & queue order |
| `animation_style` | `TEXT` | 4 B | `animation_style VARCHAR(64)` | Yes | `NULL` | — | e.g., `'car'`, `'watch'`, `'gift'` |
| `status` | `TEXT` | 6 B | `status VARCHAR(32)` | No | `'active'` | `KEY idx_prizes_status_order (status, display_order)` | `'active'`, `'disabled'` (v3), `'archived'` |
| `version` | `INTEGER` | 1 B | `version INT` | No | `1` | — | Optimistic counter |
| `updated_by` | `TEXT` | 0 B | `updated_by VARCHAR(128)` | Yes | `NULL` | — | Audit metadata |
| `created_at` | `TEXT` | 35 B | `created_at DATETIME(6)` | No | — | — | UTC timestamp |
| `updated_at` | `TEXT` | 35 B | `updated_at DATETIME(6)` | Yes | `NULL` | — | UTC timestamp |

### Table 3: `draws` (Live rows: `5`)
*(Includes v3 snapshot columns `prize_name_snapshot` and `prize_tier_snapshot`.)*

| SQLite Column | SQLite Type | Observed Max | MySQL Column & Type | Nullable | Default | Keys / Indexes | Notes |
|---|---|---|---|---|---|---|---|
| `id` | `TEXT` | 36 B | `id VARCHAR(36)` | No | — | `PRIMARY KEY` | UUID v4 |
| `prize_id` | `TEXT` | 36 B | `prize_id VARCHAR(36)` | No | — | `KEY idx_draws_prize`, `FK -> prizes(id) ON DELETE CASCADE` | Soft-archived via code when draws exist |
| `prize_name_snapshot` | `TEXT` *(v3)* | 23 B | `prize_name_snapshot VARCHAR(255)` | Yes | `NULL` | — | Preserves historical prize title (`COALESCE` on read) |
| `prize_tier_snapshot` | `TEXT` *(v3)* | 7 B | `prize_tier_snapshot VARCHAR(32)` | Yes | `NULL` | — | Preserves historical prize tier (`COALESCE` on read) |
| `participant_id` | `TEXT` | 36 B | `participant_id VARCHAR(36)` | No | — | `KEY idx_draws_participant`, `FK -> participants(id) ON DELETE RESTRICT` | Blocks unsafe participant deletion |
| `bib_number_snapshot` | `TEXT` | 6 B | `bib_number_snapshot VARCHAR(64)` | No | — | — | Winning Bib snapshot |
| `participant_name_snapshot` | `TEXT` | 15 B | `participant_name_snapshot VARCHAR(255)` | No | — | — | Winner name snapshot |
| `category_snapshot` | `TEXT` | 17 B | `category_snapshot VARCHAR(128) COLLATE utf8mb4_unicode_ci` | No | — | — | Category snapshot at draw time |
| `candidate_pool_size` | `INTEGER` | 4 B | `candidate_pool_size INT` | No | — | — | Pool cardinality at draw execution |
| `draw_status` | `TEXT` | 9 B | `draw_status VARCHAR(32)` | No | `'pending_confirmation'` | `KEY idx_draws_status` | `'pending_confirmation'`, `'confirmed'`, `'invalidated'` |
| `invalidation_reason` | `TEXT` | 0 B | `invalidation_reason TEXT` | Yes | `NULL` | — | Reason for void/revocation |
| `call_status` | `TEXT` | 9 B | `call_status VARCHAR(32)` | No | `'pending_call'` | — | `'pending_call'`, `'called'`, `'confirmed'`, `'skipped'` |
| `call_notes` | `TEXT` | 0 B | `call_notes TEXT` | Yes | `NULL` | — | Desk caller remarks |
| `skip_reason` | `TEXT` | 0 B | `skip_reason TEXT` | Yes | `NULL` | — | Reason winner was skipped |
| `called_at` | `TEXT` | 0 B | `called_at DATETIME(6)` | Yes | `NULL` | — | UTC timestamp when marked called |
| `receipt_status` | `TEXT` | 7 B | `receipt_status VARCHAR(32)` | No | `'pending'` | — | `'pending'`, `'draft'`, `'issued'`, `'handed_over'` |
| `receipt_id` | `TEXT` | 36 B | `receipt_id VARCHAR(36)` | Yes | `NULL` | — | Soft link to `prize_receipts.id` |
| `draw_batch_id` | `TEXT` | 36 B | `draw_batch_id VARCHAR(36)` | Yes | `NULL` | `KEY idx_draws_batch` | Multi-draw batch identifier |
| `batch_index` | `INTEGER` | 1 B | `batch_index INT` | Yes | `NULL` | — | 1-based slot index |
| `batch_total` | `INTEGER` | 1 B | `batch_total INT` | Yes | `NULL` | — | Requested quantity in batch |
| `version` | `INTEGER` | 1 B | `version INT` | No | `1` | — | Optimistic counter |
| `updated_by` | `TEXT` | 0 B | `updated_by VARCHAR(128)` | Yes | `NULL` | — | Last modifier username |
| `drawn_at` | `TEXT` | 35 B | `drawn_at DATETIME(6)` | No | — | `KEY idx_draws_drawn_at` | UTC draw timestamp |
| `confirmed_at` | `TEXT` | 35 B | `confirmed_at DATETIME(6)` | Yes | `NULL` | — | UTC confirmation timestamp |
| `updated_at` | `TEXT` | 35 B | `updated_at DATETIME(6)` | Yes | `NULL` | — | UTC update timestamp |

### Table 4: `prize_receipts` (Live rows: `1`)
| SQLite Column | SQLite Type | Observed Max | MySQL Column & Type | Nullable | Default | Keys / Indexes | Notes |
|---|---|---|---|---|---|---|---|
| `id` | `TEXT` | 36 B | `id VARCHAR(36)` | No | — | `PRIMARY KEY` | UUID v4 |
| `receipt_number` | `TEXT` | 13 B | `receipt_number VARCHAR(64)` | No | — | `UNIQUE KEY uq_receipts_number` | Format `REC-2026-NNNN` via `receipt_sequences` |
| `draw_id` | `TEXT` | 36 B | `draw_id VARCHAR(36)` | No | — | `UNIQUE KEY uq_receipts_draw`, `KEY idx_receipts_draw` (covered by unique), `FK -> draws(id) ON DELETE RESTRICT` | Strictly 1:1 with `draws` |
| `event_name` | `TEXT` | 29 B | `event_name VARCHAR(255)` | No | — | — | Event header snapshot |
| `participant_name` | `TEXT` | 15 B | `participant_name VARCHAR(255)` | No | — | — | Winner name |
| `bib_number` | `TEXT` | 6 B | `bib_number VARCHAR(64)` | No | — | `KEY idx_receipts_bib` | Runner Bib string |
| `prize_name` | `TEXT` | 23 B | `prize_name VARCHAR(255)` | No | — | — | Prize snapshot |
| `prize_category` | `TEXT` | 5 B | `prize_category VARCHAR(128)` | No | — | — | Winner category |
| `recipient_id_card` | `TEXT` | 0 B | `recipient_id_card VARCHAR(128)` | Yes | `NULL` | — | KTP / ID reference |
| `handover_date` | `TEXT` | 24 B | `handover_date VARCHAR(64)` | No | — | — | Kept `VARCHAR` to accept user-supplied strings safely |
| `recipient_signature` | `TEXT` | 15 B | `recipient_signature MEDIUMTEXT` | Yes | `NULL` | — | Supports large canvas PNG data URLs (>64 KB) |
| `authorized_staff` | `TEXT` | 23 B | `authorized_staff VARCHAR(255)` | No | — | — | Handover staff name |
| `authorized_staff_signature` | `TEXT` | 0 B | `authorized_staff_signature MEDIUMTEXT` | Yes | `NULL` | — | Supports large canvas PNG data URLs (>64 KB) |
| `status` | `TEXT` | 6 B | `status VARCHAR(32)` | No | `'issued'` | — | `'pending'`, `'draft'`, `'issued'`, `'handed_over'` |
| `notes` | `TEXT` | 0 B | `notes TEXT` | Yes | `NULL` | — | Handover notes |
| `version` | `INTEGER` | 1 B | `version INT` | No | `1` | — | Incremented on receipt update |
| `updated_by` | `TEXT` | 0 B | `updated_by VARCHAR(128)` | Yes | `NULL` | — | Updated by staff username |
| `created_at` | `TEXT` | 35 B | `created_at DATETIME(6)` | No | — | `KEY idx_receipts_created` | UTC timestamp |
| `updated_at` | `TEXT` | 35 B | `updated_at DATETIME(6)` | No | — | — | UTC timestamp |

### Table 5: `draw_settings` (Live rows: `1`)
| SQLite Column | SQLite Type | Observed Max | MySQL Column & Type | Nullable | Default | Keys / Indexes | Notes |
|---|---|---|---|---|---|---|---|
| `id` | `TEXT` | 7 B | `id VARCHAR(32)` | No | — | `PRIMARY KEY` | Singleton `'default'` |
| `event_name` | `TEXT` | 14 B | `event_name VARCHAR(255)` | No | `'GRAND BIB DRAW'` | — | Event branding title |
| `event_subtitle` | `TEXT` | 42 B | `event_subtitle VARCHAR(255)` | No | `'ANNUAL INTERNATIONAL MARATHON CHAMPIONSHIP'` | — | Event branding subtitle |
| `event_logo_url` | `TEXT` | 0 B | `event_logo_url MEDIUMTEXT` | Yes | `NULL` | — | May hold data URL or path |
| `allow_multiple_wins` | `INTEGER` | 1 B | `allow_multiple_wins TINYINT(1)` | No | `0` | — | Maps to Rust `bool` |
| `animation_duration_seconds` | `REAL` | 4 B | `animation_duration_seconds DOUBLE` | No | `10.0` | — | Maps to Rust `f64` |
| `countdown_seconds` | `INTEGER` | 1 B | `countdown_seconds INT` | No | `3` | — | 0..10 seconds |
| `accent_color` | `TEXT` | 7 B | `accent_color VARCHAR(32)` | No | `'#f5b942'` | — | Hex color string |
| `sound_enabled` | `INTEGER` | 1 B | `sound_enabled TINYINT(1)` | No | `0` | — | Maps to Rust `bool` |
| `bgm_volume` | `REAL` | 4 B | `bgm_volume DOUBLE` | No | `0.65` | — | Maps to Rust `f64` |
| `sfx_volume` | `REAL` | 4 B | `sfx_volume DOUBLE` | No | `0.85` | — | Maps to Rust `f64` |
| `animation_config_json` | `TEXT` | 3,149 B | `animation_config_json LONGTEXT` | Yes | `NULL` | — | Full `DrawAnimationSettings` + nested `grandPrizeExperience` JSON (no truncation) |

### Table 6: `users` (Live rows: `5`)
*(Includes v3 security & rotation columns `token_version`..`created_by`.)*

| SQLite Column | SQLite Type | Observed Max | MySQL Column & Type | Nullable | Default | Keys / Indexes | Notes |
|---|---|---|---|---|---|---|---|
| `id` | `TEXT` | 36 B | `id VARCHAR(36)` | No | — | `PRIMARY KEY` | UUID v4 |
| `username` | `TEXT` | 8 B | `username VARCHAR(128) COLLATE utf8mb4_unicode_ci` | No | — | `UNIQUE KEY uq_users_username` | Case-insensitive unique login |
| `password_hash` | `TEXT` | 97 B | `password_hash VARCHAR(255)` | No | — | — | Argon2id PHC (`$argon2id$...`, 97 B) or legacy SHA-256 hex (64 B) |
| `salt` | `TEXT` | 36 B | `salt VARCHAR(64)` | No | — | — | `'argon2id'` sentinel or legacy UUID salt |
| `full_name` | `TEXT` | 26 B | `full_name VARCHAR(255)` | No | — | — | Display name |
| `role` | `TEXT` | 15 B | `role VARCHAR(64)` | No | — | `KEY idx_users_role` | `'SUPER_ADMIN'`, `'crm_operator'`, `'calling_officer'`, `'receipt_officer'`, `'overview_viewer'` |
| `is_active` | `INTEGER` | 1 B | `is_active TINYINT(1)` | No | `1` | — | Active flag |
| `token_version` | `INTEGER` *(v3)* | 1 B | `token_version BIGINT` | No | `1` | — | Incremented on password change / session revocation |
| `must_change_password` | `INTEGER` *(v3)* | 1 B | `must_change_password TINYINT(1)` | No | `0` | — | Enforces password rotation gate |
| `password_status` | `TEXT` *(v3)* | 9 B | `password_status VARCHAR(32)` | No | `'set'` | — | `'set'` / `'temporary'` |
| `password_changed_at` | `TEXT` *(v3)* | 32 B | `password_changed_at DATETIME(6)` | Yes | `NULL` | — | UTC timestamp |
| `created_by` | `TEXT` *(v3)* | 16 B | `created_by VARCHAR(128)` | Yes | `NULL` | — | Provisioner actor |
| `created_at` | `TEXT` | 35 B | `created_at DATETIME(6)` | No | — | — | UTC timestamp |
| `updated_at` | `TEXT` | 35 B | `updated_at DATETIME(6)` | No | — | — | UTC timestamp |
| `last_login_at` | `TEXT` | 35 B | `last_login_at DATETIME(6)` | Yes | `NULL` | — | UTC timestamp |

### Table 7: `audit_logs` (Live rows: `46`)
*(Includes v3 diff & authorization columns `previous_value`, `new_value`, `result`.)*

| SQLite Column | SQLite Type | Observed Max | MySQL Column & Type | Nullable | Default | Keys / Indexes | Notes |
|---|---|---|---|---|---|---|---|
| `id` | `TEXT` | 36 B | `id VARCHAR(36)` | No | — | `PRIMARY KEY` | UUID v4 |
| `action` | `TEXT` | 27 B | `action VARCHAR(128)` | No | — | — | Event code (`ADMIN_CORRECT_WINNER`, etc.) |
| `entity_type` | `TEXT` | 11 B | `entity_type VARCHAR(64)` | No | — | `KEY idx_audit_entity (entity_type, entity_id)` | Domain entity category |
| `entity_id` | `TEXT` | 36 B | `entity_id VARCHAR(128)` | Yes | `NULL` | Included in `idx_audit_entity` | Soft entity ID |
| `details` | `TEXT` | 146 B | `details TEXT` | No | — | — | Human-readable summary (no secrets) |
| `actor_username` | `TEXT` | 16 B | `actor_username VARCHAR(128)` | Yes | `NULL` | `KEY idx_audit_actor` | Acting user |
| `actor_role` | `TEXT` | 15 B | `actor_role VARCHAR(64)` | Yes | `NULL` | — | Role at event time |
| `client_ip` | `TEXT` | 9 B | `client_ip VARCHAR(64)` | Yes | `NULL` | — | Client IP string |
| `previous_value` | `TEXT` *(v3)* | 0 B | `previous_value LONGTEXT` | Yes | `NULL` | — | Serialized before-state JSON |
| `new_value` | `TEXT` *(v3)* | 72 B | `new_value LONGTEXT` | Yes | `NULL` | — | Serialized after-state JSON |
| `result` | `TEXT` *(v3)* | 7 B | `result VARCHAR(32)` | No | `'success'` | — | `'success'`, `'denied'`, `'failed'` |
| `created_at` | `TEXT` | 35 B | `created_at DATETIME(6)` | No | — | `KEY idx_audit_created` | UTC timestamp |

### Table 8: `stage_state` (Live rows: `1`)
| SQLite Column | SQLite Type | Observed Max | MySQL Column & Type | Nullable | Default | Keys / Indexes | Notes |
|---|---|---|---|---|---|---|---|
| `id` | `TEXT` | 7 B | `id VARCHAR(32)` | No | — | `PRIMARY KEY` | Singleton `'current'` |
| `payload_json` | `TEXT` | **318,475 B** | `payload_json LONGTEXT` | No | — | — | Must NOT use 64 KB `TEXT`; stores full prize arrays + images + settings snapshot |
| `revision` | `INTEGER` | 2 B | `revision BIGINT` | No | `1` | — | Atomic monotonic counter on `ON DUPLICATE KEY UPDATE` |
| `updated_at` | `TEXT` | 35 B | `updated_at DATETIME(6)` | No | — | — | UTC timestamp |

### Table 9: `idempotency_keys` (Live rows: `11`)
| SQLite Column | SQLite Type | Observed Max | MySQL Column & Type | Nullable | Default | Keys / Indexes | Notes |
|---|---|---|---|---|---|---|---|
| `key` | `TEXT` | 36 B | `` `key` VARCHAR(128) `` | No | — | ``PRIMARY KEY (`key`)`` | **Must backtick `` `key` `` in MySQL** (`KEY` is reserved) |
| `method` | `TEXT` | 4 B | `method VARCHAR(16)` | No | — | — | HTTP verb |
| `path` | `TEXT` | 55 B | `path VARCHAR(255)` | No | — | — | API path |
| `actor` | `TEXT` | 8 B | `actor VARCHAR(128)` | Yes | `NULL` | — | Request actor |
| `status_code` | `INTEGER` | 3 B | `status_code SMALLINT UNSIGNED` | No | — | — | HTTP status (`200`, `201`) |
| `response_json` | `TEXT` | **156,176 B** | `response_json LONGTEXT` | No | — | — | Must NOT use 64 KB `TEXT`; stores serialized API JSON response |
| `created_at` | `TEXT` | 35 B | `created_at DATETIME(6)` | No | — | `KEY idx_idempotency_created` | Enables scheduled 24h TTL cleanup |

### Table 10: `backup_history` (Live rows: `12`)
| SQLite Column | SQLite Type | Observed Max | MySQL Column & Type | Nullable | Default | Keys / Indexes | Notes |
|---|---|---|---|---|---|---|---|
| `id` | `TEXT` | 36 B | `id VARCHAR(36)` | No | — | `PRIMARY KEY` | UUID v4 |
| `file_name` | `TEXT` | 49 B | `file_name VARCHAR(255)` | No | — | — | Backup artifact name |
| `file_path` | `TEXT` | 104 B | `file_path VARCHAR(512)` | No | — | — | Filesystem path on host |
| `size_bytes` | `INTEGER` | 7 B | `size_bytes BIGINT` | No | — | — | Byte length |
| `trigger_type` | `TEXT` | 13 B | `trigger_type VARCHAR(32)` | No | — | — | `'startup'`, `'auto'`, `'manual'`, `'admin_manual'`, `'pre_migration'` |
| `integrity_status` | `TEXT` | 2 B | `integrity_status VARCHAR(32)` | No | — | — | `'ok'` |
| `created_at` | `TEXT` | 35 B | `created_at DATETIME(6)` | No | — | `KEY idx_backup_created` | UTC timestamp |

### Table 11: `schema_migrations` (Live rows: `3`)
| SQLite Column | SQLite Type | Observed Max | MySQL Column & Type | Nullable | Default | Keys / Indexes | Notes |
|---|---|---|---|---|---|---|---|
| `version` | `INTEGER` | 1 B | `version INT` | No | — | `PRIMARY KEY` | Tracks versions `1`, `2`, `3` |
| `name` | `TEXT` | 39 B | `name VARCHAR(128)` | No | — | — | Migration label |
| `applied_at` | `TEXT` | 35 B | `applied_at DATETIME(6)` | No | — | — | UTC timestamp |

### Table 12 (Schema v3 Addition): `categories` (Live rows: `4`)
| SQLite Column | SQLite Type | Observed Max | MySQL Column & Type | Nullable | Default | Keys / Indexes | Notes |
|---|---|---|---|---|---|---|---|
| `id` | `TEXT` | 36 B | `id VARCHAR(64)` | No | — | `PRIMARY KEY` | UUID v4 or `cat-*` string |
| `name` | `TEXT` | 17 B | `name VARCHAR(128) COLLATE utf8mb4_unicode_ci` | No | — | `UNIQUE KEY uq_categories_name` | Matches `participants.category` collation |
| `description` | `TEXT` | 0 B | `description VARCHAR(1024)` | No | `''` | — | Division description |
| `is_active` | `INTEGER` | 1 B | `is_active TINYINT(1)` | No | `1` | — | Maps to Rust `bool` |
| `display_order` | `INTEGER` | 1 B | `display_order INT` | No | `0` | `KEY idx_categories_order (display_order, name)` | Sort order |
| `created_at` | `TEXT` | 32 B | `created_at DATETIME(6)` | No | — | — | UTC timestamp |
| `updated_at` | `TEXT` | 32 B | `updated_at DATETIME(6)` | No | — | — | UTC timestamp |

### Table 13 (Schema v3 Addition): `user_sessions` (Live rows: `0+`)
| SQLite Column | SQLite Type | Observed Max | MySQL Column & Type | Nullable | Default | Keys / Indexes | Notes |
|---|---|---|---|---|---|---|---|
| `id` | `TEXT` | 36 B | `id VARCHAR(36)` | No | — | `PRIMARY KEY` | Matches JWT-like token claim `sid` |
| `user_id` | `TEXT` | 36 B | `user_id VARCHAR(36)` | No | — | `KEY idx_sessions_user`, `FK -> users(id) ON DELETE CASCADE` | Auto-cleans on user delete |
| `username` | `TEXT` | — | `username VARCHAR(128) COLLATE utf8mb4_unicode_ci` | No | — | — | Snapshot username |
| `role` | `TEXT` | — | `role VARCHAR(64)` | No | — | — | Role at login |
| `ip` | `TEXT` | — | `ip VARCHAR(64)` | No | — | — | Client IP |
| `device_name` | `TEXT` | — | `device_name VARCHAR(255)` | Yes | `NULL` | — | Optional browser/desk label |
| `issued_at` | `TEXT` | — | `issued_at DATETIME(6)` | No | — | — | UTC timestamp |
| `expires_at` | `TEXT` | — | `expires_at DATETIME(6)` | No | — | `KEY idx_sessions_active (revoked_at, expires_at)` | Checked against `UTC_TIMESTAMP(6)` |
| `last_seen_at` | `TEXT` | — | `last_seen_at DATETIME(6)` | No | — | — | Updated on authenticated activity |
| `revoked_at` | `TEXT` | — | `revoked_at DATETIME(6)` | Yes | `NULL` | Included in `idx_sessions_active` | Non-null revokes token immediately |
| `revoked_by` | `TEXT` | — | `revoked_by VARCHAR(128)` | Yes | `NULL` | — | Admin or self logout |

### Table 14 (MySQL-Only Atomic Sequence Helper): `receipt_sequences`
| MySQL Column & Type | Nullable | Default | Keys / Indexes | Purpose |
|---|---|---|---|---|
| `seq_key VARCHAR(32)` | No | — | `PRIMARY KEY` | Sequence key e.g. `'REC-2026'` |
| `next_val BIGINT UNSIGNED` | No | `0` | — | Locked with `SELECT next_val ... FOR UPDATE` inside `create_receipt` txn; guarantees gap-free sequential receipt numbers (`REC-2026-0001`+) without collisions |
| `updated_at DATETIME(6)` | No | — | — | Last incremented timestamp |
