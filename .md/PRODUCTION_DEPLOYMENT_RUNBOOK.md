# Production Deployment Runbook — BCA × CitraLand Marathon 2026

**Release Version:** `4.1.2`  
**Deployable Folder:** [`deploy_package/`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package) (self-contained; requires zero Rust/Node/repo source dependencies on venue PCs)  
**Target Topology:** 1 dedicated Windows Central Server PC (`MySQL 8.0.46` + `central_server.exe`) + Operator, Projector (`/stage`), and Display (`/overview-board`) client PCs connected strictly via LAN TCP `8787`.

---

## 1. Package Inventory & Integrity Verification

Verify every checksum inside [`deploy_package/SHA256SUMS.txt`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/SHA256SUMS.txt) on the Central Server PC before venue cutover:

```powershell
Set-Location C:\GrandBibDraw
Get-Content SHA256SUMS.txt | ForEach-Object {
  $expected, $rel = $_ -split '\s+', 2
  $actual = (Get-FileHash (Join-Path . ($rel -replace '/','\')) -Algorithm SHA256).Hash.ToLowerInvariant()
  [PSCustomObject]@{ File = $rel; Match = ($actual -eq $expected.ToLowerInvariant()) }
} | Format-Table -AutoSize
```

Required package contents:
- `central_server\central_server.exe`, `sqlite_to_mysql_migrator.exe`, `dist\`
- `client_installers\BCA x Citraland Marathon 2026_4.1.2_x64_en-US.msi` & `BCA x Citraland Marathon 2026_4.1.2_x64-setup.exe`
- `scripts\01_provision_mysql_windows.sql`, `02_start_central_server_watchdog.ps1`, `03_configure_venue_firewall.ps1`, `04_verify_venue_network.ps1`, `05_setup_and_migrate_production.ps1`
- `config\.env.template`

---

## 2. Central Server PC Setup & Cutover (Windows Host)

1. **Harden Windows `MySQL80` Configuration (`C:\ProgramData\MySQL\MySQL Server 8.0\my.ini`):**
   Ensure `[mysqld]` sets:
   ```ini
   [mysqld]
   port=3306
   bind-address=127.0.0.1
   default-storage-engine=InnoDB
   character-set-server=utf8mb4
   collation-server=utf8mb4_unicode_ci
   max_allowed_packet=64M
   ```
   Restart `MySQL80` and confirm Automatic startup (`Set-Service -Name MySQL80 -StartupType Automatic; Restart-Service MySQL80`).
2. **Run Interactive Provisioning & Production Snapshot Cutover:**
   Execute [`05_setup_and_migrate_production.ps1`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts/05_setup_and_migrate_production.ps1) on the Central Server PC (prompts interactively via `Read-Host -AsSecureString` for `root@127.0.0.1` password and sets a new `marathon_app@127.0.0.1` password):
   - Creates `citraland_marathon` (`utf8mb4` / `utf8mb4_unicode_ci`) & least-privilege `'marathon_app'@'127.0.0.1'` / `'localhost'`
   - Copies frozen `.server_secret` to `C:\ProgramData\GrandBibDraw\data\.server_secret` and `%APPDATA%\com.drawing.app\.server_secret`
   - Runs `sqlite_to_mysql_migrator.exe migrate --snapshot <snapshot> --apply-migrations --verify` and writes `C:\ProgramData\GrandBibDraw\logs\production_migration_report.json`
   - Writes `.env` to `C:\ProgramData\GrandBibDraw\.env`, `<package>\central_server\.env`, and `%APPDATA%\com.drawing.app\.env`
3. **Restrict NTFS Permissions on Secrets & Backups (Admin PowerShell):**
   Restrict `C:\ProgramData\GrandBibDraw` (`.env`, `.server_secret`, `backups\`, `logs\`) so only `Administrators` and `SYSTEM` (plus the server service user if separate) have access.
4. **Configure Windows Defender Firewall (Elevated PowerShell):**
   Run [`03_configure_venue_firewall.ps1`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts/03_configure_venue_firewall.ps1) to allow inbound **TCP `8787`** (`Private`/`Domain`) and explicitly **Block Inbound TCP `3306`** across external LAN interfaces.
5. **Start Central Server Watchdog & Verify Health:**
   Run [`02_start_central_server_watchdog.ps1`](file:///c:/Users/zeusd/PWA/UBCACM/deploy_package/scripts/02_start_central_server_watchdog.ps1), then verify locally and from LAN clients:
   ```powershell
   .\scripts\04_verify_venue_network.ps1 -ServerHost <CENTRAL_SERVER_LAN_IP>
   ```
6. **First-Login `sysadmin` Rotation:**
   Log in as `sysadmin` at `/system-admin`; rotate the temporary password (`must_change_password = 1` gate enforces immediate rotation).

---

## 3. Venue Client Setup (Zero MySQL Credentials on Clients)

- **Operator PC:** Open Edge/Chrome at `http://<CENTRAL_SERVER_LAN_IP>:8787` (or use `4.1.2` `.msi`/`-setup.exe` only on a host/desktop connected to Central Server). Confirm Connection Pill -> **Tes Koneksi (HTTP + WS)** reports both `HTTP Health` and `WebSocket Sync`, sign in as `operator`, open `/#/operator/control-room`.
- **Projector / Stage PC (`REQUIRES PHYSICAL VERIFICATION` on venue screen):** Connect secondary `16:9` display (`Extend these displays`, `1920×1080` or `3840×2160`, `100%` scale, sleep/screensaver disabled) and launch fullscreen kiosk:
  ```powershell
  msedge.exe --kiosk http://<CENTRAL_SERVER_LAN_IP>:8787/stage --edge-kiosk-type=fullscreen
  ```
  Verify Control Room automatically displays `Projector: Connected`.
- **Overview Display PC:** Open `http://<CENTRAL_SERVER_LAN_IP>:8787/#/overview-board`, sign in with `overview` account, press `F11`.

---

## 4. Clean Shutdown Sequence After Event

1. Wait until all draws reach `COMPLETED` and prizes/receipts are saved.
2. Trigger a final manual backup in Super Admin (`/system-admin` -> Database & Integrity Monitor) and verify a fresh `.sql` file is created in `C:\ProgramData\GrandBibDraw\backups\`.
3. Close client Stage / Display / Operator sessions cleanly.
4. Stop `central_server.exe` gracefully with `Ctrl+C` (`exitCode = 0`, closing watchdog and draining SQLx pool cleanly).
