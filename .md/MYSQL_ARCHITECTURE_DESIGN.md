# MySQL Repository & Async Backend Architecture Design (`sqlx`)

**Status:** Phase 2 Design Deliverable (Existing `rusqlite` Code Untouched)  
**Target Stack:** Rust `sqlx` (`0.8`) with `MySqlPool`, pure-Rust `tls-rustls`, Axum `0.8`, Tokio runtime, Tauri `2.12.5`

---

## 1. Crate & Dependency Architecture (`src-tauri/Cargo.toml`)

Replace synchronous single-connection `rusqlite::Connection` access in runtime binaries with async `sqlx::MySqlPool`:

```toml
[dependencies]
sqlx = { version = "0.8", features = ["mysql", "runtime-tokio", "tls-rustls", "chrono", "uuid", "migrate"] }
```

### Critical Windows Packaging Rationale
- **Zero C Client DLL Dependencies:** Selecting `tls-rustls` compiles a 100% pure-Rust TLS + MySQL wire protocol stack directly into `central_server.exe` and `grand-bib-draw.exe`. Target Windows event laptops do **not** require `libmysqlclient.dll`, OpenSSL DLLs, or C/C++ build redistributables.
- **SQLite Retention Strategy During Transition:** Keep `rusqlite = { version = "0.33.0", features = ["bundled", "backup"] }` behind an optional Cargo feature (e.g., `sqlite-migrator`) or inside a dedicated migration module used solely by the SQLite-to-MySQL import CLI subcommand so SQLite backup/extraction continues using SQLite's native Online Backup API safely without polluting production MySQL queries.

---

## 2. `Database` Struct & Connection Pool Design

### Target `Database` Struct
```rust
#[derive(Clone)]
pub struct Database {
    pub pool: sqlx::MySqlPool,
    pub backup_dir: Option<PathBuf>,
    pub data_dir: PathBuf,
    pub safe_db_summary: SanitizedDbSummary, // host, port, db_name, ssl_mode only — zero user/password
}
```
- **Eliminates `Mutex<rusqlite::Connection>`:** `MySqlPool` is internally `Arc`-backed, cheaply `Clone`, `Send + Sync`, and manages concurrent connections across Tokio worker tasks without blocking any executor threads.
- **Recommended `MySqlPoolOptions` Defaults (Configurable via Env / CLI):**
  - `min_connections`: `2`
  - `max_connections`: `16` (tunable `GBD_DB_POOL_MAX`, e.g., `16..32` for multi-desk event LANs; single event typically sees 5–20 simultaneous clients)
  - `acquire_timeout`: `Duration::from_secs(10)` (matches existing SQLite `busy_timeout = 10000` behavior)
  - `idle_timeout`: `Duration::from_secs(300)`
  - `max_lifetime`: `Duration::from_secs(1800)`
  - `test_before_acquire(true)`: Automatically detects stale/dropped TCP connections if MySQL restarts.
- **Session Initialization (`after_connect` hook on `MySqlConnectOptions`):**
  - Force session time zone to UTC (`SET time_zone = '+00:00'`) so `UTC_TIMESTAMP(6)` and `DATETIME(6)` always align identically with `chrono::Utc`.
  - Enforce strict SQL mode & foreign keys: `SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION', SESSION innodb_lock_wait_timeout = 10`.
- **Startup Retry Loop (`--wait-db`):**
  - On Windows event laptops where `MySQL80` service starts concurrently with `central_server.exe` or `grand-bib-draw.exe`, wrap initial `MySqlPoolOptions::connect_with(...)` in bounded exponential backoff (up to e.g. 15 seconds) before failing fast with clear diagnostic stderr output (never logging passwords).
- **Graceful Shutdown:**
  - Inside `server.rs::start_server` shutdown hook (`shutdown_rx`) and `lib.rs` `WindowEvent::Destroyed`, call `state.db.close().await` (`self.pool.close().await`) after Axum stops accepting new HTTP/WS connections so active transactions commit cleanly before process exit.

---

## 3. Typed Error Layer (`DbError`) & HTTP Status Preservation

Existing `server.rs` and `admin_routes.rs` infer HTTP conflicts from SQLite error strings (`e.contains("UNIQUE")`, `e.contains("FOREIGN KEY")`). Replace string-matching fragility with a typed `DbError` mapped directly from `sqlx::Error`:

