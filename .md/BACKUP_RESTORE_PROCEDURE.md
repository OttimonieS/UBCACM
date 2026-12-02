# Backup, Restore & Rollback Procedure — BCA × CitraLand Marathon 2026

**Release Version:** `4.1.2`  
**Authoritative Database:** MySQL `8.0.46` (`InnoDB`, `utf8mb4_unicode_ci`)  
**Backup Engine:** Pure-Rust consistent `REPEATABLE READ` logical `.sql` exporter inside `app_lib` ([`src-tauri/src/db.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/db.rs)).

---

## 1. Automated & On-Demand Backups

- **Scheduled Interval Backups:** `central_server.exe` triggers a consistent MySQL backup on startup and every `GBD_BACKUP_INTERVAL_SECS` seconds (default `600` = 10 minutes) into `GBD_BACKUP_DIR` (`C:\ProgramData\GrandBibDraw\backups`).
- **On-Demand Backups:** Authorized operators and `SUPER_ADMIN` can trigger immediate backups via `POST /api/backups` or `POST /api/admin/database/backup` (`/system-admin`).
- **Retention & Security:** Backups contain full event state, password hashes, and audit logs. Restrict `C:\ProgramData\GrandBibDraw\backups\` NTFS ACLs strictly to `Administrators` and `SYSTEM`, and confirm `/backups/*` over HTTP remains blocked (`403 Forbidden`).

---

## 2. Self-Contained `.sql` Restore Procedure (Blank Schema Recovery)

Verified end-to-end against `4.1.2` release binaries inside [`tests/test_phase5_backup_restore.mjs`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_phase5_backup_restore.mjs) (`citraland_phase5_1_accept` -> `citraland_phase5_1_restore`):

1. Stop `central_server.exe` gracefully (`Ctrl+C`) so active transactions drain.
2. Create or clean the recovery schema (`utf8mb4` / `utf8mb4_unicode_ci`):
   ```sql
   DROP DATABASE IF EXISTS `citraland_marathon_restore`;
   CREATE DATABASE `citraland_marathon_restore` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
3. Import the latest verified `.sql` dump as a privileged DB admin (dump includes `SHOW CREATE TABLE` DDL, `DELETE FROM`, `INSERT IGNORE`, `_sqlx_migrations` binary checksums, `draw_settings`, `animation_config_json`, and `receipt_sequences`):
   ```powershell
   $env:MYSQL_PWD = "<ROOT_OR_ADMIN_PASSWORD>"
   Get-Content -Raw "C:\ProgramData\GrandBibDraw\backups\<backup_file>.sql" | & "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" --protocol=TCP -h 127.0.0.1 -P 3306 -u root citraland_marathon_restore
   Remove-Item Env:MYSQL_PWD
   ```
4. Update `.env` (`DB_NAME=citraland_marathon_restore` or swap schema cleanly) and start `central_server.exe`.
5. Confirm `/api/health` reports `"ok": true`, `"foreign_key_violations": 0`, expected participant/prize/winner/receipt counts, and preserved `.server_secret` session signing.

---

## 3. Emergency Pre-Cutover SQLite Rollback Archive

An immutable pre-cutover rollback archive was created at [`migration_artifacts/sqlite_rollback_archive/`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/sqlite_rollback_archive):
- `grand_bib_draw_rollback_20261117_102822.sqlite` (`1,138,688` bytes, SHA-256 `b6d1aa6360617d2cae6b8b0df774f858bd01e6fb8818434d10f6246d5f65c0a4`)
- `.server_secret.rollback_20261117_102822` (`32` bytes, SHA-256 `a6399340cfb583124beccfa762842b6137c4b9aa26bb41216c7c67939562c755`)

Do **not** modify or overwrite files inside `migration_artifacts\sqlite_snapshot\` or `migration_artifacts\sqlite_rollback_archive\`. If an issue occurs **before** live venue writes begin on MySQL, restore `.server_secret` and re-run `sqlite_to_mysql_migrator.exe migrate` onto a clean schema (or revert to the pre-Phase-3 SQLite snapshot using [`rollback_sqlite_snapshot`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/rollback_sqlite_snapshot) if ever reverting binaries). After live venue draws begin on MySQL, always export a MySQL `.sql` backup before any recovery operation so zero confirmed venue winners are lost.
