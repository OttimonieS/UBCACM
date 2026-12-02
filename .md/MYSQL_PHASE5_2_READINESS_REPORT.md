# Phase 5.2 Physical Venue Deployment Preparation & Readiness Report

**Application:** BCA × CitraLand Marathon 2026 (`Grand Bib Draw`, `4.0.1`)  
**Phase:** 5.2 — Physical Venue Deployment Preparation & Hardware Verification Tooling  
**Safety Compliance:** Production SQLite (`%APPDATA%\com.drawing.app\grand_bib_draw.sqlite`), `-wal`, `.server_secret`, `%LOCALAPPDATA%\BCA x Citraland Marathon 2026\`, and `src-tauri\target\release\` verified completely untouched. No production cutover performed.

---

## 1. Software Improvements Delivered in Phase 5.2

1. **Central Server LAN IP + Port UI & Live WebSocket Connection Test ([`serverConfig.ts`](file:///c:/Users/zeusd/PWA/UBCACM/src/services/serverConfig.ts), [`NetworkConnectionWidget.tsx`](file:///c:/Users/zeusd/PWA/UBCACM/src/components/common/NetworkConnectionWidget.tsx)):**
   - Added dedicated **Central Server LAN IPv4 / Host** (`server-config-host-input`) and **API & WS Port** (`server-config-port-input`) inputs synced with the server URL and strictly separate from login credentials.
   - Upgraded `testServerConnection()` to run both HTTP `/api/health` validation and a live WebSocket handshake test (`/ws?role=probe` receiving `connection.welcome`), surfacing HTTP latency, WebSocket latency, or separate HTTP vs WebSocket failure diagnostics (`server-connection-test-result`).
   - Corrected stale host description copy (`SQLite` -> `MySQL terpusat`).

2. **Dynamic Display Aspect Ratio Detection ([`DisplayManagementPanel.tsx`](file:///c:/Users/zeusd/PWA/UBCACM/src/components/operator/DisplayManagementPanel.tsx)):**
   - Replaced hardcoded `(16:9)` label with reduced aspect-ratio calculation (`formatDisplayAspectRatio(width, height)`), preserving hardware resolutions and displaying an explicit warning banner (`data-testid="projector-aspect-warning"`) when a non-16:9 display is attached.

---

## 2. Deployment Package & Automation Deliverables

Assembled clean, checksummed deployment package at [`deploy_package/`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package) ([`SHA256SUMS.txt`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/SHA256SUMS.txt)):
- **Central Server + Migration Binaries & Dist:** `deploy_package\central_server\central_server.exe` (`SHA256: fadc7bd7b2c5b4939aa1ccc4224c08cca9c17047e8f66c8dab7e6f710e3d1aca`), `sqlite_to_mysql_migrator.exe` (`7f1c05be...`), and compiled `dist\`.
- **Windows Client Installers (`4.0.1`):** MSI (`BCA x Citraland Marathon 2026_4.0.1_x64_en-US.msi`, SHA-256 `45c175ac...`) and NSIS setup (`BCA x Citraland Marathon 2026_4.0.1_x64-setup.exe`, SHA-256 `70c1d8ff...`).
- **Operational Scripts & Docs:**
  - [`deploy_package/scripts/01_provision_mysql_windows.sql`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts/01_provision_mysql_windows.sql) — creates `citraland_marathon` (`utf8mb4_unicode_ci`) & localhost-only `'marathon_app'@'127.0.0.1'` / `'localhost'`.
  - [`deploy_package/config/.env.template`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/config/.env.template) — template without embedded secrets.
  - [`deploy_package/scripts/02_start_central_server_watchdog.ps1`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts/02_start_central_server_watchdog.ps1) — MySQL `MySQL80` preflight, daily stdout/stderr logs, crash restart watchdog.
  - [`deploy_package/scripts/03_configure_venue_firewall.ps1`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts/03_configure_venue_firewall.ps1) — allows inbound TCP `8787` (`Private`/`Domain`) and blocks inbound TCP `3306` on venue LAN.
  - [`deploy_package/scripts/04_verify_venue_network.ps1`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts/04_verify_venue_network.ps1) — tests HTTP `/api/health`, `/api/stage/public-data`, live WebSocket handshake, LAN IPv4s, and Windows connected monitor resolutions/aspect ratios.
- **Runbooks Created:**
  - [`MYSQL_WINDOWS_SERVER_SETUP.md`](file:///c:/Users/zeusd/PWA/UBCACM/MYSQL_WINDOWS_SERVER_SETUP.md)
  - [`PHYSICAL_DEPLOYMENT_RUNBOOK.md`](file:///c:/Users/zeusd/PWA/UBCACM/PHYSICAL_DEPLOYMENT_RUNBOOK.md)
  - [`PROJECTOR_HARDWARE_VERIFICATION.md`](file:///c:/Users/zeusd/PWA/UBCACM/PROJECTOR_HARDWARE_VERIFICATION.md)
  - [`NETWORK_ACCEPTANCE_CHECKLIST.md`](file:///c:/Users/zeusd/PWA/UBCACM/NETWORK_ACCEPTANCE_CHECKLIST.md)

**Architectural Finding Verified in Source ([`src-tauri/src/lib.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/lib.rs#L776-L785)):** Because standalone `grand-bib-draw.exe` initializes MySQL connection configuration at startup, Operator, Projector, and Display PCs should access the Central Server via **Microsoft Edge / Chrome** (`http://<SERVER_LAN_IP>:8787`), keeping MySQL bound to `127.0.0.1:3306` on the Central Server PC with zero database passwords or `.server_secret` files on client machines.

