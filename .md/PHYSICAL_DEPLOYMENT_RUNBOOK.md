# Physical Venue Deployment Runbook

**Application:** BCA × CitraLand Marathon 2026 (`Grand Bib Draw`, `4.0.1`)  
**Package Folder:** [`deploy_package/`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package)  
**Target Topology:** 4 physical venue roles sharing one MySQL `8.0.46` Central Server over venue LAN (`TCP 8787`).

---

## 1. Clean Installation Package Verification

Contents in [`deploy_package/`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package) (verified against [`SHA256SUMS.txt`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/SHA256SUMS.txt)):
- `client_installers\BCA x Citraland Marathon 2026_4.0.1_x64_en-US.msi` — Per-machine WiX MSI (`InstallDir`: `C:\Program Files\BCA x Citraland Marathon 2026\`, Start Menu & Desktop shortcuts, WebView2 check)
- `client_installers\BCA x Citraland Marathon 2026_4.0.1_x64-setup.exe` — Current-user NSIS setup (`InstallDir`: `%LOCALAPPDATA%\BCA x Citraland Marathon 2026\`, Desktop shortcut toggle, Add/Remove Programs uninstall)
- `central_server\central_server.exe`, `central_server\sqlite_to_mysql_migrator.exe`, and `central_server\dist\` — Standalone MySQL server, migration utility, and compiled frontend bundle
- `scripts\` & `config\.env.template` — Provisioning, watchdog, firewall, and diagnostic scripts

**Critical Data-Preservation Behavior (MSI & NSIS):**
- **Production SQLite & `.server_secret` safety:** Installing or uninstalling via `.msi` or `-setup.exe` never creates or modifies `grand_bib_draw.sqlite` or `.server_secret`. On NSIS **uninstall**, leave `"Delete app data"` **unchecked** (`$DeleteAppDataCheckboxState = 0`) so `%APPDATA%\com.drawing.app\` is preserved.
- **Desktop EXE Startup Requirement:** As verified in [`src-tauri/src/lib.rs`](file:///c:/Users/zeusd/PWA/UBCACM/src-tauri/src/lib.rs#L776-L785), launching the installed desktop `grand-bib-draw.exe` requires MySQL environment/CLI config (`DB_*` or `DATABASE_URL`) unless opening the Central Server Web UI in Chrome/Edge. Therefore, **Operator PC**, **Projector PC**, and **Display PC** should connect via **Microsoft Edge / Google Chrome** (`http://<CENTRAL_SERVER_IP>:8787`), avoiding any MySQL credentials or port `3306` exposure on client machines. If installing Tauri Desktop on the **Central Server PC** itself (Host mode), point `%APPDATA%\com.drawing.app\.env` to `127.0.0.1:3306`.

---

## 2. Clean-PC Client Installation Procedure (Desktop Host / Optional MSI Test)

Run only on a **clean staging/venue PC** (never overwrite an active production workstation):
1. Verify checksum of the installer against [`deploy_package/SHA256SUMS.txt`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/SHA256SUMS.txt) (`Get-FileHash ... -Algorithm SHA256`).
2. Confirm Microsoft Edge WebView2 Runtime is installed (`Evergreen Runtime x64 >= 110.x`).
3. Run either `.msi` (admin per-machine) or `-setup.exe` (per-user), verify Start Menu (`BCA x Citraland Marathon 2026`) and Desktop shortcuts are created cleanly.
4. For uninstall verification on a clean test PC: uninstall from **Settings -> Apps -> Installed Apps** (ensure "Delete app data" stays unchecked), verify installation folder and shortcuts are removed cleanly while `%APPDATA%\com.drawing.app\` remains untouched, then reinstall cleanly.

---

## 3. Role-by-Role Deployment Checklists

### Role 1: Central Server PC (Dedicated Host)
- **Software Installed:** MySQL `8.0.46` (`MySQL80` Automatic) + [`deploy_package/central_server/`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/central_server) (plus optional `.msi` / `-setup.exe` desktop host).
- **Device Role:** Authoritative MySQL `8.0.46` database (`127.0.0.1:3306`) + Central HTTP/WS Server (`0.0.0.0:8787`).
- **Central Server URL:** `http://127.0.0.1:8787` locally; LAN clients use `http://<STATIC_SERVER_LAN_IP>:8787`.
- **Application Route:** Headless watchdog console (`02_start_central_server_watchdog.ps1`), optional `/#/system-admin` only during pre-show administration.
- **Display Resolution & Scaling:** Standard operator resolution (e.g. `1920×1080`, `100%`–`125%` DPI). Fullscreen: N/A.
- **Network Connection:** **Wired Gigabit Ethernet** with static DHCP lease / static IPv4; firewall TCP `8787` Allow (`Private`), TCP `3306` Block Inbound.
- **Startup Procedure:** Confirm `MySQL80` Running -> run `02_start_central_server_watchdog.ps1` -> verify `http://127.0.0.1:8787/api/health` returns `database.ok: true` -> run `04_verify_venue_network.ps1 -ServerHost <LAN_IP>`.
- **Shutdown Procedure:** Wait until all draws & receipts are finished -> take final manual MySQL `.sql` backup via Super Admin -> press `Ctrl+C` cleanly on `central_server.exe` -> confirm clean exit before OS shutdown.

### Role 2: Operator PC (Control Room & Draw Desk)
- **Software Installed:** Microsoft Edge / Google Chrome (recommended browser client), or Tauri MSI if configured on Central Server host.
- **Device Role:** `crm_operator` live show console, participant/prize management, draw trigger, live monitor & click-to-celebrate.
- **Central Server URL:** `http://<CENTRAL_SERVER_LAN_IP>:8787` (verified via Connection Status Pill -> **LAN IPv4 + Port** -> **Tes Koneksi (HTTP + WS)**).
- **Application Route:** `/#/operator/control-room` (plus `/#/operator/participants`, `/#/operator/prizes`, `/#/operator/winners`, `/#/operator/display`).
- **Display Resolution & Scaling:** `1920×1080` minimum (or `1440×900+`), `100%`–`125%` Windows scaling, Fullscreen: Optional (`F11`).
- **Network Connection:** Wired Ethernet strongly preferred (stable Wi-Fi backup); confirm `Live Sync` green badge and `Projector: Connected` once Role 3 connects.
- **Startup Procedure:** Connect Ethernet -> run `04_verify_venue_network.ps1 -ServerHost <LAN_IP>` -> open Edge to `http://<LAN_IP>:8787` -> click Connection Pill to confirm IPv4 `8787` HTTP + WS test passes -> sign in with **Operator** account (separate from server URL config).
- **Shutdown Procedure:** Confirm current draw is `COMPLETED` -> sign out cleanly -> close browser/app after Role 3 confirms idle/thank-you screen.

### Role 3: Projector / Stage Room PC (Audience-Facing 4K/1080p Output)
- **Software Installed:** Microsoft Edge / Google Chrome in kiosk/fullscreen (`edge --kiosk http://<LAN_IP>:8787/stage --edge-kiosk-type=fullscreen`), OR Tauri native Stage window if driven from dual-output Host PC.
- **Device Role:** Dedicated unauthenticated `"projector"` display client. **Must remain purely audience-facing with zero sidebar, navigation buttons, or operator controls.**
- **Central Server URL:** `http://<CENTRAL_SERVER_LAN_IP>:8787`.
- **Application Route:** `/stage` (verify zero admin/operator UI elements visible; `/stage` only mounts [`StageDisplayShell`](file:///c:/Users/zeusd/PWA/UBCACM/src/components/stage/StageDisplayShell.tsx)).
- **Display Resolution & Scaling:** Native external projector **16:9** (`1920×1080` Full HD or `3840×2160` 4K), Windows scaling **`100%`** recommended (`Extend` mode if dual screen, Projector set cleanly to full native resolution).
- **Fullscreen Behavior:** Borderless fullscreen (`F11` / `--edge-kiosk-type=fullscreen` or native Tauri fullscreen); disable screensaver, sleep, notifications (`Focus Assist: Alarms only`), and taskbar auto-popups.
- **Network Connection:** Wired Ethernet connected to same LAN switch as Central Server PC.
- **Startup Procedure:** Power on projector & set Windows **Extend displays** -> verify resolution (`1920×1080` or `3840×2160`, `100%` scale) -> open Edge kiosk to `http://<LAN_IP>:8787/stage` -> verify Role 2 Operator Control Room turns **`Projector: Connected`** automatically within 3 seconds.
- **Shutdown Procedure:** Switch stage to Final Ceremony / Standby per show director -> close fullscreen browser (`Alt+F4`) only after audience leaves.

### Role 4: Display PC (Winners Overview Board / Secondary Lobby Display)
- **Software Installed:** Microsoft Edge / Google Chrome.
- **Device Role:** `overview_viewer` live winners summary board (also optional `calling_officer` / `receipt_officer` desks on `/calling-desk` or `/receipts`).
- **Central Server URL:** `http://<CENTRAL_SERVER_LAN_IP>:8787`.
- **Application Route:** `/#/overview-board`.
- **Display Resolution & Scaling:** `1920×1080` (`16:9`, `100%` scaling), Fullscreen (`F11`).
- **Network Connection:** Wired Ethernet or venue 5GHz Wi-Fi.
- **Startup Procedure:** Open `http://<LAN_IP>:8787` -> verify connection test -> log in as `overview` (`overview_viewer`) -> enter fullscreen -> confirm live updates arrive automatically when Control Room confirms a winner.
- **Shutdown Procedure:** Sign out & close browser after prize redemption closes.
