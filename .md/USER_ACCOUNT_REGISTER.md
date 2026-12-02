# BCA × CitraLand Marathon 2026 — User Account & RBAC Register

This register documents the active accounts stored in the application SQLite database (`%APPDATA%\com.drawing.app\grand_bib_draw.sqlite`), authentication policy, role-based access control boundaries, and system administrator bootstrap procedures.

> **Security Policy:** No plaintext passwords are stored in the database, exposed through any HTTP/WebSocket API, printed in audit logs, or listed in this file.

---

## 1. Registered Accounts Snapshot

| User ID | Username | Display Name | Role | Account Status | Password Status |
|---|---|---|---|---|---|
| `22b9567b-15be-4f42-8538-255304a261e2` | `sysadmin` | System Administrator | `SUPER_ADMIN` | Active | Temporary (Rotation required on first login; stored locally in git-ignored `LOCAL_TEMP_CREDENTIALS.md`) |
| `013690c7-30b1-41ab-a315-37a66dacb9c7` | `operator` | CRM Operations Director | `crm_operator` | Active | Configured (`password_hash` + `password_salt`; upgraded to Argon2id transparently on login) |
| `31b8acac-6ddd-476f-a612-3e2338bc79d5` | `caller` | Lead Calling Officer | `calling_officer` | Active | Configured (`password_hash` + `password_salt`; upgraded to Argon2id transparently on login) |
| `8540f05a-2c13-42d0-aa60-38a78f37b6ff` | `receipt` | Prize Handover Officer | `receipt_officer` | Active | Configured (`password_hash` + `password_salt`; upgraded to Argon2id transparently on login) |
| `821d9348-5d69-438c-bfe5-de52777c4448` | `overview` | Hasil Undian Display Board | `overview_viewer` | Active | Configured (`password_hash` + `password_salt`; upgraded to Argon2id transparently on login) |

---

## 2. Role-Based Access Matrix

| Role | Default Route | Permitted Workspaces | Restricted Routes |
|---|---|---|---|
| `SUPER_ADMIN` | `/system-admin` | Hidden `/system-admin` console (`/api/admin/*`) + Operator workspaces (`/operator/*`) | None |
| `crm_operator` | `/operator/dashboard` | Operator Dashboard, Control Room, Participants, Prizes, Draw Control, Winners/Settings, Animation Settings, Staff User Management (`/api/users`, excluding `SUPER_ADMIN` accounts) | `/system-admin`, `/api/admin/*` (`403 Forbidden`) |
| `calling_officer` | `/calling-desk` | Winner Calling Desk | `/system-admin`, `/api/admin/*`, `/operator/*` |
| `receipt_officer` | `/receipt-desk` | Prize Receipt Handover Desk | `/system-admin`, `/api/admin/*`, `/operator/*` |
| `overview_viewer` | `/overview-board` | Hasil Undian Public Overview Board | `/system-admin`, `/api/admin/*`, `/operator/*` |

Public / Projector Display Route: `/stage` remains directly accessible for dedicated projector display windows with read-only stage presentation rendering.

---

## 3. Authentication & Session Controls

- **Password Hashing:** All newly created and reset passwords use **Argon2id** (`argon2` crate, PHC format with per-user CSPRNG salt). Existing legacy salted SHA-256 accounts remain operational and automatically re-hash to Argon2id upon valid login.
- **No Quick Credentials / Demo Shortcuts:** Quick Role Credential buttons, prefilled passwords, and hardcoded fallback passwords have been completely removed from the login UI and backend user creation logic.
- **Mandatory Password Rotation:** Accounts created or reset with a temporary password have `must_change_password = true`. API access outside `/api/auth/me`, `/api/auth/change-password`, and `/api/auth/logout` returns `403`, and the UI locks on `ForcePasswordChangeScreen` until rotated.
- **Rate Limiting:** Repeated failed logins trigger HTTP `429 Too Many Requests` (`AuthRateLimiter`: 5 failures per username+IP or 25 failures per IP within a 10-minute sliding window).
- **Session Revocation:** Bearer tokens include `sid` (session ID stored in `user_sessions`) and `ver` (`token_version`). Super Admin revocation or password rotation immediately invalidates all active tokens and notifies WebSocket clients via `session.revoked`.
- **Immutable Audit Logs:** Login successes, login failures, unauthorized `/api/admin/*` denials, password rotations, session revocations, category/prize/participant/draw/winner modifications record actor, role, IP, `previous_value`, `new_value`, and `result` in `audit_logs`.

---

## 4. Provisioning Additional or Initial Super Admins

When deploying to a clean environment where `count_super_admins() == 0`:

### Option A — CLI Bootstrap (`central_server.exe`)
```powershell
.\src-tauri\target\debug\central_server.exe bootstrap-super-admin --username sysadmin --generate-temp --name "System Administrator"
```
This outputs a single JSON object containing the CSPRNG `temporary_password` with `must_change_password: true`.

### Option B — Environment Variables (One-Time Startup Bootstrap)
Set both variables before launching `central_server.exe` on a database with zero `SUPER_ADMIN` accounts:
- `GBD_SUPER_ADMIN_USERNAME`
- `GBD_SUPER_ADMIN_PASSWORD`

Remove the environment variables immediately after initial provisioning.
