# SQLite-to-MySQL Data Migration, Verification & Rollback Plan

**Status:** Phase 2 Design Deliverable (Production SQLite Untouched — Zero Migrations Executed Yet)

---

## 1. Secure MySQL Configuration Specification

Database credentials MUST NEVER be hardcoded in Rust source, `.sql` migrations, Vite env files (`VITE_*`), React code, API health/database responses, or stdout logs.

### Environment & CLI Configuration Contract
| Parameter | Env Variable | CLI Flag (`central_server`) | Default | Description |
|---|---|---|---|---|
| Database Engine | `DB_TYPE` | `--db-type` | `mysql` *(in Phase 3)* | Explicitly targets `mysql` (supports staged dual-driver transition) |
| MySQL Host | `DB_HOST` | `--db-host` | `127.0.0.1` | Hostname / LAN IP of MySQL 8.0+ server |
| MySQL Port | `DB_PORT` | `--db-port` | `3306` | TCP port |
| Database Name | `DB_NAME` | `--db-name` | `citraland_marathon` *(or `grand_bib_draw`)* | Schema name |
| Application User | `DB_USER` | `--db-user` | `marathon_app` | Least-privilege MySQL user (no `SUPER`, no `DROP DATABASE`) |
| Password | `DB_PASSWORD` | *(Env / `.env` / prompt only — NEVER CLI arg logged to `ps`)* | Required | Supplied solely via `DB_PASSWORD` or `DATABASE_URL` env var |
| Full URL (Optional) | `DATABASE_URL` | `--database-url` | — | Overrides split vars when provided (`mysql://user:pass@host:3306/db`) |
| Max Pool Connections | `DB_POOL_MAX` | `--db-pool-max` | `16` | `sqlx::MySqlPool` ceiling |
| TLS Mode | `DB_SSL_MODE` | `--db-ssl-mode` | `PREFERRED` | Pure-Rust `rustls` (`DISABLED`, `PREFERRED`, `REQUIRED`, `VERIFY_CA`) |
| App Data Directory | `GBD_DATA_DIR` | `--data-dir` | `%APPDATA%\com.drawing.app` | Stores `.server_secret`, `server_config.json`, `backups/` |