---

## 3. Verified Controlled Recovery & Preserved Phase 5.1 Suite Results

### Phase 5.2 Controlled Recovery & Security Suite ([`tests/test_phase5_2_recovery.mjs`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_phase5_2_recovery.mjs) -> [`phase5_2_recovery_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_2_recovery_report.json)) — `PASS`
Executed against isolated MySQL `8.0.46` database `citraland_phase5_2_recovery`:
- **Config UI + Dual HTTP/WS Test:** Verified `ConnectionSettingsModal` separate LAN IPv4 + Port fields and live `HTTP Health (87ms) & WebSocket Sync (21ms) Siap`.
- **Operator Network Disconnect -> Reconnect:** `PASS` (recovered live WS & projector presence).
- **Projector Network Disconnect -> Reconnect:** `PASS` (recovered `stage.pong` heartbeat).
- **Stage Room Restart:** `PASS` (restored persisted `FINAL_CELEBRATION` scene from MySQL `stage_state` and re-registered).
- **Central Server Restart (same port):** `PASS` (JWT sessions & client WS sync intact).
- **MySQL Service Restart (`service mysql restart`):** `PASS` (SQLx pool recovered transparently; `/api/health` returned `database.ok: true`).
- **Tauri Desktop Close & Reopen (MSI-unpacked `4.0.1`):** `PASS` (`2` launches verified; zero confirmed winners lost — exact match across all `6` confirmed winner IDs/BIBs before & after faults).
- **Security Scan:** Zero `GbdTestMySql` passwords or `.server_secret.snapshot` strings in built `dist/assets/*.js`; migrated `sysadmin` preserves `must_change_password = 1`.

### Post-Edit Phase 5.1 Verification Chain — `PASS`
Re-executed after final UI edits:
- `oxlint` on all modified Phase 5.2 UI & test files: `0` errors (`1` pre-existing `set-state-in-effect` warning in `NetworkConnectionWidget.tsx`).
- `tests/test_phase5_frontend_and_event_sim.mjs`: `PASS` ([`phase5_frontend_sim_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_frontend_sim_report.json)).
- `tests/test_phase5_backup_restore.mjs`: `PASS` ([`phase5_backup_restore_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_backup_restore_report.json)).
- `tests/test_phase5_1_lan_and_installer.mjs`: `PASS` on LAN IPv4 `172.16.100.230:62069` & MSI unpack ([`phase5_1_lan_installer_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_1_lan_installer_report.json)).
- `tests/test_phase5_desktop_tauri.mjs`: `PASS` ([`phase5_desktop_tauri_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_desktop_tauri_report.json)).
- `tests/test_grand_draw_workflow.mjs`: `PASS` (`6/6`).

---

## 4. Items Pending User Hardware (`REQUIRES PHYSICAL VERIFICATION`)

All physical venue & hardware steps are documented in the checklists above and remain unexecuted on real event equipment:
1. Windows Central Server MySQL `8.0.46` provisioning (`MySQL80`) + `sysadmin` first-login password rotation on venue server hardware.
2. Clean-PC interactive GUI wizard installation, shortcut checks, uninstall, and reinstall via `4.0.1` `.msi` / `-setup.exe`.
3. Physical 4-PC venue LAN connectivity across venue Ethernet switch / Wi-Fi, Defender Firewall confirmation (TCP `8787` open, `3306` blocked), and physical unplug/reconnect rehearsal.
4. External 16:9 `1920×1080` / `3840×2160` projector / LED wall visual verification (multi-monitor positioning, borderless fullscreen, Multi-Draw cards, 5-emitter confetti, Final Ceremony, and Control Room click-to-celebrate).
