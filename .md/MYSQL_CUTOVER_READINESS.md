# Production MySQL Cutover Readiness Assessment

**Project:** BCA × CitraLand Marathon 2026  
**Assessment Date:** 2026-11-16  
**Overall Readiness Status:** **READY FOR CONTROLLED CUTOVER** (Pending Target Windows/Production MySQL Server Provisioning & Operator Window)

---

## 1. Readiness Scorecard

| Readiness Gate | Status | Evidence |
| :--- | :---: | :--- |
| Phase 1–3 MySQL Backend Parity | **PASS** | `src-tauri` compiled cleanly (`cargo check --all-targets` exit `0`), pure MySQL `sqlx` backend verified. |
| Production Data Freeze Compatibility | **PASS** | Online Backup API captured WAL database (`1,138,688` B snapshot, SHA-256 `b6d1aa...0a4`) strictly read-only without mutating `.sqlite`, `-wal`, or `.server_secret`. |
| Schema & Collation Compatibility | **PASS** | 0 schema diffs across 12 operational tables + `schema_migrations`; 0 `utf8mb4_unicode_ci` case/whitespace collisions; 0 timestamp/JSON/FK errors. |
| 100% Data & Payload Integrity | **PASS** | `validation_report.json`: `all_passed = true`, `12/12` tables SHA-256 matched (`1,000` runners with 6-digit leading-zero BIBs, `155,710`-byte prize image, `318,475`-byte `stage_state`, `REC-2026-0001`). |
| Receipt Sequence Continuity | **PASS** | Derived `receipt_sequences` (`REC-2026`, `next_val = 1`) verified live: subsequent receipt allocated `REC-2026-0002`, and parallel receipts generated `REC-2026-0003` & `REC-2026-0004` gap-free. |
| Repeatability & Safety Guards | **PASS** | Multiple isolated migrations produced identical table hashes; duplicate-target, confirmation-mismatch, and protected DB name (`citraland_marathon`) refusals tested (`6/6` unit tests + CLI checks pass). |
| Live Application Workflow Verification | **PASS** | `tests\test_migrated_mysql_functional.mjs` exit `0` against migrated MySQL DBs covering multi-role login, `/api/admin/*`, WS sync, single/multi draws, calling, receipts, and `.sql` backups. |

---

## 2. Production Cutover Prerequisites (Event-Day Checklist)

Before running production cutover (see [`MYSQL_DEPLOYMENT_GUIDE.md`](file:///c:/Users/zeusd/PWA/UBCACM/MYSQL_DEPLOYMENT_GUIDE.md) and [`MYSQL_ROLLBACK_GUIDE.md`](file:///c:/Users/zeusd/PWA/UBCACM/MYSQL_ROLLBACK_GUIDE.md)):

1. **Provision Target Production MySQL 8.0+ Instance:**
   - Ensure InnoDB engine, `character_set_server = utf8mb4`, `collation_server = utf8mb4_unicode_ci`, and `max_allowed_packet >= 67108864` (64 MB) to safely handle `stage_state` and base64 prize images.
   - Create dedicated least-privilege MySQL application user with privileges scoped to the production schema (`citraland_marathon`).
2. **Freeze Write Traffic & Capture Final Snapshot:**
   - Stop any active SQLite-backed `grand-bib-draw.exe` / `central_server.exe` instances briefly during cutover window so zero late draws occur after snapshot.
   - Run `sqlite_to_mysql_migrator.exe snapshot --out-dir <cutover_snapshot_dir>` and record `snapshot_sha256`.
   - Retain a read-only archive copy of `%APPDATA%\com.drawing.app\grand_bib_draw.sqlite` (+ `-wal` if present) and `.server_secret` as the instant rollback baseline.
3. **Execute Cutover Dry-Run -> Migrate -> Validate:**
   - Run `dry-run --apply-migrations` against the newly provisioned empty production MySQL schema.
   - Run `migrate --verify` and confirm `all_passed: true`, `fk_orphan_count: 0`, and `invalid_json_count: 0`.
4. **Configure Signing Secret & Super Admin Access:**
   - Preserve `.server_secret` in the configured Central Server `--data-dir` (`.server_secret.snapshot`).
   - Remember migrated `sysadmin` (`SUPER_ADMIN`) currently has `must_change_password = 1`; force immediate password rotation upon first `/system-admin` login cleanly (or rotate via secure setup before stage doors open).
5. **Configure Central Server & Client Connections:**
   - Configure `DATABASE_URL` (or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL_MODE`) cleanly via environment / secure `.env`.
   - Deploy MySQL-backed `central_server.exe` and desktop build, verify `/api/health` (`database.ok = true`) and `/api/stage/public-data` on the projector before admitting audience.

---

## 3. Rollback Readiness

- Production SQLite + `.server_secret` remains completely untouched until cutover; keeping an archive snapshot created immediately after stopping legacy traffic guarantees instant fallback readiness (see [`MYSQL_ROLLBACK_GUIDE.md`](file:///c:/Users/zeusd/PWA/UBCACM/MYSQL_ROLLBACK_GUIDE.md)).
- Note that any draws or receipts created **after** production MySQL go-live reside only in MySQL (`backup_history` `.sql` backups + live InnoDB tables), so fallback back to SQLite after live draws begins should only be invoked during the pre-show smoke check window or with explicit data export.
