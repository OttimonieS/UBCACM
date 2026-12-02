# MySQL Production Readiness Checklist

**Application:** BCA × CitraLand Marathon 2026 (`Grand Bib Draw`)  
**Updated After:** Phase 5.1 Production Readiness Closure & Physical Deployment Verification (`staging_release_target`, `4.0.1`)  
**Status Values:** `PASS` | `FAIL` | `NOT TESTED` | `REQUIRES PHYSICAL VERIFICATION`

---

## 1. Migration & Data Integrity Conditions

| # | Condition | Status | Evidence / Notes |
|---|---|---|---|
| 1.1 | Production SQLite snapshot captures uncommitted WAL frames cleanly read-only without mutating `.sqlite`, `-wal`, or `.server_secret` | `PASS` | Frozen snapshot `grand_bib_draw_snapshot_20261116_040648_913.sqlite` (`1,138,688` bytes, SHA-256 `b6d1aa6360617d2cae6b8b0df774f858bd01e6fb8818434d10f6246d5f65c0a4`) intact |
| 1.2 | Clean SQLite-to-MySQL migration + `--apply-migrations --verify` onto isolated `citraland_phase5_1_accept` (`0` FK orphans, `0` invalid JSON, `0` errors) | `PASS` | [`phase5_1_clean_migrate_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_1_clean_migrate_report.json) (`all_passed: true`, `sqlx_migrations_count: 2`, `fk_orphan_count: 0`, `invalid_json_count: 0`) |
| 1.3 | Zero `utf8mb4_unicode_ci` case-insensitive / whitespace uniqueness collisions & 100% SHA-256 payload parity (incl. `stage_state` `318,475` bytes) | `PASS` | Verified inside [`phase5_1_clean_migrate_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_1_clean_migrate_report.json) |
| 1.4 | Final cutover freeze window snapshot & migration onto **production** MySQL host | `NOT TESTED` | Intentionally deferred; no production cutover performed during Phase 5.1 |

---

## 2. Backend, Security & Draw Reliability Conditions

| # | Condition | Status | Evidence / Notes |
|---|---|---|---|
| 2.1 | Rust formatting & release compilation (`cargo fmt --check`, `cargo check --release --all-targets`, `cargo build --release --bins` in `staging_release_target`) | `PASS` | `FINAL_CARGO_FMT=0`; release `central_server.exe` (`9,497,088` bytes) & `grand-bib-draw.exe` (`36,380,672` bytes) compiled cleanly |
| 2.2 | Rust unit + live MySQL integration tests (`cargo test --manifest-path src-tauri\Cargo.toml`) | `PASS` | `1` unit test (`test_sign_and_verify_token`) + `7` live MySQL integration tests (`test_01`..`test_07`) passed |
| 2.3 | End-to-end HTTP/WS/RBAC/concurrency suite (`tests/test_mysql_central_server_e2e.mjs`) against rebuilt `staging_release_target\release\central_server.exe` | `PASS` | `7 / 7` sections passed against `citraland_test_e2e` |
| 2.4 | Full Backend & Performance acceptance (`tests/test_phase5_backend_and_perf.mjs`) on clean `citraland_phase5_1_accept` (`12/12` assertions) | `PASS` | [`phase5_backend_perf_metrics.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_backend_perf_metrics.json) (`startup_ms: 176.49`, `restart_ms: 176.96`, `get_participants_50 p50: 7.99 ms`, `ws_sync_ms p50: 11.56 ms`, `12`-way race -> `5/5` distinct winners) |
| 2.5 | Target venue Windows MySQL 8.0+ installation (`utf8mb4_unicode_ci`, `max_allowed_packet >= 64M`), least-privilege grant, and `sysadmin` password rotation | `REQUIRES PHYSICAL VERIFICATION` | Phase 5.1 validated against WSL2 MySQL `8.0.46-0ubuntu0.24.04.5` (`port 3307`); venue server provisioning & `sysadmin` rotation pending cutover |

---

## 3. Frontend, Live Stage Monitor, Desktop Release & Installer Conditions

| # | Condition | Status | Evidence / Notes |
|---|---|---|---|
| 3.1 | TypeScript + Vite production build (`npm run build`) and `oxlint` on all Phase 5.1 edited files | `PASS` | `tsc -b && vite build` bundled `2,573` modules in `21.44s`; `oxlint` returned `0` warnings / `0` errors on [`stageSync.ts`](file:///c:/Users/zeusd/PWA/UBCACM/src/services/stageSync.ts), [`stageLanBridge.ts`](file:///c:/Users/zeusd/PWA/UBCACM/src/services/stageLanBridge.ts), [`ControlRoomPage.tsx`](file:///c:/Users/zeusd/PWA/UBCACM/src/pages/operator/ControlRoomPage.tsx) |
| 3.2 | Full repository `npm run lint` (`oxlint`) across untouched legacy files | `FAIL` | Pre-existing `84` warnings and `10` errors remain in untouched files (`BibAndParticleCanvas.tsx`, legacy test scripts, etc.); excluded from functional changes |
| 3.3 | Fixed [`tests/test_grand_draw_workflow.mjs`](file:///c:/Users/zeusd/PWA/UBCACM/tests/test_grand_draw_workflow.mjs) (`previewRunNonce` replay support + all `8` core reveal/multi-draw/grand-prize/control-room suites) | `PASS` | `test_grand_draw_workflow.mjs` passed (`6/6`); `8/8` standalone reveal & multi-draw suites passed (`21/25` combined pass) |
| 3.4 | Unrelated legacy scripts in `package.json` `npm test` (`test_welcome_prize_orbit.mjs`, `test_brand_welcome_page.mjs`, `test_prize_winner_overview.mjs`, `test_prize_preview_before_draw.mjs`) | `FAIL` | `4 / 17` pre-existing failures from prior SQLite/asset/timeline refactors (SQLite `ALTER TABLE` string assertion, compressed asset byte size check, legacy `--db` startup flag, legacy showcase timeline coordinates) |
| 3.5 | Live Stage Monitor LAN connection tracking (`Connected`, `Disconnected`, `Connecting`, `Synchronizing`), auto-detection (`data-projector-connected="true"`), click-to-celebrate `5`-emitter confetti sync & disconnect/reconnect recovery across isolated browsers | `PASS` | [`phase5_frontend_sim_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_frontend_sim_report.json) (direct Live Monitor click + Drawer button both triggered `emitters: "5"` over WS; real Stage close/reopen verified `Connected -> Disconnected -> Connected`) |
| 3.6 | Tauri release app (`4.0.1`) MSI/NSIS builds, `msiexec /a` administrative unpack, `central_server.exe` SHA-256 match, WebView2 runtime check (`157.0.4341.46`), and desktop WebView2 CDP lifecycle (`exitCode=0`) | `PASS` | [`phase5_desktop_tauri_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_desktop_tauri_report.json) & [`phase5_1_lan_installer_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_1_lan_installer_report.json) |
| 3.7 | Interactive clean-PC GUI wizard execution of `.msi` / `-setup.exe` (Desktop & Start Menu shortcut creation, Add/Remove Programs entry, UI uninstall & reinstall) | `REQUIRES PHYSICAL VERIFICATION` | Both `main.wxs` and `installer.nsi` share `HKCU\Software\drawing\BCA x Citraland Marathon 2026` & `Uninstall` keys with the live production install in `%LOCALAPPDATA%\BCA x Citraland Marathon 2026`; interactive UI install must run on a clean staging/venue Windows PC |
| 3.8 | Physical external secondary projector/LED 16:9 hardware output & fullscreen placement verification | `REQUIRES PHYSICAL VERIFICATION` | Tested Tauri fullscreen API on a single local monitor (`1 monitor(s)`) |

