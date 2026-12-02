# Phase 3 Test & Validation Report (MySQL 8.0.46)

**Project:** BCA × CitraLand Marathon 2026 (`Grand Bib Draw`)  
**Test Database Engine:** Live MySQL `8.0.46-0ubuntu0.24.04.5` (`InnoDB`, `utf8mb4_unicode_ci`, `max_allowed_packet = 67108864`, port `3307`)

---

## 1. Test Summary Matrix (After Final Edits)

| Suite | Command | Result | Duration | Notes |
|---|---|---|---|---|
| **Debug Binary Build** | `cargo build --manifest-path src-tauri/Cargo.toml --bins` | **PASS** (0 errors, 0 warnings) | 1m 51s | Built `central_server.exe` & `grand-bib-draw.exe` in `src-tauri/target/debug/` |
| **Rust Unit Tests (`app_lib`)** | `cargo test --manifest-path src-tauri/Cargo.toml` | **1 / 1 PASS** | 0.00s | `auth_token::tests::test_sign_and_verify_token` |
| **Rust Live MySQL Integration & Concurrency** | `cargo test --manifest-path src-tauri/Cargo.toml` (`mysql_integration_tests`) | **7 / 7 PASS** | 20.52s | Full CRUD, FK enforcement, migrations, snapshots, backups, and parallel `join_all` stress |
| **Central Server MySQL E2E Suite** | `node tests/test_mysql_central_server_e2e.mjs` | **7 / 7 PASS** | ~15s | Spawns `central_server.exe`; tests HTTP, WS multi-device, RBAC, concurrency, backup, fail-closed |
| **Frontend Lint & Build** | `npm run lint` + `npm run build` | **PASS** (0 errors) | 2.74s | 0 lint errors (77 pre-existing frontend warnings); 2,573 modules bundled |
| **Multi-Role Auth & Receipts JS Suite** | `node tests/test_multi_role_auth_and_receipts.mjs` | **6 / 6 PASS** | <1s | Pure JS frontend storage/UI workflow checks |
| **Control Room Orchestrator Suite** | `node tests/test_control_room_page.mjs` | **6 / 6 PASS** | <1s | FSM state machine & safety rules verified |
| **BCA Stage Display Suite** | `node tests/test_bca_stage.mjs` | **6 / 6 PASS** | <1s | CSS tokens, fonts, stage scale, `data-testid` checks |
| **Participant & Draw JS Unit Suite** | `node tests/run_tests.mjs` | **6 / 6 PASS** | <1s | Leading-zero bib preservation, dup reject, audit ledger |
| **Legacy SQLite `--db` E2E Scripts** | `node tests/test_prize_winner_overview.mjs` | **PARTIAL (expected)** | — | Checks 1–3 passed; `[LIVE]` failed fail-closed check because script invokes `central_server.exe --db <sqlite>` |

*(Note: Frontend JS checks ran immediately prior to `rustfmt --edition 2021` on `.rs` files; `cargo build --bins`, `cargo test`, and `tests/test_mysql_central_server_e2e.mjs` were re-executed in full after the final `rustfmt` pass.)*

---

## 2. Detailed Coverage of Rust Live MySQL Tests (`src-tauri/tests/mysql_integration_tests.rs`)

1. **`test_01_mysql_config_validation_and_credential_redaction`** — Verified `--db-type sqlite` and legacy `--db legacy.sqlite` (without MySQL configuration) return `DbError::Config` and refuse SQLite fallback; verified `DbError::sanitize_message` redacts URL passwords (`:***@`).
2. **`test_02_migrations_auth_legacy_upgrade_and_sessions`** — Verified SQLx migrations apply to `schema_version = 3` cleanly, integrity checks pass with `foreign_key_violations == 0`, default roles (`operator`, `caller`, `receipt`, `overview`) seed accurately, legacy SHA-256 accounts authenticate and automatically upgrade to `$argon2id` hashes on first login, `bootstrap_super_admin` provisions `SUPER_ADMIN`, session validation tracks `revoked_at` / `expires_at` / `token_version`, and self-password rotation revokes prior sessions cleanly.
3. **`test_03_participants_categories_prizes_and_fk_constraints`** — Verified leading-zero BIB preservation (`"000042"`), case-insensitive duplicate BIB conflict (`1062` -> `DbError::Conflict`), `batch_import_participants` upserts, safe `admin_delete_category` participant reassignment, historical `draws` FK deletion guard (`1451` -> `DbError::ForeignKey`), `prize_name_snapshot` immutability across later prize renames, and soft archival of drawn prizes.
4. **`test_04_skip_unskip_admin_correction_monitor_backup_and_idempotency`** — Verified calling desk skip/un-skip stock restoration (`remaining_quantity`), `admin_correct_winner` (`invalidate_or_revoke`) stock restoration, `idempotency_keys` lookup/prune, `admin_get_overview`, `admin_get_database_monitor` (`MySQL`, `foreign_keys_enabled == true`, zero secret leaks), and `create_backup("manual")` generating consistent `.sql` dumps.
5. **`test_05_concurrency_multi_draw_and_stock_safety`** — Launched **12 parallel `execute_multi_draw(..., 1)`** futures against stock `5`; observed strictly **5 successes** with **5 distinct winners**, **7 `DbError::Validation` rejections**, zero duplicate winners, and zero deadlocks/errors.
6. **`test_06_concurrency_confirm_winner_and_skip_recovery`** — Raced **8 parallel `confirm_winner`** calls on the same `pending_confirmation` draw; verified strictly **1** returned `Ok(true)`, 7 returned idempotent `Ok(false)`, and `remaining_quantity` decremented exactly once (`3 -> 2`, then `2 -> 0` when confirming remaining 2 concurrently).
7. **`test_07_concurrency_receipt_sequences_and_stage_state`** — Fired **15 parallel `create_receipt`** calls (yielding 15 unique contiguous `REC-YYYY-NNNN` numbers) and **20 parallel `set_stage_state`** calls (yielding 20 unique monotonic revisions).