| `sqlx::Error` / MySQL Code | `DbError` Variant | HTTP Status (`ApiError`) | Notes |
|---|---|---|---|
| MySQL `1062` (`ER_DUP_ENTRY`) | `DbError::Conflict(String)` | `409 Conflict` | Preserves `duplicate bib_number`, `duplicate username`, `duplicate category`, `duplicate receipt` behavior (and fixes `update_participant` consistently) |
| MySQL `1451` / `1452` (`ER_ROW_IS_REFERENCED_2` / `ER_NO_REFERENCED_ROW_2`) | `DbError::ForeignKey(String)` | `409 Conflict` | Preserves participant deletion protection when linked to `draws` |
| `sqlx::Error::RowNotFound` | `DbError::NotFound(String)` | `404 Not Found` | Unambiguous missing ID detection (`update_prize`, `get_draw_by_id`, etc.) |
| MySQL `1213` (`ER_LOCK_DEADLOCK`) / `1205` (`ER_LOCK_WAIT_TIMEOUT`) | `DbError::TransientLock(String)` | Retried up to 3× inside helper; else `503` / `500` | Combined with canonical lock order to eliminate deadlocks |
| Input validation failures | `DbError::Validation(String)` | `400 Bad Request` | Preserves all existing validation messages |
| Pool timeout / TLS / socket failure | `DbError::Database(String)` | `500 Internal Server Error` | Sanitizes raw connection strings so credentials never reach HTTP responses |

---

## 4. Complete Asynchronous Conversion Audit (All 4 Backend Modules)

Re-inspecting the live Rust codebase identified **`69` public `Database` methods** (`49` in [db.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/db.rs) + `20` in [admin_db.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/admin_db.rs)) and **`120+` call sites** across `server.rs`, `admin_routes.rs`, `lib.rs`, and `central_server.rs`.

### A. Free Helpers (`db.rs` — Remain Synchronous CPU Functions)
- `is_valid_role`, `hash_password`, `hash_password_argon2id`, `verify_password_any` do pure cryptography/string checks.
  - **Important Tokio Async Rule:** Argon2id hashing/verifying (`Argon2::default().hash_password` / `verify_password`) is intentionally CPU-bound (~50–150 ms). Keep calls to Argon2id wrapped in `tokio::task::spawn_blocking(...)` (inside `auth_login`, `change_own_password`, `create_user`, `admin_create_user`, `admin_reset_user_password`) so login spikes never stall async Tokio worker threads!

### B. All `Database` Methods Becoming `pub async fn`
1. **Lifecycle & Migrations (`db.rs`):** `connect(...) -> DbResult<Self>` (replacing `new`/`new_with_backup_dir`), `run_migrations(&self)`, `sync_categories_from_participants(&self)`, `seed_initial_dummy_participants_if_empty(&self, count)`.
2. **Participants (`db.rs`, `admin_db.rs`):** `get_participants`, `get_participant_stats`, `get_categories`, `insert_participant`, `update_participant`, `set_participant_eligibility`, `delete_participant`, `clear_all_participants`, `batch_import_participants`, `admin_get_participant_by_id`.
3. **Prizes (`db.rs`, `admin_db.rs`):** `get_prizes`, `get_prize_by_id`, `insert_prize`, `update_prize`, `delete_prize`, `reorder_prizes`, `admin_get_prizes`.
4. **Draws & Winners (`db.rs`, `admin_db.rs`):** `execute_multi_draw`, `execute_secure_draw`, `confirm_winner`, `invalidate_winner`, `get_draw_history`, `get_draw_by_id`, `update_winner_call_status`, `admin_get_draw_sessions`, `admin_correct_winner`.
5. **Receipts (`db.rs`):** `get_receipts`, `get_receipt_by_id`, `create_receipt`, `update_receipt`.
6. **Settings & Stage (`db.rs`):** `get_settings`, `update_settings`, `get_stage_public_data`, `get_stage_state`, `set_stage_state`.
7. **Users, Auth, Sessions & Governance (`db.rs`, `admin_db.rs`):** `auth_login`, `get_users`, `create_user`, `update_user`, `delete_user`, `get_user_by_id`, `count_super_admins`, `bootstrap_super_admin`, `create_user_session`, `is_session_valid`, `revoke_user_sessions`, `revoke_single_session`, `list_active_sessions`, `change_own_password`, `admin_create_user`, `admin_reset_user_password`, `admin_get_user_activity`, `admin_get_categories`, `admin_create_category`, `admin_update_category`, `admin_delete_category`, `admin_get_overview`, `admin_get_database_monitor`.
8. **Audit, Idempotency & Backups (`db.rs`, `admin_db.rs`):** `record_audit_log_full`, `record_audit_log`, `get_audit_logs`, `admin_get_audit_logs`, `get_idempotency`, `store_idempotency`, `prune_expired_idempotency` *(new)*, `create_backup`, `list_backups`, `verify_integrity`.

