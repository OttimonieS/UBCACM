# Phase 4: SQLite-to-MySQL Migration Dry-Run & Verification Report

**Project:** BCA × CitraLand Marathon 2026 (`c:\Users\zeusd\PWA\UBCACM`)  
**Phase:** Phase 4 — Controlled Data Migration Utility, Dry-Run, Repeatability & Live Verification  
**Status:** **PASSED (No Production Cutover Performed)**

---

## 1. Production Safety Verification

The production SQLite database, WAL logs, signing secret, installed Windows executables, and release build binaries remained completely untouched throughout Phase 4:

| Component | Path | Size (Bytes) | Status |
| :--- | :--- | ---: | :--- |
| Live SQLite Main DB | `C:\Users\zeusd\AppData\Roaming\com.drawing.app\grand_bib_draw.sqlite` | `4,096` | Unmodified (`2026-11-16T01:17:19Z`) |
| Live SQLite WAL | `C:\Users\zeusd\AppData\Roaming\com.drawing.app\grand_bib_draw.sqlite-wal` | `4,021,152` | Unmodified (`2026-11-16T03:35:16Z`) |
| Server Secret | `C:\Users\zeusd\AppData\Roaming\com.drawing.app\.server_secret` | `32` | Unmodified (`2026-11-16T01:17:19Z`) |
| Release Central Server | `src-tauri\target\release\central_server.exe` | `5,188,096` | Unmodified |
| Release Desktop App | `src-tauri\target\release\grand-bib-draw.exe` | `31,406,592` | Unmodified |
| Production Crate | `src-tauri\Cargo.toml` | — | Pure MySQL `sqlx 0.8` only (zero `rusqlite` dependency) |

Note on `-shm`: Opening a WAL-mode database read-only on Windows attaches the volatile WAL-index shared-memory file (`grand_bib_draw.sqlite-shm`, `32,768` bytes), updating only its OS access mtime while leaving the `.sqlite` main file, `.sqlite-wal` transactions, and `.server_secret` strictly invariant (`source_unmodified_verified: true`).

---

## 2. Consistent Snapshot & Source Inspection

A transactionally consistent snapshot including all uncommitted WAL frames was created using the SQLite Online Backup API (`migration_tool\src\sqlite_inspect.rs`):

- **Snapshot File:** `migration_artifacts\sqlite_snapshot\grand_bib_draw_snapshot_20261116_040648_913.sqlite`
- **Snapshot Size:** `1,138,688` bytes (`278` pages × `4,096` bytes/page)
- **Snapshot SHA-256:** `b6d1aa6360617d2cae6b8b0df774f858bd01e6fb8818434d10f6246d5f65c0a4`
- **Secret Copy:** `migration_artifacts\sqlite_snapshot\.server_secret.snapshot` (`32` bytes, SHA-256 `a6399340cfb583124beccfa762842b6137c4b9aa26bb41216c7c67939562c755`)
- **SQLite Engine & Pragmas:** `3.46.0`, `journal_mode = wal`, `schema_version = 3`
- **`PRAGMA integrity_check`:** `["ok"]` (`integrity_ok = true`)
- **`PRAGMA foreign_key_check`:** `[]` (`0` violations)
- **SQLite `schema_migrations` History:**
  1. `version = 1`: `baseline_v1`
  2. `version = 2`: `centralized_sync_and_reliability_v2`
  3. `version = 3`: `super_admin_rbac_categories_sessions_v3`

---

## 3. Target MySQL Pre-Flight & Transactional Dry-Run

