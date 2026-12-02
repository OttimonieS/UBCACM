# Phase 3 Implementation Report: SQLite to MySQL Backend Migration (Rust SQLx)

**Project:** BCA × CitraLand Marathon 2026 (`Grand Bib Draw`)  
**Phase:** Phase 3 — Async `sqlx::MySqlPool` Backend Implementation & Verification  
**Target Stack:** Rust + Axum 0.8 + Tokio + `sqlx 0.8.6` (`mysql`, `runtime-tokio`, `tls-rustls`, `chrono`, `uuid`, `migrate`) + MySQL 8.0 (`InnoDB`, `utf8mb4_unicode_ci`)

---

## 1. Executive Summary

The shared `app_lib` backend used by both **`central_server.exe`** and **`grand-bib-draw.exe`** has been migrated from synchronous `rusqlite` (`Mutex<Connection>`) to asynchronous **`sqlx::MySqlPool`**.

Key design goals preserved and verified:
- **100% API, WebSocket & Tauri IPC compatibility:** Frontend application code (`src/`) required zero changes. All REST endpoints, RBAC permissions (`SUPER_ADMIN`, `crm_operator`, `calling_officer`, `receipt_officer`, `overview_viewer`), WebSocket real-time events, and 30 `db_*` Tauri IPC commands maintain identical JSON shapes and semantics.
- **No silent SQLite fallback:** Explicit `DB_TYPE=mysql` enforcement rejects SQLite flags (`--db` without MySQL config) or `--db-type sqlite` loudly at startup and redacts credentials in logs, stdout banners, and API responses.
- **Safety for untouched production assets:** The existing SQLite database (`C:\Users\zeusd\AppData\Roaming\com.drawing.app\grand_bib_draw.sqlite`), `.server_secret`, `src-tauri/target/release/*.exe`, and installed binary (`C:\Users\zeusd\AppData\Local\BCA x Citraland Marathon 2026\grand-bib-draw.exe`) were not modified. Pre-Phase-3 SQLite source files were preserved in `src-tauri/rollback_sqlite_snapshot/`.

---

## 2. Modified & Added Files

| File | Role & Summary of Changes | Size / Scope |
|---|---|---|
| `src-tauri/Cargo.toml` | Replaced `rusqlite` with `sqlx = { version = "0.8", features = ["mysql", "runtime-tokio", "tls-rustls", "chrono", "uuid", "migrate"] }` | 33 lines |
| `src-tauri/tauri.conf.json` | Fixed malformed newline control character inside `"version": "3.2.0"` JSON string so Tauri build scripts parse cleanly | 41 lines |
| `src-tauri/src/mysql_config.rs` | New configuration, TLS/pool options, URL password sanitizer (`sanitize_message`), MySQL error classifier (`MySqlDatabaseError::number()` for `1062`/`1451`/`1452`/`1213`/`1205`/`1406`/`1292`/`1364`/`1048`), UTC session initializer, and startup retry loop | 535 lines |
| `src-tauri/src/db.rs` | Rewrote `Database` around `MySqlPool` (replacing `Mutex<Connection>`); converted all 49 core methods to `async fn`; added `with_mysql_retry`, canonical InnoDB `FOR UPDATE` row-locking workflows, async Argon2id via `tokio::task::spawn_blocking`, pure-Rust `REPEATABLE READ` `.sql` snapshot backups, and integrity verification | 3,264 lines |
| `src-tauri/src/admin_db.rs` | Converted all 22 `SUPER_ADMIN` governance, category, session, overview, winner correction, audit query, and MySQL `information_schema` monitor methods to `async fn` | 1,538 lines |
| `src-tauri/src/admin_routes.rs` | Converted all 18 `/api/admin/*` Axum handlers to `.await` async DB calls and typed `DbError` -> `ApiError` status mapping (`409` / `404` / `400` / `500`) | 1,434 lines |
| `src-tauri/src/server.rs` | Implemented `From<DbError> for ApiError`; made `authenticate_request*`, idempotency helpers, WS handshake session checks, startup/periodic backups, idempotency pruning, and all HTTP handlers async `.await` | 2,611 lines |
| `src-tauri/src/lib.rs` | Registered `pub mod mysql_config`; initialized `MySqlConfig` + `Database::connect_mysql` inside `.setup()` with fail-closed propagation; converted all 30 `db_*` `#[tauri::command]` handlers to `async fn`; closed pool cleanly on `WindowEvent::Destroyed` | 895 lines |
| `src-tauri/src/bin/central_server.rs` | Integrated `MySqlConfig::from_args_and_env` + `Database::connect_mysql` with fail-closed startup, async `bootstrap-super-admin`, sanitized stdout JSON banner, and Ctrl+C `db.close().await` | 269 lines |
| `src-tauri/migrations/mysql/20261116000001_initial_schema.sql` | Core InnoDB schema (11 tables, `utf8mb4_unicode_ci`, `DATETIME(6)`, foreign keys) | 219 lines |
| `src-tauri/migrations/mysql/20261116000002_admin_governance_and_sequences.sql` | Governance & locking extensions (`user_sessions`, `categories`, `receipt_sequences`, `stage_state`, `draws.prize_name_snapshot`, optimistic `version` columns) | 81 lines |
| `src-tauri/tests/mysql_integration_tests.rs` | Live MySQL 8 integration & parallel concurrency test suite (`test_01`–`test_07`) | 795 lines |
| `tests/test_mysql_central_server_e2e.mjs` | Live end-to-end `central_server.exe` HTTP, WebSocket, RBAC, fail-closed, backup & concurrency stress test suite | 745 lines |
| `src-tauri/rollback_sqlite_snapshot/` | Verbatim backup of pre-Phase-3 SQLite source files (`Cargo.toml`, `db.rs`, `admin_db.rs`, `admin_routes.rs`, `server.rs`, `lib.rs`, `bin/central_server.rs`) | Snapshot directory |