### C. Callers Across HTTP, WebSocket, Entry Points & Tauri IPC

| File | Existing Synchronous Functions / Blocks | Required Async Migration Action |
|---|---|---|
| [server.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/server.rs) | `authenticate_request`, `authenticate_request_allowing_pwd_reset`, `authenticate_request_inner`, `check_idempotency`, `store_idempotency_json` | Convert all 5 helpers to **`async fn`** because they call `state.db.get_user_by_id().await`, `state.db.is_session_valid().await`, `state.db.get_idempotency().await`, and `state.db.store_idempotency().await`. |
| [server.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/server.rs) | `ws_handler` | Already `async fn`; `.await` `state.db.get_user_by_id(&claims.sub)` and `state.db.is_session_valid(sid)` prior to `ws.on_upgrade(...)`. |
| [server.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/server.rs) | `start_server` startup backup & periodic `tokio::time::interval` loop + Axum HTTP handlers (~80 calls) | `.await` `db.create_backup("startup")` and `backup_db.create_backup("auto")`, plus optional periodic `prune_expired_idempotency().await`. All Axum handlers are already `async fn`. |
| [admin_routes.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/admin_routes.rs) | 18 `/api/admin/*` handlers | All handlers are already `async fn`; `.await` `authenticate_request` and all ~40 `state.db.*` calls. |
| [central_server.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/bin/central_server.rs) | Already `#[tokio::main] async fn main()` | Replace blocking `Database::new_with_backup_dir` with `Database::connect(...).await` inside both normal startup and `bootstrap-super-admin` CLI mode, plus `.await` on `db.count_super_admins()` and `db.bootstrap_super_admin()`. Close pool before exit. |
| [lib.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/lib.rs) | `setup(\|app\| ...)` (`Database::new_with_backup_dir`), **30 `db_*` `#[tauri::command]` handlers** (lines 213–407) | Wrap `Database::connect(...)` + env bootstrap inside `tauri::async_runtime::block_on(...)` alongside `start_server`. Convert all **30 `db_*` commands** from `fn db_*` -> `async fn db_*` awaiting `state.db.*` (Tauri 2 natively supports `async fn` commands and clones/borrows `State<'_, AppState>` across `.await` cleanly). |

---

## 5. SQL Dialect Translation Reference (`db.rs` & `admin_db.rs`)

