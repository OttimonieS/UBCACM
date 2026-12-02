# Phase 3 Implementation Checklist — SQLite to MySQL Migration

**Status:** Phase 2 Planning Deliverable (Ready for Phase 3 Execution — No Active Code Modified)

---

## Stage A — Configuration, Dependencies & DDL Foundation
- [ ] **A1.** Update [Cargo.toml](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/Cargo.toml) adding `sqlx = { version = "0.8", features = ["mysql", "runtime-tokio", "tls-rustls", "chrono", "uuid", "migrate"] }` while retaining `rusqlite` temporarily behind an optional migration feature/utility.
- [ ] **A2.** Review and load MySQL DDL scripts [20261116000001_initial_schema.sql](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/migrations/mysql/20261116000001_initial_schema.sql) and [20261116000002_admin_governance_and_sequences.sql](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/migrations/mysql/20261116000002_admin_governance_and_sequences.sql) against a staging MySQL 8.0+ server (`ENGINE=InnoDB`, `utf8mb4`, `max_allowed_packet >= 64M`).
- [ ] **A3.** Implement external MySQL config resolver supporting `DATABASE_URL` or `DB_HOST` / `DB_PORT` / `DB_NAME` / `DB_USER` / `DB_PASSWORD` / `DB_POOL_MAX` / `DB_SSL_MODE` + `--data-dir` / `GBD_DATA_DIR` (decoupled from any SQLite path so `.server_secret`, `server_config.json`, and `backups/` remain consistent).
- [ ] **A4.** Enforce secret redaction across health/monitor structs (`SanitizedDbSummary`), stderr banners, and Axum `static_or_spa_handler` (`403` on `.env`, `.sql`, `.server_secret`).

## Stage B — Typed Error Model & Async Repository (`db.rs` & `admin_db.rs`)
- [ ] **B1.** Add typed `DbError` enum (`Conflict`, `ForeignKey`, `NotFound`, `TransientLock`, `Validation`, `Database`, `Internal`) classifying MySQL `1062`, `1451`/`1452`, `1213`/`1205`, and `sqlx::Error::RowNotFound`.
- [ ] **B2.** Replace `Database { conn: Mutex<Connection> }` with `Database { pool: sqlx::MySqlPool, ... }`, connection retry on boot (`--wait-db`), UTC `after_connect` session init, `test_before_acquire(true)`, and `Database::close().await` for graceful shutdown.
- [ ] **B3.** Convert all **49 public `Database` methods in [db.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/db.rs)** and all **20 public `Database` methods in [admin_db.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/admin_db.rs)** to `pub async fn`, wrapping Argon2id hashing/verification cleanly inside `tokio::task::spawn_blocking`.
- [ ] **B4.** Translate every SQLite-specific query across `db.rs` and `admin_db.rs`:
  - `MAX(0, ...)` -> `GREATEST(0, ...)`, `MIN(...)` -> `LEAST(...)`.
  - `INSERT OR IGNORE` -> `INSERT IGNORE`.
  - `ON CONFLICT(id) DO UPDATE ... excluded.*` -> `ON DUPLICATE KEY UPDATE ... VALUES(...)`.
  - Remove `COLLATE NOCASE` inline clauses (handled by column collation `utf8mb4_unicode_ci`).
  - Backtick reserved identifier ``idempotency_keys.`key` `` everywhere.
  - Convert `?1.. ?N` positional parameters to sequential `?` bindings (double-checking queries that previously reused parameters like `?16, ?16`).
  - Convert UTC RFC 3339 timestamps <-> `DATETIME(6)` via `chrono::DateTime<Utc>` while keeping `prize_receipts.handover_date` as `VARCHAR(64)`.
  - Convert `sqlite_master` / `PRAGMA` health & telemetry queries to `information_schema.tables`, `SELECT 1`, and MySQL session checks.

