# Phase 5.1 Production Readiness Closure Report

**Project:** BCA × CitraLand Marathon 2026 (`Grand Bib Draw`)  
**Scope:** Close Phase 5 software gaps in [`staging_release_target/`](file:///c:/Users/zeusd/PWA/UBCACM/staging_release_target), establish an honest clean-room verification baseline on MySQL `8.0.46`, and separate verified local/LAN-interface behavior from physical venue tests requiring separate hardware.  
**Production Safety:** Zero changes were made to `%APPDATA%\com.drawing.app\grand_bib_draw.sqlite`, `-wal`, `.server_secret`, `%LOCALAPPDATA%\BCA x Citraland Marathon 2026\`, or `src-tauri\target\release\`.

---

## 1. Live Stage Monitor Connection Status & LAN Heartbeat Fix

### Root Cause
In Phase 5, separate isolated browsers (no shared `BroadcastChannel` or Tauri IPC) rendered `data-projector-connected="false"` in the Control Room even when `/stage` was open and receiving `stage.state_updated` broadcasts over WebSocket:
1. [`StageSyncBus.sendStageHeartbeat()`](file:///c:/Users/zeusd/PWA/UBCACM/src/services/stageSync.ts#L1099-L1119) and [`StageSyncBus.pingProjector()`](file:///c:/Users/zeusd/PWA/UBCACM/src/services/stageSync.ts#L1081-L1086) only dispatched local `BroadcastChannel` / Tauri events and never sent `stage.pong` / `stage.ping` over WebSocket.
2. [`StageSyncBus.recordProjectorHeartbeat()`](file:///c:/Users/zeusd/PWA/UBCACM/src/services/stageSync.ts#L455-L479) had no expiry callback after its `6,500ms` liveness window, so silent disconnects did not notify connection subscribers.
3. [`server.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/server.rs#L2395-L2408) omitted `connected_clients` from `connection.welcome`, so an Operator loading Control Room after `/stage` connected waited without initial presence.
4. [`startOperatorStageBridge()`](file:///c:/Users/zeusd/PWA/UBCACM/src/services/stageLanBridge.ts#L12-L89) ignored `connection.welcome`, `clients.updated`, and WebSocket status transitions.
5. [`ControlRoomPage.tsx`](file:///c:/Users/zeusd/PWA/UBCACM/src/pages/operator/ControlRoomPage.tsx#L396-L412) subscribed to `'*'` and triggered `loadData()` (re-fetching 1,000 participants and draw history) on every `stage.pong` telemetry tick.

### Implemented Changes
- **[`src-tauri/src/server.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/server.rs#L2405):** Added `"connected_clients": state.hub.list_clients()` to `connection.welcome`.
- **[`src/services/stageSync.ts`](file:///c:/Users/zeusd/PWA/UBCACM/src/services/stageSync.ts):** Wired `pingProjector()` to send WS `stage.ping` (when running as Operator), wired `sendStageHeartbeat()` to send WS `stage.pong` every `2.5s` from `/stage`, and added a `6.6s` `scheduleHeartbeatExpiry()` timer calling `notifyConnectionListeners(false)` if heartbeats stop.
- **[`src/services/stageLanBridge.ts`](file:///c:/Users/zeusd/PWA/UBCACM/src/services/stageLanBridge.ts):** Handled `connection.welcome` and `clients.updated` (`role === 'projector'`) presence, `stage.pong`, initial ping if already connected, and WS disconnect probing (`markProjectorClosed()` followed by local BC/Tauri `pingProjector()`).
- **[`src/pages/operator/ControlRoomPage.tsx`](file:///c:/Users/zeusd/PWA/UBCACM/src/pages/operator/ControlRoomPage.tsx):** Subscribed to `realtimeClient.subscribeStatus`, surfaced genuine `Connected` / `Disconnected` / `Connecting` / `Synchronizing` / `Error` states (`data-connection-state` + `data-projector-connected`), filtered non-DB WS telemetry out of `loadData()`, and ensured unique `control-room-projector-status` / `control-room-projector-status-badge` `data-testid`s.

### Verification Result (`PASS`)
Verified in [`tests/test_phase5_frontend_and_event_sim.mjs`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_phase5_frontend_and_event_sim.mjs) ([`phase5_frontend_sim_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_frontend_sim_report.json)):
- Control Room detected the remote `/stage` browser automatically over WS (`connected: "true"`, `connState: "connected"`, `badgeState: "connected"`) prior to any Sync click.
- Clicking directly on `[data-testid="control-room-monitor-interactive-surface"]` fired `5`-emitter Grand Prize confetti on the remote `/stage` browser (`emitters: "5"`, `mode: "grand"`) with zero errors.
- Navigating `/stage` to `about:blank` transitioned Control Room to `Disconnected` (`data-projector-connected="false"`); reopening `/stage` restored `Connected`; clicking Sync surfaced `Synchronizing`.

---

## 2. `tests/test_grand_draw_workflow.mjs:301` & Frontend Regression Suites

### Root Cause & Fix
In [`StageDisplayShell.tsx`](file:///c:/Users/zeusd/PWA/UBCACM/src/components/stage/StageDisplayShell.tsx#L173-L179), `previewRunNonce` passes `syncState.replayNonce ? syncState.replayNonce : syncState.isPreviewSimulation ? syncState.sequenceId : 0` to support intentional Control Room replay actions while holding live `COUNTDOWN` / `NUMBER_SELECTION` ticks at `0`. [`tests/test_grand_draw_workflow.mjs`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_grand_draw_workflow.mjs#L297-L310) failed only on a brittle exact-substring assertion. The test now extracts the `previewRunNonce={...}` expression and verifies both `syncState.replayNonce` and `syncState.isPreviewSimulation ? syncState.sequenceId : 0` fallback logic.

### Frontend & Lint Results
- `oxlint` on all modified source and test files: **`0` errors** (`3` unused-constant warnings in untouched helper vars inside `test_phase5_backup_restore.mjs` and `test_phase5_frontend_and_event_sim.mjs`).
- Full repository `npm run lint`: **`FAIL` (`84` warnings, `10` errors)** — all `10` errors sit in untouched pre-existing files (`BibAndParticleCanvas.tsx`, etc.).
- `npm run build` (`tsc -b && vite build`): **`PASS`** (`2,573` modules built cleanly in `21.44s`).
- `tests/test_grand_draw_workflow.mjs`: **`PASS`** (`6 / 6` sections).
- Winner reveal / multi-draw / grand prize / control room standalone suites: **`8 / 8` `PASS`**.
- Combined frontend script run (`25` scripts = `17` in `npm test` + `8` standalone suites): **`21 PASS`, `4 FAIL`**. The `4` remaining `npm test` failures are pre-existing baseline mismatches unrelated to Phase 5.1 (`test_welcome_prize_orbit.mjs` SQLite `ALTER TABLE` string assertion; `test_brand_welcome_page.mjs` uncompressed asset byte size `388,397` vs `17,441,409`; `test_prize_winner_overview.mjs` legacy `--db` flag without MySQL config; `test_prize_preview_before_draw.mjs` legacy `x: -1360` showcase coordinate string).

---

## 3. Isolated Release Packaging & Installer Validation (`4.0.1`)

Rebuilt cleanly into [`staging_release_target/release/`](file:///c:/Users/zeusd/PWA/UBCACM/staging_release_target/release) via `cargo build --release --bins` and `npx tauri build --ci` (stale `3.2.0` bundles removed):
- `central_server.exe`: `9,497,088` bytes (SHA-256 `cfa2abf6f091ae290fa244159933202c153e359808a8a6ed03e0b38b58243529`)
- `grand-bib-draw.exe`: `36,380,672` bytes
- Windows MSI (`BCA x Citraland Marathon 2026_4.0.1_x64_en-US.msi`): `27,525,120` bytes
- Windows NSIS (`BCA x Citraland Marathon 2026_4.0.1_x64-setup.exe`): `24,557,174` bytes

**What Passed Safely (Non-Invasive):**
- Verified [`main.wxs`](file:///c:/Users/zeusd/PWA/UBCACM/staging_release_target/release/wix/x64/main.wxs) & [`installer.nsi`](file:///c:/Users/zeusd/PWA/UBCACM/staging_release_target/release/nsis/x64/installer.nsi) bundle manifests (`grand-bib-draw.exe`, `central_server.exe`, `com.drawing.app`).
- Executed `msiexec.exe /a ... /qn TARGETDIR=<temp>` administrative unpack into an isolated temp directory: `central_server.exe` matched staging SHA-256 `100%`, and `grand-bib-draw.exe` (`36,380,672` bytes) unpacked as a valid PE executable (differing in SHA-256 from staging only due to Tauri's sequential `msi` -> `nsis` in-place bundle-type patch).
- Confirmed Microsoft Edge WebView2 Runtime `157.0.4341.46` installed in HKLM registry.
- Launched both MSI-extracted `central_server.exe` ([`tests/test_phase5_1_lan_and_installer.mjs`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_phase5_1_lan_and_installer.mjs)) and `grand-bib-draw.exe` ([`tests/test_phase5_desktop_tauri.mjs`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_phase5_desktop_tauri.mjs)) against MySQL `citraland_phase5_1_accept`, verifying login, IPC, fullscreen Stage window launch/sync/close, and clean shutdown (`exitCode = 0`).

**Requires Physical Verification (`Clean Target PC`):**
- Interactive GUI installation, Desktop & Start Menu shortcut creation, Add/Remove Programs uninstall, and reinstall via `.msi` / `-setup.exe` remain **`REQUIRES PHYSICAL VERIFICATION`** because both installers share `HKCU\Software\drawing\BCA x Citraland Marathon 2026` and `HKCU\...\Uninstall\BCA x Citraland Marathon 2026` with the live production install in `%LOCALAPPDATA%\BCA x Citraland Marathon 2026\`.

---

## 4. LAN Interface Test Scope vs Physical Venue Hardware

- **Verified (`PASS` on single host):** [`tests/test_phase5_1_lan_and_installer.mjs`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_phase5_1_lan_and_installer.mjs) bound MSI-extracted `central_server.exe` to `0.0.0.0:51327` and served isolated Operator and Stage Edge contexts over the workstation Wi-Fi IPv4 interface (`http://172.16.100.230:51327`), verifying `/api/health`, login, auto Stage connection (`data-projector-connected="true"`), and `Prepare Draw` -> `DRAW_PREPARATION` over WebSocket.
- **Requires Physical Verification:** Connecting separate physical computers (Central Server PC, Operator PC, Projector PC, Display/Caller/Receipt laptops/tablets) over venue switch/Wi-Fi, validating Windows Firewall across external hosts, and driving an external 16:9 hardware projector/LED wall (`projector_list_monitors` currently sees `1` local display on the dev host).

---

## 5. Clean-Room MySQL Migration, Backend, Perf & Backup/Restore Verification

All post-fix verification ran against a freshly provisioned & migrated MySQL `8.0.46` schema (`citraland_phase5_1_accept`) built from frozen snapshot `grand_bib_draw_snapshot_20261116_040648_913.sqlite`:
1. **Clean Migration + `--verify`:** [`phase5_1_clean_migrate_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_1_clean_migrate_report.json) — `all_passed: true`, `0` FK orphans, `0` invalid JSON, `100%` SHA-256 payload match across all migrated tables.
2. **Rust Unit & Integration (`cargo test --target-dir staging_release_target`):** `1` unit + `7` live MySQL integration tests `PASS`.
3. **E2E Suite (`tests/test_mysql_central_server_e2e.mjs` against staging `central_server.exe`):** `7 / 7` sections `PASS`.
4. **Backend & Perf (`tests/test_phase5_backend_and_perf.mjs` -> [`phase5_backend_perf_metrics.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_backend_perf_metrics.json)):** `12 / 12` assertions `PASS`; `startup_ms: 176.49`, `restart_ms: 176.96`, `get_participants_50 p50: 7.99 ms`, `ws_sync_ms p50: 11.56 ms`, `12`-way draw race -> `5/5` distinct winners in `168.81 ms`.
5. **Backup & Restore (`tests/test_phase5_backup_restore.mjs` -> [`phase5_backup_restore_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_backup_restore_report.json)):** Exported `709,747`-byte consistent `.sql` from `citraland_phase5_1_accept`, restored into blank `citraland_phase5_1_restore`, and confirmed:
   - `100%` row-count match on all `13` operational/migration tables (`categories: 4`, `draw_settings: 1`, `users: 6`, `user_sessions: 5`, `participants: 1000`, `prizes: 7`, `draws: 9`, `prize_receipts: 1`, `receipt_sequences: 1`, `stage_state: 1`, `idempotency_keys: 17`, `_sqlx_migrations: 2`, `schema_migrations: 3`), plus expected `71 -> 70` `audit_logs` and `20 -> 19` `backup_history` post-dump write deltas.
   - Exact SHA-256 parity for `users` + Argon2id `password_hash` digest (`a942f149483c0bbed26e4753048870f9092b47231e3394112549ba204744c519`), `prizes.image_path`, `stage_state.payload_json` (revision `97`), `draw_settings.animation_config_json` (with `grandPrizeExperience`), and `receipt_sequences.next_val` (`1`).
   - Restored server (`citraland_phase5_1_restore`, `schema v3`, `fk_violations=0`) authenticated migrated users, served `1,000` runners / `9` draws / `1` receipt, and executed live transactional write (`POST /api/prizes` -> `DELETE /api/prizes/:id`).
6. **Production Baseline Check:** `%LOCALAPPDATA%\BCA x Citraland Marathon 2026\`, `%APPDATA%\com.drawing.app\`, and `src-tauri\target\release\` verified untouched.