| SQLite Construct Used Currently | Occurrences | Exact MySQL 8.0+ Replacement |
|---|---|---|
| `MAX(0, remaining_quantity - 1)` | `db.rs` (`confirm_winner`, `update_winner_call_status`) | `GREATEST(0, remaining_quantity - 1)` (with signed `INT` column) |
| `MIN(quantity, remaining_quantity + 1)` | `db.rs` (`update_winner_call_status`), `admin_db.rs` (`admin_correct_winner`) | `LEAST(quantity, remaining_quantity + 1)` |
| `INSERT OR IGNORE INTO ...` | `db.rs` (`run_migrations`, `store_idempotency`) | `INSERT IGNORE INTO ...` |
| `INSERT INTO stage_state ... ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, ...` | `db.rs:2529` (`set_stage_state`) | `INSERT INTO stage_state (id, payload_json, revision, updated_at) VALUES ('current', ?, 1, UTC_TIMESTAMP(6)) ON DUPLICATE KEY UPDATE payload_json = VALUES(payload_json), revision = stage_state.revision + 1, updated_at = VALUES(updated_at)` |
| `COLLATE NOCASE` | `db.rs` (`users`, `participants`), `admin_db.rs:189,664-667,768,822` | Column/table default `utf8mb4_unicode_ci` makes `=` comparisons case-insensitive natively without inline `COLLATE NOCASE` clauses |
| `?1, ?2, ... ?N` numbered positional binds | Throughout `db.rs` & `admin_db.rs` | Sequential `?` placeholders (`sqlx::query(...)`); audit any query reusing a numbered parameter twice (e.g., `?16, ?16` -> duplicate `.bind(&now)` call) |
| Dynamic string-interpolated `LIMIT {lim} OFFSET {off}` | `db.rs` (`get_participants`), `admin_db.rs` (`admin_get_audit_logs`) | Bind `LIMIT ? OFFSET ?` as `i64`/`u64` SQLx parameters |
| `SELECT COUNT(*) FROM sqlite_master` / `PRAGMA table_info` / `PRAGMA user_version` | `db.rs`, `admin_db.rs` | `information_schema.tables`, `information_schema.columns`, `SELECT COALESCE(MAX(version), 0) FROM schema_migrations` |
| `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, `PRAGMA journal_mode` | `db.rs` (`verify_integrity`), `admin_db.rs` (`admin_get_database_monitor`) | `SELECT 1`, `CHECK TABLE ...` or FK query validation, `SELECT @@FOREIGN_KEY_CHECKS, @@transaction_isolation` + `information_schema.tables` byte footprint (`DATA_LENGTH + INDEX_LENGTH`) |
| `expires_at > ?1` string timestamp comparison | `admin_db.rs:312, 361` | Compare `DATETIME(6)` column directly against `UTC_TIMESTAMP(6)` |

---

## 6. Decoupled Runtime Files, Backups & `.server_secret` Resolution

1. **`.server_secret` & `server_config.json` Data Directory:**
   - Currently `central_server.rs:137` places `.server_secret` beside `db_path`. With MySQL, there is no `db_path`; add `--data-dir` / `GBD_DATA_DIR` defaulting to `%APPDATA%\com.drawing.app\` (matching `lib.rs`'s `app_data_dir`) so `.server_secret`, `server_config.json`, and `backups/` remain cleanly outside `dist/`.
   - **Critical Upgrade Preservation:** Preserve existing 32-byte `.server_secret` during SQLite-to-MySQL cutover so already-issued tokens remain valid or cleanly fail-over without cryptographic key mismatch.
2. **MySQL Backup Replacement (`/api/backups`, `/api/admin/database/backup`, Auto Backups):**
   - Replace `rusqlite::backup::Backup` with a **Pure-Rust Repeatable-Read Consistent Logical Exporter** inside `Database::create_backup`:
     - Opens a single `START TRANSACTION WITH CONSISTENT SNAPSHOT` (`REPEATABLE READ`) connection (or executes optional `mysqldump --single-transaction --routines --hex-blob` if `GBD_USE_MYSQLDUMP=1`).
     - Streams deterministically ordered `INSERT INTO ...` SQL statements + SHA-256 verification checksum into `<backup_dir>/grand_bib_draw_<trigger>_<timestamp>.sql`, verifies readable non-empty output + checksum, records row in `backup_history`, and prunes old `.sql` backups beyond `keep_count = 25` (preserving `pre_migration_*`).
   - Eliminates hard runtime dependency on `mysqldump.exe` being installed in `PATH` on event laptops.
3. **Database Monitor (`admin_get_database_monitor`) & `/api/health` Hygiene:**
   - Queries `information_schema.tables WHERE table_schema = DATABASE()` to compute exact table sizes and row counts.
   - `active_config_summary` emits ONLY non-secret metadata (`database_type: "MySQL 8 (InnoDB)"`, `driver: "sqlx-mysql (rustls)"`, `host`, `port`, `database_name`, `tls_enabled`, `max_connections`). **Zero** DSNs, passwords, or `.server_secret` values ever enter API JSON, Tauri IPC, React state, or log files.

---

## 7. API & WebSocket Compatibility Matrix

All existing routes (`GET/POST/PUT/PATCH/DELETE` under `/api/*`, `/api/admin/*`, and `/ws`) remain **100% unchanged** at the network boundary:
- Exact URL paths, query parameters, request JSON structs, response JSON structs, HTTP status codes (`200`, `201`, `400`, `401`, `403`, `404`, `409`, `429`, `500`), `X-Idempotency-Key` behavior, and bearer token headers stay identical.
- WebSocket `EventHub` (`events.rs`) remains identical (`connection.welcome`, `clients.updated`, `stage.state_updated`, `participant.updated`, `prize.updated`, `winner.*`, `draw.completed`, `receipt.*`, `settings.updated`, `users.updated`, `session.revoked`, `stage.ping`, `stage.pong`, `prizes.ack`), continuing single-host broadcast delivery **only after MySQL `tx.commit().await` succeeds**.
- **Operational Constraint Preserved:** Because `EventHub` lives in memory inside the Central Server process, deployments MUST run **only one** active Central Server host instance (`central_server.exe` OR `grand-bib-draw.exe` in `host` mode; any other desktop client sets `mode = "client"`).