---

## 3. Detailed Coverage of End-to-End Central Server Suite (`tests/test_mysql_central_server_e2e.mjs`)

- **[TEST 1] Fail-Closed Startup & Credential Redaction:** Verified `--db` without MySQL URL fails without creating a SQLite file, `--db-type sqlite` is rejected, and wrong MySQL password exits non-zero without printing the secret password in stdout/stderr.
- **[TEST 2] Fresh MySQL CLI Bootstrap:** Ran `central_server.exe bootstrap-super-admin` against an empty MySQL database `citraland_test_e2e`, verifying `sqlx::migrate!` execution, `SUPER_ADMIN` provisioning, and sanitized JSON stdout.
- **[TEST 3] Live Server Health & Static Security:** Verified `GET /api/health` (`schema_version >= 3`, `foreign_key_violations == 0`) and `403 Forbidden` on `/.server_secret`, `/.env`, and `/backups/*`.
- **[TEST 4] Multi-Role Auth, RBAC & DB Monitor:** Verified `crm_operator`, `calling_officer`, `receipt_officer`, `overview_viewer`, and `SUPER_ADMIN` logins; verified `403` on `/api/admin/database` for non-admin roles; verified temp-password `must_change_password` `403` gate & self password rotation.
- **[TEST 5] Multi-Device WebSocket Sync & Workflow:** Connected 4 concurrent WebSocket clients (`crm_operator`, `calling_officer`, `receipt_officer`, `projector`); verified `1,000` auto-seeded runners + `30` batch-imported leading-zero BIBs (`"009001"`) + `X-Idempotency-Key` replay (`total == 1030`), real-time `stage.state_updated`, `winner.created`, `draw.completed`, `winner.confirmed`, `prize.updated`, and `receipt.handed_over`.
- **[TEST 6] Parallel HTTP Concurrency Stress:** Fired 10 parallel `POST /api/draws/execute` requests for `quantity=6` (strictly 6x `201`, 4x `400`, zero duplicates); raced 5 `POST /api/draws/:id/confirm` on the same draw (`remaining_quantity` stopped cleanly at `0`); fired 6 parallel `POST /api/receipts` (6 unique numbers) + duplicate receipt race (`409`); fired 15 parallel `POST /api/stage/state` calls (15 unique revisions).
- **[TEST 7] Backup Export & Admin Audit Filtering:** Verified `POST /api/admin/database/backup` produces non-empty `.sql` file on disk and `GET /api/admin/audit-logs?action=BOOTSTRAP_SUPER_ADMIN` returns expected governance trail.

---

## 4. Defects Discovered & Fixed During Live Testing

1. **MySQL Numeric Error Code Classification (`src-tauri/src/mysql_config.rs`):** `sqlx-mysql`'s `db_err.code()` returns 5-char SQLSTATE strings (e.g., `"23000"` / `"40001"`), not MySQL error numbers (`"1451"`, `"1213"`, `"1205"`). Updated `DbError::from_sqlx` to downcast `MySqlDatabaseError::number()` cleanly, fixing FK constraint (`1451`/`1452` -> `DbError::ForeignKey`), duplicate (`1062` -> `DbError::Conflict`), and deadlock (`1213`/`1205` -> `DbError::TransientLock`) classification.
2. **Pre-existing JSON Control Character (`src-tauri/tauri.conf.json`):** Removed unintended newline inside `"version": "3.2.0"` so Cargo/Tauri build scripts parse `tauri.conf.json` cleanly.
3. **WSL2 Test Environment Tuning:** Added `skip-name-resolve = 1` in WSL2 MySQL config to avoid host-NAT DNS lookup delays during Windows-to-WSL TCP connections.

---

## 5. Legacy SQLite Test Script Compatibility Note

The three pre-existing Phase 1/2 JS test scripts (`tests/test_prize_winner_overview.mjs`, `tests/test_central_server_multi_device.mjs`, `tests/test_super_admin_rbac_and_security.mjs`) explicitly launch `central_server.exe --db <sqlite_file>`. Because Phase 3 intentionally enforces MySQL-only execution and refuses SQLite fallback, `--db <sqlite_file>` without MySQL credentials exits non-zero as designed. End-to-end verification of those flows under MySQL is covered by `tests/test_mysql_central_server_e2e.mjs`.
