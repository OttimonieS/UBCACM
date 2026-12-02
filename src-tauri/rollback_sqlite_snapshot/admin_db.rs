use crate::auth_token::generate_temp_password;
use crate::db::{
    hash_password_argon2id, is_valid_role, verify_password_any, ActorContext, AuditLogRecord,
    BackupRecord, Database, DbResult, DrawRecordData, IntegrityReport, ParticipantRecord,
    PrizeRecord, UserInput, UserRecord,
};
use chrono::{Duration as ChronoDuration, Utc};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::{BTreeMap, HashMap};
use uuid::Uuid;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct UserSessionRecord {
    pub id: String,
    pub user_id: String,
    pub username: String,
    pub role: String,
    pub ip: String,
    pub device_name: Option<String>,
    pub issued_at: String,
    pub expires_at: String,
    pub last_seen_at: String,
    pub revoked_at: Option<String>,
    pub revoked_by: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CategoryRecord {
    pub id: String,
    pub name: String,
    pub description: String,
    pub is_active: bool,
    pub display_order: i64,
    pub participant_count: i64,
    pub eligible_count: i64,
    pub draw_count: i64,
    pub confirmed_winner_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CategoryInput {
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub is_active: Option<bool>,
    pub display_order: Option<i64>,
    #[serde(default = "default_true")]
    pub update_participants: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AdminPrizeSummary {
    #[serde(flatten)]
    pub prize: PrizeRecord,
    pub distributed_quantity: i64,
    pub pending_draw_count: i64,
    pub total_draw_count: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DrawSessionSummary {
    pub session_key: String,
    pub prize_id: String,
    pub prize_name: String,
    pub prize_tier: String,
    pub requested_quantity: i64,
    pub confirmed_count: i64,
    pub pending_count: i64,
    pub invalidated_count: i64,
    pub skipped_count: i64,
    pub session_status: String,
    pub drawn_at: String,
    pub confirmed_at: Option<String>,
    pub draws: Vec<DrawRecordData>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AdminOverviewStats {
    pub total_participants: i64,
    pub active_participants: i64,
    pub ineligible_participants: i64,
    pub disqualified_participants: i64,
    pub total_categories: i64,
    pub active_categories: i64,
    pub total_prizes: i64,
    pub active_prizes: i64,
    pub total_prize_quantity: i64,
    pub available_prize_quantity: i64,
    pub distributed_prizes: i64,
    pub total_confirmed_winners: i64,
    pub total_pending_draws: i64,
    pub total_invalidated_draws: i64,
    pub total_draw_sessions: i64,
    pub total_users: i64,
    pub active_users: i64,
    pub active_user_sessions: i64,
    pub active_draw_records: Vec<DrawRecordData>,
    pub recent_activity: Vec<AuditLogRecord>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DatabaseMonitorReport {
    pub database_type: String,
    pub driver: String,
    pub connection_status: String,
    pub database_name: String,
    pub journal_mode: String,
    pub foreign_keys_enabled: bool,
    pub database_size_bytes: u64,
    pub wal_size_bytes: u64,
    pub total_tables: usize,
    pub table_counts: BTreeMap<String, i64>,
    pub schema_version: i64,
    pub last_successful_connection: String,
    pub active_config_summary: serde_json::Value,
    pub integrity: IntegrityReport,
    pub backups: Vec<BackupRecord>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BootstrapSuperAdminResult {
    pub user: UserRecord,
    pub created: bool,
    pub temporary_password: Option<String>,
}

impl Database {
    pub fn count_super_admins(&self) -> DbResult<i64> {
        let conn = self.conn.lock().unwrap();
        let cnt: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM users WHERE role = 'SUPER_ADMIN' AND is_active = 1",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        Ok(cnt)
    }

    pub fn bootstrap_super_admin(
        &self,
        username: &str,
        password: Option<&str>,
        full_name: Option<&str>,
        require_rotation: bool,
    ) -> DbResult<BootstrapSuperAdminResult> {
        let clean_user = username.trim();
        if clean_user.is_empty() || clean_user.len() > 64 {
            return Err("Super Admin username must be between 1 and 64 characters".to_string());
        }
        let clean_name = full_name
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("System Super Administrator");

        let (plain_password, generated_temp, must_rotate, pwd_status) = match password {
            Some(p) if !p.trim().is_empty() => {
                let trimmed = p.trim();
                if trimmed.len() < 10 {
                    return Err("Super Admin password must be at least 10 characters".to_string());
                }
                (
                    trimmed.to_string(),
                    None,
                    require_rotation,
                    if require_rotation { "temporary" } else { "set" },
                )
            }
            _ => {
                let tmp = generate_temp_password(18);
                (tmp.clone(), Some(tmp), true, "temporary")
            }
        };

        let hash = hash_password_argon2id(&plain_password)?;
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().unwrap();

        let existing_id: Option<String> = conn
            .query_row(
                "SELECT id FROM users WHERE username = ?1 COLLATE NOCASE",
                params![clean_user],
                |r| r.get(0),
            )
            .ok();

        let (user_id, created) = if let Some(id) = existing_id {
            conn.execute(
                "UPDATE users
                 SET password_hash = ?1, salt = 'argon2id', full_name = ?2, role = 'SUPER_ADMIN',
                     is_active = 1, must_change_password = ?3, password_status = ?4,
                     password_changed_at = ?5, token_version = token_version + 1, updated_at = ?5
                 WHERE id = ?6",
                params![
                    &hash,
                    clean_name,
                    if must_rotate { 1 } else { 0 },
                    pwd_status,
                    &now,
                    &id
                ],
            )
            .map_err(|e| e.to_string())?;
            (id, false)
        } else {
            let id = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO users (id, username, password_hash, salt, full_name, role, is_active, token_version, must_change_password, password_status, password_changed_at, created_by, created_at, updated_at)
                 VALUES (?1, ?2, ?3, 'argon2id', ?4, 'SUPER_ADMIN', 1, 1, ?5, ?6, ?7, 'system_bootstrap', ?7, ?7)",
                params![
                    &id,
                    clean_user,
                    &hash,
                    clean_name,
                    if must_rotate { 1 } else { 0 },
                    pwd_status,
                    &now
                ],
            )
            .map_err(|e| e.to_string())?;
            (id, true)
        };

        let log_id = Uuid::new_v4().to_string();
        let _ = conn.execute(
            "INSERT INTO audit_logs (id, action, entity_type, entity_id, details, actor_username, actor_role, new_value, result, created_at)
             VALUES (?1, 'BOOTSTRAP_SUPER_ADMIN', 'user', ?2, ?3, 'system_bootstrap', 'SUPER_ADMIN', ?4, 'success', ?5)",
            params![
                &log_id,
                &user_id,
                &format!("Provisioned SUPER_ADMIN account '{}' (created={})", clean_user, created),
                &json!({ "username": clean_user, "role": "SUPER_ADMIN", "must_change_password": must_rotate }).to_string(),
                &now
            ],
        );

        drop(conn);
        let user = self
            .get_user_by_id(&user_id)?
            .ok_or_else(|| "Failed to load provisioned SUPER_ADMIN user".to_string())?;

        Ok(BootstrapSuperAdminResult {
            user,
            created,
            temporary_password: generated_temp,
        })
    }

    pub fn create_user_session(
        &self,
        user: &UserRecord,
        ip: &str,
        device_name: Option<&str>,
        ttl_secs: i64,
    ) -> DbResult<UserSessionRecord> {
        let conn = self.conn.lock().unwrap();
        let id = Uuid::new_v4().to_string();
        let now_dt = Utc::now();
        let exp_dt = now_dt + ChronoDuration::seconds(ttl_secs.max(60));
        let issued_at = now_dt.to_rfc3339();
        let expires_at = exp_dt.to_rfc3339();

        conn.execute(
            "INSERT INTO user_sessions (id, user_id, username, role, ip, device_name, issued_at, expires_at, last_seen_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?7)",
            params![
                &id,
                &user.id,
                &user.username,
                &user.role,
                ip,
                device_name,
                &issued_at,
                &expires_at
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(UserSessionRecord {
            id,
            user_id: user.id.clone(),
            username: user.username.clone(),
            role: user.role.clone(),
            ip: ip.to_string(),
            device_name: device_name.map(|s| s.to_string()),
            issued_at: issued_at.clone(),
            expires_at,
            last_seen_at: issued_at,
            revoked_at: None,
            revoked_by: None,
        })
    }

    pub fn is_session_valid(&self, session_id: &str) -> DbResult<bool> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now().to_rfc3339();
        let res: Result<(Option<String>, String), _> = conn.query_row(
            "SELECT revoked_at, expires_at FROM user_sessions WHERE id = ?1",
            params![session_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        );
        match res {
            Ok((revoked_at, expires_at)) => {
                if revoked_at.is_some() || expires_at < now {
                    return Ok(false);
                }
                let _ = conn.execute(
                    "UPDATE user_sessions SET last_seen_at = ?1 WHERE id = ?2",
                    params![&now, session_id],
                );
                Ok(true)
            }
            Err(_) => Ok(false),
        }
    }

    pub fn revoke_user_sessions(&self, target_user_id: &str, revoked_by: &str) -> DbResult<usize> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now().to_rfc3339();
        let revoked_rows = conn
            .execute(
                "UPDATE user_sessions SET revoked_at = ?1, revoked_by = ?2 WHERE user_id = ?3 AND revoked_at IS NULL",
                params![&now, revoked_by, target_user_id],
            )
            .map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE users SET token_version = COALESCE(token_version, 1) + 1, updated_at = ?1 WHERE id = ?2",
            params![&now, target_user_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(revoked_rows)
    }

    pub fn revoke_single_session(&self, session_id: &str, revoked_by: &str) -> DbResult<bool> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now().to_rfc3339();
        let affected = conn
            .execute(
                "UPDATE user_sessions SET revoked_at = ?1, revoked_by = ?2 WHERE id = ?3 AND revoked_at IS NULL",
                params![&now, revoked_by, session_id],
            )
            .map_err(|e| e.to_string())?;
        Ok(affected > 0)
    }

    pub fn list_active_sessions(&self) -> DbResult<Vec<UserSessionRecord>> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now().to_rfc3339();
        let mut stmt = conn
            .prepare(
                "SELECT id, user_id, username, role, ip, device_name, issued_at, expires_at, last_seen_at, revoked_at, revoked_by
                 FROM user_sessions
                 WHERE revoked_at IS NULL AND expires_at > ?1
                 ORDER BY last_seen_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![&now], |row| {
                Ok(UserSessionRecord {
                    id: row.get(0)?,
                    user_id: row.get(1)?,
                    username: row.get(2)?,
                    role: row.get(3)?,
                    ip: row.get(4)?,
                    device_name: row.get(5)?,
                    issued_at: row.get(6)?,
                    expires_at: row.get(7)?,
                    last_seen_at: row.get(8)?,
                    revoked_at: row.get(9)?,
                    revoked_by: row.get(10)?,
                })
            })
            .map_err(|e| e.to_string())?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }

    pub fn change_own_password(
        &self,
        user_id: &str,
        current_password: &str,
        new_password: &str,
    ) -> DbResult<UserRecord> {
        let new_clean = new_password.trim();
        if new_clean.len() < 8 {
            return Err("New password must be at least 8 characters".to_string());
        }
        if new_clean == current_password.trim() {
            return Err("New password must be different from your current password".to_string());
        }

        {
            let conn = self.conn.lock().unwrap();
            let (stored_hash, salt, role): (String, String, String) = conn
                .query_row(
                    "SELECT password_hash, salt, role FROM users WHERE id = ?1",
                    params![user_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .map_err(|_| "Account not found".to_string())?;

            if role == "SUPER_ADMIN" && new_clean.len() < 10 {
                return Err("Super Admin password must be at least 10 characters".to_string());
            }

            let (ok, _) = verify_password_any(current_password, &stored_hash, &salt);
            if !ok {
                return Err("Current password is incorrect".to_string());
            }

            let new_hash = hash_password_argon2id(new_clean)?;
            let now = Utc::now().to_rfc3339();
            conn.execute(
                "UPDATE users
                 SET password_hash = ?1, salt = 'argon2id', must_change_password = 0,
                     password_status = 'set', password_changed_at = ?2,
                     token_version = COALESCE(token_version, 1) + 1, updated_at = ?2
                 WHERE id = ?3",
                params![&new_hash, &now, user_id],
            )
            .map_err(|e| e.to_string())?;
            let _ = conn.execute(
                "UPDATE user_sessions SET revoked_at = ?1, revoked_by = 'password_rotation' WHERE user_id = ?2 AND revoked_at IS NULL",
                params![&now, user_id],
            );
        }

        self.get_user_by_id(user_id)?
            .ok_or_else(|| "Failed to load updated user".to_string())
    }

    pub fn admin_create_user(
        &self,
        input: UserInput,
        generate_temp: bool,
        created_by: &str,
    ) -> DbResult<(UserRecord, Option<String>)> {
        let username_clean = input.username.trim();
        if username_clean.is_empty() {
            return Err("Username cannot be empty".to_string());
        }
        let role_clean = input.role.trim();
        if !is_valid_role(role_clean) {
            return Err(format!("Unsupported role '{}'", role_clean));
        }

        let (plain_pass, temp_out, must_change, pwd_status) = if generate_temp {
            let tmp = generate_temp_password(16);
            (tmp.clone(), Some(tmp), true, "temporary")
        } else {
            let p = input
                .password
                .as_deref()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    "Password is required unless temporary password generation is enabled"
                        .to_string()
                })?;
            let min_len = if role_clean == "SUPER_ADMIN" { 10 } else { 8 };
            if p.len() < min_len {
                return Err(format!("Password must be at least {} characters", min_len));
            }
            let force = input.must_change_password.unwrap_or(false);
            (
                p.to_string(),
                None,
                force,
                if force { "reset_required" } else { "set" },
            )
        };

        let hash = hash_password_argon2id(&plain_pass)?;
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let active = if input.is_active.unwrap_or(true) { 1 } else { 0 };
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO users (id, username, password_hash, salt, full_name, role, is_active, token_version, must_change_password, password_status, password_changed_at, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, 'argon2id', ?4, ?5, ?6, 1, ?7, ?8, ?9, ?10, ?9, ?9)",
            params![
                &id,
                username_clean,
                &hash,
                input.full_name.trim(),
                role_clean,
                active,
                if must_change { 1 } else { 0 },
                pwd_status,
                &now,
                created_by
            ],
        )
        .map_err(|e| {
            if e.to_string().contains("UNIQUE") {
                format!("Username '{}' is already taken", username_clean)
            } else {
                e.to_string()
            }
        })?;
        drop(conn);

        let rec = self
            .get_user_by_id(&id)?
            .ok_or_else(|| "Failed to retrieve created user".to_string())?;
        Ok((rec, temp_out))
    }

    pub fn admin_reset_user_password(
        &self,
        target_id: &str,
        explicit_password: Option<&str>,
        generate_temp: bool,
        require_change: bool,
        revoke_sessions: bool,
        actor_username: &str,
    ) -> DbResult<(UserRecord, Option<String>)> {
        let target = self
            .get_user_by_id(target_id)?
            .ok_or_else(|| "User account not found".to_string())?;

        let (plain_pass, temp_out, final_require_change, pwd_status) = if generate_temp {
            let tmp = generate_temp_password(16);
            (tmp.clone(), Some(tmp), true, "temporary")
        } else {
            let p = explicit_password
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    "New password is required when not generating a temporary password".to_string()
                })?;
            let min_len = if target.role == "SUPER_ADMIN" { 10 } else { 8 };
            if p.len() < min_len {
                return Err(format!("Password must be at least {} characters", min_len));
            }
            (
                p.to_string(),
                None,
                require_change,
                if require_change { "reset_required" } else { "set" },
            )
        };

        let hash = hash_password_argon2id(&plain_pass)?;
        let now = Utc::now().to_rfc3339();
        {
            let conn = self.conn.lock().unwrap();
            let affected = conn
                .execute(
                    "UPDATE users
                     SET password_hash = ?1, salt = 'argon2id', must_change_password = ?2,
                         password_status = ?3, password_changed_at = ?4,
                         token_version = CASE WHEN ?5 = 1 THEN COALESCE(token_version, 1) + 1 ELSE COALESCE(token_version, 1) END,
                         updated_at = ?4
                     WHERE id = ?6",
                    params![
                        &hash,
                        if final_require_change { 1 } else { 0 },
                        pwd_status,
                        &now,
                        if revoke_sessions { 1 } else { 0 },
                        target_id
                    ],
                )
                .map_err(|e| e.to_string())?;
            if affected == 0 {
                return Err("User account not found".to_string());
            }
            if revoke_sessions {
                let _ = conn.execute(
                    "UPDATE user_sessions SET revoked_at = ?1, revoked_by = ?2 WHERE user_id = ?3 AND revoked_at IS NULL",
                    params![&now, actor_username, target_id],
                );
            }
        }

        let updated = self
            .get_user_by_id(target_id)?
            .ok_or_else(|| "User account not found".to_string())?;
        Ok((updated, temp_out))
    }

    pub fn admin_get_user_activity(&self, target_id: &str, limit: usize) -> DbResult<Vec<AuditLogRecord>> {
        let user = self
            .get_user_by_id(target_id)?
            .ok_or_else(|| "User account not found".to_string())?;
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn
            .prepare(
                "SELECT id, action, entity_type, entity_id, details, actor_username, actor_role, client_ip, previous_value, new_value, COALESCE(result, 'success'), created_at
                 FROM audit_logs
                 WHERE actor_username = ?1 OR entity_id = ?2
                 ORDER BY created_at DESC
                 LIMIT ?3",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![&user.username, target_id, limit as i64], |row| {
                Ok(AuditLogRecord {
                    id: row.get(0)?,
                    action: row.get(1)?,
                    entity_type: row.get(2)?,
                    entity_id: row.get(3)?,
                    details: row.get(4)?,
                    actor_username: row.get(5).ok(),
                    actor_role: row.get(6).ok(),
                    client_ip: row.get(7).ok(),
                    previous_value: row.get(8).ok(),
                    new_value: row.get(9).ok(),
                    result: row.get::<_, String>(10).unwrap_or_else(|_| "success".to_string()),
                    created_at: row.get(11)?,
                })
            })
            .map_err(|e| e.to_string())?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }

    pub fn admin_get_participant_by_id(&self, participant_id: &str) -> DbResult<Option<ParticipantRecord>> {
        let conn = self.conn.lock().unwrap();
        let res = conn.query_row(
            "SELECT id, bib_number, full_name, category, eligibility_status, created_at, updated_at
             FROM participants WHERE id = ?1",
            params![participant_id],
            |row| {
                Ok(ParticipantRecord {
                    id: row.get(0)?,
                    bib_number: row.get(1)?,
                    full_name: row.get(2)?,
                    category: row.get(3)?,
                    eligibility_status: row.get(4)?,
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                })
            },
        );
        match res {
            Ok(p) => Ok(Some(p)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn admin_get_categories(&self) -> DbResult<Vec<CategoryRecord>> {
        let _ = self.sync_categories_from_participants();
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn
            .prepare(
                "SELECT c.id, c.name, c.description, c.is_active, c.display_order, c.created_at, c.updated_at,
                        (SELECT COUNT(*) FROM participants p WHERE p.category = c.name COLLATE NOCASE) AS participant_count,
                        (SELECT COUNT(*) FROM participants p WHERE p.category = c.name COLLATE NOCASE AND p.eligibility_status = 'eligible') AS eligible_count,
                        (SELECT COUNT(*) FROM draws d WHERE d.category_snapshot = c.name COLLATE NOCASE) AS draw_count,
                        (SELECT COUNT(*) FROM draws d WHERE d.category_snapshot = c.name COLLATE NOCASE AND d.draw_status = 'confirmed') AS confirmed_winner_count
                 FROM categories c
                 ORDER BY c.display_order ASC, c.name ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                let active_int: i64 = row.get(3)?;
                Ok(CategoryRecord {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    description: row.get(2)?,
                    is_active: active_int != 0,
                    display_order: row.get(4)?,
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                    participant_count: row.get(7)?,
                    eligible_count: row.get(8)?,
                    draw_count: row.get(9)?,
                    confirmed_winner_count: row.get(10)?,
                })
            })
            .map_err(|e| e.to_string())?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }

    pub fn admin_create_category(&self, input: CategoryInput) -> DbResult<CategoryRecord> {
        let clean_name = input.name.trim();
        if clean_name.is_empty() {
            return Err("Category name cannot be empty".to_string());
        }
        let conn = self.conn.lock().unwrap();
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let active = if input.is_active.unwrap_or(true) { 1 } else { 0 };
        let order = match input.display_order {
            Some(o) => o,
            None => conn
                .query_row("SELECT COALESCE(MAX(display_order), -1) + 1 FROM categories", [], |r| r.get(0))
                .unwrap_or(0),
        };
        conn.execute(
            "INSERT INTO categories (id, name, description, is_active, display_order, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
            params![&id, clean_name, input.description.trim(), active, order, &now],
        )
        .map_err(|e| {
            if e.to_string().contains("UNIQUE") {
                format!("Category '{}' already exists", clean_name)
            } else {
                e.to_string()
            }
        })?;
        drop(conn);
        self.admin_get_categories()?
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| "Failed to read newly created category".to_string())
    }

    pub fn admin_update_category(
        &self,
        id: &str,
        input: CategoryInput,
    ) -> DbResult<(CategoryRecord, CategoryRecord)> {
        let clean_name = input.name.trim();
        if clean_name.is_empty() {
            return Err("Category name cannot be empty".to_string());
        }
        let prev = self
            .admin_get_categories()?
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| "Category not found".to_string())?;

        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let now = Utc::now().to_rfc3339();
        let active = if input.is_active.unwrap_or(prev.is_active) { 1 } else { 0 };
        let order = input.display_order.unwrap_or(prev.display_order);

        tx.execute(
            "UPDATE categories
             SET name = ?1, description = ?2, is_active = ?3, display_order = ?4, updated_at = ?5
             WHERE id = ?6",
            params![clean_name, input.description.trim(), active, order, &now, id],
        )
        .map_err(|e| {
            if e.to_string().contains("UNIQUE") {
                format!("Category '{}' already exists", clean_name)
            } else {
                e.to_string()
            }
        })?;

        if input.update_participants && prev.name != clean_name {
            tx.execute(
                "UPDATE participants SET category = ?1, updated_at = ?2 WHERE category = ?3 COLLATE NOCASE",
                params![clean_name, &now, &prev.name],
            )
            .map_err(|e| e.to_string())?;
        }

        tx.commit().map_err(|e| e.to_string())?;
        drop(conn);

        let updated = self
            .admin_get_categories()?
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| "Category not found after update".to_string())?;
        Ok((prev, updated))
    }

    pub fn admin_delete_category(
        &self,
        id: &str,
        reassign_to_category_id: Option<&str>,
    ) -> DbResult<CategoryRecord> {
        let cats = self.admin_get_categories()?;
        let target = cats
            .iter()
            .find(|c| c.id == id)
            .cloned()
            .ok_or_else(|| "Category not found".to_string())?;

        if target.draw_count > 0 {
            return Err(format!(
                "Cannot delete category '{}' because {} historical draw record(s) reference it. Deactivate the category instead.",
                target.name, target.draw_count
            ));
        }

        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let now = Utc::now().to_rfc3339();

        if target.participant_count > 0 {
            let next_cat_id = reassign_to_category_id
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| {
                    format!(
                        "Cannot delete category '{}' while {} participant(s) belong to it. Provide a replacement category to safely reassign participants first.",
                        target.name, target.participant_count
                    )
                })?;
            let replacement = cats
                .iter()
                .find(|c| c.id == next_cat_id && c.id != target.id)
                .ok_or_else(|| "Valid replacement category was not found".to_string())?;
            tx.execute(
                "UPDATE participants SET category = ?1, updated_at = ?2 WHERE category = ?3 COLLATE NOCASE",
                params![&replacement.name, &now, &target.name],
            )
            .map_err(|e| e.to_string())?;
        }

        tx.execute("DELETE FROM categories WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(target)
    }

    pub fn admin_get_prizes(&self) -> DbResult<Vec<AdminPrizeSummary>> {
        let prizes = self.get_prizes()?;
        let conn = self.conn.lock().unwrap();
        let mut counts: HashMap<String, (i64, i64, i64)> = HashMap::new();
        {
            let mut stmt = conn
                .prepare(
                    "SELECT prize_id,
                            SUM(CASE WHEN draw_status = 'confirmed' AND (call_status IS NULL OR call_status != 'skipped') THEN 1 ELSE 0 END),
                            SUM(CASE WHEN draw_status = 'pending_confirmation' THEN 1 ELSE 0 END),
                            COUNT(*)
                     FROM draws
                     GROUP BY prize_id",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, i64>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, i64>(3)?,
                    ))
                })
                .map_err(|e| e.to_string())?;
            for r in rows {
                if let Ok((pid, conf, pend, tot)) = r {
                    counts.insert(pid, (conf, pend, tot));
                }
            }
        }
        Ok(prizes
            .into_iter()
            .map(|p| {
                let (distributed_quantity, pending_draw_count, total_draw_count) =
                    counts.get(&p.id).copied().unwrap_or((0, 0, 0));
                AdminPrizeSummary {
                    prize: p,
                    distributed_quantity,
                    pending_draw_count,
                    total_draw_count,
                }
            })
            .collect())
    }

    pub fn admin_get_draw_sessions(&self) -> DbResult<Vec<DrawSessionSummary>> {
        let draws = self.get_draw_history()?;
        let mut grouped: HashMap<String, Vec<DrawRecordData>> = HashMap::new();
        let mut order_keys: Vec<String> = Vec::new();
        for d in draws {
            let key = d.draw_batch_id.clone().unwrap_or_else(|| d.id.clone());
            if !grouped.contains_key(&key) {
                order_keys.push(key.clone());
            }
            grouped.entry(key).or_default().push(d);
        }

        let mut sessions = Vec::with_capacity(order_keys.len());
        for key in order_keys {
            if let Some(mut items) = grouped.remove(&key) {
                items.sort_by_key(|d| d.batch_index.unwrap_or(1));
                let first = &items[0];
                let requested_quantity = first.batch_total.unwrap_or(items.len() as i64);
                let confirmed_count = items
                    .iter()
                    .filter(|d| d.draw_status == "confirmed" && d.call_status != "skipped")
                    .count() as i64;
                let pending_count = items
                    .iter()
                    .filter(|d| d.draw_status == "pending_confirmation")
                    .count() as i64;
                let invalidated_count = items
                    .iter()
                    .filter(|d| d.draw_status == "invalidated")
                    .count() as i64;
                let skipped_count = items
                    .iter()
                    .filter(|d| d.call_status == "skipped")
                    .count() as i64;

                let session_status = if pending_count > 0 {
                    "active_pending".to_string()
                } else if confirmed_count > 0 && invalidated_count == 0 {
                    "completed".to_string()
                } else if confirmed_count == 0 && invalidated_count > 0 {
                    "invalidated".to_string()
                } else {
                    "partial_review".to_string()
                };

                let confirmed_at = items.iter().filter_map(|d| d.confirmed_at.clone()).max();
                sessions.push(DrawSessionSummary {
                    session_key: key,
                    prize_id: first.prize_id.clone(),
                    prize_name: first.prize_name.clone(),
                    prize_tier: first.prize_tier.clone(),
                    requested_quantity,
                    confirmed_count,
                    pending_count,
                    invalidated_count,
                    skipped_count,
                    session_status,
                    drawn_at: first.drawn_at.clone(),
                    confirmed_at,
                    draws: items,
                });
            }
        }
        Ok(sessions)
    }

    pub fn admin_correct_winner(
        &self,
        draw_id: &str,
        action: &str,
        reason: &str,
        actor: &ActorContext,
    ) -> DbResult<(DrawRecordData, DrawRecordData)> {
        let clean_reason = reason.trim();
        if clean_reason.len() < 5 {
            return Err(
                "Administrative reason (minimum 5 characters) is mandatory for winner record corrections"
                    .to_string(),
            );
        }
        let before = self
            .get_draw_by_id(draw_id)?
            .ok_or_else(|| "Draw record not found".to_string())?;

        match action {
            "confirm_pending" => {
                if before.draw_status != "pending_confirmation" {
                    return Err(
                        "Only 'pending_confirmation' draws can be confirmed via administrative recovery"
                            .to_string(),
                    );
                }
                self.confirm_winner(draw_id)?;
            }
            "invalidate_or_revoke" => {
                if before.draw_status == "invalidated" {
                    return Err("Draw is already invalidated".to_string());
                }
                if before.receipt_status == "handed_over" {
                    return Err(
                        "Cannot invalidate a draw whose prize receipt has already been handed over"
                            .to_string(),
                    );
                }
                let mut conn = self.conn.lock().unwrap();
                let tx = conn.transaction().map_err(|e| e.to_string())?;
                let now = Utc::now().to_rfc3339();
                tx.execute(
                    "UPDATE draws
                     SET draw_status = 'invalidated', invalidation_reason = ?1, version = version + 1, updated_by = ?2, updated_at = ?3
                     WHERE id = ?4",
                    params![clean_reason, actor.username.as_deref(), &now, draw_id],
                )
                .map_err(|e| e.to_string())?;
                if before.draw_status == "confirmed" && before.call_status != "skipped" {
                    tx.execute(
                        "UPDATE prizes SET remaining_quantity = MIN(quantity, remaining_quantity + 1), updated_at = ?1 WHERE id = ?2",
                        params![&now, &before.prize_id],
                    )
                    .map_err(|e| e.to_string())?;
                }
                tx.commit().map_err(|e| e.to_string())?;
            }
            _ => {
                return Err(format!(
                    "Unsupported administrative correction action '{}'",
                    action
                ));
            }
        }

        let after = self
            .get_draw_by_id(draw_id)?
            .ok_or_else(|| "Draw record not found after update".to_string())?;
        let _ = self.record_audit_log_full(
            "ADMIN_CORRECT_WINNER",
            "draw",
            Some(draw_id),
            &format!(
                "Admin correction '{}' on Bib {} ({}) - Reason: {}",
                action, before.bib_number_snapshot, before.participant_name_snapshot, clean_reason
            ),
            serde_json::to_string(&before).ok().as_deref(),
            serde_json::to_string(&after).ok().as_deref(),
            "success",
            actor,
        );
        Ok((before, after))
    }

    pub fn admin_get_overview(&self) -> DbResult<AdminOverviewStats> {
        let _ = self.sync_categories_from_participants();
        let draw_history = self.get_draw_history()?;
        let sessions = self.admin_get_draw_sessions()?;
        let active_sessions = self.list_active_sessions()?;
        let recent_activity = self.get_audit_logs(20)?;

        let conn = self.conn.lock().unwrap();
        let total_participants: i64 = conn
            .query_row("SELECT COUNT(*) FROM participants", [], |r| r.get(0))
            .unwrap_or(0);
        let active_participants: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM participants WHERE eligibility_status = 'eligible'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let ineligible_participants: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM participants WHERE eligibility_status = 'ineligible'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let disqualified_participants: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM participants WHERE eligibility_status = 'disqualified'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let total_categories: i64 = conn
            .query_row("SELECT COUNT(*) FROM categories", [], |r| r.get(0))
            .unwrap_or(0);
        let active_categories: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM categories WHERE is_active = 1",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let total_prizes: i64 = conn
            .query_row("SELECT COUNT(*) FROM prizes", [], |r| r.get(0))
            .unwrap_or(0);
        let active_prizes: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM prizes WHERE COALESCE(status, 'active') = 'active'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let total_prize_quantity: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(quantity), 0) FROM prizes WHERE COALESCE(status, 'active') != 'archived'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let available_prize_quantity: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(remaining_quantity), 0) FROM prizes WHERE COALESCE(status, 'active') = 'active'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let total_users: i64 = conn
            .query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))
            .unwrap_or(0);
        let active_users: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM users WHERE is_active = 1",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let distributed_prizes = draw_history
            .iter()
            .filter(|d| d.draw_status == "confirmed" && d.call_status != "skipped")
            .count() as i64;
        let total_confirmed_winners = draw_history
            .iter()
            .filter(|d| d.draw_status == "confirmed")
            .count() as i64;
        let total_pending_draws = draw_history
            .iter()
            .filter(|d| d.draw_status == "pending_confirmation")
            .count() as i64;
        let total_invalidated_draws = draw_history
            .iter()
            .filter(|d| d.draw_status == "invalidated")
            .count() as i64;
        let active_draw_records: Vec<DrawRecordData> = draw_history
            .into_iter()
            .filter(|d| d.draw_status == "pending_confirmation")
            .collect();

        Ok(AdminOverviewStats {
            total_participants,
            active_participants,
            ineligible_participants,
            disqualified_participants,
            total_categories,
            active_categories,
            total_prizes,
            active_prizes,
            total_prize_quantity,
            available_prize_quantity,
            distributed_prizes,
            total_confirmed_winners,
            total_pending_draws,
            total_invalidated_draws,
            total_draw_sessions: sessions.len() as i64,
            total_users,
            active_users,
            active_user_sessions: active_sessions.len() as i64,
            active_draw_records,
            recent_activity,
        })
    }

    pub fn admin_get_database_monitor(&self) -> DbResult<DatabaseMonitorReport> {
        let integrity = self.verify_integrity()?;
        let backups = self.list_backups().unwrap_or_default();

        let (database_name, database_size_bytes, wal_size_bytes) = if let Some(ref p) = self.db_path
        {
            let name = p
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "grand_bib_draw.sqlite".to_string());
            let main_sz = std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
            let wal_path = std::path::PathBuf::from(format!("{}-wal", p.display()));
            let wal_sz = std::fs::metadata(&wal_path).map(|m| m.len()).unwrap_or(0);
            (name, main_sz, wal_sz)
        } else {
            (":memory:".to_string(), 0, 0)
        };

        let conn = self.conn.lock().unwrap();
        let journal_mode: String = conn
            .query_row("PRAGMA journal_mode", [], |r| r.get(0))
            .unwrap_or_else(|_| "unknown".to_string());
        let fk_flag: i64 = conn
            .query_row("PRAGMA foreign_keys", [], |r| r.get(0))
            .unwrap_or(1);

        let mut table_names: Vec<String> = Vec::new();
        {
            let mut stmt = conn
                .prepare(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| r.get::<_, String>(0))
                .map_err(|e| e.to_string())?;
            for r in rows {
                if let Ok(t) = r {
                    table_names.push(t);
                }
            }
        }
        let mut table_counts = BTreeMap::new();
        for t in &table_names {
            let sql = format!("SELECT COUNT(*) FROM \"{}\"", t.replace('"', "\"\""));
            let cnt: i64 = conn.query_row(&sql, [], |r| r.get(0)).unwrap_or(0);
            table_counts.insert(t.clone(), cnt);
        }

        Ok(DatabaseMonitorReport {
            database_type: "SQLite 3".to_string(),
            driver: "rusqlite 0.33.0 (bundled WAL + CSPRNG OsRng)".to_string(),
            connection_status: if integrity.ok {
                "connected".to_string()
            } else {
                "degraded".to_string()
            },
            database_name,
            journal_mode,
            foreign_keys_enabled: fk_flag != 0,
            database_size_bytes,
            wal_size_bytes,
            total_tables: table_names.len(),
            table_counts,
            schema_version: integrity.schema_version,
            last_successful_connection: integrity.checked_at.clone(),
            active_config_summary: json!({
                "engine": "SQLite 3 (WAL mode)",
                "foreign_keys": fk_flag != 0,
                "synchronous": "FULL",
                "backup_dir_configured": self.backup_dir.is_some(),
                "migration_target": "MySQL 8.0+ planned (compatible Central Server API boundary)"
            }),
            integrity,
            backups,
        })
    }

    pub fn admin_get_audit_logs(
        &self,
        action: Option<&str>,
        entity_type: Option<&str>,
        search: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> DbResult<Vec<AuditLogRecord>> {
        let conn = self.conn.lock().unwrap();
        let mut sql = "SELECT id, action, entity_type, entity_id, details, actor_username, actor_role, client_ip, previous_value, new_value, COALESCE(result, 'success'), created_at FROM audit_logs WHERE 1=1".to_string();
        let mut params_vec: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

        if let Some(act) = action
            .map(|s| s.trim())
            .filter(|s| !s.is_empty() && *s != "ALL")
        {
            sql.push_str(" AND action = ?");
            params_vec.push(Box::new(act.to_string()));
        }
        if let Some(ent) = entity_type
            .map(|s| s.trim())
            .filter(|s| !s.is_empty() && *s != "ALL")
        {
            sql.push_str(" AND entity_type = ?");
            params_vec.push(Box::new(ent.to_string()));
        }
        if let Some(q) = search.map(|s| s.trim()).filter(|s| !s.is_empty()) {
            sql.push_str(
                " AND (details LIKE ? OR COALESCE(actor_username, '') LIKE ? OR COALESCE(entity_id, '') LIKE ?)",
            );
            let pat = format!("%{}%", q);
            params_vec.push(Box::new(pat.clone()));
            params_vec.push(Box::new(pat.clone()));
            params_vec.push(Box::new(pat));
        }

        sql.push_str(&format!(
            " ORDER BY created_at DESC LIMIT {} OFFSET {}",
            limit.clamp(1, 500),
            offset
        ));

        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let param_refs: Vec<&dyn rusqlite::ToSql> =
            params_vec.iter().map(|b| b.as_ref()).collect();
        let rows = stmt
            .query_map(&param_refs[..], |row| {
                Ok(AuditLogRecord {
                    id: row.get(0)?,
                    action: row.get(1)?,
                    entity_type: row.get(2)?,
                    entity_id: row.get(3)?,
                    details: row.get(4)?,
                    actor_username: row.get(5).ok(),
                    actor_role: row.get(6).ok(),
                    client_ip: row.get(7).ok(),
                    previous_value: row.get(8).ok(),
                    new_value: row.get(9).ok(),
                    result: row
                        .get::<_, String>(10)
                        .unwrap_or_else(|_| "success".to_string()),
                    created_at: row.get(11)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }
}
