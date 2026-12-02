# MySQL Migration Audit Report — Central Server (`central_server.exe` & Shared Backend)

**Project:** BCA × CitraLand Marathon 2026 (`grand-bib-draw` / `com.drawing.app`)  
**Audit Date:** 2026-11-16  
**Scope:** Phase 1 Technical Discovery & Architecture Audit (Audit-Only — Zero code, schema, build, or database modifications performed)

---

## 1. Executive Summary

The Central Server (`central_server.exe`) and the Tauri Desktop Host application (`grand-bib-draw.exe`) are compiled from the **same Rust crate** (`src-tauri/Cargo.toml`, library crate `app_lib`) and execute identical database, HTTP API, authentication, and WebSocket synchronization code.

### Key Verified Findings
- **Language & Stack:** Rust (2021 edition), `axum 0.8` (HTTP + WebSocket), `tokio 1` (multi-threaded async runtime), `tower-http 0.6` (CORS), `rusqlite 0.33.0` (`bundled`, `backup`), `serde` / `serde_json`, `sha2`, `chrono`, `uuid`, `rand` (`OsRng`), plus `tauri 2.12.5` for desktop hosting.
- **No ORM / No Query Builder:** All database access is raw, hand-written SQLite SQL inside a single monolithic module (`src-tauri/src/db.rs`, 2,837 lines) behind `Database { conn: Mutex<Connection> }`.
- **Dual-Purpose Backend Sharing:** The desktop app (`src-tauri/src/lib.rs`) starts the embedded Axum Central Server automatically when `server_config.json` has `mode == "host"` (default) and also registers 28 `db_*` Tauri IPC commands, although the React frontend (`src/services/storage.ts`) communicates exclusively with Central Server over HTTP (`/api/*`) and WebSocket (`/ws`).
- **Actual Active SQLite Database Location:** Verified on Windows at **`C:\Users\zeusd\AppData\Roaming\com.drawing.app\grand_bib_draw.sqlite`** (`%APPDATA%\com.drawing.app\`), actively running in **WAL mode** with `-wal` (`3,642,112` bytes) and `-shm` (`32,768` bytes) sidecar files. *(Note: existing docs in `DEPLOYMENT_CHECKLIST.md` line 42 erroneously reference `%APPDATA%\com.grandbibdraw.app\`, whereas `tauri.conf.json` and `central_server.rs` both use `com.drawing.app`.)*
- **Critical MySQL Incompatibilities Discovered:**
  1. **Large JSON & Base64 Payload Columns (>64 KB):** Live DB measurements show `stage_state.payload_json` at **318,475 bytes**, `idempotency_keys.response_json` at **156,176 bytes**, and `prizes.image_path` at **155,710 bytes**. Standard MySQL `TEXT` (max 65,535 bytes) will truncate or fail in strict mode; **`LONGTEXT` / `MEDIUMTEXT`** is mandatory.
  2. **SQLite-Only SQL Syntax:** Extensive use of 2-argument scalar `MAX(0, remaining_quantity - 1)` and `MIN(quantity, remaining_quantity + 1)` (invalid aggregate arity in MySQL — must use `GREATEST` / `LEAST`), `INSERT OR IGNORE`, `ON CONFLICT(id) DO UPDATE ... excluded.*`, `COLLATE NOCASE`, `PRAGMA` statements, and `sqlite_master` metadata queries.
  3. **Error String Coupling:** HTTP conflict/duplicate mapping in `src-tauri/src/server.rs` and `db.rs` checks substrings `"UNIQUE"` and `"FOREIGN KEY"` in SQLite error strings; MySQL raises numeric error codes (`1062` / `1451`) with different message text.
  4. **Concurrency & Stock Race Conditions:** `execute_multi_draw` checks `prizes.remaining_quantity` before creating `'pending_confirmation'` rows **without** decrementing or reserving pending stock until `confirm_winner`. Under a MySQL connection pool (removing the single `Mutex<Connection>` bottleneck), concurrent draw calls, confirm calls, skip/restoration updates, `stage_state` revisions, and `COUNT(*) + 1` receipt number generation will race unless protected with row-level `SELECT ... FOR UPDATE` locks, atomic `UPDATE ... WHERE` guards, or sequence tables.
  5. **Synchronous `Mutex<Connection>` Inside Async Handlers:** Migrating to an async MySQL pool (`sqlx::MySqlPool` / `mysql_async::Pool`) requires making `Database` methods `async` and updating both Axum handlers (`server.rs`) and Tauri commands (`lib.rs`).

### Recommended Strategy
Refactor `src-tauri/src/db.rs` into an **`async` MySQL Repository layer backed by `sqlx` (`mysql`, `runtime-tokio`, `rustls`)** using pure-Rust TLS (zero external OpenSSL / `libmysqlclient.dll` runtime dependencies in `central_server.exe`), explicit InnoDB transactions with `SELECT ... FOR UPDATE` pessimistic locking on draw/prize/receipt mutations, `LONGTEXT`/`MEDIUMTEXT` sizing for embedded JSON and base64 assets, and external `.env` / `mysql_config.json` + CLI credential configuration.

---

## 2. Existing Architecture

| Layer | Technology / Component | Purpose & Verified Implementation |
|---|---|---|
| **Standalone Server Binary** | Rust CLI (`src-tauri/src/bin/central_server.rs`) -> `central_server.exe` | Headless HTTP + WebSocket LAN server hosting SQLite DB, HMAC token signer, periodic backups, and static `dist/` SPA fallback. |
| **Desktop Host Binary** | Tauri 2 (`src-tauri/src/main.rs` -> `src-tauri/src/lib.rs`) -> `grand-bib-draw.exe` | Embeds `app_lib::Database`, `EventHub`, `TokenSigner`, and launches `start_server()` automatically when configured in `"host"` mode, plus multi-monitor projector window management (`stage` webview). |
| **Web / Stage Frontend** | React 19 + TypeScript + Vite 8 + Tailwind CSS v4 (`src/`) | Connects strictly via HTTP REST (`/api/*`) + WebSocket (`/ws`) resolved by `src/services/serverConfig.ts` & `src/services/apiClient.ts`. |
| **Database Engine** | SQLite 3 via `rusqlite 0.33.0` (`bundled`, `backup` features) | Embedded WAL-mode SQLite file protected in-process by `std::sync::Mutex<rusqlite::Connection>` inside `Arc<Database>`. |
| **HTTP Server & Routing** | `axum 0.8` + `tower-http 0.6` (`CorsLayer::very_permissive` / `Any`) | Serves 28 API routes, `/ws` upgrade handler, and static/embedded SPA assets (`static_or_spa_handler`). |
| **Real-Time Event Bus** | `tokio::sync::broadcast::channel(512)` (`src-tauri/src/events.rs::EventHub`) | Monotonic `AtomicU64` revision counter, in-memory connected client roster (`RwLock<HashMap<String, ConnectedClientInfo>>`), JSON envelope broadcast to all `/ws` clients. |
| **Authentication & RBAC** | Custom HMAC-SHA256 tokens (`src-tauri/src/auth_token.rs::TokenSigner`) | 32-byte key stored in `.server_secret`; 7-day base64url claims + signature; 4 roles (`crm_operator`, `calling_officer`, `receipt_officer`, `overview_viewer`) + unauthenticated `'projector'`. |

### Entry Points & Initialization Flow
1. **Standalone `central_server.exe` (`src-tauri/src/bin/central_server.rs::main`):**
   - Annotated `#[tokio::main]`.
   - Parses CLI flags / environment variables (`--host`/`GBD_HOST`, `--port`/`GBD_PORT`, `--db`/`GBD_DB_PATH`, `--backup-dir`/`GBD_BACKUP_DIR`, `--static-dir`/`GBD_STATIC_DIR`, `--backup-interval-secs`/`GBD_BACKUP_INTERVAL_SECS`).
   - Performs an early `std::net::TcpListener::bind` port availability check before touching SQLite (`port != 0`) so two host servers never race on the SQLite file.
   - Calls `Database::new_with_backup_dir(db_path, backup_dir)` -> initializes SQLite connection, optionally runs pre-migration backup, calls `run_migrations()`, calls `seed_initial_dummy_participants_if_empty(1000)`.
   - Initializes `TokenSigner::load_or_create(&secret_path)` and `EventHub::new()`.
   - Calls `app_lib::server::start_server(...)` (which runs an immediate `"startup"` backup and spawns a `tokio::spawn` periodic backup loop if `backup_interval_secs >= 30`), prints JSON startup status to `stdout` and human banner to `stderr`, and awaits `tokio::signal::ctrl_c()`.
2. **Desktop `grand-bib-draw.exe` (`src-tauri/src/main.rs` -> `src-tauri/src/lib.rs::run`):**
   - Resolves `app.path().app_data_dir()` -> `db_path`, `backup_dir`, `secret_path`, `config_path` (`server_config.json`).
   - Calls `Database::new_with_backup_dir`, initializes `TokenSigner` and `EventHub`, loads `server_config.json`.
   - When `config.mode == "host"`, calls `tauri::async_runtime::block_on(start_server(..., Some(resolver)))` where `resolver` serves Tauri-embedded `dist/` assets.

---

## 3. Source Code Structure

### Backend (`src-tauri/`)
- `src-tauri/Cargo.toml` — Shared workspace package (`grand-bib-draw` v1.0.0) exposing library `[lib] name = "app_lib"` and two binaries: `grand-bib-draw` (default) and `central_server`.
- `src-tauri/build.rs` — Calls `tauri_build::build()`.
- `src-tauri/tauri.conf.json` — Product name `"BCA x Citraland Marathon 2026"`, version `"3.2.0"`, identifier `"com.drawing.app"`, frontend dist `"../dist"`.
- `src-tauri/capabilities/default.json` — Tauri 2 window/webview management permissions for `"main"` and `"stage"`.
- `src-tauri/src/bin/central_server.rs` (190 lines) — Standalone Central Server executable entry point.
- `src-tauri/src/main.rs` (6 lines) — Windows subsystem desktop wrapper calling `app_lib::run()`.
- `src-tauri/src/lib.rs` (730 lines) — `AppState`, `server_*` commands, `projector_*` multi-display commands, and 28 `db_*` Tauri commands (lines 211–405).
- `src-tauri/src/db.rs` (2,837 lines) — All structs/DTOs (`UserRecord`, `PrizeReceiptRecord`, `ParticipantRecord`, `PrizeRecord`, `DrawRecordData`, `DrawSettingsRecord`, `AuditLogRecord`, `BackupRecord`, `IntegrityReport`, `StageStateRecord`, `StagePublicData`), schema DDL, idempotent migrations, seeding, backup/integrity methods, and unit tests.
- `src-tauri/src/server.rs` (2,012 lines) — `build_router`, `start_server`, RBAC helpers (`authenticate_request`, `require_roles`), HTTP idempotency (`check_idempotency`, `store_idempotency_json`), 28 HTTP handlers, WebSocket handler (`ws_handler` / `handle_ws_socket`), and static SPA asset server (`static_or_spa_handler`).
- `src-tauri/src/auth_token.rs` (217 lines) — HMAC-SHA256 bearer token signer/verifier with constant-time comparison and 7-day expiry.
- `src-tauri/src/events.rs` (104 lines) — `EventHub` broadcast bus (`512`-slot ring buffer), `AtomicU64` revision counter, connected client registry.

### Key Frontend Services Interfacing with Central Server
- `src/services/serverConfig.ts` — URL resolution (runtime override, `GBD_SERVER_URL`, `localStorage`, Tauri `server_get_status`, `window.location.origin`, `VITE_API_BASE_URL`), `buildWsUrl()`.
- `src/services/apiClient.ts` — `apiRequest()` adding `Authorization: Bearer ...` and `X-Idempotency-Key` headers for `POST`/`PUT`/`PATCH`/`DELETE`.
- `src/services/storage.ts` — Domain API client methods + `WebSimulationStore` (strictly limited to isolated Node unit tests when `!process.env.GBD_SERVER_URL` and `typeof window === 'undefined'`).
- `src/services/realtimeClient.ts` — Auto-reconnecting WebSocket client (`ws://<host>:<port>/ws`), `15s` `"ping"` heartbeat, `"__reconnected__"` synthetic event.
- `src/services/stageLanBridge.ts` — Synchronizes Stage state (`stage.state_updated`), heartbeats (`stage.ping`/`stage.pong`), settings, prizes, and draw events between Operator & Projector.
- `src/services/auth.ts` — Bearer token & session persistence (`gbd_auth_token_v1`, `gbd_auth_session_v1`).

---

## 4. SQLite Database Location and Configuration

### Path Resolution Logic (Verified from Source)

1. **Standalone `central_server.exe` (`src-tauri/src/bin/central_server.rs` lines 9–89):**
   - `--db <path>` CLI arg -> else `GBD_DB_PATH` env var -> else `resolve_default_db_path()`:
     - Windows: `%APPDATA%\com.drawing.app\grand_bib_draw.sqlite` (fallback `%LOCALAPPDATA%\com.drawing.app\grand_bib_draw.sqlite`).
     - Linux/macOS: `$XDG_DATA_HOME/com.drawing.app/grand_bib_draw.sqlite` -> else `$HOME/.local/share/com.drawing.app/grand_bib_draw.sqlite`.
     - Fallback: `<exe_dir>/grand_bib_draw.sqlite` -> else relative `"grand_bib_draw.sqlite"`.
   - `Database::new_with_backup_dir` (`db.rs:295-301`) converts relative paths against **`std::env::current_dir()`** (working directory dependency if `--db` is relative).
   - `--backup-dir` / `GBD_BACKUP_DIR` defaults to `<db_path.parent()>/backups`.
   - Token secret `.server_secret` is resolved unconditionally as `<db_path.parent()>/.server_secret` (even if a future DB is moved to MySQL, `.server_secret` still needs an explicit app/config directory!).
   - `--static-dir` / `GBD_STATIC_DIR` falls back to `resolve_default_static_dir()`, which walks up 5 parent directories from CWD and executable dir looking for `dist/index.html` or `frontend-dist/index.html`.
2. **Tauri Desktop `grand-bib-draw.exe` (`src-tauri/src/lib.rs` lines 627–637):**
   - Uses `app.path().app_data_dir()` derived from `tauri.conf.json` `"identifier": "com.drawing.app"`, resolving on Windows to `C:\Users\<user>\AppData\Roaming\com.drawing.app\`.
   - Files managed inside that directory: `grand_bib_draw.sqlite`, `backups/`, `.server_secret`, `server_config.json`.

### Live Database Files Verified on Host Machine (Read-Only Inspection)

| Location | Size | Status / Notes |
|---|---|---|
| `C:\Users\zeusd\AppData\Roaming\com.drawing.app\grand_bib_draw.sqlite` | 4,096 B (main) + `3,642,112` B (`-wal`) + `32,768` B (`-shm`) | **Authoritative active DB** currently in use by running `grand-bib-draw.exe` (PID `15464`). Schema v2. Contains `1,000` participants, `5` prizes, `5` draws, `1` receipt, `4` users, `43` audit logs, `7` backup history rows, `11` idempotency keys, `1` `stage_state`, `1` `draw_settings`. |
| `C:\Users\zeusd\AppData\Roaming\com.drawing.app\backups\` | 7 files | Auto/startup `.sqlite` backups (`grand_bib_draw_startup_*.sqlite`, `grand_bib_draw_auto_*.sqlite`). |
| `C:\Users\zeusd\AppData\Roaming\com.drawing.app\.server_secret` | 32 B | Binary HMAC signing secret for Bearer tokens. |
| `C:\Users\zeusd\AppData\Roaming\com.drawing.app\server_config.json` | Absent | App falls back to `ServerRuntimeConfig::default()` (`host`, `0.0.0.0:8787`, `backup_interval_secs: 600`). |
| `C:\Users\zeusd\PWA\UBCACM\src-tauri\target\release\grand_bib_draw.sqlite` | 446,464 B | Secondary/older SQLite DB alongside release binary (`3` users without `overview`, `1,000` seeded participants, `0` draws). Likely created by prior test/run. |

> [!WARNING]
> Because SQLite runs in **`WAL` mode**, nearly all committed data in `C:\Users\zeusd\AppData\Roaming\com.drawing.app\` currently resides inside **`grand_bib_draw.sqlite-wal` (3.64 MB)** while the main `.sqlite` file shows only **4,096 bytes**. Never copy `.sqlite` alone during migration; either shut down `grand-bib-draw.exe`/`central_server.exe` cleanly, run `PRAGMA wal_checkpoint(TRUNCATE)`, or export from a freshly created `rusqlite::backup::Backup` snapshot / online SQLite URI connection.

### SQLite Runtime Pragmas Applied on Boot (`db.rs:388-393`)
```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = FULL;
PRAGMA busy_timeout = 10000;
```

---

## 5. Complete Database Schema

Verified directly against both `src-tauri/src/db.rs` (`run_migrations`) and live `sqlite_master` + `PRAGMA table_info` / `index_list` / `foreign_key_list`.  
**Database Views / Triggers:** None verified (`triggers = []`, `views = []` in live DB and source).

### Table 1: `participants` (Live rows: `1,000`)
| Column | SQLite Type | Nullable | Default | Constraints / Indexes | Max Observed Size |
|---|---|---|---|---|---|
| `id` | `TEXT` | PK (not enforced NOT NULL in SQLite without STRICT, UUID string) | `—` | `PRIMARY KEY` | 36 B |
| `bib_number` | `TEXT` | `NOT NULL` | `—` | `UNIQUE COLLATE NOCASE`, `idx_participants_bib` | 6 B |
| `full_name` | `TEXT` | `NOT NULL` | `—` | `—` | 19 B |
| `category` | `TEXT` | `NOT NULL` | `—` | `idx_participants_category` | 17 B |
| `eligibility_status` | `TEXT` | `NOT NULL` | `'eligible'` | `idx_participants_eligibility` (`eligible`/`ineligible`/`disqualified`) | 8 B |
| `created_at` | `TEXT` | `NOT NULL` | `—` | ISO 8601 RFC 3339 timestamp string | — |
| `updated_at` | `TEXT` | `NOT NULL` | `—` | ISO 8601 RFC 3339 timestamp string | — |

### Table 2: `prizes` (Live rows: `5`)
*(Columns `status`, `updated_at`, `image_settings_json`, `version`, `updated_by` added via idempotent `ALTER TABLE` statements in `db.rs:547-551`.)*

| Column | SQLite Type | Nullable | Default | Constraints / Indexes | Max Observed Size |
|---|---|---|---|---|---|
| `id` | `TEXT` | PK | `—` | `PRIMARY KEY` | 36 B |
| `name` | `TEXT` | `NOT NULL` | `—` | `—` | 34 B |
| `description` | `TEXT` | `NOT NULL` | `''` | `—` | 66 B |
| `image_path` | `TEXT` | Nullable | `NULL` | Stores URL or base64 `data:image/...` | **155,710 B** |
| `image_settings_json` | `TEXT` | Nullable | `NULL` | Serialized `PrizeImageSettings` JSON | 114 B |
| `prize_tier` | `TEXT` | `NOT NULL` | `'lucky'` | Values: `'lucky'`, `'special'`, `'main'`, `'grand'` | 7 B |
| `quantity` | `INTEGER` | `NOT NULL` | `1` | `—` | — |
| `remaining_quantity` | `INTEGER` | `NOT NULL` | `1` | `—` | — |
| `display_order` | `INTEGER` | `NOT NULL` | `0` | `idx_prizes_order` | — |
| `animation_style` | `TEXT` | Nullable | `NULL` | e.g. `'car'`, `'gift'` | 4 B |
| `created_at` | `TEXT` | `NOT NULL` | `—` | RFC 3339 | — |
| `status` | `TEXT` | `NOT NULL` | `'active'` | `'active'` or `'archived'` (added v2) | 6 B |
| `updated_at` | `TEXT` | Nullable | `NULL` | RFC 3339 (added v2) | — |
| `version` | `INTEGER` | `NOT NULL` | `1` | Added v2 (incremented on `reorder_prizes` only!) | — |
| `updated_by` | `TEXT` | Nullable | `NULL` | Added v2 (currently unpopulated by `db.rs`) | 0 B |

### Table 3: `draws` (Live rows: `5`)
*(Columns `call_status`..`updated_at` added via idempotent `ALTER TABLE` statements in `db.rs:552-563`.)*

| Column | SQLite Type | Nullable | Default | Constraints / Indexes | Max Observed Size |
|---|---|---|---|---|---|
| `id` | `TEXT` | PK | `—` | `PRIMARY KEY` | 36 B |
| `prize_id` | `TEXT` | `NOT NULL` | `—` | `FK -> prizes(id) ON DELETE CASCADE`, `idx_draws_prize` | 36 B |
| `participant_id` | `TEXT` | `NOT NULL` | `—` | `FK -> participants(id) ON DELETE RESTRICT`, `idx_draws_participant` | 36 B |
| `bib_number_snapshot` | `TEXT` | `NOT NULL` | `—` | Snapshot at draw time | 6 B |
| `participant_name_snapshot` | `TEXT` | `NOT NULL` | `—` | Snapshot at draw time | 15 B |
| `category_snapshot` | `TEXT` | `NOT NULL` | `—` | Snapshot at draw time | — |
| `candidate_pool_size` | `INTEGER` | `NOT NULL` | `—` | `—` | — |
| `draw_status` | `TEXT` | `NOT NULL` | `'pending_confirmation'` | `idx_draws_status` (`pending_confirmation`/`confirmed`/`invalidated`) | — |
| `invalidation_reason` | `TEXT` | Nullable | `NULL` | `—` | 0 B |
| `drawn_at` | `TEXT` | `NOT NULL` | `—` | RFC 3339 | — |
| `confirmed_at` | `TEXT` | Nullable | `NULL` | RFC 3339 | — |
| `call_status` | `TEXT` | `NOT NULL` | `'pending_call'` | `'pending_call'`/`'called'`/`'confirmed'`/`'skipped'` | — |
| `call_notes` | `TEXT` | Nullable | `NULL` | `—` | 0 B |
| `skip_reason` | `TEXT` | Nullable | `NULL` | `—` | 0 B |
| `called_at` | `TEXT` | Nullable | `NULL` | RFC 3339 | — |
| `receipt_status` | `TEXT` | `NOT NULL` | `'pending'` | `'pending'`/`'draft'`/`'issued'`/`'handed_over'` | — |
| `receipt_id` | `TEXT` | Nullable | `NULL` | Logical reference to `prize_receipts.id` (no SQL FK) | — |
| `draw_batch_id` | `TEXT` | Nullable | `NULL` | Groups multi-draw winners | — |
| `batch_index` | `INTEGER` | Nullable | `NULL` | 1-based position in batch | — |
| `batch_total` | `INTEGER` | Nullable | `NULL` | Total winners in batch | — |
| `version` | `INTEGER` | `NOT NULL` | `1` | Optimistic version column (updated in receipt flow) | — |
| `updated_by` | `TEXT` | Nullable | `NULL` | Currently unpopulated | — |
| `updated_at` | `TEXT` | Nullable | `NULL` | RFC 3339 | — |

### Table 4: `prize_receipts` (Live rows: `1`)
*(Columns `recipient_id_card`, `version`, `updated_by` added via `ALTER TABLE` in `db.rs:567-569`.)*

| Column | SQLite Type | Nullable | Default | Constraints / Indexes | Max Observed Size |
|---|---|---|---|---|---|
| `id` | `TEXT` | PK | `—` | `PRIMARY KEY` | 36 B |
| `receipt_number` | `TEXT` | `NOT NULL` | `—` | `UNIQUE` (`REC-2026-NNNN`) | 13 B |
| `draw_id` | `TEXT` | `NOT NULL` | `—` | `UNIQUE`, `FK -> draws(id) ON DELETE RESTRICT`, `idx_receipts_draw` | 36 B |
| `event_name` | `TEXT` | `NOT NULL` | `—` | `—` | — |
| `participant_name` | `TEXT` | `NOT NULL` | `—` | `—` | — |
| `bib_number` | `TEXT` | `NOT NULL` | `—` | `idx_receipts_bib` | — |
| `prize_name` | `TEXT` | `NOT NULL` | `—` | `—` | — |
| `prize_category` | `TEXT` | `NOT NULL` | `—` | `—` | — |
| `handover_date` | `TEXT` | `NOT NULL` | `—` | RFC 3339 | — |
| `recipient_signature` | `TEXT` | Nullable | `NULL` | Can hold signature string or image data URL | 15 B (text/data URL) |
| `authorized_staff` | `TEXT` | `NOT NULL` | `—` | `—` | — |
| `authorized_staff_signature` | `TEXT` | Nullable | `NULL` | Signature string or image data URL | 0 B |
| `status` | `TEXT` | `NOT NULL` | `'issued'` | `'pending'`/`'draft'`/`'issued'`/`'handed_over'` | — |
| `notes` | `TEXT` | Nullable | `NULL` | `—` | 0 B |
| `created_at` | `TEXT` | `NOT NULL` | `—` | RFC 3339 | — |
| `updated_at` | `TEXT` | `NOT NULL` | `—` | RFC 3339 | — |
| `recipient_id_card` | `TEXT` | Nullable | `NULL` | Added v2 | 0 B |
| `version` | `INTEGER` | `NOT NULL` | `1` | Added v2 | — |
| `updated_by` | `TEXT` | Nullable | `NULL` | Added v2 (unpopulated) | — |

### Table 5: `draw_settings` (Live rows: `1`)
*(General settings AND all 46 Grand Prize Experience settings + Stage branding + Slideshow settings live inside `animation_config_json` on row `id = 'default'`.)*

| Column | SQLite Type | Nullable | Default | Constraints | Max Observed Size |
|---|---|---|---|---|---|
| `id` | `TEXT` | PK | `—` | `PRIMARY KEY` (always `'default'`) | 7 B |
| `event_name` | `TEXT` | `NOT NULL` | `'GRAND BIB DRAW'` | `—` | 14 B |
| `event_subtitle` | `TEXT` | `NOT NULL` | `'ANNUAL INTERNATIONAL MARATHON CHAMPIONSHIP'` | `—` | 42 B |
| `event_logo_url` | `TEXT` | Nullable | `NULL` | `—` | 0 B |
| `allow_multiple_wins` | `INTEGER` | `NOT NULL` | `0` | SQLite boolean (`0`/`1`) | — |
| `animation_duration_seconds` | `REAL` | `NOT NULL` | `10.0` | Float | — |
| `countdown_seconds` | `INTEGER` | `NOT NULL` | `3` | `—` | — |
| `accent_color` | `TEXT` | `NOT NULL` | `'#f5b942'` | `—` | — |
| `sound_enabled` | `INTEGER` | `NOT NULL` | `0` | SQLite boolean (`0`/`1`) | — |
| `bgm_volume` | `REAL` | `NOT NULL` | `0.65` | `—` | — |
| `sfx_volume` | `REAL` | `NOT NULL` | `0.85` | `—` | — |
| `animation_config_json` | `TEXT` | Nullable | `NULL` | Serialized `DrawAnimationSettings` + nested `grandPrizeExperience` | **3,149 B** |

### Table 6: `users` (Live rows: `4` in AppData DB; `3` in legacy release DB)
| Column | SQLite Type | Nullable | Default | Constraints / Indexes | Max Observed Size |
|---|---|---|---|---|---|
| `id` | `TEXT` | PK | `—` | `PRIMARY KEY` | 36 B |
| `username` | `TEXT` | `NOT NULL` | `—` | `UNIQUE COLLATE NOCASE`, `idx_users_username` | 8 B |
| `password_hash` | `TEXT` | `NOT NULL` | `—` | SHA-256 hex digest (`salt + password + salt`) | 64 B |
| `salt` | `TEXT` | `NOT NULL` | `—` | UUID v4 string | 36 B |
| `full_name` | `TEXT` | `NOT NULL` | `—` | `—` | — |
| `role` | `TEXT` | `NOT NULL` | `—` | `idx_users_role` (`crm_operator`, `calling_officer`, `receipt_officer`, `overview_viewer`) | 15 B |
| `is_active` | `INTEGER` | `NOT NULL` | `1` | SQLite boolean (`0`/`1`) | — |
| `created_at` | `TEXT` | `NOT NULL` | `—` | RFC 3339 | — |
| `updated_at` | `TEXT` | `NOT NULL` | `—` | RFC 3339 | — |
| `last_login_at` | `TEXT` | Nullable | `NULL` | RFC 3339 | — |

### Table 7: `audit_logs` (Live rows: `43`)
| Column | SQLite Type | Nullable | Default | Constraints / Indexes | Max Observed Size |
|---|---|---|---|---|---|
| `id` | `TEXT` | PK | `—` | `PRIMARY KEY` | 36 B |
| `action` | `TEXT` | `NOT NULL` | `—` | `—` | 27 B |
| `entity_type` | `TEXT` | `NOT NULL` | `—` | `—` | — |
| `entity_id` | `TEXT` | Nullable | `NULL` | Logical reference ID (no FK) | — |
| `details` | `TEXT` | `NOT NULL` | `—` | `—` | 146 B |
| `created_at` | `TEXT` | `NOT NULL` | `—` | `idx_audit_created` | — |
| `actor_username` | `TEXT` | Nullable | `NULL` | Added v2 | — |
| `actor_role` | `TEXT` | Nullable | `NULL` | Added v2 | — |
| `client_ip` | `TEXT` | Nullable | `NULL` | Added v2 | — |

### Table 8: `stage_state` (Live rows: `1`)
| Column | SQLite Type | Nullable | Default | Constraints | Max Observed Size |
|---|---|---|---|---|---|
| `id` | `TEXT` | PK | `—` | `PRIMARY KEY` (always `'current'`) | 7 B |
| `payload_json` | `TEXT` | `NOT NULL` | `—` | Full `StageSyncPayload` (contains embedded `prize`/`prizes` with base64 images & `animationSettingsSnapshot`) | **318,475 B** |
| `revision` | `INTEGER` | `NOT NULL` | `1` | Incremented via `set_stage_state` | — |
| `updated_at` | `TEXT` | `NOT NULL` | `—` | RFC 3339 | — |

### Table 9: `idempotency_keys` (Live rows: `11`)
| Column | SQLite Type | Nullable | Default | Constraints | Max Observed Size |
|---|---|---|---|---|---|
| `key` | `TEXT` | PK | `—` | `PRIMARY KEY` (supplied by `X-Idempotency-Key` header!) | 36 B |
| `method` | `TEXT` | `NOT NULL` | `—` | HTTP verb | — |
| `path` | `TEXT` | `NOT NULL` | `—` | HTTP route path | — |
| `actor` | `TEXT` | Nullable | `NULL` | Username | — |
| `status_code` | `INTEGER` | `NOT NULL` | `—` | Cached HTTP status code | — |
| `response_json` | `TEXT` | `NOT NULL` | `—` | Serialized response payload (can contain prize base64 image) | **156,176 B** |
| `created_at` | `TEXT` | `NOT NULL` | `—` | RFC 3339 (note: no TTL/prune logic exists yet!) | — |

### Table 10: `backup_history` (Live rows: `7`)
| Column | SQLite Type | Nullable | Default | Constraints |
|---|---|---|---|---|
| `id` | `TEXT` | PK | `—` | `PRIMARY KEY` |
| `file_name` | `TEXT` | `NOT NULL` | `—` | Backup filename |
| `file_path` | `TEXT` | `NOT NULL` | `—` | Local filesystem path |
| `size_bytes` | `INTEGER` | `NOT NULL` | `—` | File size |
| `trigger_type` | `TEXT` | `NOT NULL` | `—` | `'startup'`, `'auto'`, `'manual'`, `'pre_migration'` |
| `integrity_status` | `TEXT` | `NOT NULL` | `—` | `'ok'` |
| `created_at` | `TEXT` | `NOT NULL` | `—` | RFC 3339 |

### Table 11: `schema_migrations` (Live rows: `2`)
| Column | SQLite Type | Nullable | Default | Constraints |
|---|---|---|---|---|
| `version` | `INTEGER` | PK | `—` | `PRIMARY KEY` (`1` = `baseline_v1`, `2` = `centralized_sync_and_reliability_v2`) |
| `name` | `TEXT` | `NOT NULL` | `—` | Migration name |
| `applied_at` | `TEXT` | `NOT NULL` | `—` | RFC 3339 |

---

## 6. Table Relationships

```text
  prizes (1) ◄──────────────────────── (N) draws ────────────────────────► (1) participants
    id (PK)         FK prize_id              id (PK)       FK participant_id     id (PK)
                    ON DELETE CASCADE         ▲  │         ON DELETE RESTRICT    UNIQUE bib_number
                                              │  │                               (COLLATE NOCASE)
                                  FK draw_id  │  │ (logical receipt_id,
                                  ON DELETE   │  │  un-enforced FK)
                                  RESTRICT    │  ▼
                                        prize_receipts (0..1)
                                          id (PK), draw_id (UNIQUE)
```

- **`draws.prize_id -> prizes.id` (`ON DELETE CASCADE`)**: However, `Database::delete_prize` enforces soft-archiving (`UPDATE prizes SET status = 'archived'`) whenever `COUNT(*) FROM draws WHERE prize_id = ? > 0`, and blocks deletion/archiving if `draw_status = 'pending_confirmation'`, so `CASCADE` is never intentionally triggered by normal application flows.
- **`draws.participant_id -> participants.id` (`ON DELETE RESTRICT`)**: Prevents deleting or clearing (`DELETE FROM participants`) any runner who has historical `draws` rows (`server.rs` catches `"FOREIGN KEY"` to return HTTP `409 Conflict`).
- **`prize_receipts.draw_id -> draws.id` (`ON DELETE RESTRICT`, `UNIQUE`)**: Enforces 1:1 receipt-to-draw mapping.
- **`draws.receipt_id` (soft reference)**: Updated to `prize_receipts.id` during `create_receipt`, without a formal SQL foreign key constraint.
- **`audit_logs.entity_id`, `stage_state`, `draw_settings`, `users`, `idempotency_keys`, `backup_history`, `schema_migrations`**: Independent tables with no SQL foreign keys.

---

## 7. Database Query Inventory

All SQL lives inside `src-tauri/src/db.rs` inside `impl Database`.

| Functional Area | Method Name (`db.rs`) | Line Range | SQL Operations & Special Clauses | Transaction? |
|---|---|---|---|---|
| **Init / Schema** | `current_schema_version` | 365–383 | `SELECT COUNT(*) FROM sqlite_master WHERE type='table' ...`; `SELECT COALESCE(MAX(version), 0) FROM schema_migrations` | No |
| **Init / Migrate** | `run_migrations` | 385–651 | `PRAGMA foreign_keys/journal_mode/synchronous/busy_timeout`; `CREATE TABLE IF NOT EXISTS` (11 tables); `CREATE INDEX IF NOT EXISTS` (12 indexes); 24 `ALTER TABLE ... ADD COLUMN`; `INSERT OR IGNORE INTO schema_migrations`; seeds `draw_settings ('default')`, 4 default `users`, 4 default `prizes`. | Implicit batch + auto-commit statements (no single wrapping txn) |
| **Participant Seed** | `seed_initial_dummy_participants_if_empty` | 653–735 | `SELECT COUNT(*) FROM participants`; `SELECT COUNT(*) FROM audit_logs WHERE action = 'INITIAL_SEED_1000'`; loop `INSERT INTO participants` (1,000 rows); `INSERT INTO audit_logs`. | **Yes** (`unchecked_transaction`) |
| **Participant Read** | `get_participants` | 737–802 | Dynamic SQL builder: `SELECT ... FROM participants WHERE 1=1` + optional `(bib_number LIKE ? OR full_name LIKE ?)`, `category = ?`, `eligibility_status = ?`, `ORDER BY bib_number ASC`, interpolated `LIMIT`/`OFFSET`. | No |
| **Participant Stats** | `get_participant_stats` | 804–825 | 4 `SELECT COUNT(*) FROM participants` queries (total, eligible, ineligible, disqualified) + `SELECT COUNT(DISTINCT participant_id) FROM draws WHERE draw_status = 'confirmed'`. | No (5 sequential queries) |
| **Categories** | `get_categories` | 827–836 | `SELECT DISTINCT category FROM participants ORDER BY category ASC`. | No |
| **Participant Write** | `insert_participant` | 838–866 | `INSERT INTO participants ...`; `INSERT INTO audit_logs` (`CREATE_PARTICIPANT`). | No |
| **Participant Write** | `update_participant` | 868–881 | `UPDATE participants SET bib_number = ?1, full_name = ?2, category = ?3, eligibility_status = ?4, updated_at = ?5 WHERE id = ?6`. | No |
| **Participant Write** | `set_participant_eligibility` | 885–893 | `UPDATE participants SET eligibility_status = ?1, updated_at = ?2 WHERE id = ?3`. | No |
| **Participant Delete** | `delete_participant` | 897–901 | `DELETE FROM participants WHERE id = ?1`. | No |
| **Participant Clear** | `clear_all_participants` | 905–915 | `DELETE FROM participants`; `INSERT INTO audit_logs` (`CLEAR_PARTICIPANTS`). | No |
| **Batch Import** | `batch_import_participants` | 917–998 | Loop per row: `SELECT id FROM participants WHERE bib_number = ?1` -> `UPDATE participants` or `INSERT INTO participants`; `INSERT INTO audit_logs` (`BATCH_IMPORT`). *(Note: relies on `COLLATE NOCASE` in `WHERE bib_number = ?1`!)* | **Yes** (`conn.transaction()`) |
| **Prize Read** | `get_prizes` | 1000–1030 | `SELECT ... COALESCE(status, 'active') ... FROM prizes ORDER BY display_order ASC, created_at ASC`. | No |
| **Prize Read (Single)** | `get_prize_by_id` | 2004–2033 | `SELECT ... FROM prizes WHERE id = ?1`. | No |
| **Prize Create** | `insert_prize` | 1032–1083 | Optional `SELECT COALESCE(MAX(display_order), -1) + 1 FROM prizes`; `INSERT INTO prizes`; `INSERT INTO audit_logs` (`CREATE_PRIZE`). | No |
| **Prize Update** | `update_prize` | 1085–1131 | `SELECT COUNT(*) FROM draws WHERE prize_id = ?1 AND draw_status = 'confirmed'`; `SELECT COALESCE(status, 'active') FROM prizes WHERE id = ?1`; `UPDATE prizes SET ...`. | **No** (read-then-update not wrapped in txn!) |
| **Prize Delete/Archive** | `delete_prize` | 1135–1181 | `SELECT COUNT(*) FROM draws WHERE prize_id = ?1 AND draw_status = 'pending_confirmation'`; `SELECT COUNT(*) FROM draws WHERE prize_id = ?1`; `UPDATE prizes SET status = 'archived'` or `DELETE FROM prizes`; `INSERT INTO audit_logs`. | No |
| **Prize Reorder** | `reorder_prizes` | 2118–2139 | Loop `UPDATE prizes SET display_order = ?1, version = version + 1, updated_at = ?2 WHERE id = ?3`; `INSERT INTO audit_logs`. | **Yes** |
| **Single / Multi Draw** | `execute_multi_draw`, `execute_secure_draw` | 1185–1329 | `SELECT name, prize_tier, remaining_quantity FROM prizes WHERE id = ?1`; `SELECT allow_multiple_wins FROM draw_settings WHERE id = 'default'`; `SELECT id, bib_number, full_name, category FROM participants WHERE eligibility_status = 'eligible' [AND id NOT IN (SELECT participant_id FROM draws WHERE draw_status = 'confirmed' AND (call_status IS NULL OR call_status != 'skipped'))] ORDER BY bib_number ASC`; OS CSPRNG (`OsRng`) picks `quantity` indices in Rust memory; loops `INSERT INTO draws` + `INSERT INTO audit_logs` (`EXECUTE_MULTI_DRAW`). *Does NOT modify `prizes.remaining_quantity`.* | **Yes** (`conn.transaction()`, serialized only by SQLite write lock/`Mutex`) |
| **Confirm Winner** | `confirm_winner` | 1331–1364 | `SELECT prize_id, bib_number_snapshot, participant_name_snapshot FROM draws WHERE id = ?1`; `UPDATE draws SET draw_status = 'confirmed', call_status = 'confirmed', confirmed_at = ?1 WHERE id = ?2 AND draw_status = 'pending_confirmation'`; **if affected > 0**: `UPDATE prizes SET remaining_quantity = MAX(0, remaining_quantity - 1) WHERE id = ?1`; `INSERT INTO audit_logs`. | **Yes** |
| **Invalidate Winner** | `invalidate_winner` | 1368–1399 | `SELECT bib_number_snapshot, participant_name_snapshot FROM draws WHERE id = ?1`; `UPDATE draws SET draw_status = 'invalidated', invalidation_reason = ?1 WHERE id = ?2`; `INSERT INTO audit_logs`. | **Yes** |
| **Call Status / Skip** | `update_winner_call_status` | 1533–1596 | `SELECT prize_id, ..., draw_status, COALESCE(call_status, 'pending_call') FROM draws WHERE id = ?1`; `UPDATE draws SET call_status = ?1, ... WHERE id = ?`; if transitioning to `'skipped'` on confirmed draw: `UPDATE prizes SET remaining_quantity = MIN(quantity, remaining_quantity + 1) WHERE id = ?1`; if transitioning from `'skipped'` back to `'confirmed'`: `UPDATE prizes SET remaining_quantity = MAX(0, remaining_quantity - 1) WHERE id = ?1`; `INSERT INTO audit_logs`. | **Yes** |
| **Draw History (JOIN)** | `get_draw_history`, `get_draw_by_id` | 1403–1448, 2035–2079 | `SELECT d.*, p.name, p.prize_tier ... FROM draws d JOIN prizes p ON d.prize_id = p.id [WHERE d.id = ?1] ORDER BY d.drawn_at DESC`. | No |
| **Receipts Read** | `get_receipts`, `get_receipt_by_id` | 1598–1635, 2081–2116 | `SELECT ... FROM prize_receipts [WHERE id = ?1] ORDER BY created_at DESC`. | No |
| **Receipt Create** | `create_receipt` | 1637–1745 | `SELECT COUNT(*) FROM prize_receipts WHERE draw_id = ?1`; `SELECT d..., p.name, p.prize_tier ... FROM draws d JOIN prizes p ON d.prize_id = p.id WHERE d.id = ?1`; `SELECT event_name FROM draw_settings WHERE id = 'default'`; `SELECT COUNT(*) FROM prize_receipts`; `INSERT INTO prize_receipts`; `UPDATE draws SET receipt_status = ?1, receipt_id = ?2, version = version + 1, updated_at = ?3 WHERE id = ?4`; `INSERT INTO audit_logs`. | **Yes** |
| **Receipt Update** | `update_receipt` | 1747–1791 | `SELECT draw_id, receipt_number FROM prize_receipts WHERE id = ?1`; `UPDATE prize_receipts SET status = ?1, notes = COALESCE(?2, notes), ... version = version + 1`; `UPDATE draws SET receipt_status = ?1, version = version + 1`; `INSERT INTO audit_logs`. | **Yes** |
| **Settings (General + Grand Prize)** | `get_settings`, `update_settings` | 1478–1530 | `SELECT ... animation_config_json FROM draw_settings WHERE id = 'default'`; `UPDATE draw_settings SET ... WHERE id = 'default'`. | No |
| **Users & Auth** | `auth_login`, `get_users`, `get_user_by_id`, `create_user`, `update_user`, `delete_user` | 1793–1972 | `SELECT ... FROM users WHERE username = ?1 COLLATE NOCASE`; `UPDATE users SET last_login_at = ?1`; CRUD queries on `users`. | No |
| **Audit Logs** | `get_audit_logs`, `record_audit_log` | 1450–1476, 1974–2002 | `SELECT ... FROM audit_logs ORDER BY created_at DESC LIMIT ?1`; `INSERT INTO audit_logs (...)`. | No |
| **Stage Prep & State** | `get_stage_public_data`, `get_stage_state`, `set_stage_state` | 2141–2224 | Calls `get_draw_history()`, reads `draw_settings`, reads eligible `participants.bib_number` (`take(240)` in Rust); `SELECT ... FROM stage_state WHERE id = 'current'`; `INSERT INTO stage_state ... ON CONFLICT(id) DO UPDATE SET ... excluded.*`. | `set_stage_state` uses txn |
| **Idempotency** | `get_idempotency`, `store_idempotency` | 2226–2258 | `SELECT status_code, response_json FROM idempotency_keys WHERE key = ?1 AND method = ?2 AND path = ?3`; `INSERT OR IGNORE INTO idempotency_keys ...`. | No |
| **Backup & Integrity** | `create_backup`, `list_backups`, `verify_integrity` | 2260–2434 | `rusqlite::backup::Backup`, `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, `SELECT COUNT(*) FROM sqlite_master`, `INSERT INTO backup_history`, `SELECT ... FROM backup_history ORDER BY created_at DESC LIMIT 50`, row counts across 7 tables. | No |

### Note on Tauri IPC Commands (`src-tauri/src/lib.rs`)
`lib.rs` still exports **28 `db_*` `#[tauri::command]` handlers** (lines 211–405) calling `state.db.*` synchronously without passing `ActorContext` (and bypassing `EventHub` broadcasts). Verified via frontend grep: the React frontend no longer invokes any `db_*` commands—only `projector_*` (4 commands) and `server_*` (4 commands).

---

## 8. Existing API Contract (`src-tauri/src/server.rs`)

All HTTP handlers use JSON bodies/responses (error format: `{ "error": string, "status": number }`), CORS `Allow-Origin: Any` + `Allow-Headers: Any`, optional `X-Idempotency-Key` header on mutations, and `Authorization: Bearer <token>` on authenticated routes.

| Method & Route | Auth / Roles | Request Body / Query | Response Structure & Status | DB Tables Touched | Error Mapping |
|---|---|---|---|---|---|
| `GET /api/health` | Public | `—` | `200`: `{ status, server_time, started_at, uptime_seconds, bind_host, port, lan_ips, urls, revision, connected_clients, connected_clients_count, database: { ok, integrity_check, foreign_key_violations, schema_version, *_count }, latest_backup }` | Reads all count tables, `schema_migrations`, `backup_history` | `500` on DB error |
| `GET /api/network-info` | Public | `—` | `200`: `{ bind_host, port, lan_ips, urls }` | None | `—` |
| `POST /api/auth/login` | Public | `{ username, password }` | `200`: `{ user: UserRecord, token, login_at }` | `users` (R/W `last_login_at`), `audit_logs` (W) | `401` invalid credentials / inactive, `500` signer error |
| `GET /api/auth/me` | Authenticated (any active role) | `—` | `200`: `{ user: UserRecord }` | `users` (R) | `401`/`403` |
| `POST /api/auth/logout` | Optional Auth | `—` | `200`: `{ ok: true }` | `audit_logs` (W if valid token) | Never fails |
| `GET /api/stage/state` | Public | `—` | `200`: `{ payload, revision, updated_at }` (`null`/`0`/`null` if empty) | `stage_state` (R) | `500` |
| `POST /api/stage/state` | `crm_operator` | `{ payload }` or raw payload JSON | `200`: `{ ok: true, revision, updated_at }` + emits WS `stage.state_updated` | `stage_state` (R/W) | `400`, `401`, `403`, `500` |
| `GET /api/stage/public-data` | Public | `—` | `200`: `{ confirmed_winners, eligible_pool_count, sample_bibs }` | `draws`, `prizes`, `draw_settings`, `participants` (all R) | `500` |
| `GET /api/prizes/active` | Public | `—` | `200`: `PrizeRecord[]` (excludes `status === 'archived'`) | `prizes` (R) | `500` |
| `GET /api/participants` | `crm_operator` | `?search&category&eligibility&limit&offset` | `200`: `ParticipantRecord[]` | `participants` (R) | `401`, `403`, `500` |
| `GET /api/participants/stats` | `crm_operator` | `—` | `200`: `{ total, eligible, ineligible, disqualified, winners_count }` | `participants`, `draws` (R) | `401`, `403`, `500` |
| `GET /api/participants/categories` | `crm_operator` | `—` | `200`: `string[]` | `participants` (R) | `401`, `403`, `500` |
| `POST /api/participants` | `crm_operator` | `ParticipantInput` (`X-Idempotency-Key` supported) | `201`: `ParticipantRecord` + WS `participant.updated` | `idempotency_keys`, `participants`, `audit_logs` | `409` if `"UNIQUE"`, `400` |
| `POST /api/participants/batch-import` | `crm_operator` | `{ participants: ParticipantInput[], on_duplicate_update?: bool }` (`X-Idempotency-Key`) | `200`: `ImportResult` + WS `participant.updated` | `idempotency_keys`, `participants`, `audit_logs` | `400`, `401`, `403` |
| `PUT /api/participants/{id}` | `crm_operator` | `ParticipantInput` | `200`: `{ ok: true }` + WS `participant.updated` | `participants`, `audit_logs` | `404`, `400` *(Note: duplicate bib returns 400 here, not 409)* |
| `PATCH /api/participants/{id}/eligibility` | `crm_operator` | `{ status }` | `200`: `{ ok: true }` + WS `participant.updated` | `participants`, `audit_logs` | `404`, `400` |
| `DELETE /api/participants/{id}` | `crm_operator` | `—` | `200`: `{ ok: true }` + WS `participant.updated` | `participants`, `audit_logs` | `409` if `"FOREIGN KEY"`, `404`, `400` |
| `DELETE /api/participants` | `crm_operator` | `—` | `200`: `{ deleted_count }` + WS `participant.updated` | `participants`, `audit_logs` | `409` if `"FOREIGN KEY"`, `400` |
| `GET /api/prizes` | Public *(Note: unauthenticated in `server.rs:890` even though `storage.ts` prefers `/api/prizes/active` when logged out)* | `—` | `200`: `PrizeRecord[]` (includes archived) | `prizes` (R) | `500` |
| `POST /api/prizes` | `crm_operator` | `PrizeInput` (`X-Idempotency-Key`) | `201`: `PrizeRecord` + WS `prize.updated` | `idempotency_keys`, `prizes`, `audit_logs` | `400`, `401`, `403` |
| `POST /api/prizes/reorder` | `crm_operator` | `{ ordered_ids: string[] }` | `200`: `PrizeRecord[]` + WS `prize.updated` | `prizes`, `audit_logs` | `401`, `403`, `500` |
| `PUT /api/prizes/{id}` | `crm_operator` | `PrizeInput` | `200`: `{ ok: true, prize }` + WS `prize.updated` | `prizes`, `draws` (R), `audit_logs` | `404`, `400` |
| `DELETE /api/prizes/{id}` | `crm_operator` | `—` | `200`: `{ ok: true, outcome: 'deleted'\|'archived', prizeId, prizeName, preservedDrawsCount }` + WS `prize.updated` | `prizes`, `draws` (R), `audit_logs` | `404`, `409` |
| `GET /api/draws` | `crm_operator`, `calling_officer`, `receipt_officer`, `overview_viewer` | `?scope=receipt_eligible` | `200`: `DrawRecordData[]` (auto-filtered to `draw_status == 'confirmed'` for `receipt_officer`, `overview_viewer`, or `scope=receipt_eligible`) | `draws` JOIN `prizes` (R) | `401`, `403`, `500` |
| `POST /api/draws/execute` | `crm_operator` | `{ prize_id, quantity?: usize }` (`X-Idempotency-Key`) | `201`: `DrawRecordData[]` + WS `winner.created` (×N) + WS `draw.completed` | `idempotency_keys`, `prizes`, `draw_settings`, `participants`, `draws`, `audit_logs` | `400`, `401`, `403` |
| `POST /api/draws/{id}/confirm` | `crm_operator` | `—` (`X-Idempotency-Key`) | `200`: `{ ok, draw }` + WS `winner.confirmed`, `prize.updated`, `draw.completed` | `idempotency_keys`, `draws`, `prizes`, `audit_logs` | `400`, `401`, `403` |
| `POST /api/draws/{id}/invalidate` | `crm_operator` | `{ reason }` (`X-Idempotency-Key`) | `200`: `{ ok, draw }` + WS `winner.invalidated`, `draw.completed` | `idempotency_keys`, `draws`, `prizes` (on readback), `audit_logs` | `400`, `401`, `403` |
| `PATCH /api/draws/{id}/call-status` | `crm_operator`, `calling_officer` | `{ status, notes?, skip_reason? }` (`X-Idempotency-Key`) | `200`: `{ ok, draw }` + WS `winner.called\|confirmed\|skipped`, optional `prize.updated` | `idempotency_keys`, `draws`, `prizes`, `audit_logs` | `400`, `404`, `401`, `403` |
| `GET /api/receipts` | `crm_operator`, `receipt_officer` | `—` | `200`: `PrizeReceiptRecord[]` | `prize_receipts` (R) | `401`, `403`, `500` |
| `POST /api/receipts` | `crm_operator`, `receipt_officer` | `PrizeReceiptInput` (`X-Idempotency-Key`) | `201`: `PrizeReceiptRecord` + WS `receipt.created` + (`receipt.issued`\|`receipt.handed_over`) | `idempotency_keys`, `prize_receipts`, `draws`, `prizes`, `draw_settings`, `audit_logs` | `409` duplicate, `404`, `400` |
| `PATCH /api/receipts/{id}` | `crm_operator`, `receipt_officer` | `{ status, notes?, recipient_signature?, authorized_staff_signature? }` (`X-Idempotency-Key`) | `200`: `{ ok, receipt }` + WS `receipt.issued\|handed_over` | `idempotency_keys`, `prize_receipts`, `draws`, `audit_logs` | `404`, `400` |
| `GET /api/settings` | Public | `—` | `200`: `DrawSettingsRecord` (includes `animation_config_json`) | `draw_settings` (R) | `500` |
| `PUT /api/settings` | `crm_operator` | `DrawSettingsRecord` | `200`: `{ ok }` + WS `settings.updated` | `draw_settings` (W), `audit_logs` | `400`, `401`, `403` |
| `GET /api/users` | `crm_operator` | `—` | `200`: `UserRecord[]` | `users` (R) | `401`, `403`, `500` |
| `POST /api/users` | `crm_operator` | `UserInput` | `201`: `UserRecord` + WS `users.updated` | `users`, `audit_logs` | `409` (`"already taken"`), `400` |
| `PUT /api/users/{id}` | `crm_operator` | `UserInput` | `200`: `{ ok: true }` + WS `users.updated` | `users`, `audit_logs` | `404`, `400` |
| `DELETE /api/users/{id}` | `crm_operator` | `—` | `200`: `{ ok: true }` + WS `users.updated` | `users`, `audit_logs` | `400` self-delete, `404` |
| `GET /api/audit-logs` | `crm_operator` | `?limit=150` (clamped `1..500`) | `200`: `AuditLogRecord[]` | `audit_logs` (R) | `401`, `403`, `500` |
| `GET /api/backups` | `crm_operator` | `—` | `200`: `BackupRecord[]` (last 50) | `backup_history` (R) | `401`, `403`, `500` |
| `POST /api/backups` | `crm_operator` | Optional JSON | `200`: `BackupRecord` | Creates snapshot, `backup_history` (W), `audit_logs` | `401`, `403`, `500` |
| `GET /api/system/integrity` | `crm_operator` | `—` | `200`: `IntegrityReport` | Metadata/pragmas + table counts | `401`, `403`, `500` |
| `GET /*` fallback | Public | URI path | Serves static file from `static_dir` or Tauri `embedded_resolver`; blocks `.sqlite`, `-wal`, `-shm`, `.db`, `backups/`, `.server_secret`, `..` (`403`). Returns `404` JSON on unmatched `/api/*`. | None | `403`, `404` |

---

## 9. Existing WebSocket Contract (`/ws`)

- **Connection URL:** `ws://<host>:<port>/ws?token=<jwt_like>&role=<role>&device_name=<label>&client_id=<optional>` (`server.rs:1716-1756`).
- **Role Verification Rule:**
  - Unauthenticated or invalid/expired tokens are downgraded strictly to **`projector`** (read-only).
  - Valid HMAC-SHA256 Bearer token resolves `user.role` from DB (`crm_operator`, `calling_officer`, `receipt_officer`, `overview_viewer`).
- **Server-to-Client Envelope (`RealtimeEvent` in `events.rs:10-19`):**
  ```json
  {
    "event": "<event_name>",
    "event_id": "<uuid-v4>",
    "revision": 42,
    "timestamp": "2026-11-16T02:13:38.219Z",
    "actor": "operator",
    "data": { ... }
  }
  ```
- **Initial Handshake Packet:** Upon socket upgrade, server emits `connection.welcome` directly to the new socket (`data: { client_id, role, stage_state, stage_revision, connected_clients_count }`) and broadcasts `clients.updated` to everyone.

### Server-Emitted Events
| Event Name | Trigger | Payload `data` Structure | Client Consumers |
|---|---|---|---|
| `connection.welcome` | Socket upgrade | `{ client_id, role, stage_state, stage_revision, connected_clients_count }` | `realtimeClient.ts` (tracks `clientId`), `stageLanBridge.ts` (hydrates stage + replies `stage.pong`) |
| `clients.updated` | Client connect / disconnect | `{ connected_clients: ConnectedClientInfo[] }` | `CentralServerStatusCard.tsx` |
| `stage.state_updated` | `POST /api/stage/state` | `{ payload, revision, updated_at }` | `stageLanBridge.ts` (Projector), `ResultsOverviewBoardPage.tsx` |
| `participant.updated` | Participant CRUD / eligibility / clear / batch import | `{ action, participant? \| participant_id? \| count? \| result? }` | `App.tsx`, `ParticipantsPage.tsx`, `ResultsOverviewBoardPage.tsx` |
| `prize.updated` | Prize CRUD / archive / reorder / confirm / skip | `{ action, prize? \| prize_id?, prizes: PrizeRecord[] }` | `stageLanBridge.ts` -> `BcaStageDisplay` (`prizes.ack`), `WinnersAndSettingsPage`, `WinnerCallingDeskPage`, `ResultsOverviewBoardPage` |
| `winner.created` | `POST /api/draws/execute` (once per batch item) | `{ draw: DrawRecordData }` | `WinnerCallingDeskPage`, `ResultsOverviewBoardPage` |
| `winner.confirmed` | `POST /api/draws/{id}/confirm` OR `PATCH /call-status` (`confirmed`) | `{ draw_id, draw, call_status? }` | `App.tsx`, `CentralServerStatusCard`, `WinnerCallingDeskPage`, `PrizeReceiptManagementPage`, `ResultsOverviewBoardPage` |
| `winner.invalidated` | `POST /api/draws/{id}/invalidate` | `{ draw_id, reason, draw }` | `App.tsx`, `WinnerCallingDeskPage`, `ResultsOverviewBoardPage` |
| `winner.called` | `PATCH /api/draws/{id}/call-status` (`called` / `pending_call`) | `{ draw_id, call_status, draw }` | `WinnerCallingDeskPage`, `ResultsOverviewBoardPage` |
| `winner.skipped` | `PATCH /api/draws/{id}/call-status` (`skipped`) | `{ draw_id, call_status: "skipped", draw }` | `WinnerCallingDeskPage`, `PrizeReceiptManagementPage`, `ResultsOverviewBoardPage` |
| `draw.completed` | Draw execute / confirm / invalidate | `{ prize_id?, draws? \| draw_id?, status?, draw? }` | `App.tsx`, `WinnerCallingDeskPage`, `ResultsOverviewBoardPage` |
| `receipt.created` | `POST /api/receipts` | `{ receipt: PrizeReceiptRecord }` | `CentralServerStatusCard`, `PrizeReceiptManagementPage`, `ResultsOverviewBoardPage` |
| `receipt.issued` | `POST /api/receipts` (`issued`) or `PATCH` (`issued`) | `{ receipt_id?, receipt }` | `PrizeReceiptManagementPage`, `ResultsOverviewBoardPage` |
| `receipt.handed_over` | `POST /api/receipts` (`handed_over`) or `PATCH` (`handed_over`) | `{ receipt_id?, receipt }` | `CentralServerStatusCard`, `PrizeReceiptManagementPage`, `ResultsOverviewBoardPage` |
| `settings.updated` | `PUT /api/settings` | `{ settings: DrawSettingsRecord }` | `stageLanBridge.ts`, `ResultsOverviewBoardPage` |
| `users.updated` | `POST`/`PUT`/`DELETE /api/users` | `{ action, user_id }` | `UserManagementPage` |
| `stage.ping` | Relayed from authenticated `crm_operator` WS message | Arbitrary JSON `data` | `stageLanBridge.ts` (Projector) |
| `stage.pong` | Relayed from any WS client | Arbitrary JSON `data` (e.g. `{ timestamp }`) | `stageLanBridge.ts` (Operator connection badge) |
| `prizes.ack` | Relayed from any WS client (`BcaStageDisplay`) | `{ revision, activeCount }` | `stageLanBridge.ts` (Operator `PROJECTOR SYNCED` badge) |

### Client-Sent WS Frames (`{ "type": string, "data": any }`)
- `ping` (every `15s` from `realtimeClient`): calls `hub.touch_client()` without broadcasting.
- `stage.ping`: **only relayed** if `role == "crm_operator"`.
- `stage.pong` & `prizes.ack`: relayed verbatim to `EventHub` subscribers. *(Wait note: `stage.pong` / `prizes.ack` do not restrict sender role so projector role can reply.)*

---

## 10. SQLite-to-MySQL Compatibility Assessment

### A. Data Type & Column Sizing Mapping
1. **`AUTOINCREMENT` Behavior:** None of the 11 tables currently use `AUTOINCREMENT` integers—all application primary keys (`participants`, `prizes`, `draws`, `prize_receipts`, `users`, `audit_logs`, `backup_history`) are **UUID v4 strings (`CHAR(36)` / `VARCHAR(36)`)** generated in Rust (`Uuid::new_v4()`), and `schema_migrations.version` uses explicit integer version literals (`1`, `2`).
   - *Gap:* `create_receipt` generates sequential `REC-2026-{:04}` using `SELECT COUNT(*) FROM prize_receipts` (`db.rs:1671`), which is non-atomic without a table/sequence lock. Introducing an `AUTO_INCREMENT` MySQL receipt sequence table or `SELECT COALESCE(MAX(...)) FOR UPDATE` will eliminate collisions under concurrency.
2. **Large JSON & Base64 Columns (`TEXT` 64 KB Limit Hazard):**
   - Observed live byte sizes prove `TEXT` (65,535 bytes) is **too small** for:
     - `stage_state.payload_json`: **318,475 B** -> MUST use **`LONGTEXT`** (or `JSON`, though `LONGTEXT` avoids key-reordering & parses faster when deserialized via `serde_json` in Rust/frontend).
     - `prizes.image_path`: **155,710 B** -> MUST use **`MEDIUMTEXT`** (up to 16 MB) or **`LONGTEXT`**.
     - `idempotency_keys.response_json`: **156,176 B** -> MUST use **`LONGTEXT`**.
     - `prize_receipts.recipient_signature` & `authorized_staff_signature`: Canvas/base64 signatures can easily exceed `VARCHAR(255)` or `64 KB` -> MUST use **`MEDIUMTEXT`**.
     - `draw_settings.animation_config_json` (`3,149 B`, growing): Use **`MEDIUMTEXT`** or **`JSON`**.
3. **`TEXT` vs `VARCHAR` Indexing & Primary/Unique Keys:**
   - MySQL **cannot** create a `PRIMARY KEY` or `UNIQUE` index on `TEXT`/`BLOB` without a prefix length.
   - All IDs (`id VARCHAR(64)` or `CHAR(36)`), `participants.bib_number VARCHAR(64)`, `participants.category VARCHAR(128)`, `participants.eligibility_status VARCHAR(32)`, `users.username VARCHAR(128)`, `users.role VARCHAR(64)`, `prize_receipts.receipt_number VARCHAR(64)`, `draws.draw_status VARCHAR(32)`, `idempotency_keys.key VARCHAR(128)` **must be `VARCHAR(...)`**, NOT `TEXT`.
   - Under `utf8mb4` (4 bytes/char), keep indexed `VARCHAR` columns `<= 191` chars (`191 × 4 = 764 <= 767` / `3072` bytes InnoDB limit) — all IDs (`36`), bibs (`<= 64`), usernames (`<= 128`), receipt numbers (`<= 64`) fit comfortably.
4. **Boolean Values:**
   - SQLite stores `INTEGER` `0`/`1` (`allow_multiple_wins`, `sound_enabled`, `is_active`).
   - Map cleanly to **`TINYINT(1) NOT NULL DEFAULT ...`** (or `BOOLEAN`) in MySQL; read/write `bool` directly via `sqlx` (`bool` <-> `TINYINT(1)`).
5. **Date and Timestamp Storage:**
   - Currently stored as ISO 8601 RFC 3339 strings with nanoseconds & `+00:00` offset from `Utc::now().to_rfc3339()` (e.g. `'2026-11-16T02:13:38.219599700+00:00'`, up to ~35 chars).
   - **Important:** Existing SQLite records mix fractional digit lengths and `ORDER BY drawn_at DESC` / `created_at DESC` expects chronological string ordering.
   - *Recommendation:* Either keep UTC RFC 3339 `VARCHAR(40)` (using `SecondsFormat::Millis` / fixed-width zero-padded `.000Z` for strict lexicographical sorting + zero API format drift) **OR** use MySQL **`DATETIME(6)`** and format back to RFC 3339 (`SecondsFormat::Nanos`/`Millis`, `+00:00` / `Z`) in Rust serialization so the JSON contract for existing frontend code remains 100% identical! Notice `prize_receipts.handover_date` can receive arbitrary user input (`Option<String>`), so storing `handover_date` as `VARCHAR(64)` avoids `DATETIME` parse errors on legacy/custom date strings.
6. **Case Sensitivity & Collations (`COLLATE NOCASE`):**
   - `participants.bib_number` and `users.username` specify **`UNIQUE COLLATE NOCASE`**, and `auth_login` uses `WHERE username = ?1 COLLATE NOCASE`.
   - In MySQL 8.0+, default charset/collation **`utf8mb4` / `utf8mb4_0900_ai_ci`** (or `utf8mb4_unicode_ci`) is **already case-insensitive (`_ci`)**! Therefore `'operator'`, `'OPERATOR'`, `'bib01'`, `'BIB01'` match cleanly. However, explicitly specify `COLLATE utf8mb4_unicode_ci` on `participants.bib_number` and `users.username` so behavior is deterministic regardless of MySQL server default (`_cs` / `_bin`).
   - Beware: MySQL `VARCHAR` comparisons with `utf8mb4_0900_ai_ci` are **trailing-space sensitive** (`NO PAD`), unlike legacy `utf8mb4_unicode_ci` (`PAD SPACE`); `db.rs` trims inputs in `create_user`/`batch_import_participants` and should trim `bib_number`/`username` consistently in `insert_participant`/`update_participant`/`auth_login`.

### B. SQL Syntax Differences Requiring Rewrites
| SQLite Syntax in `db.rs` | Lines | MySQL 8 Equivalent Required |
|---|---|---|
| `MAX(0, remaining_quantity - 1)` | 1349, 1577 | **`GREATEST(0, CAST(remaining_quantity AS SIGNED) - 1)`** *(Important: unsigned subtraction vs signed check, also use `INT` signed type!)* |
| `MIN(quantity, remaining_quantity + 1)` | 1571 | **`LEAST(quantity, remaining_quantity + 1)`** |
| `INSERT OR IGNORE INTO schema_migrations ...` / `idempotency_keys` | 573, 577, 2252 | **`INSERT IGNORE INTO ...`** |
| `INSERT INTO stage_state ... ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, ...` | 2212–2214 | **`INSERT INTO stage_state (id, payload_json, revision, updated_at) VALUES ('current', ?, ?, ?) ON DUPLICATE KEY UPDATE payload_json = VALUES(payload_json), revision = stage_state.revision + 1, updated_at = VALUES(updated_at)`** *(or MySQL 8.0.20+ `AS new_row` alias syntax to avoid `VALUES()` deprecation warning)* |
| `?1, ?2, ...` positional numbered parameters (`rusqlite`) | Throughout `db.rs` | **`?`** positional placeholders (`sqlx::MySql` binds sequentially in order of `?` appearance — watch queries that reuse `?7` twice like `VALUES (..., ?7, ?7)`!) |
| `SELECT COUNT(*) FROM sqlite_master ...` | 369, 2307 | **`SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?`** |
| `PRAGMA foreign_keys / journal_mode / busy_timeout / integrity_check / foreign_key_check` | 389–392, 2287, 2387, 2391 | **`SET SESSION innodb_lock_wait_timeout = ...`** / InnoDB native FKs / `SELECT 1` + `CHECK TABLE ...` or `information_schema` checks |
| `ALTER TABLE ... ADD COLUMN` ignoring duplicate-column errors (`let _ = conn.execute(...)`) | 546–569 | MySQL 8 does **not** support `ADD COLUMN IF NOT EXISTS` directly (unlike MariaDB). Must check `information_schema.COLUMNS` before `ALTER TABLE` or use versioned migrations gated by `schema_migrations`! |
| `rusqlite::Error::QueryReturnedNoRows` | 1969, 2030, ... | `sqlx::Error::RowNotFound` (or `.fetch_optional(&pool)`) |
| Substring error checks `e.contains("UNIQUE")`, `e.contains("FOREIGN KEY")` | `server.rs:675,784,816`, `db.rs:1893` | Inspect structured MySQL database error codes (`1062` `ER_DUP_ENTRY`, `1451` / `1452` FK errors) inside a typed `DbError` enum (`UniqueViolation`, `ForeignKeyViolation`, `NotFound`, `Validation`, `Internal`). |
| `db.rs` dynamic `LIMIT {lim} OFFSET {off}` | 776–778 | Bind `LIMIT ? OFFSET ?` as `u64`/`i64` parameters (`sqlx` requires `LIMIT` without `OFFSET` unless `LIMIT` is present, which matches lines 775–780). |

### C. Concurrency, Transactions & Duplicate Winner / Stock Race Conditions (HIGH RISK)

Moving from a single-process `Mutex<rusqlite::Connection>` to a multi-connection MySQL pool exposes **4 real concurrency hazards** in the existing SQL logic:

1. **Over-Drawing Pending Stock in `execute_multi_draw` (`db.rs:1185-1324`):**
   - Currently, `execute_multi_draw` checks `prizes.remaining_quantity >= quantity`, inserts `'pending_confirmation'` rows into `draws`, and **does NOT decrement or reserve `remaining_quantity`** (`confirm_winner` decrements it later!).
   - Under concurrent `POST /api/draws/execute` requests across multiple Axum threads (e.g., two operators clicking Draw simultaneously, or rapid retries without idempotency key): two MySQL transactions can simultaneously read `remaining_quantity = 1` and BOTH succeed cleanly, leaving 2 pending winners for a 1-stock prize!
   - **Fix in MySQL:** Start transaction -> **`SELECT name, prize_tier, quantity, remaining_quantity FROM prizes WHERE id = ? FOR UPDATE`** AND query active pending count (`SELECT COUNT(*) FROM draws WHERE prize_id = ? AND draw_status = 'pending_confirmation' FOR UPDATE`) ensuring `remaining_quantity - pending_count >= quantity` (or check `allow_pending` rules cleanly under the `prizes` `FOR UPDATE` row lock)! Locking the `prizes` row with `FOR UPDATE` strictly serializes concurrent draws on that prize while allowing other tables/endpoints to run concurrently!

2. **Duplicate Winner Selection Under `!allow_multiple_wins` (`db.rs:1216-1218`):**
   - Currently, `execute_multi_draw` reads the candidate pool with a plain `SELECT` (`NOT IN (... draw_status = 'confirmed' ...)`). Two concurrent draws on *different* prizes with `!allow_multiple_wins` could both select the same runner before either confirms.
   - **Fix in MySQL:** Exclude both `draw_status = 'confirmed'` (not skipped) AND active `draw_status = 'pending_confirmation'` if business rules require strict mutual exclusion, AND acquire an advisory/row lock or lock `draw_settings WHERE id = 'default' FOR UPDATE` (or serialize `execute_multi_draw` transactions in `Database` / via `GET_LOCK('gbd_draw', 10)`).

3. **Non-Atomic Prize Confirm & Skip Restoration (`confirm_winner`, `update_winner_call_status`):**
   - `confirm_winner` (`db.rs:1349`) uses `GREATEST(0, remaining_quantity - 1)` without checking `remaining_quantity > 0`. Locking `prizes` with `SELECT ... FOR UPDATE` and verifying `remaining_quantity > 0` prevents negative or inconsistent stock.
   - `update_winner_call_status` (`db.rs:1568-1580`) toggles stock up/down (`skipped` vs `confirmed`). In MySQL InnoDB without `Mutex<Connection>`, two simultaneous `PATCH /call-status` calls must lock BOTH the `draws` row (`SELECT ... FROM draws WHERE id = ? FOR UPDATE`) AND the parent `prizes` row (`SELECT ... FROM prizes WHERE id = ? FOR UPDATE`) in deterministic order (**always lock `prizes` before `draws`, or `draws` before `prizes` consistently across every method to avoid MySQL Error 1213 Deadlocks!**).

4. **Concurrent `receipt_number` Collision (`create_receipt`, `db.rs:1671`) & `stage_state` Revision Drift (`set_stage_state`, `db.rs:2199`):**
   - `COUNT(*) + 1` on `prize_receipts` is not safe under `READ COMMITTED` / `REPEATABLE READ` gap behavior without locking. Using a `receipt_sequences` row (`UPDATE ... SET next_val = LAST_INSERT_ID(next_val + 1)` or `AUTO_INCREMENT` ID formatting `REC-2026-{seq:04}`) guarantees zero duplicate receipt numbers.
   - `set_stage_state` reads `prev_rev` then writes `prev_rev + 1` in `ON DUPLICATE KEY UPDATE`: use atomic `revision = stage_state.revision + 1` directly inside SQL `ON DUPLICATE KEY UPDATE` and read back with `SELECT revision, updated_at`.

5. **Tauri Standalone + Multi-Server Split-Brain Risk:**
   - If MySQL runs as a shared network DB server and both `grand-bib-draw.exe` and `central_server.exe` connect simultaneously, note that `EventHub` (`events.rs`) and `idempotency` are **per-process in memory** for WebSockets! Keep **only ONE Central Server HTTP/WS instance** running per event (or add DB-backed/Redis pub-sub if ever multi-host).

---

## 11. Data Migration Requirements

To migrate existing production/rehearsal data cleanly from SQLite (`C:\Users\zeusd\AppData\Roaming\com.drawing.app\grand_bib_draw.sqlite`) to MySQL without loss:

1. **Safe Consistent SQLite Extraction (Handling WAL Mode):**
   - **Verified Hazard:** Live SQLite keeps ~3.64 MB of committed data inside `grand_bib_draw.sqlite-wal`.
   - The migration tool MUST either connect when `grand-bib-draw.exe` / `central_server.exe` are stopped (or checkpoint via `PRAGMA wal_checkpoint(TRUNCATE)`) OR read via SQLite connection (`sqlite3` / `rusqlite::backup::Backup`) so `-wal` frames are merged cleanly!
2. **Topological Insertion Order (Respecting Foreign Keys):**
   1. `schema_migrations` (`version`, `name`, `applied_at`)
   2. `draw_settings` (single `'default'` row, including 3+ KB `animation_config_json` with `grandPrizeExperience`)
   3. `users` (all 4 accounts preserving existing `id`, `password_hash`, `salt`, `role`, `is_active`)
   4. `participants` (1,000+ rows, preserving exact zero-padded `bib_number` strings like `'000001'`–`'001000'`)
   5. `prizes` (including archived prizes, `remaining_quantity`, and 155 KB base64 `image_path` blobs)
   6. `draws` (referencing `prizes.id` and `participants.id`; preserve `draw_batch_id`, `batch_index`, `batch_total`, `call_status`, `receipt_status`)
   7. `prize_receipts` (referencing `draws.id`; preserve `receipt_number`, `recipient_id_card`, signatures)
   8. `stage_state`, `audit_logs`, `idempotency_keys`, `backup_history`
3. **Post-Migration Verification Checks:**
   - Row-count parity check across all 11 tables (`participants == 1000`, `draws == 5`, `prizes == 5`, `prize_receipts == 1`, `users == 4`, `audit_logs == 43`, etc.).
   - Leading-zero bib preservation spot check (`MIN(bib_number)` = `'000001'`, `LENGTH` intact).
   - JSON & Base64 integrity check (`JSON_VALID(animation_config_json)`, byte length of `stage_state.payload_json` & `prizes.image_path` matches SQLite).
   - Foreign key integrity (`draws -> prizes`, `draws -> participants`, `prize_receipts -> draws`) + verify `max_allowed_packet` on MySQL server is >= `16M` (recommended `64M` in `my.ini` because `stage_state.payload_json` + batch participant imports with 1,000+ rows or multiple base64 prize images can easily exceed MySQL's older 4 MB/16 MB packet thresholds).

---

## 12. Security and Configuration Requirements

1. **MySQL Connection Configuration (Never Hardcode Credentials):**
   - Replace `--db` / `GBD_DB_PATH` with:
     - `--database-url` / `DATABASE_URL` (e.g. `mysql://gbd_app:<password>@127.0.0.1:3306/grand_bib_draw?ssl-mode=PREFERRED`), **OR** split env vars/config file (`GBD_MYSQL_HOST`, `GBD_MYSQL_PORT`, `GBD_MYSQL_USER`, `GBD_MYSQL_PASSWORD`, `GBD_MYSQL_DATABASE`, `GBD_MYSQL_POOL_SIZE`).
   - Persist desktop host configuration cleanly in `%APPDATA%\com.drawing.app\server_config.json` (and support `.env` / OS env vars), ensuring passwords are **never** returned in `GET /api/health`, `GET /api/network-info`, stdout startup JSON, or `server_get_status` IPC payloads!
2. **Least-Privilege MySQL Account:**
   - Application user (`gbd_app`) should be granted only `SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX` on the `grand_bib_draw` schema (or separate read/write runtime user without DDL in strict production).
3. **Authentication & Password Hashing Audit (`db.rs:23-29`):**
   - *Verified Finding:* Passwords currently use **single-pass unsalted-iterations SHA-256** (`SHA256(salt + password + salt)`). Preserve verification support for existing 64-char hex hashes during MySQL migration so the 4 existing users keep working immediately, and optionally plan an `argon2`/`bcrypt` upgrade path on next login cleanly as a separate enhancement.
4. **Secret Management (`.server_secret`):**
   - `TokenSigner` reads/writes `.server_secret` inside `db_path.parent()` (`central_server.rs:78-82`) and `app_data_dir` (`lib.rs:635`). When `db_path` disappears for MySQL, relocate `.server_secret` explicitly to `--data-dir` / `%APPDATA%\com.drawing.app\.server_secret` (keep `static_or_spa_handler` blocking `.server_secret`, `.env`, `*.sql`, `server_config.json` with HTTP `403`).
5. **Backup & Idempotency Hygiene:**
   - Add MySQL backup implementation (e.g., shelling out to `mysqldump --single-transaction --routines --triggers` into `backup_dir` or pure-Rust SQL/JSON snapshot exporter if `mysqldump.exe` isn't guaranteed on host PATH) so `/api/backups`, startup/periodic backups, and `CentralServerStatusCard.tsx` continue functioning seamlessly.
   - Add scheduled pruning of `idempotency_keys` older than e.g. `24 hours` to avoid unbounded growth of 156 KB+ JSON payloads in MySQL.

---

## 13. Executable Build and Deployment Requirements

### Current Build & Packaging Inspection (`Cargo.toml`, `tauri.conf.json`, `DEPLOYMENT_CHECKLIST.md`)
- **`central_server.exe` Build Command:**
  - Debug: `cargo build --manifest-path src-tauri/Cargo.toml --bin central_server` -> `src-tauri/target/debug/central_server.exe` (verified in `tests/test_central_server_multi_device.mjs`).
  - Release: `cargo build --manifest-path src-tauri/Cargo.toml --release --bin central_server` -> `src-tauri/target/release/central_server.exe` (currently **5,188,096 bytes**, zero external SQLite DLL required because `rusqlite` uses `features = ["bundled"]`).
- **Desktop Bundle Build Command:**
  - `npm run build` (`tsc -b && vite build` -> outputs `dist/`) followed by `npm run tauri:build` -> produces `grand-bib-draw.exe` (`31,406,592` bytes in `target/release`) + MSI/NSIS installers (`src-tauri/target/release/bundle/{msi,nsis}/`).
- **Installed Runtime Verified at `C:\Users\zeusd\AppData\Local\BCA x Citraland Marathon 2026\`:**
  - Contains `grand-bib-draw.exe` (`31,404,544` B), `central_server.exe` (`5,188,096` B), `uninstall.exe`. *(Note: `tauri.conf.json` has no `externalBin` entry, so `central_server.exe` in the install folder appears manually deployed alongside `grand-bib-draw.exe`.)*
- **Windows Service / Startup:** None verified in workspace (`central_server.rs` is a foreground console executable expecting Ctrl+C, pausing for `"Press Enter to exit..."` if launched without CLI args on double-click via `wait_if_interactive()`).
- **Logging & Errors:** Desktop debug mode attaches `tauri_plugin_log` (`LevelFilter::Info`), release desktop uses `windows_subsystem = "windows"`, and `central_server.exe` logs startup JSON to `stdout` and human-readable status/errors to `stderr`.

### Changes Needed to Rebuild `central_server.exe` with MySQL Support
1. **Recommended Crate (`Cargo.toml`):**
   - Add `sqlx = { version = "0.8", features = ["mysql", "runtime-tokio", "tls-rustls", "chrono", "uuid", "json"] }` (or `mysql_async`).
   - **Critical Windows Packaging Reason:** Prefer **`tls-rustls`** (pure Rust TLS) rather than OpenSSL/`native-tls` or C `mysqlclient` (`libmysqlclient.dll` / `diesel` C FFI). A pure-Rust driver compiles cleanly into standalone `central_server.exe` and `grand-bib-draw.exe` with **zero C toolchain or external `.dll` distribution issues** on target Windows 10/11 event laptops!
   - Decide whether to remove `rusqlite` after cutover or temporarily retain an optional `--import-sqlite` / feature flag during Phase 2 migration verification.
2. **System Dependencies Required at Runtime:**
   - A reachable **MySQL 8.0+ / MariaDB** server instance (local Windows Service `MySQL80` or LAN DB host) with `grand_bib_draw` schema created (or auto-initialized on startup if privileges allow) and `max_allowed_packet >= 64M`.
   - Optional: `mysqldump.exe` on `PATH` (or configured via `GBD_MYSQLDUMP_PATH`) if backup snapshots use `mysqldump`, **OR** implement a pure-Rust JSON/SQL logical backup inside `db.rs` so `central_server.exe` has zero dependency on external MySQL CLI tools!
3. **Working Directory & Static Assets:**
   - Keep `resolve_default_static_dir()` behavior unchanged so `central_server.exe` continues serving `dist/` / `frontend-dist/` Web UI over LAN regardless of CWD if placed alongside or in build folder.
   - Keep `--non-interactive` / CLI flag startup JSON contract on `stdout` intact so `tests/test_central_server_multi_device.mjs` and `tests/test_prize_winner_overview.mjs` can spawn and verify the MySQL-backed `central_server.exe` identically!

---

## 14. Migration Risks

| Risk | Severity | Root Cause / Impact | Mitigation |
|---|---|---|---|
| **Incomplete WAL Copy Lose Data** | **CRITICAL** | Live data (`3.64 MB`) sits in `.sqlite-wal` while `.sqlite` header file is `4 KB`. | Always checkpoint (`PRAGMA wal_checkpoint(TRUNCATE)`) or migrate via SQLite Online Backup API / closed process. |
| **MySQL `TEXT` (64 KB) Truncation/Failure** | **CRITICAL** | `stage_state.payload_json` is `318 KB`; `prizes.image_path` is `155 KB`; `idempotency_keys.response_json` is `156 KB`. | Use **`LONGTEXT`** / **`MEDIUMTEXT`** explicitly in MySQL DDL and configure `max_allowed_packet >= 64M`. |
| **Concurrent Multi-Draw Over-Allocation / Duplicate Winners** | **HIGH** | Removing in-process SQLite `Mutex<Connection>` allows parallel Axum tasks to race in `execute_multi_draw`, `confirm_winner`, `create_receipt`, and `update_winner_call_status`. | Use MySQL `START TRANSACTION` + `SELECT ... FOR UPDATE` with consistent lock ordering (`draw_settings`/`prizes` -> `draws` -> `prize_receipts`) and atomic stock reservation check (`remaining_quantity - pending_count >= qty`). |
| **SQLite Function & Dialect Crashes** | **HIGH** | `MAX(0, x)`, `MIN(a, b)`, `ON CONFLICT DO UPDATE ... excluded.`, `INSERT OR IGNORE`, `PRAGMA`, `sqlite_master` all fail syntax/runtime checks in MySQL 8. | Translate cleanly (`GREATEST`, `LEAST`, `ON DUPLICATE KEY UPDATE`, `INSERT IGNORE`, `information_schema`); test every single query in `cargo test` against real MySQL. |
| **Async / Blocking Deadlocks in Tokio / Tauri** | **HIGH** | Current `db.rs` uses sync `std::sync::Mutex` and `tauri::command` sync functions; `lib.rs` `setup` uses `block_on`. | Make `Database` methods `async` using `sqlx::MySqlPool`, make Tauri `db_*` commands `async fn`, and keep pool connection acquisition outside long sync locks. |
| **Error Mapping Regression (`409` vs `400`)** | **MEDIUM** | `server.rs` matches `"UNIQUE"` and `"FOREIGN KEY"` substrings to emit HTTP `409 Conflict`. | Introduce typed `DbError` mapping MySQL `1062` -> `UniqueViolation` (`409`) and `1451`/`1452` -> `ForeignKeyViolation` (`409`). |
| **Backup Mechanism Breakage (`/api/backups`)** | **MEDIUM** | `rusqlite::backup::Backup` and `.sqlite` file pruning cannot snapshot a MySQL database. | Implement logical SQL/JSON dump or `mysqldump` wrapper storing `.sql`/`.json` snapshots under `backup_dir` and returning identical `BackupRecord` metadata. |
| **Dual Backend Instances Connected to One MySQL** | **MEDIUM** | If `grand-bib-draw.exe` (embedded server) and standalone `central_server.exe` both run against the same MySQL DB, in-memory `EventHub` WebSockets will diverge. | Document/enforce single Central Server host per event (if running standalone `central_server.exe`, set desktop app `server_config.json` mode to `"client"` pointing to it). |

---

## 15. Recommended Migration Implementation Plan

### Phase 2A — Database Abstraction & MySQL Repository (No Behavioral Changes)
1. **Add `sqlx` (MySQL + `runtime-tokio` + `tls-rustls`)** to `src-tauri/Cargo.toml`. Keep `rusqlite` temporarily behind an optional/migration dependency for automated SQLite->MySQL data transfer and comparison tests.
2. **Define Typed Error & Async `Database` API (`src-tauri/src/db.rs`):**
   - Introduce `DbError` (`Conflict`, `ForeignKey`, `NotFound`, `Validation`, `Database`, `Internal`) with MySQL error code classification (`1062`, `1451`, `1452`, `1213` deadlock retry / `1205` lock timeout).
   - Convert `Database` from `Mutex<Connection>` to `sqlx::MySqlPool` (`max_connections: 16..32`, `acquire_timeout`, `idle_timeout`, pre-ping).
3. **Author Versioned MySQL DDL Migrations (`migrations/` or embedded SQL):**
   - Translate all 11 tables using InnoDB (`ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`), proper `VARCHAR` keys, `TINYINT(1)` booleans, `LONGTEXT`/`MEDIUMTEXT` JSON/base64 columns, explicit foreign keys, and indexes.
   - Replace `ALTER TABLE` ignore-error pattern with version-gated `schema_migrations` steps or `information_schema.COLUMNS` checks.
4. **Rewrite All 30+ Query Methods in `db.rs` as `async`:**
   - Translate `MAX`/`MIN` -> `GREATEST`/`LEAST`, `INSERT OR IGNORE` -> `INSERT IGNORE`, `ON CONFLICT` -> `ON DUPLICATE KEY UPDATE`, `sqlite_master` -> `information_schema`, `PRAGMA` -> MySQL health/FK verification (`SELECT 1`, table status).
   - Add InnoDB `SELECT ... FOR UPDATE` row locks on `execute_multi_draw`, `confirm_winner`, `invalidate_winner`, `update_winner_call_status`, `create_receipt`, `update_receipt`, and `reorder_prizes` (strictly ordered lock acquisition to prevent deadlocks).
   - Add a `receipt_sequences` atomic counter (or transactional `MAX`/lock) for gap-safe `REC-2026-NNNN`.
   - Implement MySQL-compatible `create_backup` (pure-Rust SQL/JSON export or `mysqldump`) and `idempotency_keys` expiration cleanup.

### Phase 2B — Server, Entrypoint & Tauri Wiring
1. **Update `src-tauri/src/server.rs` & `lib.rs`:**
   - `.await` all `state.db.*` calls inside Axum handlers (`server.rs`).
   - Map `DbError::Conflict` / `ForeignKey` / `NotFound` cleanly in `ApiError` (fixing `update_participant` too).
   - Convert the 28 `db_*` `#[tauri::command]` handlers in `lib.rs` to `async fn` returning `Result<..., String>` (or evaluate deprecating unused `db_*` IPC commands if desktop UI remains 100% HTTP-driven).
2. **Update Configuration (`central_server.rs`, `lib.rs`, `ServerRuntimeConfig`):**
   - Support `--mysql-url` / `DATABASE_URL` and granular `GBD_MYSQL_*` env/config fields; store `.server_secret` under `--data-dir` / `%APPDATA%\com.drawing.app\`; strip any DB credentials from `ServerStatusPayload` and `/api/health`.
   - Add `central_server.exe` integration support for connection pooling startup wait/retry (`--wait-db` helpful when Windows boots MySQL service concurrently).

### Phase 2C — Data Migration & Full Verification
1. **Implement Idempotent SQLite-to-MySQL Migration Script/CLI Subcommand (`central_server.exe --migrate-from-sqlite <path>` or standalone Python/Rust tool):**
   - Reads SQLite safely (handling WAL via SQLite Backup/checkpoint), inserts rows in FK order (`schema_migrations` -> `draw_settings` -> `users` -> `participants` -> `prizes` -> `draws` -> `prize_receipts` -> `stage_state`, `audit_logs`, `idempotency_keys`, `backup_history`), and asserts 100% row-count & byte-length parity.
2. **Verification Before Cutover:**
   - Run Rust unit/concurrency tests (including parallel `tokio::join!` stress tests on `execute_multi_draw`, `confirm_winner`, `create_receipt`, and `set_stage_state`) against MySQL 8.
   - Run existing multi-device tests (`tests/test_central_server_multi_device.mjs`, `tests/test_prize_winner_overview.mjs`) against the rebuilt MySQL-backed `central_server.exe`.
   - Run `grand-bib-draw.exe` + `/stage` Projector + Chrome CRM/Caller/Receipt/Overview LAN clients end-to-end (Participant import, Single & Multi Draw, Grand Prize Settings save/reload, Calling skip/restore, Receipt issuance, Backup/Health verification).