**Target Test Server:** MySQL `8.0.46-0ubuntu0.24.04.5` (`max_allowed_packet = 67,108,864` bytes / 64 MB)  
**Isolated Dry-Run Target Schema:** `citraland_marathon_migration_test` (`utf8mb4` / `utf8mb4_unicode_ci`)  
**Dry-Run Report:** [`migration_artifacts/dry_run_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/dry_run_report.json)

Pre-flight checks verified:
- **SQLx Migrations Applied Cleanly:** `_sqlx_migrations` initialized (`20261116000001_initial_schema.sql`, `20261116000002_admin_governance_and_sequences.sql`) without overwriting SQLx version tracking.
- **Schema Reconciliation:** All 12 operational tables + `schema_migrations` reported `matched`; `_sqlx_migrations` and `receipt_sequences` reported `mysql_only_expected`.
- **`utf8mb4_unicode_ci` Collision Scan:** Temporary-table MySQL collation probes plus Rust Unicode trim/lowercase scans across all unique keys (`participants.bib_number`, `users.username`, `categories.name`, `prize_receipts.receipt_number`, `prize_receipts.draw_id`, `idempotency_keys.key`) returned **0 collisions**.
- **Format & Graph Validation:** `0` timestamp parse failures, `0` invalid JSON payloads, `0` foreign-key orphans.
- **Transactional Rollback Proof:** Full ETL ran inside a single InnoDB transaction (`SET FOREIGN_KEY_CHECKS = 1`), transferred all rows + `receipt_sequences` initialization in memory, and executed `ROLLBACK`. Direct SQL verification confirmed every operational table in `citraland_marathon_migration_test` returned `0` rows after dry-run exit (`_sqlx_migrations = 2`).

---

## 4. Committed Test Migration & Deep Data Parity Results

Executed full committed migration (`--verify`) into `citraland_marathon_migration_test` (`migration_committed_report.json`, `validation_report.json`):

| Table | SQLite Rows | MySQL Rows | Missing / Extra PKs | Field Mismatches | Aggregate SHA-256 (SQLite == MySQL) |
| :--- | ---: | ---: | :---: | :---: | :--- |
| `categories` | 4 | 4 | 0 / 0 | 0 | `3319b568fb764132d68d688e97dee755666aae0a363bbe61711372339d856b9e` |
| `participants` | 1,000 | 1,000 | 0 / 0 | 0 | `0ccc6365eda50927bd757a1a665088357c2c06b0d91bb3ebc7e2cf03f60a9e0b` |
| `users` | 5 | 5 | 0 / 0 | 0 | `0a03a01674646a222e6e78693d794aa846170611e0807d0c8efb0c7e6bf72722` |
| `prizes` | 5 | 5 | 0 / 0 | 0 | `f8c81886dac9d9d3fef283c1b97693b6e766fc2d813730c741bd2aab31623c90` |
| `draw_settings` | 1 | 1 | 0 / 0 | 0 | `2612b04a3bfd9b70616d45b43505bd777aeeedabf4d1471778a5140a209618b6` |
| `draws` | 5 | 5 | 0 / 0 | 0 | `85fa60d852ba167eae02e9121c4a2b4b48a14ef1fcd632eb22521affc6a1e24d` |
| `audit_logs` | 46 | 46 | 0 / 0 | 0 | `354432b4527ef531914f5c925e2223e203ee6abf837ec8a497aa896ef3358284` |
| `prize_receipts` | 1 | 1 | 0 / 0 | 0 | `efa7f3fa59ac0e7395f8ddf6514318ad24c44fd735eae45ecddaa6fcd1430971` |
| `idempotency_keys` | 11 | 11 | 0 / 0 | 0 | `3b285f62b6f54c7fb046ddfe8e19638c3ffa411993b3c19661d2287841dadf31` |
| `stage_state` | 1 | 1 | 0 / 0 | 0 | `a3b9c87b7a123171343d75053c66edd7e98e89f658b7df3073790226d24c75ee` |
| `backup_history` | 16 | 16 | 0 / 0 | 0 | `5159c20a1a3f8704a661f8109dfdb91f064e5f038b33e4a688840aab237d5869` |
| `user_sessions` | 0 | 0 | 0 / 0 | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |

Additional parity & integrity assertions (`validation_report.json`):
- **Leading-Zero BIB Numbers:** `1,000` / `1,000` runners retain 6-character zero-padded BIBs (`LIKE '0%'`, `MIN = 6`, `MAX = 6`), including `000001`, `000490`, `000577`, `000686`, `000732`, `000932`.
- **Large Payloads & Images (Byte-for-Byte SHA-256 Matched):**
  - `stage_state.payload_json` (`current`): `318,475` bytes (`239191c7220ec5a3b5536e17dd8649d129913b9e4453cfb0e03aef3880d3f903`)
  - `prizes.image_path` (`bca` prize `069c2e9d-b23b-495d-8479-4ba6d946a0cb`): `155,710` bytes (`matched = true`)
  - `draw_settings.animation_config_json` (`default`): `3,149` UTF-8 bytes (`3,148` characters, `matched = true`)
  - `idempotency_keys.response_json` (`11` rows, up to `156,176` bytes): `11/11` `matched = true`
  - `prize_receipts.recipient_signature` (`Hendra Mahendra`, `15` bytes) and `audit_logs.new_value` (`72` bytes): `matched = true`
- **MySQL Integrity Queries:** `fk_orphan_count = 0`, `invalid_json_count = 0`, `_sqlx_migrations = 2`, and `receipt_sequences` verified at `REC-2026 -> next_val = 1` (aligned with `REC-2026-0001`).

---

## 5. Repeatability, Failure Safety & Live Application Verification

1. **Repeatability Across Independent Runs:**
   - Clean clone `citraland_marathon_migration_test_r2` Run 1 (`migration_r2_run1.json`) and clean wipe+re-run `--truncate-target --confirm-target-db citraland_marathon_migration_test_r2` Run 2 (`migration_r2_run2.json`) produced **100% identical** table SHA-256 digests across all 12 operational tables (`repeat_1_2 = True`, `repeat_2_3 = True`).
2. **Fail-Closed Safety Guards Verified:**
   - Re-running `migrate` on populated `citraland_marathon_migration_test` without `--truncate-target` refused overwrite cleanly (exit code `1`).
   - Running `--truncate-target --confirm-target-db wrong_name` refused cleanup cleanly (exit code `1`).
   - Targeting protected database name `citraland_marathon` with `--truncate-target` refused offline before opening a MySQL connection (exit code `1`).
3. **Standalone Tool Unit Tests (`cargo test --manifest-path migration_tool\Cargo.toml`):**
   - `6 passed; 0 failed` (secret redaction, timestamp parsing, protected DB & confirmation guards, FK orphan detection, case/pad-space collision detection, invalid JSON failure).
4. **Live Functional Verification Against Migrated MySQL DBs (`tests\test_migrated_mysql_functional.mjs`, Exit `0`):**
   - **Part A (`citraland_marathon_migration_test`, read & auth check):** Started `src-tauri\target\debug\central_server.exe` with copied `.server_secret.snapshot`. Verified `/api/health`, migrated password login for `operator`, `caller`, `receipt`, and `overview`, RBAC `403` enforcement on `/api/admin/overview`, `1,000` participants & leading-zero BIB lookups (`000001`, `000686`, `000732`), `5` prizes + `155,710`-byte image, `4` categories, `5` draws, `REC-2026-0001`, `318,475`-byte `stage_state`, `/api/stage/public-data`, and `/ws` `connection.welcome`.
   - **Part B (`citraland_marathon_migration_test_r2`, live mutating workflows):** Verified `SUPER_ADMIN` monitor & `/api/admin/overview`, `/api/admin/categories` CRUD, live single & multiple draws on migrated `Lucky Runner Hydro Pack` (`remaining_quantity: 3 -> 0`), calling confirmation, winner confirmation, WebSocket broadcasts, MySQL `.sql` backup generation, and gap-free receipt allocation (`REC-2026-0002`, followed by parallel concurrent issuance yielding `REC-2026-0003` and `REC-2026-0004` without collision).
