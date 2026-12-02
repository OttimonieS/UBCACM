use crate::auth_token::generate_temp_password;
use crate::db::{
    hash_password_argon2id_async, is_valid_role, naive_to_rfc3339, now_utc_naive,
    opt_naive_to_rfc3339, verify_password_any_async, with_mysql_retry, ActorContext,
    AuditLogRecord, BackupRecord, Database, DbError, DbResult, DrawRecordData, IntegrityReport,
    ParticipantRecord, PrizeRecord, UserInput, UserRecord,
};
use chrono::{Duration as ChronoDuration, NaiveDateTime};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{MySql, QueryBuilder, Row};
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
pub struct PrizeTierRecord {
    pub id: String,
    pub code: String,
    pub label: String,
    pub badge_tone: String,
    pub description: String,
    pub display_order: i64,
    pub is_active: bool,
    pub prize_count: i64,
    pub draw_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PrizeTierInput {
    #[serde(default)]
    pub code: Option<String>,
    pub label: String,
    #[serde(default)]
    pub badge_tone: Option<String>,
    #[serde(default)]
    pub description: String,
    pub is_active: Option<bool>,
    pub display_order: Option<i64>,
    #[serde(default = "default_true")]
    pub update_prizes: bool,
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
    pub async fn count_super_admins(&self) -> DbResult<i64> {
        let cnt: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM users WHERE role = 'SUPER_ADMIN' AND is_active = 1",
        )
        .fetch_one(&self.pool)
        .await?;
        Ok(cnt)
    }

