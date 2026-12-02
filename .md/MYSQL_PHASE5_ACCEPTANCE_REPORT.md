# Phase 5: Full Application Acceptance & Deployment Validation Report (MySQL Backend)

**Project:** BCA × CitraLand Marathon 2026 (`Grand Bib Draw`)  
**Phase:** Phase 5 — Full End-to-End Application Acceptance (No Production Cutover Performed)  
**Target MySQL Environment:** WSL2 MySQL `8.0.46-0ubuntu0.24.04.5` (`InnoDB`, `utf8mb4_unicode_ci`, port `3307`)  
**Staging Build Directory:** [`staging_release_target/release/`](file:///c:/Users/zeusd/PWA/UBCACM/staging_release_target/release)

---

## 1. Environment Isolation & Production Preservation

A fresh isolated MySQL test database (`citraland_phase5_accept`) was created directly from the frozen production SQLite snapshot ([`grand_bib_draw_snapshot_20261116_040648_913.sqlite`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/sqlite_snapshot/grand_bib_draw_snapshot_20261116_040648_913.sqlite), SHA-256 `b6d1aa6360617d2cae6b8b0df774f858bd01e6fb8818434d10f6246d5f65c0a4`) using [`sqlite_to_mysql_migrator.exe`](file:///c:/Users/zeusd/PWA/UBCACM/migration_tool/target/debug/sqlite_to_mysql_migrator.exe) (`12/12` operational tables matched, `fk_orphan_count = 0`). Zero prior Phase 4 test rows were reused.

Verified untouched production assets after all Phase 5 builds and tests completed:
- `C:\Users\zeusd\AppData\Roaming\com.drawing.app\grand_bib_draw.sqlite` (`4,096` bytes, `2026-11-16T01:17:19Z`)
- `C:\Users\zeusd\AppData\Roaming\com.drawing.app\grand_bib_draw.sqlite-wal` (`4,021,152` bytes, `2026-11-16T03:35:16Z`)
- `C:\Users\zeusd\AppData\Roaming\com.drawing.app\.server_secret` (`32` bytes, `2026-11-16T01:17:19Z`)
- `C:\Users\zeusd\AppData\Roaming\com.drawing.app\backups` (`16` original backup files)
- [`src-tauri/target/release/central_server.exe`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/target/release/central_server.exe) (`5,188,096` bytes, `2026-11-16T02:20:05Z`)
- [`src-tauri/target/release/grand-bib-draw.exe`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/target/release/grand-bib-draw.exe) (`31,406,592` bytes, `2026-11-16T02:20:31Z`)
- `C:\Users\zeusd\AppData\Local\BCA x Citraland Marathon 2026\grand-bib-draw.exe` (`31,404,544` bytes, `2026-11-15T17:14:10Z`)

---

## 2. Backend Acceptance Results (Release `central_server.exe`)

Executed [`tests/test_phase5_backend_and_perf.mjs`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_phase5_backend_and_perf.mjs) against `staging_release_target\release\central_server.exe` + [`cargo test --manifest-path src-tauri\Cargo.toml --target-dir staging_release_target`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/tests/mysql_integration_tests.rs):

- **Rust Unit & Live MySQL Integration Suite:** **8 / 8 Passed** (`1` unit test in `app_lib`, `7` live InnoDB integration & concurrency tests in `mysql_integration_tests.rs`; `53.88s`, 0 failures).
- **Backend Release E2E Assertions:** **12 / 12 Passed** (`P5_BE_EXIT=0`):
  - **Authentication:** `operator` (`crm_operator`), `caller` (`calling_officer`), `receipt` (`receipt_officer`), `overview` (`overview_viewer`), and `p5_super_admin` (`SUPER_ADMIN`) authenticated cleanly; all 5 accounts verified stored with `$argon2id` password hashes in MySQL `users`; RBAC rejected unauthorized `/api/admin/*` and cross-role mutations (`403`); password reset (`generate_temp_password`), `must_change_password` gate (`403`), `/api/admin/users/:id/revoke-sessions` (`401`), and expired `user_sessions.expires_at` (`401`) all verified.
  - **Data Management:** Participant CRUD (`bib_number: "099501"` leading-zero preserved) + eligibility toggling; Category CRUD (`Phase5 Relay 30K`); Prize CRUD + `155,710`-byte base64 image retrieval on `bca`; `/api/admin/database` (`MySQL`, `foreign_keys_enabled: true`); `/api/admin/audit-logs`. All historical migrated draws (`000686`, `000732`, `000932`, `000490`, `000577`) and receipt (`REC-2026-0001`) remained untouched.
  - **Draw Operations:** Isolated Single Draw (`P5 Test Watch (Single)`) & Multiple Draw (`qty = 3`, `P5 Test Hydro (Multi-3)`), caller status (`confirmed`), duplicate confirmation idempotency (`ok=true` -> `ok=false` without double-decrementing inventory), `X-Idempotency-Key` draw replay returning original draw record, sequential receipt allocation (`REC-2026-0002`), duplicate receipt rejection (`409`), and draw history verification.
  - **Special Features:** Grand Prize configuration & `animation_config_json` round-trip update/restore via `/api/admin/settings`, `stage_state` save/restore, `/api/stage/public-data`, `.sql` backup generation via `/api/admin/database/backup`, and `/api/system/integrity` (`ok: true`, `foreign_key_violations: 0`).

---

## 3. Frontend Regression Results

Production Vite build (`npm run build`: `tsc -b && vite build`, `2,573` modules, `0` errors) and linter (`npm run lint`: `0` errors) ran cleanly; [`tests/test_phase5_frontend_and_event_sim.mjs`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_phase5_frontend_and_event_sim.mjs) verified live DOM rendering, API integration, and WebSocket synchronization across headless Microsoft Edge (`Edg/157.0.4341.60`) against `central_server.exe --static-dir dist`:

- **Verified Live UI Pages (11 / 11 Rendered Cleanly with Zero Runtime Exceptions):**
  1. Login (`/login`)
  2. Operator Dashboard (`/operator/dashboard`)
  3. Participant Management (`/operator/participants`)
  4. Prize Management (`/operator/prizes`)
  5. Animation Settings (`/operator/settings`)
  6. Display Management (`/operator/display`)
  7. Control Room (`/operator/control-room`)
  8. Stage Room (`/stage`, `1920×1080`)
  9. Results Overview Board (`/overview-board`, `1366×768`)
  10. Super Admin Dashboard (`/system-admin`, displaying MySQL database status)
  11. Draw History & Winners (`/operator/winners`, verified persisted winners across server restart)
- **Legacy `npm test` Note:** Running `npm test` ran `run_tests.mjs` and `test_bca_stage.mjs` cleanly, then stopped on [`tests/test_grand_draw_workflow.mjs:301`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_grand_draw_workflow.mjs#L301) due to a pre-existing static-regex expectation regarding `previewRunNonce` from an earlier Stage animation update (unrelated to MySQL; frontend UI was not modified per Phase 5 instructions).

---

## 4. Tauri Release Build & Desktop Staging Validation

Built release executables and Windows installers into isolated staging output [`staging_release_target/`](file:///c:/Users/zeusd/PWA/UBCACM/staging_release_target) (`CARGO_TARGET_DIR` isolation):

- **`cargo check --release --all-targets`:** Passed (`0` errors, `20.24s`).
- **`cargo build --release --bins`:** Built `staging_release_target\release\central_server.exe` (`9,503,232` bytes) and `staging_release_target\release\grand-bib-draw.exe` (`36,387,328` bytes).
- **`npx tauri build --ci`:** Produced staging Windows bundles:
  - MSI: `staging_release_target\release\bundle\msi\BCA x Citraland Marathon 2026_3.2.0_x64_en-US.msi` (`27,529,216` bytes / `26.25 MiB`)
  - NSIS: `staging_release_target\release\bundle\nsis\BCA x Citraland Marathon 2026_3.2.0_x64-setup.exe` (`24,557,232` bytes / `23.42 MiB`)
- **Desktop Execution & MSI Extraction (`tests/test_phase5_desktop_tauri.mjs` — Passed `P5_TAURI_EXIT=0`):**
  - Unpacked MSI package non-invasively via `msiexec /a ... /qn` into an isolated temp directory without altering `%LOCALAPPDATA%`.
  - Launched MSI-unpacked `grand-bib-draw.exe` with `WEBVIEW2_USER_DATA_FOLDER`, `--data-dir`, `--backup-dir`, and `--database-url` pointed at `citraland_phase5_accept`.
  - Verified embedded Central Server started on port `8787` (`/api/health` -> MySQL `schema v3`, `fk_violations: 0`).
  - Verified Tauri IPC commands inside live WebView2: `server_get_status`, `db_get_participant_stats` (`1000`), `db_get_prizes` (`7`), `db_auth_login` (`crm_operator`), `projector_list_monitors`, `projector_launch_window` (`is_open: true`, `is_fullscreen: true`, `is_decorations: false`), `projector_close_window`.
  - Verified Control Room button sync across WebSocket to the native Fullscreen Stage Projector Window (`DRAW_PREPARATION` -> `WELCOME`).
  - Verified graceful shutdown (`exitCode = 0`) and second launch restart with clean MySQL reconnection (`server_get_status.running = true`, `1000` participants loaded).
- **NSIS Bundle Note:** The generated NSIS setup `.exe` (`24,557,232` bytes) was built and verified on disk; interactive NSIS GUI installation was **not** executed so the existing `%LOCALAPPDATA%` installed application remains untouched.

---

## 5. Multi-Device LAN Simulation Results

Executed with **one** Release `central_server.exe` serving **four** separate headless Microsoft Edge browser processes (`--user-data-dir` isolation on ports `9251`–`9254`) on localhost:

- **Simulated Device Matrix:**
  1. Operator browser (`1440×900`) logged in as `operator`
  2. Stage Projector browser (`1920×1080`) on `/stage`
  3. Additional Display browser (`1366×768`) logged in as `overview` on `/overview-board`
  4. Super Admin browser (`1440×900`) logged in as `p5_super_admin` on `/system-admin`
- **Verified Behaviors (Local Multi-Process Simulation):**
  - All 4 clients connected to the same MySQL-backed Central Server and observed identical records (`1000` runners, migrated prizes/winners, and live newly drawn winners).
  - Operator Control Room actions synchronized cleanly over HTTP + WebSocket to both Stage (`/stage`) and Display (`/overview-board`).
  - Duplicate draw execution while running was prevented (`Start Draw` disabled synchronously on trigger, plus backend `FOR UPDATE` locking validated via 12-way parallel race).
  - Stage handled offline/online browser events cleanly, and restarting `central_server.exe` on the same port preserved operator authentication sessions and restored persisted `FINAL_CELEBRATION` stage state from MySQL.
- **Physical Multi-PC Scope:** Because physical secondary PCs, external HDMI/VGA projector hardware, and multi-subnet Wi-Fi/LAN switches are unavailable inside this workstation harness, cross-PC LAN firewall traversal and physical secondary monitor projection still **require physical verification** (Section 10).

---

## 6. Full 16-Step Simulated Event Results

[`tests/test_phase5_frontend_and_event_sim.mjs`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_phase5_frontend_and_event_sim.mjs) (`P5_FE_EXIT=0`, report [`phase5_frontend_sim_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_frontend_sim_report.json)) completed all 16 simulated steps using isolated test prizes (`Phase 5 Gala Grand Trophy` [`grand`, qty `1`] and `Phase 5 Lucky Multi Pack` [`lucky`, qty `3`]) without altering historical draws:

1. Operator login & Control Room load.
2. Selected `Phase 5 Gala Grand Trophy` (`grand` tier).
3. Clicked `Prepare Draw`.
4. Stage Room transitioned to `DRAW_PREPARATION` displaying Prize Preview title.
5. Clicked `Start Draw` once (`Start Draw` button immediately entered disabled guard).
6–12. Verified complete animated progression across Control Room orchestrator & Stage Room DOM:
   - **Orchestrator states observed:** `PRIZE PREVIEW` -> `PRIZE SHOWCASE` -> `BOX ENTRANCE` -> `BOX IDLE` -> `BOX OPENING` -> `NUMBER ROLLING` -> `WINNER REVEAL` -> `CELEBRATION` -> `WINNER IDLE` -> `COMPLETED`.
   - **Stage scenes observed:** `DRAW_PREPARATION` -> `BOX_ANIMATION` -> `BOX_REVEAL` -> `NUMBER_SELECTION` -> `WINNER_REVEAL` -> `WINNER_CONFIRMED`.
   - **Grand Prize exclusive configuration:** `.is-grand` stage styling active, particle canvas active, winner bib revealed, and 5-emitter full-screen confetti (`data-confetti-mode="grand"`, `data-emitter-count="5"`) verified via `Trigger Grand Prize Celebration`.
13. Switched to Multiple Draw (`qty = 3`, `Phase 5 Lucky Multi Pack`), prepared & started draw -> Stage Room rendered 3 full Winner Cards (`000716`, `000534`, `000057`).
14. Confirmed all 4 simulated winners persisted with `draw_status = "confirmed"` in MySQL.
15. Verified Overview Display (`/overview-board`) synchronized new winners over WebSocket across paginated overview tables, and `/operator/winners` retained both historical (`000732`) and new winners after server restart.
16. Opened Final Ceremony (`FINAL_CELEBRATION` / `.is-final-ceremony`) cleanly on Stage Room.

---

## 7. Performance & Stability Measurements

Measured on `staging_release_target\release\central_server.exe` against MySQL `8.0.46` ([`phase5_backend_perf_metrics.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_backend_perf_metrics.json)):

| Metric | Measured Result | Notes |
|---|---:|---|
| **Cold Server Startup + MySQL Pool & Migrations** | `118.68 ms` | `restart_ms`: `444.67 ms` (earlier warm run: `177.56 ms` / `129.58 ms`) |
| **`GET /api/participants?limit=50`** (50 calls) | `p50: 35.14 ms` / `p95: 78.53 ms` | `min: 18.20 ms`, `max: 90.65 ms` |
| **`GET /api/draws`** (50 calls) | `p50: 28.04 ms` / `p95: 52.84 ms` | `min: 20.59 ms`, `max: 149.20 ms` |
| **`GET /api/stage/public-data`** (50 calls) | `p50: 3.45 ms` / `p95: 4.18 ms` | `min: 2.89 ms`, `max: 4.41 ms` |
| **WebSocket `stage.state_updated` Broadcast Sync** (20 trials) | `p50: 56.37 ms` / `p95: 109.76 ms` | `min: 40.49 ms`, `max: 216.01 ms` |
| **12-Way Parallel Draw Race** (`stock = 5`) | `p50: 272.24 ms` / `422.13 ms` wall | Strictly `5` × `201` (5 distinct winners), `7` × `400`, 0 deadlocks |
| **DB Transaction: `confirm_winner` / `create_receipt`** | `p50: 111.98 ms` / `112.63 ms` | `confirm max: 206.22 ms`, `receipt max: 364.54 ms` |
| **Process Memory & CPU (`central_server.exe`)** | Startup: `10.80 MB` WS (`3.07 MB` Priv) <br> Under Load: `18.40 MB` WS (`8.98 MB` Priv) | CPU: `0.0469s -> 0.7031s`, OS Threads: `17 -> 17` |
| **MySQL Connection & Lock Counters** | `Threads_connected: 17`, `Max_used_connections: 21` | `Innodb_row_lock_waits: 1559` (cumulative test instance), `0` pool exhaustion or deadlocks |

*(Note: WSL2 NAT networking adds ~20–50ms host-bridge TCP overhead per query compared to native local Windows MySQL TCP loopback, yet even through WSL2 NAT all API/WS latencies remained comfortably within live stage responsiveness targets.)*

---

## 8. Database Backup & Restore Verification

- **Bug Found & Resolved During Initial Restore Test:**  
  During the first restore run into `citraland_phase5_restore`, `Database::create_backup()` emitted `INSERT IGNORE INTO` statements without `SHOW CREATE TABLE` DDL or `DELETE FROM` table resets. Consequently, pre-seeded rows created by SQLx migrations (`draw_settings` with `animation_config_json = NULL`, and `receipt_sequences` with `next_val = 0`) blocked restored configuration rows on `INSERT IGNORE`, causing `anim_config_sha256` to mismatch.
- **Fix Implemented ([`src-tauri/src/db.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/db.rs#L3048-L3160)):**  
  Updated `Database::create_backup()` to dump all 15 tables (including `_sqlx_migrations`), emit `SHOW CREATE TABLE` (normalized as `CREATE TABLE IF NOT EXISTS ...`), emit `DELETE FROM \`tbl\`;` under `SET FOREIGN_KEY_CHECKS = 0;`, encode binary/varbinary/blob columns safely via `HEX()`/`X'...'` literals (preserving `_sqlx_migrations.checksum`), and emit `INSERT IGNORE INTO ...`.
- **Validated Restore Result (`tests/test_phase5_backup_restore.mjs` — `P5_BACKUP_EXIT=0`, [`phase5_backup_restore_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_backup_restore_report.json)):**
  - Backup created: `grand_bib_draw_admin_manual_20261116_051013_702.sql` (`709,744` bytes).
  - Imported directly into a **completely blank** empty MySQL schema `citraland_phase5_restore` with zero pre-applied scripts.
  - Verified exact row-count parity (`categories: 4`, `draw_settings: 1`, `users: 6`, `participants: 1,000`, `prizes: 7`, `draws: 9`, `prize_receipts: 1`, `receipt_sequences: 1`, `stage_state: 1`, `idempotency_keys: 17`; `audit_logs: 70` snapshot vs `71` due to post-dump `ADMIN_CREATE_BACKUP` log entry).
  - Verified identical MySQL `SHA2(..., 256)` parity on `bca` `image_path` (`853b73...4e20`), `stage_state.payload_json` (`34071c...3508`), `draw_settings.animation_config_json` (`8e7c3f...2fa4`), and `receipt_sequences.next_val` (`1`).
  - Booted Release `central_server.exe` against `citraland_phase5_restore` and confirmed `/api/health` (`schema v3`, `fk_violations: 0`), `operator` login, `/api/participants/stats` (`1000`), `/api/draws` (`9`), `/api/receipts` (`1`), `/api/settings` (`animation_duration_seconds: 28`, `animation_config_json` > 3KB), and `/api/stage/public-data`.

---

## 9. Remaining Blockers & Non-Cutover Observations

1. **Production Windows MySQL Server Not Yet Provisioned on Target Host:** Phase 5 ran against WSL2 MySQL `8.0.46`; native Windows production MySQL installation/configuration (`utf8mb4_unicode_ci`, `max_allowed_packet = 64M`, `my.ini`) and least-privilege production user provisioning remain cutover prerequisites.
2. **Pre-Cutover Source `db.rs` Backup Fix Not Yet in `src-tauri/target/release/`:** Per Phase 5 rules, production `src-tauri/target/release/*.exe` and installed executables were **not** overwritten. Only [`staging_release_target/release/`](file:///c:/Users/zeusd/PWA/UBCACM/staging_release_target/release) contains the latest release binaries with the self-contained backup fix and MySQL backend; production deployment must promote the new staging binaries/installer.
3. **Interactive Monitor Presence Indicator Across Isolated Remote Browsers:** Across separate non-BroadcastChannel browser processes (`Operator` on Chrome/Edge profile A vs remote `/stage` on profile B), `ControlRoomPage` reported `data-projector-connected="false"` on the Live Monitor overlay even when WS `stage.state_updated` synced cleanly (`Trigger Grand Prize Celebration` and Stage draws both work cleanly; clicking directly inside the Live Monitor preview surface checks `isProjectorLive`).
4. **Confetti Layer vs Canvas Interaction Under Automated Reveal:** During automated `WINNER_REVEAL`, `timelines.ts` (`WinnerTicketRevealTimeline`) triggers `BibAndParticleCanvas` bursts and sets `orb.celebratedDrawKey`, causing `GrandDrawMachine`'s `WINNER_CONFIRMED` effect to skip auto-firing `FullScreenConfettiLayer` unless triggered explicitly from Control Room (`Trigger Grand Prize Celebration`) or direct confirmation (`WINNER_CONFIRMED` without prior reveal). Preserved untouched per Phase 5 no-UI-change directive.
5. **Pre-existing Legacy Frontend Test Assertion:** `tests/test_grand_draw_workflow.mjs:301` fails a static source regex check on `previewRunNonce` from an earlier UI update.
6. **Migrated `sysadmin` Mandatory Password Rotation:** In the migrated snapshot, `sysadmin` has `must_change_password = 1` and must rotate its initial password before event operations on `/system-admin`.

---

## 10. Tests Requiring Physical PC / Hardware Verification

All multi-device browser tests in Phase 5 executed as isolated processes on a single Windows workstation (`127.0.0.1`). The following must still be verified physically on event hardware prior to showtime:

- **Physical Multi-PC LAN Connectivity:** Windows Defender Firewall inbound rules (port `8787`, MySQL `3306`/`3307`), Wi-Fi/Ethernet LAN IP routing (`http://<server-lan-ip>:8787`) across physically separate Operator PC, Caller Tablet/Laptop, Receipt Desk Laptop, and Overview Board PC.
- **Physical Secondary Monitor & LED/Projector Output:** Launching the Tauri `stage` fullscreen window onto a real secondary HDMI/DisplayPort projector/LED wall (`1920×1080` or `4K`) via `projector_list_monitors`, DPI scaling, refresh rate smoothness, and visual legibility under stage lighting.
- **Physical Network Unplug / Wi-Fi Drop Recovery:** Disconnecting a client RJ45/Wi-Fi adapter and reconnecting against remote LAN `central_server` URL to verify live session/WS catch-up over real NIC transitions.
- **Real Interactive MSI / NSIS Installation on Clean Host:** Running the generated `.msi` or `-setup.exe` installer interactively on target Windows event machine (Phase 5 verified non-invasive `msiexec /a` MSI unpacking only).