---

## 3. Architecture & Transactional Highlights

### 3.1 Connection Pool & Session Normalization (`src-tauri/src/mysql_config.rs`)
- Configurable `MySqlPoolOptions` (`DB_POOL_MIN`, `DB_POOL_MAX`, `DB_ACQUIRE_TIMEOUT_SECS`, `--wait-db-secs`, `DB_SSL_MODE`) with `test_before_acquire(true)` and TLS via `rustls`.
- Every pooled connection runs an `after_connect` initializer:
  ```sql
  SET time_zone = '+00:00',
      SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION',
      SESSION innodb_lock_wait_timeout = 10
  ```
- UTC `DATETIME(6)` timestamps are mapped consistently via `chrono::NaiveDateTime` and formatted back to RFC 3339 strings so API payloads match SQLite outputs without timezone drift.

### 3.2 Concurrency, Deadlock Retries & Canonical Lock Ordering
- **Transient Deadlock / Lock-Wait Retry:** `with_mysql_retry` retries InnoDB deadlocks (`1213` / SQLSTATE `40001`) and lock-wait timeouts (`1205`) up to 3 times with short jittered backoff (`25ms * attempt`).
- **Canonical Lock Acquisition Order:** Multi-table transactions lock rows via `SELECT ... FOR UPDATE` strictly in canonical order:
  1. `draw_settings`
  2. `prizes`
  3. `draws`
  4. `prize_receipts`
  5. `receipt_sequences`
- **Multi-Draw & Confirmation Safety:**
  - `execute_multi_draw` locks `draw_settings` and `prizes`, deducts `pending_confirmation` holds when computing available slots, excludes already-selected participants under `!allow_multiple_wins` (`pending_confirmation` + non-skipped `confirmed`), picks winners via CSPRNG `OsRng`, and stores `prize_name_snapshot`.
  - `confirm_winner` locks `prizes` -> `draws`, verifies `draw_status == 'pending_confirmation'` (idempotent `Ok(false)` when already confirmed, preventing double decrement), and decrements `remaining_quantity = GREATEST(0, remaining_quantity - 1)`.
- **Atomic Receipt & Stage Sequencing:**
  - `create_receipt` locks `receipt_sequences` (`FOR UPDATE`) and increments `last_sequence` atomically inside the same transaction to generate contention-free `REC-YYYY-NNNN` numbers.
  - `set_stage_state` uses `INSERT INTO stage_state ... ON DUPLICATE KEY UPDATE payload_json = VALUES(payload_json), revision = stage_state.revision + 1` returning exact committed revisions under parallel updates.

### 3.3 Security & Offloading Blocking Crypto
- Argon2id hashing and password verification run inside `tokio::task::spawn_blocking` (`hash_password_argon2id_async`, `verify_password_any_async`), keeping Tokio HTTP/WebSocket worker threads non-blocking during logins or bulk provisioning.
- Legacy salted SHA-256 credentials transparently re-hash into Argon2id on first valid login.
- Sensitive paths (`/.server_secret`, `/.env`, `/backups/`, `*.sql`, `*.sqlite*`) return `403 Forbidden` via static handler guards.

### 3.4 Pure-Rust Consistent Logical Backup (`Database::create_backup`)
- Instead of shelling out to an external `mysqldump` binary that may not exist on client Windows hosts, `Database::create_backup` executes a single connection `SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ` + `START TRANSACTION WITH CONSISTENT SNAPSHOT` and streams escaped `INSERT IGNORE INTO ...` `.sql` dumps for all 14 tables to `backup_dir`, logging metadata to `backup_history`.

---

## 4. Build Verification & Untouched Production Assets

Debug binaries built in `src-tauri/target/debug/` after final formatting:
- `src-tauri/target/debug/central_server.exe` (`15,484,928` bytes)
- `src-tauri/target/debug/grand-bib-draw.exe` (`27,339,776` bytes)

Verified completely untouched:
- `C:\Users\zeusd\AppData\Roaming\com.drawing.app\grand_bib_draw.sqlite` (`4,096` bytes, last modified prior to Phase 3)
- `C:\Users\zeusd\AppData\Roaming\com.drawing.app\.server_secret` (`32` bytes)
- `src-tauri/target/release/central_server.exe` and `src-tauri/target/release/grand-bib-draw.exe`
- `C:\Users\zeusd\AppData\Local\BCA x Citraland Marathon 2026\grand-bib-draw.exe`