---

## 4. Multi-Device LAN, Resilience & Disaster Recovery Conditions

| # | Condition | Status | Evidence / Notes |
|---|---|---|---|
| 4.1 | Single-host LAN IPv4 binding (`0.0.0.0` reachable via `http://172.16.100.230:51327`) + 4-browser isolated multi-role event simulation | `PASS` | [`phase5_1_lan_installer_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_1_lan_installer_report.json) & [`phase5_frontend_sim_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_frontend_sim_report.json) (all processes on one workstation) |
| 4.2 | Physical Multi-PC LAN validation (separate Central Server PC, Operator PC, Projector PC, Display PC over venue switch/Wi-Fi + Defender Firewall rules) | `REQUIRES PHYSICAL VERIFICATION` | Single-host multi-browser & `172.16.100.230` validation cannot substitute for separate physical machines and venue switch/Wi-Fi links |
| 4.3 | Full logical `.sql` backup -> isolated blank schema restore (`citraland_phase5_1_restore`) parity (`15` tables, SHA-256 payloads, `users` + Argon2id `password_hash`, `receipt_sequences`, Grand Prize config, `stage_state` rev `97`, read/write probe) | `PASS` | [`phase5_backup_restore_report.json`](file:///c:/Users/zeusd/PWA/UBCACM/migration_artifacts/phase5_backup_restore_report.json) (`709,747`-byte `.sql` dump; `13/13` non-audit/backup-log tables exact match; `audit_logs` `71/70` & `backup_history` `20/19` expected post-dump write delta; read/write ops verified on restored DB) |
| 4.4 | Production SQLite, `.server_secret`, installed `%LOCALAPPDATA%` app, and `src-tauri\target\release\` untouched | `PASS` | Verified timestamps & byte sizes unchanged across all production paths |

---

## 5. Production Cutover Gate

Before promoting staging binaries ([`staging_release_target/release/`](file:///c:/Users/zeusd/PWA/UBCACM/staging_release_target/release)) to production:
1. Complete physical venue multi-PC LAN rehearsal (`4.2`), external secondary monitor test (`3.8`), and clean-PC interactive MSI/NSIS install/uninstall walkthrough (`3.7`).
2. Provision production Windows MySQL 8.0+ instance and rotate `sysadmin` password on first login (`2.5`).
3. Snapshot production `%APPDATA%\com.drawing.app\grand_bib_draw.sqlite` inside a write-free freeze window and migrate + verify via `sqlite_to_mysql_migrator.exe` (`1.4`), preserving `.server_secret`.