    pub async fn bootstrap_super_admin(
        &self,
        username: &str,
        password: Option<&str>,
        full_name: Option<&str>,
        require_rotation: bool,
    ) -> DbResult<BootstrapSuperAdminResult> {
        let clean_user = username.trim().to_string();
        if clean_user.is_empty() || clean_user.len() > 64 {
            return Err(DbError::Validation(
                "Super Admin username must be between 1 and 64 characters".to_string(),
            ));
        }
        let clean_name = full_name
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("System Super Administrator")
            .to_string();

        let (plain_password, generated_temp, must_rotate, pwd_status) = match password {
            Some(p) if !p.trim().is_empty() => {
                let trimmed = p.trim();
                if trimmed.len() < 10 {
                    return Err(DbError::Validation(
                        "Super Admin password must be at least 10 characters".to_string(),
                    ));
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

        let hash = hash_password_argon2id_async(plain_password).await?;
        let now = now_utc_naive();

        let mut tx = self.pool.begin().await?;
        let existing_id: Option<String> =
            sqlx::query_scalar("SELECT id FROM users WHERE username = ? LIMIT 1 FOR UPDATE")
                .bind(&clean_user)
                .fetch_optional(&mut *tx)
                .await?;

        let (user_id, created) = if let Some(id) = existing_id {
            sqlx::query(
                "UPDATE users
                 SET password_hash = ?, salt = 'argon2id', full_name = ?, role = 'SUPER_ADMIN',
                     is_active = 1, must_change_password = ?, password_status = ?,
                     password_changed_at = ?, token_version = token_version + 1, updated_at = ?
                 WHERE id = ?",
            )
            .bind(&hash)
            .bind(&clean_name)
            .bind(if must_rotate { 1i8 } else { 0i8 })
            .bind(pwd_status)
            .bind(now)
            .bind(now)
            .bind(&id)
            .execute(&mut *tx)
            .await?;
            (id, false)
        } else {
            let id = Uuid::new_v4().to_string();
            sqlx::query(
                "INSERT INTO users (
                    id, username, password_hash, salt, full_name, role, is_active,
                    token_version, must_change_password, password_status, password_changed_at,
                    created_by, created_at, updated_at
                 ) VALUES (?, ?, ?, 'argon2id', ?, 'SUPER_ADMIN', 1, 1, ?, ?, ?, 'system_bootstrap', ?, ?)",
            )
            .bind(&id)
            .bind(&clean_user)
            .bind(&hash)
            .bind(&clean_name)
            .bind(if must_rotate { 1i8 } else { 0i8 })
            .bind(pwd_status)
            .bind(now)
            .bind(now)
            .bind(now)
            .execute(&mut *tx)
            .await?;
            (id, true)
        };

        let log_id = Uuid::new_v4().to_string();
        let _ = sqlx::query(
            "INSERT INTO audit_logs (
                id, action, entity_type, entity_id, details, actor_username,
                actor_role, new_value, result, created_at
             ) VALUES (?, 'BOOTSTRAP_SUPER_ADMIN', 'user', ?, ?, 'system_bootstrap', 'SUPER_ADMIN', ?, 'success', ?)",
        )
        .bind(&log_id)
        .bind(&user_id)
        .bind(format!(
            "Provisioned SUPER_ADMIN account '{}' (created={})",
            clean_user, created
        ))
        .bind(
            json!({
                "username": clean_user,
                "role": "SUPER_ADMIN",
                "must_change_password": must_rotate
            })
            .to_string(),
        )
        .bind(now)
        .execute(&mut *tx)
        .await;

        tx.commit().await?;

        let user = self.get_user_by_id(&user_id).await?.ok_or_else(|| {
            DbError::Internal("Failed to load provisioned SUPER_ADMIN user".to_string())
        })?;

        Ok(BootstrapSuperAdminResult {
            user,
            created,
            temporary_password: generated_temp,
        })
    }

    pub async fn create_user_session(
        &self,
        user: &UserRecord,
        ip: &str,
        device_name: Option<&str>,
        ttl_secs: i64,
    ) -> DbResult<UserSessionRecord> {
        let id = Uuid::new_v4().to_string();
        let now_dt = now_utc_naive();
        let exp_dt = now_dt + ChronoDuration::seconds(ttl_secs.max(60));

        sqlx::query(
            "INSERT INTO user_sessions (id, user_id, username, role, ip, device_name, issued_at, expires_at, last_seen_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(&user.id)
        .bind(&user.username)
        .bind(&user.role)
        .bind(ip)
        .bind(device_name)
        .bind(now_dt)
        .bind(exp_dt)
        .bind(now_dt)
        .execute(&self.pool)
        .await?;

        let issued_at = naive_to_rfc3339(now_dt);
        let expires_at = naive_to_rfc3339(exp_dt);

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

    pub async fn is_session_valid(&self, session_id: &str) -> DbResult<bool> {
        let row = sqlx::query("SELECT revoked_at, expires_at FROM user_sessions WHERE id = ?")
            .bind(session_id)
            .fetch_optional(&self.pool)
            .await?;

        let Some(row) = row else {
            return Ok(false);
        };

        let revoked_at: Option<NaiveDateTime> = row.try_get(0)?;
        let expires_at: NaiveDateTime = row.try_get(1)?;
        let now = now_utc_naive();

        if revoked_at.is_some() || expires_at < now {
            return Ok(false);
        }

        let _ = sqlx::query("UPDATE user_sessions SET last_seen_at = ? WHERE id = ?")
            .bind(now)
            .bind(session_id)
            .execute(&self.pool)
            .await;

        Ok(true)
    }

    pub async fn revoke_user_sessions(
        &self,
        target_user_id: &str,
        revoked_by: &str,
    ) -> DbResult<usize> {
        let now = now_utc_naive();
        let mut tx = self.pool.begin().await?;
        let revoked_res = sqlx::query(
            "UPDATE user_sessions SET revoked_at = ?, revoked_by = ?
             WHERE user_id = ? AND revoked_at IS NULL",
        )
        .bind(now)
        .bind(revoked_by)
        .bind(target_user_id)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            "UPDATE users
             SET token_version = COALESCE(token_version, 1) + 1, updated_at = ?
             WHERE id = ?",
        )
        .bind(now)
        .bind(target_user_id)
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;
        Ok(revoked_res.rows_affected() as usize)
    }

    pub async fn revoke_single_session(
        &self,
        session_id: &str,
        revoked_by: &str,
    ) -> DbResult<bool> {
        let now = now_utc_naive();
        let res = sqlx::query(
            "UPDATE user_sessions SET revoked_at = ?, revoked_by = ?
             WHERE id = ? AND revoked_at IS NULL",
        )
        .bind(now)
        .bind(revoked_by)
        .bind(session_id)
        .execute(&self.pool)
        .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn list_active_sessions(&self) -> DbResult<Vec<UserSessionRecord>> {
        let now = now_utc_naive();
        let rows = sqlx::query(
            "SELECT id, user_id, username, role, ip, device_name, issued_at, expires_at, last_seen_at, revoked_at, revoked_by
             FROM user_sessions
             WHERE revoked_at IS NULL AND expires_at > ?
             ORDER BY last_seen_at DESC",
        )
        .bind(now)
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            list.push(UserSessionRecord {
                id: row.try_get(0)?,
                user_id: row.try_get(1)?,
                username: row.try_get(2)?,
                role: row.try_get(3)?,
                ip: row.try_get(4)?,
                device_name: row.try_get(5)?,
                issued_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(6)?),
                expires_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(7)?),
                last_seen_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(8)?),
                revoked_at: opt_naive_to_rfc3339(row.try_get::<Option<NaiveDateTime>, _>(9)?),
                revoked_by: row.try_get(10)?,
            });
        }
        Ok(list)
    }

    pub async fn change_own_password(
        &self,
        user_id: &str,
        current_password: &str,
        new_password: &str,
    ) -> DbResult<UserRecord> {
        let new_clean = new_password.trim();
        if new_clean.len() < 8 {
            return Err(DbError::Validation(
                "New password must be at least 8 characters".to_string(),
            ));
        }
        if new_clean == current_password.trim() {
            return Err(DbError::Validation(
                "New password must be different from your current password".to_string(),
            ));
        }

        let row = sqlx::query("SELECT password_hash, salt, role FROM users WHERE id = ?")
            .bind(user_id)
            .fetch_optional(&self.pool)
            .await?
            .ok_or_else(|| DbError::NotFound("Account not found".to_string()))?;

        let stored_hash: String = row.try_get(0)?;
        let salt: String = row.try_get(1)?;
        let role: String = row.try_get(2)?;

        if role == "SUPER_ADMIN" && new_clean.len() < 10 {
            return Err(DbError::Validation(
                "Super Admin password must be at least 10 characters".to_string(),
            ));
        }

        let (ok, _) =
            verify_password_any_async(current_password.to_string(), stored_hash, salt).await?;
        if !ok {
            return Err(DbError::Validation(
                "Current password is incorrect".to_string(),
            ));
        }

        let new_hash = hash_password_argon2id_async(new_clean.to_string()).await?;
        let now = now_utc_naive();

        let mut tx = self.pool.begin().await?;
        sqlx::query(
            "UPDATE users
             SET password_hash = ?, salt = 'argon2id', must_change_password = 0,
                 password_status = 'set', password_changed_at = ?,
                 token_version = COALESCE(token_version, 1) + 1, updated_at = ?
             WHERE id = ?",
        )
        .bind(&new_hash)
        .bind(now)
        .bind(now)
        .bind(user_id)
        .execute(&mut *tx)
        .await?;

        let _ = sqlx::query(
            "UPDATE user_sessions
             SET revoked_at = ?, revoked_by = 'password_rotation'
             WHERE user_id = ? AND revoked_at IS NULL",
        )
        .bind(now)
        .bind(user_id)
        .execute(&mut *tx)
        .await;

        tx.commit().await?;

        self.get_user_by_id(user_id)
            .await?
            .ok_or_else(|| DbError::Internal("Failed to load updated user".to_string()))
    }

    pub async fn admin_create_user(
        &self,
        input: UserInput,
        generate_temp: bool,
        created_by: &str,
    ) -> DbResult<(UserRecord, Option<String>)> {
        let username_clean = input.username.trim().to_string();
        if username_clean.is_empty() {
            return Err(DbError::Validation("Username cannot be empty".to_string()));
        }
        let role_clean = input.role.trim().to_string();
        if !is_valid_role(&role_clean) {
            return Err(DbError::Validation(format!(
                "Unsupported role '{}'",
                role_clean
            )));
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
                    DbError::Validation(
                        "Password is required unless temporary password generation is enabled"
                            .to_string(),
                    )
                })?;
            let min_len = if role_clean == "SUPER_ADMIN" { 10 } else { 8 };
            if p.len() < min_len {
                return Err(DbError::Validation(format!(
                    "Password must be at least {} characters",
                    min_len
                )));
            }
            let force = input.must_change_password.unwrap_or(false);
            (
                p.to_string(),
                None,
                force,
                if force { "reset_required" } else { "set" },
            )
        };

        let hash = hash_password_argon2id_async(plain_pass).await?;
        let id = Uuid::new_v4().to_string();
        let now = now_utc_naive();
        let active: i8 = if input.is_active.unwrap_or(true) {
            1
        } else {
            0
        };

        let res = sqlx::query(
            "INSERT INTO users (
                id, username, password_hash, salt, full_name, role, is_active,
                token_version, must_change_password, password_status, password_changed_at,
                created_by, created_at, updated_at
             ) VALUES (?, ?, ?, 'argon2id', ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(&username_clean)
        .bind(&hash)
        .bind(input.full_name.trim())
        .bind(&role_clean)
        .bind(active)
        .bind(if must_change { 1i8 } else { 0i8 })
        .bind(pwd_status)
        .bind(now)
        .bind(created_by)
        .bind(now)
        .bind(now)
        .execute(&self.pool)
        .await;

        if let Err(err) = res {
            let db_err = DbError::from(err);
            return Err(match db_err {
                DbError::Conflict(_) => {
                    DbError::Conflict(format!("Username '{}' is already taken", username_clean))
                }
                other => other,
            });
        }

        let rec = self
            .get_user_by_id(&id)
            .await?
            .ok_or_else(|| DbError::Internal("Failed to retrieve created user".to_string()))?;
        Ok((rec, temp_out))
    }

    pub async fn admin_reset_user_password(
        &self,
        target_id: &str,
        explicit_password: Option<&str>,
        generate_temp: bool,
        require_change: bool,
        revoke_sessions: bool,
        actor_username: &str,
    ) -> DbResult<(UserRecord, Option<String>)> {
        let target = self
            .get_user_by_id(target_id)
            .await?
            .ok_or_else(|| DbError::NotFound("User account not found".to_string()))?;

        let (plain_pass, temp_out, final_require_change, pwd_status) = if generate_temp {
            let tmp = generate_temp_password(16);
            (tmp.clone(), Some(tmp), true, "temporary")
        } else {
            let p = explicit_password
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    DbError::Validation(
                        "New password is required when not generating a temporary password"
                            .to_string(),
                    )
                })?;
            let min_len = if target.role == "SUPER_ADMIN" { 10 } else { 8 };
            if p.len() < min_len {
                return Err(DbError::Validation(format!(
                    "Password must be at least {} characters",
                    min_len
                )));
            }
            (
                p.to_string(),
                None,
                require_change,
                if require_change {
                    "reset_required"
                } else {
                    "set"
                },
            )
        };

        let hash = hash_password_argon2id_async(plain_pass).await?;
        let now = now_utc_naive();

        let mut tx = self.pool.begin().await?;
        let res = sqlx::query(
            "UPDATE users
             SET password_hash = ?, salt = 'argon2id', must_change_password = ?,
                 password_status = ?, password_changed_at = ?,
                 token_version = CASE WHEN ? = 1 THEN COALESCE(token_version, 1) + 1 ELSE COALESCE(token_version, 1) END,
                 updated_at = ?
             WHERE id = ?",
        )
        .bind(&hash)
        .bind(if final_require_change { 1i8 } else { 0i8 })
        .bind(pwd_status)
        .bind(now)
        .bind(if revoke_sessions { 1i8 } else { 0i8 })
        .bind(now)
        .bind(target_id)
        .execute(&mut *tx)
        .await?;

        if res.rows_affected() == 0 {
            return Err(DbError::NotFound("User account not found".to_string()));
        }

        if revoke_sessions {
            let _ = sqlx::query(
                "UPDATE user_sessions
                 SET revoked_at = ?, revoked_by = ?
                 WHERE user_id = ? AND revoked_at IS NULL",
            )
            .bind(now)
            .bind(actor_username)
            .bind(target_id)
            .execute(&mut *tx)
            .await;
        }

        tx.commit().await?;

        let updated = self
            .get_user_by_id(target_id)
            .await?
            .ok_or_else(|| DbError::NotFound("User account not found".to_string()))?;
        Ok((updated, temp_out))
    }

    pub async fn admin_get_user_activity(
        &self,
        target_id: &str,
        limit: usize,
    ) -> DbResult<Vec<AuditLogRecord>> {
        let user = self
            .get_user_by_id(target_id)
            .await?
            .ok_or_else(|| DbError::NotFound("User account not found".to_string()))?;

        let rows = sqlx::query(
            "SELECT id, action, entity_type, entity_id, details, actor_username, actor_role, client_ip,
                    previous_value, new_value, COALESCE(result, 'success'), created_at
             FROM audit_logs
             WHERE actor_username = ? OR entity_id = ?
             ORDER BY created_at DESC
             LIMIT ?",
        )
        .bind(&user.username)
        .bind(target_id)
        .bind(limit.clamp(1, 500) as i64)
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            list.push(AuditLogRecord {
                id: row.try_get(0)?,
                action: row.try_get(1)?,
                entity_type: row.try_get(2)?,
                entity_id: row.try_get(3)?,
                details: row.try_get(4)?,
                actor_username: row.try_get(5)?,
                actor_role: row.try_get(6)?,
                client_ip: row.try_get(7)?,
                previous_value: row.try_get(8)?,
                new_value: row.try_get(9)?,
                result: row.try_get(10)?,
                created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(11)?),
            });
        }
        Ok(list)
    }

    pub async fn admin_get_participant_by_id(
        &self,
        participant_id: &str,
    ) -> DbResult<Option<ParticipantRecord>> {
        let row = sqlx::query(
            "SELECT id, bib_number, full_name, category, eligibility_status, created_at, updated_at
             FROM participants
             WHERE id = ?",
        )
        .bind(participant_id)
        .fetch_optional(&self.pool)
        .await?;

        Ok(match row {
            Some(row) => Some(ParticipantRecord {
                id: row.try_get(0)?,
                bib_number: row.try_get(1)?,
                full_name: row.try_get(2)?,
                category: row.try_get(3)?,
                eligibility_status: row.try_get(4)?,
                created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(5)?),
                updated_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(6)?),
            }),
            None => None,
        })
    }

    pub async fn admin_get_categories(&self) -> DbResult<Vec<CategoryRecord>> {
        let _ = self.sync_categories_from_participants().await;

        let rows = sqlx::query(
            "SELECT c.id, c.name, c.description, c.is_active, c.display_order, c.created_at, c.updated_at,
                    (SELECT COUNT(*) FROM participants p WHERE p.category = c.name) AS participant_count,
                    (SELECT COUNT(*) FROM participants p WHERE p.category = c.name AND p.eligibility_status = 'eligible') AS eligible_count,
                    (SELECT COUNT(*) FROM draws d WHERE d.category_snapshot = c.name) AS draw_count,
                    (SELECT COUNT(*) FROM draws d WHERE d.category_snapshot = c.name AND d.draw_status = 'confirmed') AS confirmed_winner_count
             FROM categories c
             ORDER BY c.display_order ASC, c.name ASC",
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            let active: bool = row.try_get(3)?;
            list.push(CategoryRecord {
                id: row.try_get(0)?,
                name: row.try_get(1)?,
                description: row.try_get(2)?,
                is_active: active,
                display_order: row.try_get(4)?,
                created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(5)?),
                updated_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(6)?),
                participant_count: row.try_get(7)?,
                eligible_count: row.try_get(8)?,
                draw_count: row.try_get(9)?,
                confirmed_winner_count: row.try_get(10)?,
            });
        }
        Ok(list)
    }

    pub async fn admin_create_category(&self, input: CategoryInput) -> DbResult<CategoryRecord> {
        let clean_name = input.name.trim().to_string();
        if clean_name.is_empty() {
            return Err(DbError::Validation(
                "Category name cannot be empty".to_string(),
            ));
        }

        let id = Uuid::new_v4().to_string();
        let now = now_utc_naive();
        let active: i8 = if input.is_active.unwrap_or(true) {
            1
        } else {
            0
        };
        let order = match input.display_order {
            Some(o) => o,
            None => sqlx::query_scalar::<_, i64>(
                "SELECT CAST(COALESCE(MAX(display_order), -1) + 1 AS SIGNED) FROM categories",
            )
            .fetch_one(&self.pool)
            .await
            .unwrap_or(0),
        };

        let res = sqlx::query(
            "INSERT INTO categories (id, name, description, is_active, display_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(&clean_name)
        .bind(input.description.trim())
        .bind(active)
        .bind(order)
        .bind(now)
        .bind(now)
        .execute(&self.pool)
        .await;

        if let Err(err) = res {
            let db_err = DbError::from(err);
            return Err(match db_err {
                DbError::Conflict(_) => {
                    DbError::Conflict(format!("Category '{}' already exists", clean_name))
                }
                other => other,
            });
        }

        self.admin_get_categories()
            .await?
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| DbError::Internal("Failed to read newly created category".to_string()))
    }

    pub async fn admin_update_category(
        &self,
        id: &str,
        input: CategoryInput,
    ) -> DbResult<(CategoryRecord, CategoryRecord)> {
        let clean_name = input.name.trim().to_string();
        if clean_name.is_empty() {
            return Err(DbError::Validation(
                "Category name cannot be empty".to_string(),
            ));
        }
        let prev = self
            .admin_get_categories()
            .await?
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| DbError::NotFound("Category not found".to_string()))?;

        let now = now_utc_naive();
        let active: i8 = if input.is_active.unwrap_or(prev.is_active) {
            1
        } else {
            0
        };
        let order = input.display_order.unwrap_or(prev.display_order);

        let mut tx = self.pool.begin().await?;
        let exists =
            sqlx::query_scalar::<_, String>("SELECT id FROM categories WHERE id = ? FOR UPDATE")
                .bind(id)
                .fetch_optional(&mut *tx)
                .await?;
        if exists.is_none() {
            return Err(DbError::NotFound("Category not found".to_string()));
        }

        let res = sqlx::query(
            "UPDATE categories
             SET name = ?, description = ?, is_active = ?, display_order = ?, updated_at = ?
             WHERE id = ?",
        )
        .bind(&clean_name)
        .bind(input.description.trim())
        .bind(active)
        .bind(order)
        .bind(now)
        .bind(id)
        .execute(&mut *tx)
        .await;

        if let Err(err) = res {
            let db_err = DbError::from(err);
            return Err(match db_err {
                DbError::Conflict(_) => {
                    DbError::Conflict(format!("Category '{}' already exists", clean_name))
                }
                other => other,
            });
        }

        if input.update_participants && prev.name != clean_name {
            sqlx::query("UPDATE participants SET category = ?, updated_at = ? WHERE category = ?")
                .bind(&clean_name)
                .bind(now)
                .bind(&prev.name)
                .execute(&mut *tx)
                .await?;
        }

        tx.commit().await?;

        let updated = self
            .admin_get_categories()
            .await?
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| DbError::NotFound("Category not found after update".to_string()))?;
        Ok((prev, updated))
    }

    pub async fn admin_delete_category(
        &self,
        id: &str,
        reassign_to_category_id: Option<&str>,
    ) -> DbResult<CategoryRecord> {
        let cats = self.admin_get_categories().await?;
        let target = cats
            .iter()
            .find(|c| c.id == id)
            .cloned()
            .ok_or_else(|| DbError::NotFound("Category not found".to_string()))?;

        let id_owned = id.to_string();
        let reassign_owned = reassign_to_category_id.map(|s| s.to_string());
        let cats_snapshot = cats.clone();
        let target_name = target.name.clone();
        let target_id = target.id.clone();

        with_mysql_retry(|| {
            let id_owned = id_owned.clone();
            let reassign_owned = reassign_owned.clone();
            let cats_snapshot = cats_snapshot.clone();
            let target_name = target_name.clone();
            let target_id = target_id.clone();
            async move {
                let mut tx = self.pool.begin().await?;
                let locked_name: Option<String> = sqlx::query_scalar(
                    "SELECT name FROM categories WHERE id = ? FOR UPDATE",
                )
                .bind(&id_owned)
                .fetch_optional(&mut *tx)
                .await?;
                let Some(locked_name) = locked_name else {
                    return Err(DbError::NotFound("Category not found".to_string()));
                };

                let draw_count: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM draws WHERE category_snapshot = ?",
                )
                .bind(&locked_name)
                .fetch_one(&mut *tx)
                .await?;
                if draw_count > 0 {
                    return Err(DbError::Conflict(format!(
                        "Cannot delete category '{}' because {} historical draw record(s) reference it. Deactivate the category instead.",
                        target_name, draw_count
                    )));
                }

                let participant_count: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM participants WHERE category = ? FOR UPDATE",
                )
                .bind(&locked_name)
                .fetch_one(&mut *tx)
                .await?;

                let now = now_utc_naive();
                if participant_count > 0 {
                    let next_cat_id = reassign_owned
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .ok_or_else(|| {
                            DbError::Conflict(format!(
                                "Cannot delete category '{}' while {} participant(s) belong to it. Provide a replacement category to safely reassign participants first.",
                                target_name, participant_count
                            ))
                        })?;
                    let replacement = cats_snapshot
                        .iter()
                        .find(|c| c.id == next_cat_id && c.id != target_id)
                        .ok_or_else(|| {
                            DbError::Validation(
                                "Valid replacement category was not found".to_string(),
                            )
                        })?;
                    sqlx::query(
                        "UPDATE participants SET category = ?, updated_at = ? WHERE category = ?",
                    )
                    .bind(&replacement.name)
                    .bind(now)
                    .bind(&locked_name)
                    .execute(&mut *tx)
                    .await?;
                }

                sqlx::query("DELETE FROM categories WHERE id = ?")
                    .bind(&id_owned)
                    .execute(&mut *tx)
                    .await?;
                tx.commit().await?;
                Ok(())
            }
        })
        .await?;

        Ok(target)
    }

    pub async fn admin_get_prize_tiers(&self) -> DbResult<Vec<PrizeTierRecord>> {
        let rows = sqlx::query(
            "SELECT t.id, t.code, t.label, t.badge_tone, t.description, t.display_order, t.is_active,
                    t.created_at, t.updated_at,
                    (SELECT COUNT(*) FROM prizes p WHERE p.prize_tier = t.code) AS prize_count,
                    (SELECT COUNT(*) FROM draws d WHERE d.prize_tier_snapshot = t.code) AS draw_count
             FROM prize_tiers t
             ORDER BY t.display_order ASC, t.label ASC",
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            list.push(PrizeTierRecord {
                id: row.try_get(0)?,
                code: row.try_get(1)?,
                label: row.try_get(2)?,
                badge_tone: row.try_get(3)?,
                description: row.try_get(4)?,
                display_order: row.try_get(5)?,
                is_active: row.try_get(6)?,
                created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(7)?),
                updated_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(8)?),
                prize_count: row.try_get(9)?,
                draw_count: row.try_get(10)?,
            });
        }
        Ok(list)
    }

    pub async fn admin_create_prize_tier(&self, input: PrizeTierInput) -> DbResult<PrizeTierRecord> {
        let clean_label = input.label.trim().to_string();
        if clean_label.is_empty() {
            return Err(DbError::Validation(
                "Prize tier name cannot be empty".to_string(),
            ));
        }

        let raw_code = input
            .code
            .as_deref()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or(&clean_label);
        let clean_code = normalize_prize_tier_code(raw_code);
        if clean_code.is_empty() {
            return Err(DbError::Validation(
                "Prize tier code must contain alphanumeric characters".to_string(),
            ));
        }

        let tone = normalize_prize_tier_tone(input.badge_tone.as_deref());
        let id = format!("tier-{}", Uuid::new_v4());
        let now = now_utc_naive();
        let active: i8 = if input.is_active.unwrap_or(true) { 1 } else { 0 };
        let order = match input.display_order {
            Some(o) => o,
            None => sqlx::query_scalar::<_, i64>(
                "SELECT CAST(COALESCE(MAX(display_order), 0) + 1 AS SIGNED) FROM prize_tiers",
            )
            .fetch_one(&self.pool)
            .await
            .unwrap_or(1),
        };

        let res = sqlx::query(
            "INSERT INTO prize_tiers (id, code, label, badge_tone, description, display_order, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(&clean_code)
        .bind(&clean_label)
        .bind(&tone)
        .bind(input.description.trim())
        .bind(order)
        .bind(active)
        .bind(now)
        .bind(now)
        .execute(&self.pool)
        .await;

        if let Err(err) = res {
            let db_err = DbError::from(err);
            return Err(match db_err {
                DbError::Conflict(_) => DbError::Conflict(format!(
                    "Prize tier '{}' (code '{}') already exists",
                    clean_label, clean_code
                )),
                other => other,
            });
        }

        self.admin_get_prize_tiers()
            .await?
            .into_iter()
            .find(|t| t.id == id)
            .ok_or_else(|| DbError::Internal("Failed to read newly created prize tier".to_string()))
    }

    pub async fn admin_update_prize_tier(
        &self,
        id: &str,
        input: PrizeTierInput,
    ) -> DbResult<(PrizeTierRecord, PrizeTierRecord)> {
        let clean_label = input.label.trim().to_string();
        if clean_label.is_empty() {
            return Err(DbError::Validation(
                "Prize tier name cannot be empty".to_string(),
            ));
        }

        let prev = self
            .admin_get_prize_tiers()
            .await?
            .into_iter()
            .find(|t| t.id == id)
            .ok_or_else(|| DbError::NotFound("Prize tier not found".to_string()))?;

        let clean_code = input
            .code
            .as_deref()
            .map(normalize_prize_tier_code)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| prev.code.clone());
        let tone = normalize_prize_tier_tone(
            input.badge_tone.as_deref().or(Some(prev.badge_tone.as_str())),
        );
        let active: i8 = if input.is_active.unwrap_or(prev.is_active) { 1 } else { 0 };
        let order = input.display_order.unwrap_or(prev.display_order);
        let now = now_utc_naive();

        let mut tx = self.pool.begin().await?;
        let exists =
            sqlx::query_scalar::<_, String>("SELECT id FROM prize_tiers WHERE id = ? FOR UPDATE")
                .bind(id)
                .fetch_optional(&mut *tx)
                .await?;
        if exists.is_none() {
            return Err(DbError::NotFound("Prize tier not found".to_string()));
        }

        let res = sqlx::query(
            "UPDATE prize_tiers
             SET code = ?, label = ?, badge_tone = ?, description = ?, display_order = ?, is_active = ?, updated_at = ?
             WHERE id = ?",
        )
        .bind(&clean_code)
        .bind(&clean_label)
        .bind(&tone)
        .bind(input.description.trim())
        .bind(order)
        .bind(active)
        .bind(now)
        .bind(id)
        .execute(&mut *tx)
        .await;

        if let Err(err) = res {
            let db_err = DbError::from(err);
            return Err(match db_err {
                DbError::Conflict(_) => DbError::Conflict(format!(
                    "Prize tier '{}' (code '{}') already exists",
                    clean_label, clean_code
                )),
                other => other,
            });
        }

        if input.update_prizes && prev.code != clean_code {
            sqlx::query("UPDATE prizes SET prize_tier = ?, updated_at = ? WHERE prize_tier = ?")
                .bind(&clean_code)
                .bind(now)
                .bind(&prev.code)
                .execute(&mut *tx)
                .await?;
        }

        tx.commit().await?;

        let updated = self
            .admin_get_prize_tiers()
            .await?
            .into_iter()
            .find(|t| t.id == id)
            .ok_or_else(|| DbError::NotFound("Prize tier not found after update".to_string()))?;
        Ok((prev, updated))
    }

    pub async fn admin_delete_prize_tier(
        &self,
        id: &str,
        reassign_to_tier_id: Option<&str>,
    ) -> DbResult<PrizeTierRecord> {
        let tiers = self.admin_get_prize_tiers().await?;
        let target = tiers
            .iter()
            .find(|t| t.id == id)
            .cloned()
            .ok_or_else(|| DbError::NotFound("Prize tier not found".to_string()))?;

        if tiers.len() <= 1 {
            return Err(DbError::Conflict(
                "Cannot delete the last remaining prize tier. At least one prize tier is required."
                    .to_string(),
            ));
        }

        let id_owned = id.to_string();
        let reassign_owned = reassign_to_tier_id.map(|s| s.to_string());
        let tiers_snapshot = tiers.clone();
        let target_label = target.label.clone();
        let target_id = target.id.clone();

        with_mysql_retry(|| {
            let id_owned = id_owned.clone();
            let reassign_owned = reassign_owned.clone();
            let tiers_snapshot = tiers_snapshot.clone();
            let target_label = target_label.clone();
            let target_id = target_id.clone();
            async move {
                let mut tx = self.pool.begin().await?;
                let locked_code: Option<String> =
                    sqlx::query_scalar("SELECT code FROM prize_tiers WHERE id = ? FOR UPDATE")
                        .bind(&id_owned)
                        .fetch_optional(&mut *tx)
                        .await?;
                let Some(locked_code) = locked_code else {
                    return Err(DbError::NotFound("Prize tier not found".to_string()));
                };

                let prize_count: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM prizes WHERE prize_tier = ? FOR UPDATE",
                )
                .bind(&locked_code)
                .fetch_one(&mut *tx)
                .await?;

                let now = now_utc_naive();
                if prize_count > 0 {
                    let next_tier_id = reassign_owned
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .ok_or_else(|| {
                            DbError::Conflict(format!(
                                "Cannot delete prize tier '{}' while {} prize(s) use it. Select a replacement tier to reassign prizes first.",
                                target_label, prize_count
                            ))
                        })?;
                    let replacement = tiers_snapshot
                        .iter()
                        .find(|t| t.id == next_tier_id && t.id != target_id)
                        .ok_or_else(|| {
                            DbError::Validation(
                                "Valid replacement prize tier was not found".to_string(),
                            )
                        })?;

                    sqlx::query(
                        "UPDATE prizes SET prize_tier = ?, updated_at = ? WHERE prize_tier = ?",
                    )
                    .bind(&replacement.code)
                    .bind(now)
                    .bind(&locked_code)
                    .execute(&mut *tx)
                    .await?;
                }

                sqlx::query("DELETE FROM prize_tiers WHERE id = ?")
                    .bind(&id_owned)
                    .execute(&mut *tx)
                    .await?;
                tx.commit().await?;
                Ok(())
            }
        })
        .await?;

        Ok(target)
    }

    pub async fn admin_get_prizes(&self) -> DbResult<Vec<AdminPrizeSummary>> {
        let prizes = self.get_prizes().await?;
        let rows = sqlx::query(
            "SELECT prize_id,
                    CAST(COALESCE(SUM(CASE WHEN draw_status = 'confirmed' AND (call_status IS NULL OR call_status != 'skipped') THEN 1 ELSE 0 END), 0) AS SIGNED),
                    CAST(COALESCE(SUM(CASE WHEN draw_status = 'pending_confirmation' THEN 1 ELSE 0 END), 0) AS SIGNED),
                    COUNT(*)
             FROM draws
             GROUP BY prize_id",
        )
        .fetch_all(&self.pool)
        .await?;

        let mut counts: HashMap<String, (i64, i64, i64)> = HashMap::new();
        for row in rows {
            let pid: String = row.try_get(0)?;
            let conf: i64 = row.try_get(1)?;
            let pend: i64 = row.try_get(2)?;
            let tot: i64 = row.try_get(3)?;
            counts.insert(pid, (conf, pend, tot));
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

    pub async fn admin_get_draw_sessions(&self) -> DbResult<Vec<DrawSessionSummary>> {
        let draws = self.get_draw_history().await?;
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
                let skipped_count =
                    items.iter().filter(|d| d.call_status == "skipped").count() as i64;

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

    pub async fn admin_correct_winner(
        &self,
        draw_id: &str,
        action: &str,
        reason: &str,
        actor: &ActorContext,
    ) -> DbResult<(DrawRecordData, DrawRecordData)> {
        let clean_reason = reason.trim().to_string();
        if clean_reason.len() < 5 {
            return Err(DbError::Validation(
                "Administrative reason (minimum 5 characters) is mandatory for winner record corrections"
                    .to_string(),
            ));
        }
        let before = self
            .get_draw_by_id(draw_id)
            .await?
            .ok_or_else(|| DbError::NotFound("Draw record not found".to_string()))?;

        match action {
            "confirm_pending" => {
                if before.draw_status != "pending_confirmation" {
                    return Err(DbError::Validation(
                        "Only 'pending_confirmation' draws can be confirmed via administrative recovery"
                            .to_string(),
                    ));
                }
                self.confirm_winner(draw_id).await?;
            }
            "invalidate_or_revoke" => {
                if before.draw_status == "invalidated" {
                    return Err(DbError::Validation(
                        "Draw is already invalidated".to_string(),
                    ));
                }
                if before.receipt_status == "handed_over" {
                    return Err(DbError::Validation(
                        "Cannot invalidate a draw whose prize receipt has already been handed over"
                            .to_string(),
                    ));
                }

                let draw_id_owned = draw_id.to_string();
                let prize_id_owned = before.prize_id.clone();
                let clean_reason_owned = clean_reason.clone();
                let actor_user_owned = actor.username.clone();

                with_mysql_retry(|| {
                    let draw_id_owned = draw_id_owned.clone();
                    let prize_id_owned = prize_id_owned.clone();
                    let clean_reason_owned = clean_reason_owned.clone();
                    let actor_user_owned = actor_user_owned.clone();
                    async move {
                        let mut tx = self.pool.begin().await?;
                        // Canonical lock order: prizes -> draws
                        let _ = sqlx::query_scalar::<_, String>(
                            "SELECT id FROM prizes WHERE id = ? FOR UPDATE",
                        )
                        .bind(&prize_id_owned)
                        .fetch_optional(&mut *tx)
                        .await?;

                        let row = sqlx::query(
                            "SELECT draw_status, COALESCE(call_status, 'pending_call'), COALESCE(receipt_status, 'pending')
                             FROM draws
                             WHERE id = ?
                             FOR UPDATE",
                        )
                        .bind(&draw_id_owned)
                        .fetch_optional(&mut *tx)
                        .await?
                        .ok_or_else(|| DbError::NotFound("Draw record not found".to_string()))?;

                        let cur_status: String = row.try_get(0)?;
                        let cur_call: String = row.try_get(1)?;
                        let cur_receipt: String = row.try_get(2)?;

                        if cur_status == "invalidated" {
                            return Err(DbError::Validation(
                                "Draw is already invalidated".to_string(),
                            ));
                        }
                        if cur_receipt == "handed_over" {
                            return Err(DbError::Validation(
                                "Cannot invalidate a draw whose prize receipt has already been handed over"
                                    .to_string(),
                            ));
                        }

                        let now = now_utc_naive();
                        sqlx::query(
                            "UPDATE draws
                             SET draw_status = 'invalidated', invalidation_reason = ?,
                                 version = version + 1, updated_by = ?, updated_at = ?
                             WHERE id = ?",
                        )
                        .bind(&clean_reason_owned)
                        .bind(actor_user_owned.as_deref())
                        .bind(now)
                        .bind(&draw_id_owned)
                        .execute(&mut *tx)
                        .await?;

                        if cur_status == "confirmed" && cur_call != "skipped" {
                            sqlx::query(
                                "UPDATE prizes
                                 SET remaining_quantity = LEAST(quantity, remaining_quantity + 1), updated_at = ?
                                 WHERE id = ?",
                            )
                            .bind(now)
                            .bind(&prize_id_owned)
                            .execute(&mut *tx)
                            .await?;
                        }

                        tx.commit().await?;
                        Ok(())
                    }
                })
                .await?;
            }
            _ => {
                return Err(DbError::Validation(format!(
                    "Unsupported administrative correction action '{}'",
                    action
                )));
            }
        }

        let after = self
            .get_draw_by_id(draw_id)
            .await?
            .ok_or_else(|| DbError::NotFound("Draw record not found after update".to_string()))?;
        let _ = self
            .record_audit_log_full(
                "ADMIN_CORRECT_WINNER",
                "draw",
                Some(draw_id),
                &format!(
                    "Admin correction '{}' on Bib {} ({}) - Reason: {}",
                    action,
                    before.bib_number_snapshot,
                    before.participant_name_snapshot,
                    clean_reason
                ),
                serde_json::to_string(&before).ok().as_deref(),
                serde_json::to_string(&after).ok().as_deref(),
                "success",
                actor,
            )
            .await;
        Ok((before, after))
    }

    pub async fn admin_get_overview(&self) -> DbResult<AdminOverviewStats> {
        let _ = self.sync_categories_from_participants().await;
        let draw_history = self.get_draw_history().await?;
        let sessions = self.admin_get_draw_sessions().await?;
        let active_sessions = self.list_active_sessions().await?;
        let recent_activity = self.get_audit_logs(20).await?;

        let (
            total_participants,
            active_participants,
            ineligible_participants,
            disqualified_participants,
        ) = sqlx::query_as::<_, (i64, i64, i64, i64)>(
            "SELECT COUNT(*),
                    CAST(COALESCE(SUM(CASE WHEN eligibility_status = 'eligible' THEN 1 ELSE 0 END), 0) AS SIGNED),
                    CAST(COALESCE(SUM(CASE WHEN eligibility_status = 'ineligible' THEN 1 ELSE 0 END), 0) AS SIGNED),
                    CAST(COALESCE(SUM(CASE WHEN eligibility_status = 'disqualified' THEN 1 ELSE 0 END), 0) AS SIGNED)
             FROM participants",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or((0, 0, 0, 0));

        let (total_categories, active_categories) = sqlx::query_as::<_, (i64, i64)>(
            "SELECT COUNT(*),
                    CAST(COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END), 0) AS SIGNED)
             FROM categories",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or((0, 0));

        let (total_prizes, active_prizes, total_prize_quantity, available_prize_quantity) =
            sqlx::query_as::<_, (i64, i64, i64, i64)>(
                "SELECT COUNT(*),
                        CAST(COALESCE(SUM(CASE WHEN COALESCE(status, 'active') = 'active' THEN 1 ELSE 0 END), 0) AS SIGNED),
                        CAST(COALESCE(SUM(CASE WHEN COALESCE(status, 'active') != 'archived' THEN quantity ELSE 0 END), 0) AS SIGNED),
                        CAST(COALESCE(SUM(CASE WHEN COALESCE(status, 'active') = 'active' THEN remaining_quantity ELSE 0 END), 0) AS SIGNED)
                 FROM prizes",
            )
            .fetch_one(&self.pool)
            .await
            .unwrap_or((0, 0, 0, 0));

        let (total_users, active_users) = sqlx::query_as::<_, (i64, i64)>(
            "SELECT COUNT(*),
                    CAST(COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END), 0) AS SIGNED)
             FROM users",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or((0, 0));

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

    pub async fn admin_get_database_monitor(&self) -> DbResult<DatabaseMonitorReport> {
        let integrity = self.verify_integrity().await?;
        let backups = self.list_backups().await.unwrap_or_default();

        let (fk_flag, tx_isolation, mysql_version): (i64, String, String) = sqlx::query_as(
            "SELECT CAST(@@FOREIGN_KEY_CHECKS AS SIGNED),
                    CAST(@@transaction_isolation AS CHAR),
                    CAST(@@version AS CHAR)",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap_or((1, "REPEATABLE-READ".to_string(), "8.x".to_string()));

        let info_rows = sqlx::query(
            "SELECT CAST(table_name AS CHAR) AS tbl_name,
                    CAST(COALESCE(data_length, 0) AS UNSIGNED) AS data_len,
                    CAST(COALESCE(index_length, 0) AS UNSIGNED) AS idx_len
             FROM information_schema.tables
             WHERE table_schema = DATABASE()
             ORDER BY table_name",
        )
        .fetch_all(&self.pool)
        .await?;

        let mut table_names: Vec<String> = Vec::with_capacity(info_rows.len());
        let mut total_data_bytes: u64 = 0;
        let mut total_index_bytes: u64 = 0;
        for row in info_rows {
            let name: String = row.try_get(0)?;
            let data_len: u64 = row.try_get(1)?;
            let idx_len: u64 = row.try_get(2)?;
            total_data_bytes = total_data_bytes.saturating_add(data_len);
            total_index_bytes = total_index_bytes.saturating_add(idx_len);
            table_names.push(name);
        }

        let mut table_counts = BTreeMap::new();
        for t in &table_names {
            if t.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                let sql = format!("SELECT COUNT(*) FROM `{}`", t);
                let cnt: i64 = sqlx::query_scalar(&sql)
                    .fetch_one(&self.pool)
                    .await
                    .unwrap_or(0);
                table_counts.insert(t.clone(), cnt);
            }
        }

        Ok(DatabaseMonitorReport {
            database_type: format!("MySQL {} (InnoDB)", mysql_version),
            driver: self.db_summary.driver.clone(),
            connection_status: if integrity.ok {
                "connected".to_string()
            } else {
                "degraded".to_string()
            },
            database_name: self.db_summary.database_name.clone(),
            journal_mode: format!("InnoDB ({})", tx_isolation),
            foreign_keys_enabled: fk_flag != 0,
            database_size_bytes: total_data_bytes.saturating_add(total_index_bytes),
            wal_size_bytes: 0,
            total_tables: table_names.len(),
            table_counts,
            schema_version: integrity.schema_version,
            last_successful_connection: integrity.checked_at.clone(),
            active_config_summary: json!({
                "engine": format!("MySQL {} (InnoDB)", mysql_version),
                "host": self.db_summary.host,
                "port": self.db_summary.port,
                "database": self.db_summary.database_name,
                "ssl_mode": self.db_summary.ssl_mode,
                "pool_min_connections": self.db_summary.pool_min,
                "pool_max_connections": self.db_summary.pool_max,
                "foreign_keys": fk_flag != 0,
                "transaction_isolation": tx_isolation,
                "data_length_bytes": total_data_bytes,
                "index_length_bytes": total_index_bytes,
                "backup_dir_configured": self.backup_dir.is_some(),
                "migration_status": "active_mysql_sqlx"
            }),
            integrity,
            backups,
        })
    }

    pub async fn admin_get_audit_logs(
        &self,
        action: Option<&str>,
        entity_type: Option<&str>,
        search: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> DbResult<Vec<AuditLogRecord>> {
        let mut qb: QueryBuilder<MySql> = QueryBuilder::new(
            "SELECT id, action, entity_type, entity_id, details, actor_username, actor_role, client_ip,
                    previous_value, new_value, COALESCE(result, 'success'), created_at
             FROM audit_logs
             WHERE 1=1",
        );

        if let Some(act) = action
            .map(|s| s.trim())
            .filter(|s| !s.is_empty() && *s != "ALL")
        {
            qb.push(" AND action = ");
            qb.push_bind(act.to_string());
        }
        if let Some(ent) = entity_type
            .map(|s| s.trim())
            .filter(|s| !s.is_empty() && *s != "ALL")
        {
            qb.push(" AND entity_type = ");
            qb.push_bind(ent.to_string());
        }
        if let Some(q) = search.map(|s| s.trim()).filter(|s| !s.is_empty()) {
            let pat = format!("%{}%", q);
            qb.push(" AND (details LIKE ");
            qb.push_bind(pat.clone());
            qb.push(" OR COALESCE(actor_username, '') LIKE ");
            qb.push_bind(pat.clone());
            qb.push(" OR COALESCE(entity_id, '') LIKE ");
            qb.push_bind(pat);
            qb.push(")");
        }

        qb.push(" ORDER BY created_at DESC LIMIT ");
        qb.push_bind(limit.clamp(1, 500) as i64);
        qb.push(" OFFSET ");
        qb.push_bind(offset as i64);

        let rows = qb.build().fetch_all(&self.pool).await?;
        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            list.push(AuditLogRecord {
                id: row.try_get(0)?,
                action: row.try_get(1)?,
                entity_type: row.try_get(2)?,
                entity_id: row.try_get(3)?,
                details: row.try_get(4)?,
                actor_username: row.try_get(5)?,
                actor_role: row.try_get(6)?,
                client_ip: row.try_get(7)?,
                previous_value: row.try_get(8)?,
                new_value: row.try_get(9)?,
                result: row.try_get(10)?,
                created_at: naive_to_rfc3339(row.try_get::<NaiveDateTime, _>(11)?),
            });
        }
        Ok(list)
    }

    pub async fn admin_preview_test_reset(&self, req: &TestResetRequest) -> DbResult<TestResetPreview> {
        let mut conn = self.pool.acquire().await?;
        let plan = self.compute_test_reset_plan(&mut *conn, req, false).await?;
        Ok(plan.preview)
    }

    pub async fn admin_execute_test_reset(
        &self,
        req: &TestResetRequest,
        actor: &ActorContext,
    ) -> DbResult<TestResetResult> {
        let pre_plan = self.admin_preview_test_reset(req).await?;
        let clean_reason = req.reason.trim().to_string();
        if clean_reason.len() < 5 {
            return Err(DbError::Validation(
                "Administrative reason (minimum 5 characters) is required for test data reset."
                    .to_string(),
            ));
        }

        if req.scope == "all_test_event_data"
            && pre_plan.blocked_participants_with_draws > 0
            && !req.include_linked_draws
        {
            return Err(DbError::Conflict(
                "Full event reset requires explicit authorization to clear linked draw history & receipts."
                    .to_string(),
            ));
        }

        if req.confirmation_phrase.trim() != pre_plan.required_confirmation_phrase {
            return Err(DbError::Validation(format!(
                "Confirmation phrase mismatch. Type '{}' exactly to authorize reset.",
                pre_plan.required_confirmation_phrase
            )));
        }

        if pre_plan.target_participants == 0
            && pre_plan.target_draws == 0
            && pre_plan.target_receipts == 0
        {
            return Err(DbError::Validation(
                "No records matched the selected reset scope; nothing was modified.".to_string(),
            ));
        }

        // Capture a verified consistent SQL snapshot before any destructive deletion
        let backup_snap = self.create_backup("pre_test_reset").await?;

        let mut tx = self.pool.begin().await?;
        let locked_plan = self.compute_test_reset_plan(&mut *tx, req, true).await?;

        // 1. Canonical lock order: prizes -> draws -> prize_receipts -> participants
        if !locked_plan.affected_prize_ids.is_empty() {
            let mut qb: QueryBuilder<MySql> =
                QueryBuilder::new("SELECT id FROM prizes WHERE id IN (");
            {
                let mut sep = qb.separated(", ");
                for pid in &locked_plan.affected_prize_ids {
                    sep.push_bind(pid.clone());
                }
            }
            qb.push(") FOR UPDATE");
            let _ = qb.build().fetch_all(&mut *tx).await?;
        }

        let mut deleted_receipts: usize = 0;
        let mut deleted_draws: usize = 0;
        let mut restored_prize_units: i64 = 0;

        if !locked_plan.target_draw_ids.is_empty() {
            // 2. Delete dependent prize_receipts first (FK RESTRICT -> draws)
            for chunk in locked_plan.target_receipt_ids.chunks(500) {
                let mut qb: QueryBuilder<MySql> =
                    QueryBuilder::new("DELETE FROM prize_receipts WHERE id IN (");
                {
                    let mut sep = qb.separated(", ");
                    for rid in chunk {
                        sep.push_bind(rid.clone());
                    }
                }
                qb.push(")");
                let res = qb.build().execute(&mut *tx).await?;
                deleted_receipts += res.rows_affected() as usize;
            }

            // 3. Delete target draws (FK RESTRICT -> participants)
            for chunk in locked_plan.target_draw_ids.chunks(500) {
                let mut qb: QueryBuilder<MySql> =
                    QueryBuilder::new("DELETE FROM draws WHERE id IN (");
                {
                    let mut sep = qb.separated(", ");
                    for did in chunk {
                        sep.push_bind(did.clone());
                    }
                }
                qb.push(")");
                let res = qb.build().execute(&mut *tx).await?;
                deleted_draws += res.rows_affected() as usize;
            }

            // 4. Restore remaining_quantity for prizes whose confirmed non-skipped draws were deleted
            let now = now_utc_naive();
            for restore in &locked_plan.preview.prize_stock_restorations {
                if restore.stock_restored > 0 {
                    sqlx::query(
                        "UPDATE prizes
                         SET remaining_quantity = LEAST(quantity, remaining_quantity + ?),
                             version = version + 1,
                             updated_by = ?,
                             updated_at = ?
                         WHERE id = ?",
                    )
                    .bind(restore.stock_restored)
                    .bind(actor.username.as_deref())
                    .bind(now)
                    .bind(&restore.prize_id)
                    .execute(&mut *tx)
                    .await?;
                    restored_prize_units += restore.stock_restored;
                }
            }
        }

        // 5. Delete target participants that now have zero historical draw references
        let mut deleted_participants: usize = 0;
        for chunk in locked_plan.target_participant_ids.chunks(500) {
            let mut qb: QueryBuilder<MySql> =
                QueryBuilder::new("DELETE FROM participants WHERE id IN (");
            {
                let mut sep = qb.separated(", ");
                for pid in chunk {
                    sep.push_bind(pid.clone());
                }
            }
            qb.push(") AND NOT EXISTS (SELECT 1 FROM draws d WHERE d.participant_id = participants.id)");
            let res = qb.build().execute(&mut *tx).await?;
            deleted_participants += res.rows_affected() as usize;
        }

        // 6. Reset stage_state safely to idle WELCOME if requested when draws were cleared
        let mut stage_state_reset = false;
        if req.reset_stage_state && (deleted_draws > 0 || req.scope == "all_test_event_data") {
            let welcome_json = json!({
                "scene": "WELCOME",
                "sessionId": "admin_reset",
                "sequenceId": 1,
                "prize": null,
                "upcomingPrize": null,
                "poolSize": 0,
                "countdown": 3,
                "drawNumber": 1,
                "totalDrawsForPrize": 1,
                "completedDrawsForPrize": 0,
                "winner": null,
                "winners": [],
                "sampleBibs": [],
                "isPaused": false,
                "timestamp": chrono::Utc::now().timestamp_millis(),
            })
            .to_string();
            let now = now_utc_naive();
            sqlx::query(
                "INSERT INTO stage_state (id, payload_json, revision, updated_at)
                 VALUES ('current', ?, 1, ?)
                 ON DUPLICATE KEY UPDATE
                   payload_json = VALUES(payload_json),
                   revision = stage_state.revision + 1,
                   updated_at = VALUES(updated_at)",
            )
            .bind(&welcome_json)
            .bind(now)
            .execute(&mut *tx)
            .await?;
            stage_state_reset = true;
        }

        let preserved_participants: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM participants")
                .fetch_one(&mut *tx)
                .await?;
        let preserved_draws: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM draws")
            .fetch_one(&mut *tx)
            .await?;
        let preserved_receipts: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM prize_receipts")
            .fetch_one(&mut *tx)
            .await?;

        tx.commit().await?;

        let result = TestResetResult {
            scope: req.scope.clone(),
            backup_file_name: Some(backup_snap.file_name.clone()),
            deleted_receipts,
            deleted_draws,
            deleted_participants,
            restored_prize_units,
            stage_state_reset,
            preserved_participants,
            preserved_draws,
            preserved_receipts,
        };

        let _ = self
            .record_audit_log_full(
                "ADMIN_TEST_DATA_RESET",
                "system",
                None,
                &format!(
                    "Super Admin executed scoped test reset '{}' (deleted {} receipts, {} draws, {} participants; restored {} prize slot(s); reason: {})",
                    req.scope,
                    deleted_receipts,
                    deleted_draws,
                    deleted_participants,
                    restored_prize_units,
                    clean_reason
                ),
                serde_json::to_string(&pre_plan).ok().as_deref(),
                serde_json::to_string(&result).ok().as_deref(),
                "success",
                actor,
            )
            .await;

        Ok(result)
    }

    async fn compute_test_reset_plan(
        &self,
        conn: &mut sqlx::MySqlConnection,
        req: &TestResetRequest,
        for_update: bool,
    ) -> DbResult<ComputedTestResetPlan> {
        let scope = req.scope.trim();
        if scope != "unlinked_participants_only"
            && scope != "bib_range_or_batch"
            && scope != "all_test_event_data"
        {
            return Err(DbError::Validation(format!(
                "Invalid reset scope '{}'. Expected 'unlinked_participants_only', 'bib_range_or_batch', or 'all_test_event_data'.",
                scope
            )));
        }

        let bib_from = req
            .bib_from
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let bib_to = req
            .bib_to
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let created_after = match req
            .created_after
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(raw) => Some(parse_reset_datetime(raw)?),
            None => None,
        };

        if scope == "bib_range_or_batch"
            && bib_from.is_none()
            && bib_to.is_none()
            && created_after.is_none()
        {
            return Err(DbError::Validation(
                "Scoped batch reset requires at least a Bib range (From/To) or a Created After timestamp."
                    .to_string(),
            ));
        }

        let include_draws = scope != "unlinked_participants_only" && req.include_linked_draws;

        // Fetch matching participants cleanly
        let mut p_qb: QueryBuilder<MySql> = QueryBuilder::new(
            "SELECT p.id, p.bib_number,
                    CAST(EXISTS(SELECT 1 FROM draws d WHERE d.participant_id = p.id) AS SIGNED) AS has_draw
             FROM participants p
             WHERE 1=1",
        );
        if scope == "bib_range_or_batch" || scope == "unlinked_participants_only" {
            if let Some(ref bf) = bib_from {
                p_qb.push(" AND p.bib_number >= ");
                p_qb.push_bind(bf.clone());
            }
            if let Some(ref bt) = bib_to {
                p_qb.push(" AND p.bib_number <= ");
                p_qb.push_bind(bt.clone());
            }
            if let Some(ca) = created_after {
                p_qb.push(" AND p.created_at >= ");
                p_qb.push_bind(ca);
            }
        }
        p_qb.push(" ORDER BY p.bib_number ASC");
        if for_update {
            p_qb.push(" FOR UPDATE");
        }

        let p_rows = p_qb.build().fetch_all(&mut *conn).await?;
        let mut target_participant_ids: Vec<String> = Vec::new();
        let mut sample_bibs: Vec<String> = Vec::new();
        let mut blocked_participants_with_draws: i64 = 0;

        for r in &p_rows {
            let pid: String = r.try_get(0)?;
            let bib: String = r.try_get(1)?;
            let has_draw_val: i64 = r.try_get(2)?;
            let has_draw = has_draw_val != 0;

            if has_draw && !include_draws {
                blocked_participants_with_draws += 1;
                continue;
            }
            if sample_bibs.len() < 10 {
                sample_bibs.push(bib);
            }
            target_participant_ids.push(pid);
        }

        // Compute target draws & receipts if include_draws is authorized
        let mut target_draw_ids: Vec<String> = Vec::new();
        let mut target_receipt_ids: Vec<String> = Vec::new();
        let mut prize_draw_deltas: HashMap<String, (i64, i64)> = HashMap::new(); // (draws_removed, stock_restored)

        if include_draws {
            let mut d_qb: QueryBuilder<MySql> = QueryBuilder::new(
                "SELECT d.id, d.prize_id, d.draw_status, COALESCE(d.call_status, 'pending_call')
                 FROM draws d",
            );
            if scope == "bib_range_or_batch" {
                if target_participant_ids.is_empty() {
                    d_qb.push(" WHERE 1=0");
                } else {
                    d_qb.push(" WHERE d.participant_id IN (");
                    {
                        let mut sep = d_qb.separated(", ");
                        for pid in &target_participant_ids {
                            sep.push_bind(pid.clone());
                        }
                    }
                    d_qb.push(")");
                }
            }
            if for_update {
                d_qb.push(" FOR UPDATE");
            }
            let d_rows = d_qb.build().fetch_all(&mut *conn).await?;
            for r in &d_rows {
                let did: String = r.try_get(0)?;
                let prize_id: String = r.try_get(1)?;
                let draw_status: String = r.try_get(2)?;
                let call_status: String = r.try_get(3)?;
                let consumes_stock = draw_status == "confirmed" && call_status != "skipped";
                let entry = prize_draw_deltas.entry(prize_id).or_insert((0, 0));
                entry.0 += 1;
                if consumes_stock {
                    entry.1 += 1;
                }
                target_draw_ids.push(did);
            }

            if !target_draw_ids.is_empty() {
                for chunk in target_draw_ids.chunks(500) {
                    let mut r_qb: QueryBuilder<MySql> =
                        QueryBuilder::new("SELECT id FROM prize_receipts WHERE draw_id IN (");
                    {
                        let mut sep = r_qb.separated(", ");
                        for did in chunk {
                            sep.push_bind(did.clone());
                        }
                    }
                    r_qb.push(")");
                    if for_update {
                        r_qb.push(" FOR UPDATE");
                    }
                    let r_rows = r_qb.build().fetch_all(&mut *conn).await?;
                    for r in r_rows {
                        target_receipt_ids.push(r.try_get(0)?);
                    }
                }
            }
        }

        let affected_prize_ids: Vec<String> = prize_draw_deltas.keys().cloned().collect();
        let mut prize_stock_restorations: Vec<PrizeStockRestorePreview> = Vec::new();
        if !affected_prize_ids.is_empty() {
            let mut pr_qb: QueryBuilder<MySql> = QueryBuilder::new(
                "SELECT id, name, quantity, remaining_quantity FROM prizes WHERE id IN (",
            );
            {
                let mut sep = pr_qb.separated(", ");
                for pid in &affected_prize_ids {
                    sep.push_bind(pid.clone());
                }
            }
            pr_qb.push(") ORDER BY display_order ASC");
            let pr_rows = pr_qb.build().fetch_all(&mut *conn).await?;
            for r in pr_rows {
                let pid: String = r.try_get(0)?;
                let name: String = r.try_get(1)?;
                let qty: i64 = r.try_get(2)?;
                let rem: i64 = r.try_get(3)?;
                let (draws_removed, stock_restored) =
                    prize_draw_deltas.get(&pid).copied().unwrap_or((0, 0));
                let projected = (rem + stock_restored).min(qty);
                prize_stock_restorations.push(PrizeStockRestorePreview {
                    prize_id: pid,
                    prize_name: name,
                    draws_removed,
                    stock_restored,
                    current_remaining: rem,
                    projected_remaining: projected,
                    total_quantity: qty,
                });
            }
        }

        let total_participants: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM participants")
            .fetch_one(&mut *conn)
            .await?;
        let total_draws: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM draws")
            .fetch_one(&mut *conn)
            .await?;
        let total_receipts: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM prize_receipts")
            .fetch_one(&mut *conn)
            .await?;
        let preserved_prizes: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM prizes")
            .fetch_one(&mut *conn)
            .await?;
        let preserved_users: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
            .fetch_one(&mut *conn)
            .await?;

        let target_participants = target_participant_ids.len() as i64;
        let target_draws = target_draw_ids.len() as i64;
        let target_receipts = target_receipt_ids.len() as i64;
        let requires_strong_phrase =
            scope == "all_test_event_data" || target_draws > 0 || target_receipts > 0;

        Ok(ComputedTestResetPlan {
            preview: TestResetPreview {
                scope: scope.to_string(),
                target_participants,
                blocked_participants_with_draws,
                target_draws,
                target_receipts,
                preserved_participants: (total_participants - target_participants).max(0),
                preserved_draws: (total_draws - target_draws).max(0),
                preserved_receipts: (total_receipts - target_receipts).max(0),
                preserved_prizes,
                preserved_users,
                stage_state_will_reset: req.reset_stage_state
                    && (target_draws > 0 || scope == "all_test_event_data"),
                required_confirmation_phrase: if requires_strong_phrase {
                    "RESET TEST DATA".to_string()
                } else {
                    "CLEAR PARTICIPANTS".to_string()
                },
                prize_stock_restorations,
                sample_bibs,
            },
            target_participant_ids,
            target_draw_ids,
            target_receipt_ids,
            affected_prize_ids,
        })
    }
}

#[derive(Debug, Deserialize, Clone)]
pub struct TestResetRequest {
    pub scope: String,
    #[serde(default)]
    pub bib_from: Option<String>,
    #[serde(default)]
    pub bib_to: Option<String>,
    #[serde(default)]
    pub created_after: Option<String>,
    #[serde(default)]
    pub include_linked_draws: bool,
    #[serde(default = "default_true")]
    pub reset_stage_state: bool,
    #[serde(default)]
    pub reason: String,
    #[serde(default)]
    pub confirmation_phrase: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct PrizeStockRestorePreview {
    pub prize_id: String,
    pub prize_name: String,
    pub draws_removed: i64,
    pub stock_restored: i64,
    pub current_remaining: i64,
    pub projected_remaining: i64,
    pub total_quantity: i64,
}

#[derive(Debug, Serialize, Clone)]
pub struct TestResetPreview {
    pub scope: String,
    pub target_participants: i64,
    pub blocked_participants_with_draws: i64,
    pub target_draws: i64,
    pub target_receipts: i64,
    pub preserved_participants: i64,
    pub preserved_draws: i64,
    pub preserved_receipts: i64,
    pub preserved_prizes: i64,
    pub preserved_users: i64,
    pub stage_state_will_reset: bool,
    pub required_confirmation_phrase: String,
    pub prize_stock_restorations: Vec<PrizeStockRestorePreview>,
    pub sample_bibs: Vec<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct TestResetResult {
    pub scope: String,
    pub backup_file_name: Option<String>,
    pub deleted_receipts: usize,
    pub deleted_draws: usize,
    pub deleted_participants: usize,
    pub restored_prize_units: i64,
    pub stage_state_reset: bool,
    pub preserved_participants: i64,
    pub preserved_draws: i64,
    pub preserved_receipts: i64,
}

struct ComputedTestResetPlan {
    preview: TestResetPreview,
    target_participant_ids: Vec<String>,
    target_draw_ids: Vec<String>,
    target_receipt_ids: Vec<String>,
    affected_prize_ids: Vec<String>,
}

fn parse_reset_datetime(raw: &str) -> DbResult<NaiveDateTime> {
    let trimmed = raw.trim();
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(trimmed) {
        return Ok(dt.with_timezone(&chrono::Utc).naive_utc());
    }
    for fmt in ["%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"] {
        if let Ok(ndt) = NaiveDateTime::parse_from_str(trimmed, fmt) {
            return Ok(ndt);
        }
    }
    if let Ok(d) = chrono::NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
        if let Some(ndt) = d.and_hms_opt(0, 0, 0) {
            return Ok(ndt);
        }
    }
    Err(DbError::Validation(format!(
        "Invalid datetime format '{}'. Use ISO-8601 (e.g. 2026-11-18T00:00:00Z or YYYY-MM-DD).",
        trimmed
    )))
}

fn normalize_prize_tier_code(raw: &str) -> String {
    let mut slug = String::with_capacity(raw.len());
    let mut prev_sep = false;
    for ch in raw.trim().to_ascii_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch);
            prev_sep = false;
        } else if (ch == '-' || ch == '_' || ch.is_whitespace()) && !slug.is_empty() && !prev_sep
        {
            slug.push('-');
            prev_sep = true;
        }
    }
    while slug.ends_with('-') {
        slug.pop();
    }
    if slug.len() > 64 {
        slug.truncate(64);
        while slug.ends_with('-') {
            slug.pop();
        }
    }
    slug
}

fn normalize_prize_tier_tone(raw: Option<&str>) -> String {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("gold") => "gold".to_string(),
        Some("blue") => "blue".to_string(),
        Some("teal") => "teal".to_string(),
        _ => "neutral".to_string(),
    }
}
