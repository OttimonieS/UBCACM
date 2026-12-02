# Central Server Startup Diagnostic & Remediation Report

**Application:** BCA × CitraLand Marathon 2026 (`Grand Bib Draw`, `4.1.2`)  
**Scope:** Root cause investigation and permanent fix for `central_server.exe` and `grand-bib-draw.exe` immediate exit / MySQL configuration resolution failure.

---

## 1. Symptoms Observed Before Fix

Launching `central_server.exe` directly (e.g., via double-click in Windows Explorer or from a working directory outside `%APPDATA%\com.drawing.app`) exited immediately with:

```text
ERROR: MySQL configuration incomplete. Provide DATABASE_URL or all of DB_HOST, DB_PORT, DB_NAME, DB_USER, and DB_PASSWORD (never falling back to SQLite).
```

Opening `grand-bib-draw.exe` when `.env` / `DB_*` configuration was missing also terminated silently after `Message` logging on stderr with no visible desktop dialog.

---

## 2. Root Causes Identified in Source Code

1. **Fragmented `.env` lookup order ([`src-tauri/src/mysql_config.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/mysql_config.rs)):**
   - The binary relied primarily on `--data-dir/.env` or current-working-directory `.env` after already checking paths inconsistently.
   - Double-clicking `central_server.exe` with `.env` stored beside the executable, inside `config\.env`, or at `C:\ProgramData\GrandBibDraw\.env` failed when the OS working directory differed or no `--data-dir` flag was supplied.
2. **Duplicate / Non-Interactive Terminal Pause ([`src-tauri/src/bin/central_server.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/bin/central_server.rs)):**
   - Double-clicked console launches closed the terminal window instantaneously on configuration/connection failure unless paused specifically for interactive terminals (`std::io::stdin().is_terminal()`), while automated watchdogs/CI subprocesses must never block when stdin is piped/non-interactive.
3. **Desktop Startup Visibility ([`src-tauri/src/lib.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/lib.rs)):**
   - GUI startup failures wrote only to console/stderr rather than persisting a startup diagnostic log or surfacing a clear native Windows `MessageBoxW` error explaining checked `.env` locations.
4. **Watchdog Duplicate Guard & Path Consistency ([`deploy_package/scripts/02_start_central_server_watchdog.ps1`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts/02_start_central_server_watchdog.ps1)):**
   - Watchdog did not reject an already-running `central_server` instance or explicitly forward `--log-dir` and `--config`.

---

## 3. Permanent Fixes Implemented

1. **Deterministic Ordered `.env` Discovery (`candidate_env_paths()` + `load_single_dotenv()` in [`mysql_config.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/mysql_config.rs)):**
   Checks and loads existing `.env` sources cleanly (without overriding already-set process environment variables):
   1. Explicit `--config` / `--env-file` / `GBD_ENV_FILE`
   2. `<data_dir>\.env` (when `--data-dir` / `GBD_DATA_DIR` is supplied)
   3. `<exe_dir>\.env`
   4. `<exe_dir>\config\.env`
   5. `<exe_parent_dir>\.env` and `<exe_parent_dir>\config\.env`
   6. `<cwd>\.env`
   7. `C:\ProgramData\GrandBibDraw\.env`
   8. `<default_data_dir>\.env` (`%APPDATA%\com.drawing.app\.env`)
   - Legacy `--db <sqlite>` flags remain strictly fail-closed (`DbError::Config`) with zero SQLite fallback.
   - `redact_sensitive()` strips DB URL passwords (`:***@`) and literal `DB_PASSWORD` substrings from all logs and CLI error output.
2. **MySQL Readiness Validation & Redacted Daily File Logging ([`central_server.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/bin/central_server.rs)):**
   - Executes `validate_readiness()` on startup (verifying MySQL version, `InnoDB` engine availability, and `utf8mb4` collation).
   - Writes redacted startup/error telemetry to daily log file `<log_dir>\central_server_YYYYMMDD.log`.
   - Prints full executable path, working directory, and every `.env` path checked when configuration is missing, pausing cleanly only when attached to an interactive terminal (`is_terminal()`).
3. **Desktop Startup Error Dialog & Diagnostic Log ([`lib.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/lib.rs)):**
   - Persists redacted startup diagnostics (`write_desktop_startup_log`) and displays a native Windows `MessageBoxW` when launched interactively without headless test flags (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` / `GBD_NO_DIALOG`).
4. **Remote WebSocket Cleanup on Browser Unload ([`realtimeClient.ts`](file:///c:/Users/zeusd/PWA/UBCACM/src/services/realtimeClient.ts)):**
   - Closes active WebSockets immediately on `pagehide` / `beforeunload` (and re-opens on `pageshow` if bfcache-restored), eliminating stale projector presence delays when browser Stage windows close or navigate away.

---

## 4. Verification Results (`tests/test_central_server_startup_resolution.mjs`)

Executed against rebuilt [`deploy_package/central_server/central_server.exe`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/central_server/central_server.exe) (`SHA-256: ee04041c7ea907336648782bc9abea6f893e6879c090b495d17691945b4d44c0`):

- **Rust Unit Tests (`app_lib`):**
  - `mysql_config::tests::test_candidate_env_paths_include_exe_dir_and_data_dir` — **PASS**
  - `mysql_config::tests::test_redact_sensitive_removes_url_and_literal_passwords` — **PASS**
- **Test 1 — Fail-Closed Diagnostics with Missing Config:**
  - Confirmed non-zero exit when zero `.env` / env vars exist, clear diagnostic listing checked `.env` paths, non-blocking piped stderr exit, and **zero** `.sqlite` fallback files created.
- **Test 2 — Zero-Argument Arbitrary-CWD Portable Launch (`CWD = %TEMP%`):**
  - Launched portable `central_server.exe` with **zero CLI arguments** from unrelated working directory `C:\Users\zeusd\AppData\Local\Temp`.
  - Auto-resolved `<exe_dir>\.env` & `<exe_dir>\dist`, connected to MySQL `8.0.46-0ubuntu0.24.04.5` (`InnoDB` / `utf8mb4_unicode_ci`), served HTTP `/api/health`, completed WebSocket welcome handshake, and generated redacted daily log `central_server_YYYYMMDD.log`.