## Stage C — Critical Transaction & Lock Safety
- [ ] **C1.** Implement strict canonical InnoDB lock hierarchy (`draw_settings` -> `prizes` -> `draws` -> `prize_receipts` -> `receipt_sequences`) across all mutating transactions + bounded retry helper (`with_mysql_retry`) on error `1213`/`1205`.
- [ ] **C2.** Harden `execute_multi_draw`: lock `draw_settings ('default') FOR UPDATE` -> lock `prizes` row `FOR UPDATE` -> check `remaining_quantity - pending_count >= quantity` -> exclude active `pending_confirmation` & confirmed winners under `!allow_multiple_wins` -> commit atomically.
- [ ] **C3.** Harden `confirm_winner`, `update_winner_call_status`, `invalidate_winner`, and `admin_correct_winner`: lock `prizes` before `draws`, prevent negative stock (`remaining_quantity > 0` check), prevent double-confirmation, enforce `receipt_status != 'handed_over'` on revocations.
- [ ] **C4.** Harden `create_receipt`: read `COALESCE(NULLIF(d.prize_name_snapshot, ''), p.name)`, lock `receipt_sequences WHERE seq_key = 'REC-2026' FOR UPDATE` inside txn for atomic gapless `REC-2026-NNNN`.
- [ ] **C5.** Harden `set_stage_state`: atomic SQL `revision = stage_state.revision + 1` in `ON DUPLICATE KEY UPDATE` + committed readback before emitting `stage.state_updated`.
- [ ] **C6.** Implement pure-Rust `REPEATABLE READ` consistent snapshot backup exporter in `create_backup` (zero `mysqldump.exe` PATH dependency) + background pruning of `idempotency_keys` older than 24 hours.

## Stage D — Server, Routes, WebSocket & Tauri IPC Wiring
- [ ] **D1.** Convert `authenticate_request`, `authenticate_request_allowing_pwd_reset`, `authenticate_request_inner`, `check_idempotency`, and `store_idempotency_json` in [server.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/server.rs) to `async fn`, and `.await` token user/session verification inside `ws_handler`.
- [ ] **D2.** Update all Axum handlers in [server.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/server.rs) and [admin_routes.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/admin_routes.rs) to `.await` `state.db.*` methods and map typed `DbError` cleanly to HTTP `200`/`201`/`400`/`401`/`403`/`404`/`409`/`429`/`500` (maintaining 100% HTTP JSON and WebSocket payload compatibility).
- [ ] **D3.** Update [central_server.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/bin/central_server.rs) startup + `bootstrap-super-admin` CLI + graceful pool close on Ctrl+C.
- [ ] **D4.** Update [lib.rs](file:///C:/Users/zeusd/PWA/UBCACM/src-tauri/src/lib.rs): switch `.setup` DB initialization to `tauri::async_runtime::block_on(Database::connect(...))`, close pool on `WindowEvent::Destroyed`, and convert all **30 `db_*` `#[tauri::command]` handlers** to `async fn`.

## Stage E — Data Migration Utility, Verification & Cutover
- [ ] **E1.** Build safe SQLite-to-MySQL migration CLI (`migrate-sqlite-to-mysql`) that snapshots SQLite via Online Backup API / `PRAGMA wal_checkpoint(TRUNCATE)` and inserts all 13 tables + `receipt_sequences` in strict FK topological order without silent skips.
- [ ] **E2.** Run repeatable dry-run migration on a staging snapshot of `%APPDATA%\com.drawing.app\grand_bib_draw.sqlite` (preserving `.server_secret`), checking exact row counts, byte-length parity (`stage_state` 318 KB+, `prizes.image_path` 155 KB+, `idempotency_keys` 156 KB+), `'000001'` leading zeros, `JSON_VALID(animation_config_json)`, and all 5 account logins (`sysadmin`, `operator`, `caller`, `receipt`, `overview`).
- [ ] **E3.** Execute Rust unit tests + parallel `tokio::join!` concurrency stress tests against live MySQL 8.0 (`execute_multi_draw`, `confirm_winner`, `update_winner_call_status`, `create_receipt`, `set_stage_state`).
- [ ] **E4.** Rebuild `central_server.exe` and `grand-bib-draw.exe` and re-run full existing Node integration & regression suites (`test_central_server_multi_device.mjs`, `test_super_admin_rbac_and_security.mjs`, `test_prize_winner_overview.mjs`, `test_multi_role_auth_and_receipts.mjs`, `test_control_room_page.mjs`, `test_bca_stage.mjs`, `run_tests.mjs`) with zero API/frontend regressions.
- [ ] **E5.** Execute production cutover under single-primary rule (keep pre-cutover SQLite snapshot + `.server_secret` archived cleanly, validate rollback script, verify LAN projector `/stage` + Control Room + Calling + Receipt + `/system-admin` workflows).
