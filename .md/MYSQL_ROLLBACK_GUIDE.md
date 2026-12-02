# Phase 3 Rollback Guide (MySQL -> SQLite)

**Purpose:** Document immediate source, binary, and data rollback paths so operations can revert cleanly with zero data loss if required.

---

## 1. Pre-Cutover Posture (Current State)

Because production data cutover has **not** been executed yet:
- Production SQLite database `C:\Users\zeusd\AppData\Roaming\com.drawing.app\grand_bib_draw.sqlite` and `.server_secret` are completely untouched.
- Existing SQLite release binaries remain intact:
  - `src-tauri/target/release/central_server.exe`
  - `src-tauri/target/release/grand-bib-draw.exe`
  - `C:\Users\zeusd\AppData\Local\BCA x Citraland Marathon 2026\grand-bib-draw.exe`
- **No action is needed to keep using the existing SQLite production system right now.** Only MySQL debug builds (`src-tauri/target/debug/*.exe`) were compiled during Phase 3.

---

## 2. Source-Code Rollback (Reverting Workspace Back to SQLite Build)

This repository has no `.git` history, so exact pre-Phase-3 SQLite source files were captured untouched before Phase 3 edits inside `src-tauri/rollback_sqlite_snapshot/`.

To revert the Rust source tree cleanly to the pre-Phase-3 SQLite/rusqlite implementation:

```powershell
Copy-Item -Force src-tauri\rollback_sqlite_snapshot\Cargo.toml       src-tauri\Cargo.toml
Copy-Item -Force src-tauri\rollback_sqlite_snapshot\db.rs            src-tauri\src\db.rs
Copy-Item -Force src-tauri\rollback_sqlite_snapshot\admin_db.rs      src-tauri\src\admin_db.rs
Copy-Item -Force src-tauri\rollback_sqlite_snapshot\admin_routes.rs  src-tauri\src\admin_routes.rs
Copy-Item -Force src-tauri\rollback_sqlite_snapshot\server.rs        src-tauri\src\server.rs
Copy-Item -Force src-tauri\rollback_sqlite_snapshot\lib.rs           src-tauri\src\lib.rs
Copy-Item -Force src-tauri\rollback_sqlite_snapshot\bin\central_server.rs src-tauri\src\bin\central_server.rs

# Optional cleanup of MySQL-only files:
# Remove-Item src-tauri\src\mysql_config.rs
# Remove-Item src-tauri\tests\mysql_integration_tests.rs
# Remove-Item tests\test_mysql_central_server_e2e.mjs

cargo check --manifest-path src-tauri\Cargo.toml --all-targets
```

---

## 3. Operational Post-Cutover Rollback Procedure (If Production Already Switched to MySQL)

If an eventual live cutover to MySQL encounters a blocking issue during staging or event rehearsal:

1. **Freeze Writes & Stop MySQL Services:**
   - Stop `central_server.exe` (Ctrl+C or `Stop-Process -Name central_server`) and close any `grand-bib-draw.exe` desktop windows so active transactions drain and `db.close().await` completes.
   - Wait 5 seconds and confirm TCP port `8787` is no longer listening.
2. **Capture Final MySQL Snapshot (Preserve Forensic & Post-Cutover State):**
   - Before discarding anything in MySQL, export a logical dump from `citraland_marathon`:
     ```powershell
     mysqldump -h <DB_HOST> -P <DB_PORT> -u <ADMIN_USER> -p --single-transaction --routines --triggers citraland_marathon > pre_rollback_mysql_snapshot.sql
     ```
3. **Restore Pre-Cutover SQLite Artifact (or Apply Delta Export):**
   - During cutover, always copy the frozen `grand_bib_draw.sqlite` + `-wal`/`-shm` into a read-only archive (e.g. `grand_bib_draw.sqlite.pre_mysql_cutover`).
   - If rolling back before live event draws occurred, restore `grand_bib_draw.sqlite.pre_mysql_cutover` back to `%APPDATA%\com.drawing.app\grand_bib_draw.sqlite`.
   - Keep `.server_secret` intact (or restore its matching backup) so any active operator JWT tokens remain verifiable if using the same secret.
4. **Launch SQLite Binary:**
   - Launch the preserved SQLite release binary (`src-tauri\target\release\central_server.exe` or installed desktop app).
5. **Verify Health & Integrity:**
   - Confirm `/api/health` returns `"status": "ok"`, `"integrity_check": "ok"`, and `"foreign_key_violations": 0`.
   - Verify participant counts, prize `remaining_quantity` values, and draw/receipt counts match expectations.