### Desktop & Secret Protection Rules
- On host machines, store runtime secrets in a host-local OS environment variable or `.env` file alongside `%APPDATA%\com.drawing.app\` (covered by [.gitignore](file:///C:/Users/zeusd/PWA/UBCACM/.gitignore)).
- Update `server.rs::static_or_spa_handler` (already blocking `.env`, `server_config.json`, `.server_secret`, `*.sqlite`, `*.sql`) to guarantee HTTP `403 Forbidden`.
- Both `/api/health` and `/api/admin/database` (`admin_get_database_monitor`) must expose **only** `database_type`, `driver`, `database_name`, `max_connections`, and `ssl_mode` — never `DB_USER`, `DB_PASSWORD`, or raw connection URLs.
- Provision a dedicated least-privilege MySQL runtime user:
  ```sql
  CREATE USER 'marathon_app'@'%' IDENTIFIED BY '<STRONG_SECRET>';
  GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, LOCK TABLES, SHOW VIEW
    ON citraland_marathon.* TO 'marathon_app'@'%';
  ```

---

## 2. Authoritative SQLite Source Inspection & Safe WAL Extraction

Verified authoritative production DB on this host:
- **Path:** `C:\Users\zeusd\AppData\Roaming\com.drawing.app\grand_bib_draw.sqlite`
- **Journal Mode:** **`WAL`** (`grand_bib_draw.sqlite` `4,096 B` header + **`3.64 MB` `-wal`** + `32 KB` `-shm`).
- **Companion HMAC Secret:** `C:\Users\zeusd\AppData\Roaming\com.drawing.app\.server_secret` (`32 B` — MUST be preserved verbatim across cutover!).

### Mandatory WAL Extraction Protocol (Zero Lost Frames)
> [!CAUTION]
> Copying `grand_bib_draw.sqlite` alone with `cp` / File Explorer drops everything in `-wal` and produces an empty or corrupted database!

Every pre-migration snapshot and data extraction **MUST** use Option A or Option B below:
1. **Option A — Clean Stop + WAL Checkpoint (Recommended for Production Cutover):**
   - Stop `grand-bib-draw.exe` and `central_server.exe` cleanly so no active writer holds locks.
   - Open `grand_bib_draw.sqlite` via `rusqlite` and execute `PRAGMA wal_checkpoint(TRUNCATE);` + `PRAGMA integrity_check;` + `PRAGMA foreign_key_check;`.
   - Copy an immutable archival backup (`backups/pre_migration_mysql_<UTC_STAMP>.sqlite`) via `rusqlite::backup::Backup`.
2. **Option B — SQLite Online Backup API (Safe Rehearsal / Dry-Run While Running):**
   - Use `rusqlite::backup::Backup::run_to_completion` into a temporary read-only snapshot file (which atomically merges committed `-wal` frames into a consistent self-contained `.sqlite` file without stopping any reader), then run ETL reading solely from that frozen snapshot.

---

## 3. Dependency-Ordered ETL Transfer Specification

Implemented as a standalone migration subcommand or tool (e.g., `central_server.exe migrate-sqlite-to-mysql --source <sqlite_snapshot> --verify [--dry-run]`), operating **transactionally** (rollback cleanly or abort immediately on any failed record — **never** silently skip invalid rows).

### MySQL Target Preparation Before Loading
1. Verify MySQL server `max_allowed_packet >= 67108864` (64 MB) and `sql_mode` contains `STRICT_TRANS_TABLES`.
2. Ensure clean empty target database (or `--truncate-first` ONLY in explicit repeatable test/dry-run mode) with migrations `20261116000001` and `20261116000002` already applied.
3. Keep `FOREIGN_KEY_CHECKS = 1` **enabled** during import so invalid parent-child links fail loudly at the exact offending record!

### Strict Topological Table Insertion Order
| Step | Source SQLite Table | Target MySQL Table | Live Rows (Verified) | Key Transformations & Integrity Checks |
|---|---|---|---|---|
| 1 | `schema_migrations` | `schema_migrations` | 3 | `INSERT ... ON DUPLICATE KEY UPDATE applied_at = VALUES(applied_at)` (convert RFC 3339 -> `DATETIME(6)` UTC) |
| 2 | `categories` | `categories` | 4 | Preserve exact UUID/ID, trim/keep exact `name`, `is_active` (`0/1` -> `TINYINT(1)`), `created_at`, `updated_at` |
| 3 | `draw_settings` | `draw_settings` | 1 | Overwrite seeded `'default'` row cleanly using `ON DUPLICATE KEY UPDATE` so event branding, `allow_multiple_wins`, and `3,149 B` `animation_config_json` (all 46 Grand Prize settings) match verbatim; check `JSON_VALID(animation_config_json)` |
| 4 | `users` | `users` | 5 | Preserve `id`, `username`, `password_hash` (Argon2id PHC 97 B or SHA-256 64 B), `salt`, `role`, `is_active`, `token_version`, `must_change_password`, `password_status`, `password_changed_at`, `created_by`, `created_at`, `updated_at`, `last_login_at` |
| 5 | `participants` | `participants` | 1,000 | Preserve UUID `id` and exact leading-zero `bib_number` (`'000001'`..`'001000'`) byte-for-byte in chunks of `500` inside transactions |
| 6 | `prizes` | `prizes` | 5 | Preserve `id`, `quantity`, `remaining_quantity`, `status` (`active`/`disabled`/`archived`), full `155,710 B` base64 `image_path` without truncation, `image_settings_json`, `version` |
| 7 | `draws` | `draws` | 5 | Verify parent `prize_id` and `participant_id` exist; preserve `prize_name_snapshot`, `prize_tier_snapshot`, `bib_number_snapshot`, `draw_status`, `call_status`, `receipt_status`, `receipt_id`, `draw_batch_id`, `batch_index`, `batch_total`, `drawn_at`, `confirmed_at` |
| 8 | `prize_receipts` | `prize_receipts` | 1 | Verify parent `draw_id` exists; preserve `receipt_number` (`REC-2026-0001`), custom `handover_date` string (`VARCHAR(64)`), `recipient_id_card`, both signature blobs (`MEDIUMTEXT`) |
| 9 | `receipt_sequences` *(derived)* | `receipt_sequences` | 1 | Seed `REC-2026` `next_val = COALESCE(MAX(CAST(SUBSTRING_INDEX(receipt_number, '-', -1) AS UNSIGNED)), 0)` from imported `prize_receipts` so the next issued receipt increments cleanly (`0002`+) with zero collision |
| 10 | `user_sessions` | `user_sessions` | 0+ | Verify parent `user_id` exists; preserve active and historical revoked sessions |
| 11 | `audit_logs` | `audit_logs` | 46 | Preserve full chronological `audit_logs` including `previous_value`, `new_value`, `result`, `actor_username`, `actor_role`, `client_ip` |
| 12 | `stage_state` | `stage_state` | 1 | Preserve `'current'` row including full `318,475 B` `payload_json` and exact monotonic `revision` integer |
| 13 | `idempotency_keys` | `idempotency_keys` | 11 | Preserve full `156,176 B` `response_json` payloads using quoted `` `key` `` identifier |
| 14 | `backup_history` | `backup_history` | 12 | Preserve historical backup ledger metadata |

### Timestamp Parsing Rule (RFC 3339 -> UTC `DATETIME(6)`)
- Every SQLite ISO timestamp (`chrono::DateTime::parse_from_rfc3339(ts)` -> `.with_timezone(&Utc)`) converts losslessly to MySQL `DATETIME(6)` (microsecond precision). Log + abort cleanly on any unparseable timestamp (no `NULL` coercion on `NOT NULL` timestamps).

---

## 4. Repeatable Post-Migration Validation Suite

Immediately after loading (or during repeatable `--dry-run` staging runs), execute these automated parity assertions against SQLite source vs MySQL target:

1. **Row-Count Parity:** Exact 1:1 count match across all 13 tables (`participants`, `prizes`, `draws`, `prize_receipts`, `draw_settings`, `users`, `categories`, `user_sessions`, `audit_logs`, `stage_state`, `idempotency_keys`, `backup_history`, `schema_migrations`).
2. **Large Payload & Base64 Integrity (`SUM(OCTET_LENGTH(...))`):**
   - `OCTET_LENGTH(stage_state.payload_json)` equals SQLite `LENGTH(CAST(payload_json AS BLOB))` (`318,475 B`).
   - `SUM(OCTET_LENGTH(prizes.image_path))` and `MAX(OCTET_LENGTH(idempotency_keys.response_json))` match SQLite byte-for-byte.
   - `SELECT id FROM draw_settings WHERE animation_config_json IS NOT NULL AND JSON_VALID(animation_config_json) = 0` returns **0 rows**.
3. **Leading-Zero Bib Spot Checks:**
   - Verify `SELECT bib_number FROM participants WHERE bib_number = '000001'` returns exact 6-character string `'000001'` (never stripped to `'1'`).
4. **Password Hash & Login Parity:**
   - Verify every imported user row has identical `(password_hash, salt, role, must_change_password, token_version)` and confirm test logins for both legacy SHA-256 accounts (`operator`, `caller`, `receipt`, `overview`) and Argon2id `SUPER_ADMIN` (`sysadmin`) authenticate with `200 OK` against the MySQL staging instance.
5. **Foreign Key & Receipt Sequence Integrity:**
   - `SELECT COUNT(*) FROM draws d LEFT JOIN prizes p ON d.prize_id=p.id LEFT JOIN participants u ON d.participant_id=u.id WHERE p.id IS NULL OR u.id IS NULL` -> `0`.
   - Confirm `receipt_sequences.next_val >= COUNT(*) FROM prize_receipts`.

---

## 5. Cutover, Dual-Write Prohibition & Rollback Strategy

### Single-Primary Rule (No Split-Brain)
- **NEVER write concurrently to both SQLite and MySQL as independent primaries.**
- Before Phase 3 cutover, `grand_bib_draw.sqlite` stays completely untouched on SQLite. During cutover, `central_server.exe` / `grand-bib-draw.exe` switches configuration strictly from SQLite to MySQL in one clean maintenance window:
  1. Stop running `grand-bib-draw.exe` / `central_server.exe`.
  2. Run `PRAGMA wal_checkpoint(TRUNCATE)` and create an immutable read-only archival backup (`backups/pre_mysql_cutover_<timestamp>.sqlite`) + backup `.server_secret`.
  3. Run MySQL DDL migrations + SQLite-to-MySQL import + automated parity validation (Section 4).
  4. Leave the existing `%APPDATA%\com.drawing.app\grand_bib_draw.sqlite` untouched on disk as the cold rollback baseline (or archive read-only as `grand_bib_draw.sqlite.pre_mysql_archive`), preserving `.server_secret` untouched!
  5. Start MySQL-backed `central_server.exe` / `grand-bib-draw.exe` and verify `/api/health`, `/api/stage/public-data`, login, and dry-run backup creation.

### Rollback Procedure (Zero Data Loss)
1. **Immediate Rollback Before New Event Writes Occur:**
   - Stop MySQL-backed server/app.
   - Re-deploy previous SQLite build + restore the archived `.sqlite` + `.server_secret` cleanly (zero changes occurred to SQLite after cutover).
2. **Rollback After Live Draws / Receipts Have Occurred on MySQL:**
   - **Never silently overwrite SQLite without exporting post-cutover MySQL events!**
   - Before stopping MySQL (or from MySQL server), take a full MySQL logical SQL dump (`backups/pre_rollback_<timestamp>.sql`) so every post-cutover draw, confirmation, handover receipt, and audit entry is preserved.
   - Use a deterministic reverse-delta export tool (`export-mysql-to-sqlite --target <rollback.sqlite>`) querying all tables in the exact same 13-table dependency order from MySQL into a fresh validated SQLite WAL file (preserving leading-zero Bibs, Argon2id hashes, `prize_name_snapshot`, receipts, and audit trail), verify SQLite `PRAGMA integrity_check == ok` + row counts against MySQL, and start the prior SQLite build against that validated SQLite file.
