use axum::{
    extract::{ConnectInfo, Path as AxumPath, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, patch, post, put},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::net::SocketAddr;

use crate::admin_db::{CategoryInput, PrizeTierInput, TestResetRequest};
use crate::db::{
    DbError, DrawRecordData, DrawSettingsRecord, ParticipantInput, PrizeInput, UserInput,
};
use crate::server::{authenticate_request, build_lan_urls, require_roles, ApiError, ServerState};

pub fn admin_routes() -> Router<ServerState> {
    Router::new()
        .route("/api/admin/overview", get(admin_overview_handler))
        .route(
            "/api/admin/users",
            get(admin_get_users_handler).post(admin_create_user_handler),
        )
        .route(
            "/api/admin/users/{id}",
            put(admin_update_user_handler).delete(admin_delete_user_handler),
        )
        .route(
            "/api/admin/users/{id}/reset-password",
            post(admin_reset_password_handler),
        )
        .route(
            "/api/admin/users/{id}/revoke-sessions",
            post(admin_revoke_sessions_handler),
        )
        .route(
            "/api/admin/users/{id}/activity",
            get(admin_get_user_activity_handler),
        )
        .route(
            "/api/admin/categories",
            get(admin_get_categories_handler).post(admin_create_category_handler),
        )
        .route(
            "/api/admin/categories/{id}",
            put(admin_update_category_handler).delete(admin_delete_category_handler),
        )
        .route(
            "/api/admin/prizes",
            get(admin_get_prizes_handler).post(admin_create_prize_handler),
        )
        .route(
            "/api/admin/prizes/{id}",
            put(admin_update_prize_handler).delete(admin_delete_prize_handler),
        )
        .route(
            "/api/admin/prize-tiers",
            get(admin_get_prize_tiers_handler).post(admin_create_prize_tier_handler),
        )
        .route(
            "/api/admin/prize-tiers/{id}",
            put(admin_update_prize_tier_handler).delete(admin_delete_prize_tier_handler),
        )
        .route(
            "/api/admin/participants",
            get(admin_get_participants_handler).post(admin_create_participant_handler),
        )
        .route(
            "/api/admin/participants/batch-import",
            post(admin_batch_import_handler),
        )
        .route(
            "/api/admin/participants/{id}",
            put(admin_update_participant_handler).delete(admin_delete_participant_handler),
        )
        .route(
            "/api/admin/participants/{id}/eligibility",
            patch(admin_set_participant_eligibility_handler),
        )
        .route("/api/admin/draws", get(admin_get_draws_handler))
        .route(
            "/api/admin/draws/{id}/correct",
            post(admin_correct_winner_handler),
        )
        .route("/api/admin/winners", get(admin_get_winners_handler))
        .route("/api/admin/database", get(admin_database_monitor_handler))
        .route(
            "/api/admin/database/backup",
            post(admin_database_backup_handler),
        )
        .route(
            "/api/admin/maintenance/test-reset/preview",
            post(admin_test_reset_preview_handler),
        )
        .route(
            "/api/admin/maintenance/test-reset/execute",
            post(admin_test_reset_execute_handler),
        )
        .route("/api/admin/audit-logs", get(admin_get_audit_logs_handler))
        .route(
            "/api/admin/settings",
            get(admin_get_settings_handler).put(admin_update_settings_handler),
        )
}

fn map_conflict_or_bad(e: DbError) -> ApiError {
    match e {
        DbError::Conflict(msg) | DbError::ForeignKey(msg) => ApiError::conflict(msg),
        DbError::NotFound(msg) => ApiError::not_found(msg),
        DbError::Validation(msg) => ApiError::bad_request(msg),
        other => ApiError::internal(other),
    }
}

async fn admin_overview_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let stats = state
        .db
        .admin_get_overview()
        .await
        .map_err(ApiError::from)?;
    let clients = state.hub.list_clients();
    let projector_clients_count = clients.iter().filter(|c| c.role == "projector").count();
    let operator_clients_count = clients.iter().filter(|c| c.role != "projector").count();
    let stage_state = state.db.get_stage_state().await.ok().flatten();
    let stage_payload: Value = stage_state
        .as_ref()
        .and_then(|s| serde_json::from_str(&s.payload_json).ok())
        .unwrap_or(Value::Null);
    let current_scene = stage_payload
        .get("scene")
        .and_then(|v| v.as_str())
        .unwrap_or("WELCOME");

    Ok(Json(json!({
        "stats": stats,
        "system_status": {
            "central_server": "online",
            "database_status": "connected",
            "websocket_status": "online",
            "started_at": state.started_at,
            "uptime_seconds": state.started_instant.elapsed().as_secs(),
            "revision": state.hub.current_revision(),
            "connected_clients": clients,
            "connected_clients_count": clients.len(),
            "projector_clients_count": projector_clients_count,
            "operator_clients_count": operator_clients_count,
            "stage_scene": current_scene,
            "stage_revision": stage_state.as_ref().map(|s| s.revision).unwrap_or(0),
            "stage_updated_at": stage_state.as_ref().map(|s| s.updated_at.clone()),
            "stage_payload": stage_payload,
        }
    })))
}

async fn admin_get_users_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let users = state.db.get_users().await.map_err(ApiError::from)?;
    let active_sessions = state
        .db
        .list_active_sessions()
        .await
        .map_err(ApiError::from)?;
    Ok(Json(json!({
        "users": users,
        "active_sessions": active_sessions,
    })))
}

#[derive(Deserialize)]
struct AdminCreateUserBody {
    username: String,
    password: Option<String>,
    full_name: String,
    role: String,
    is_active: Option<bool>,
    #[serde(default)]
    must_change_password: Option<bool>,
    #[serde(default)]
    generate_temp_password: bool,
}

async fn admin_create_user_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<AdminCreateUserBody>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let input = UserInput {
        username: body.username,
        password: body.password,
        full_name: body.full_name,
        role: body.role,
        is_active: body.is_active,
        must_change_password: body.must_change_password,
    };

    let (created, temp_pwd) = state
        .db
        .admin_create_user(input, body.generate_temp_password, &user.username)
        .await
        .map_err(map_conflict_or_bad)?;

    let new_snapshot = serde_json::to_string(&json!({
        "id": created.id,
        "username": created.username,
        "full_name": created.full_name,
        "role": created.role,
        "is_active": created.is_active,
        "password_status": created.password_status,
    }))
    .ok();

    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_CREATE_USER",
            "user",
            Some(&created.id),
            &format!(
                "Super Admin '{}' created account '{}' (role: {}, temp_password={})",
                user.username, created.username, created.role, body.generate_temp_password
            ),
            None,
            new_snapshot.as_deref(),
            "success",
            &actor,
        )
        .await;

    state.hub.emit(
        "users.updated",
        Some(&user.username),
        json!({ "action": "created", "user_id": created.id }),
    );

    Ok((
        StatusCode::CREATED,
        Json(json!({
            "user": created,
            "temporary_password": temp_pwd,
        })),
    )
        .into_response())
}

async fn admin_update_user_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(input): Json<UserInput>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let prev = state
        .db
        .get_user_by_id(&id)
        .await
        .map_err(ApiError::from)?
        .ok_or_else(|| ApiError::not_found("User account not found"))?;

    if user.id == id {
        if input.is_active == Some(false) {
            return Err(ApiError::bad_request(
                "Cannot deactivate your own active Super Admin account.",
            ));
        }
        if input.role.trim() != "SUPER_ADMIN" {
            return Err(ApiError::bad_request(
                "Cannot downgrade your own active Super Admin role.",
            ));
        }
    }

    let ok = state
        .db
        .update_user(&id, input)
        .await
        .map_err(map_conflict_or_bad)?;
    if !ok {
        return Err(ApiError::not_found("User account not found"));
    }

    let updated = state.db.get_user_by_id(&id).await.ok().flatten();
    if let Some(ref u) = updated {
        if !u.is_active {
            let _ = state.db.revoke_user_sessions(&id, &user.username).await;
        }
    }

    let prev_json = serde_json::to_string(&prev).ok();
    let new_json = updated.as_ref().and_then(|u| serde_json::to_string(u).ok());
    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_UPDATE_USER",
            "user",
            Some(&id),
            &format!(
                "Super Admin '{}' updated user '{}'",
                user.username, prev.username
            ),
            prev_json.as_deref(),
            new_json.as_deref(),
            "success",
            &actor,
        )
        .await;

    state.hub.emit(
        "users.updated",
        Some(&user.username),
        json!({ "action": "updated", "user_id": id }),
    );
    Ok(Json(json!({ "ok": true, "user": updated })))
}

async fn admin_delete_user_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    if user.id == id {
        return Err(ApiError::bad_request(
            "Cannot delete your own active Super Admin account.",
        ));
    }

    let prev = state
        .db
        .get_user_by_id(&id)
        .await
        .map_err(ApiError::from)?
        .ok_or_else(|| ApiError::not_found("User account not found"))?;

    if prev.role == "SUPER_ADMIN" {
        let super_count = state.db.count_super_admins().await.unwrap_or(0);
        if super_count <= 1 && prev.is_active {
            return Err(ApiError::conflict(
                "Cannot delete the last remaining active SUPER_ADMIN account.",
            ));
        }
    }

    let _ = state.db.revoke_user_sessions(&id, &user.username).await;
    let ok = state
        .db
        .delete_user(&id)
        .await
        .map_err(map_conflict_or_bad)?;
    if !ok {
        return Err(ApiError::not_found("User account not found"));
    }

    let prev_json = serde_json::to_string(&prev).ok();
    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_DELETE_USER",
            "user",
            Some(&id),
            &format!(
                "Super Admin '{}' deleted account '{}' ({})",
                user.username, prev.username, prev.role
            ),
            prev_json.as_deref(),
            None,
            "success",
            &actor,
        )
        .await;

    state.hub.emit(
        "users.updated",
        Some(&user.username),
        json!({ "action": "deleted", "user_id": id }),
    );
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
struct ResetPasswordBody {
    new_password: Option<String>,
    #[serde(default)]
    generate_temp_password: bool,
    #[serde(default = "default_true_flag")]
    require_change_on_login: bool,
    #[serde(default = "default_true_flag")]
    revoke_sessions: bool,
}

fn default_true_flag() -> bool {
    true
}

async fn admin_reset_password_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<ResetPasswordBody>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let (updated, temp_pwd) = state
        .db
        .admin_reset_user_password(
            &id,
            body.new_password.as_deref(),
            body.generate_temp_password,
            body.require_change_on_login,
            body.revoke_sessions,
            &user.username,
        )
        .await
        .map_err(ApiError::from)?;

    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_RESET_PASSWORD",
            "user",
            Some(&id),
            &format!(
                "Super Admin '{}' reset credentials for '{}' (temp_generated={}, require_rotation={}, revoke_sessions={})",
                user.username,
                updated.username,
                body.generate_temp_password,
                updated.must_change_password,
                body.revoke_sessions
            ),
            None,
            serde_json::to_string(&json!({
                "username": updated.username,
                "password_status": updated.password_status,
                "must_change_password": updated.must_change_password,
                "token_version": updated.token_version,
            }))
            .ok()
            .as_deref(),
            "success",
            &actor,
        )
        .await;

    if body.revoke_sessions {
        state.hub.emit(
            "session.revoked",
            Some(&user.username),
            json!({ "user_id": id, "username": updated.username }),
        );
    }
    state.hub.emit(
        "users.updated",
        Some(&user.username),
        json!({ "action": "password_reset", "user_id": id }),
    );

    Ok(Json(json!({
        "ok": true,
        "user": updated,
        "temporary_password": temp_pwd,
    })))
}

async fn admin_revoke_sessions_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let target = state
        .db
        .get_user_by_id(&id)
        .await
        .map_err(ApiError::from)?
        .ok_or_else(|| ApiError::not_found("User account not found"))?;

    let revoked_count = state
        .db
        .revoke_user_sessions(&id, &user.username)
        .await
        .map_err(ApiError::from)?;

    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_REVOKE_SESSIONS",
            "user",
            Some(&id),
            &format!(
                "Super Admin '{}' revoked all active sessions for '{}' ({} session rows invalidated)",
                user.username, target.username, revoked_count
            ),
            None,
            serde_json::to_string(&json!({ "revoked_sessions": revoked_count }))
                .ok()
                .as_deref(),
            "success",
            &actor,
        )
        .await;

    state.hub.emit(
        "session.revoked",
        Some(&user.username),
        json!({ "user_id": id, "username": target.username }),
    );
    state.hub.emit(
        "users.updated",
        Some(&user.username),
        json!({ "action": "sessions_revoked", "user_id": id }),
    );

    Ok(Json(json!({
        "ok": true,
        "revoked_count": revoked_count,
    })))
}

async fn admin_get_user_activity_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let logs = state
        .db
        .admin_get_user_activity(&id, 100)
        .await
        .map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(logs).map_err(ApiError::internal)?,
    ))
}

async fn admin_get_categories_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;
    let cats = state
        .db
        .admin_get_categories()
        .await
        .map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(cats).map_err(ApiError::internal)?,
    ))
}

async fn admin_create_category_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<CategoryInput>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let created = state
        .db
        .admin_create_category(input)
        .await
        .map_err(map_conflict_or_bad)?;

    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_CREATE_CATEGORY",
            "category",
            Some(&created.id),
            &format!("Created challenge category '{}'", created.name),
            None,
            serde_json::to_string(&created).ok().as_deref(),
            "success",
            &actor,
        )
        .await;
    state.hub.emit(
        "participant.updated",
        Some(&user.username),
        json!({ "action": "category_created", "category": created }),
    );
    Ok((
        StatusCode::CREATED,
        Json(serde_json::to_value(created).map_err(ApiError::internal)?),
    )
        .into_response())
}

async fn admin_update_category_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(input): Json<CategoryInput>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let (prev, updated) = state
        .db
        .admin_update_category(&id, input)
        .await
        .map_err(map_conflict_or_bad)?;

    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_UPDATE_CATEGORY",
            "category",
            Some(&id),
            &format!("Updated category '{}' -> '{}'", prev.name, updated.name),
            serde_json::to_string(&prev).ok().as_deref(),
            serde_json::to_string(&updated).ok().as_deref(),
            "success",
            &actor,
        )
        .await;
    state.hub.emit(
        "participant.updated",
        Some(&user.username),
        json!({ "action": "category_updated", "category": updated }),
    );
    Ok(Json(json!({ "ok": true, "category": updated })))
}

#[derive(Deserialize)]
struct DeleteCategoryQuery {
    reassign_to: Option<String>,
}

async fn admin_delete_category_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Query(q): Query<DeleteCategoryQuery>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let deleted = state
        .db
        .admin_delete_category(&id, q.reassign_to.as_deref())
        .await
        .map_err(map_conflict_or_bad)?;

    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_DELETE_CATEGORY",
            "category",
            Some(&id),
            &format!(
                "Deleted category '{}' (reassigned_to={:?})",
                deleted.name, q.reassign_to
            ),
            serde_json::to_string(&deleted).ok().as_deref(),
            None,
            "success",
            &actor,
        )
        .await;
    state.hub.emit(
        "participant.updated",
        Some(&user.username),
        json!({ "action": "category_deleted", "category_id": id }),
    );
    Ok(Json(json!({ "ok": true, "deleted": deleted })))
}

async fn admin_get_prizes_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;
    let rows = state.db.admin_get_prizes().await.map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(rows).map_err(ApiError::internal)?,
    ))
}

async fn admin_create_prize_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<PrizeInput>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let created = state.db.insert_prize(input).await.map_err(ApiError::from)?;
    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_CREATE_PRIZE",
            "prize",
            Some(&created.id),
            &format!(
                "Super Admin created prize '{}' (tier: {}, qty: {})",
                created.name, created.prize_tier, created.quantity
            ),
            None,
            serde_json::to_string(&json!({
                "id": created.id,
                "name": created.name,
                "prize_tier": created.prize_tier,
                "quantity": created.quantity,
                "status": created.status,
            }))
            .ok()
            .as_deref(),
            "success",
            &actor,
        )
        .await;
    let all_prizes = state.db.get_prizes().await.unwrap_or_default();
    state.hub.emit(
        "prize.updated",
        Some(&user.username),
        json!({ "action": "created", "prize": created, "prizes": all_prizes }),
    );
    Ok((
        StatusCode::CREATED,
        Json(serde_json::to_value(&created).map_err(ApiError::internal)?),
    )
        .into_response())
}

async fn admin_update_prize_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(input): Json<PrizeInput>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let prev = state
        .db
        .get_prize_by_id(&id)
        .await
        .map_err(ApiError::from)?
        .ok_or_else(|| ApiError::not_found("Prize not found"))?;

    let ok = state
        .db
        .update_prize(&id, input)
        .await
        .map_err(ApiError::from)?;
    if !ok {
        return Err(ApiError::not_found("Prize not found"));
    }
    let updated = state.db.get_prize_by_id(&id).await.ok().flatten();
    let all_prizes = state.db.get_prizes().await.unwrap_or_default();

    let prev_summary = serde_json::to_string(&json!({
        "name": prev.name,
        "description": prev.description,
        "prize_tier": prev.prize_tier,
        "quantity": prev.quantity,
        "remaining_quantity": prev.remaining_quantity,
        "display_order": prev.display_order,
        "status": prev.status,
    }))
    .ok();
    let new_summary = updated.as_ref().and_then(|u| {
        serde_json::to_string(&json!({
            "name": u.name,
            "description": u.description,
            "prize_tier": u.prize_tier,
            "quantity": u.quantity,
            "remaining_quantity": u.remaining_quantity,
            "display_order": u.display_order,
            "status": u.status,
        }))
        .ok()
    });

    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_UPDATE_PRIZE",
            "prize",
            Some(&id),
            &format!("Super Admin updated prize '{}'", prev.name),
            prev_summary.as_deref(),
            new_summary.as_deref(),
            "success",
            &actor,
        )
        .await;
    state.hub.emit(
        "prize.updated",
        Some(&user.username),
        json!({ "action": "updated", "prize": updated, "prizes": all_prizes }),
    );
    Ok(Json(json!({ "ok": true, "prize": updated })))
}

async fn admin_delete_prize_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let prev = state
        .db
        .get_prize_by_id(&id)
        .await
        .map_err(ApiError::from)?
        .ok_or_else(|| ApiError::not_found("Prize not found"))?;
    let draws_count = state
        .db
        .get_draw_history()
        .await
        .map_err(ApiError::from)?
        .into_iter()
        .filter(|d| d.prize_id == id)
        .count();

    state.db.delete_prize(&id).await.map_err(|e| match e {
        DbError::NotFound(m) => ApiError::not_found(m),
        DbError::Conflict(m) | DbError::ForeignKey(m) | DbError::Validation(m) => {
            ApiError::conflict(m)
        }
        other => ApiError::internal(other),
    })?;
    let outcome = if draws_count > 0 {
        "archived"
    } else {
        "deleted"
    };
    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_DELETE_PRIZE",
            "prize",
            Some(&id),
            &format!(
                "Super Admin {} prize '{}' (historical_draws={})",
                outcome, prev.name, draws_count
            ),
            serde_json::to_string(&json!({
                "id": prev.id,
                "name": prev.name,
                "status": prev.status,
                "quantity": prev.quantity,
            }))
            .ok()
            .as_deref(),
            serde_json::to_string(&json!({ "outcome": outcome }))
                .ok()
                .as_deref(),
            "success",
            &actor,
        )
        .await;
    let all_prizes = state.db.get_prizes().await.unwrap_or_default();
    state.hub.emit(
        "prize.updated",
        Some(&user.username),
        json!({ "action": outcome, "prize_id": id, "prizes": all_prizes }),
    );
    Ok(Json(json!({
        "ok": true,
        "outcome": outcome,
        "prizeId": id,
        "prizeName": prev.name,
        "preservedDrawsCount": draws_count,
    })))
}

async fn admin_get_prize_tiers_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;
    let tiers = state
        .db
        .admin_get_prize_tiers()
        .await
        .map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(tiers).map_err(ApiError::internal)?,
    ))
}

async fn admin_create_prize_tier_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<PrizeTierInput>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let created = state
        .db
        .admin_create_prize_tier(input)
        .await
        .map_err(map_conflict_or_bad)?;

    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_CREATE_PRIZE_TIER",
            "prize_tier",
            Some(&created.id),
            &format!(
                "Created prize tier '{}' (code: {})",
                created.label, created.code
            ),
            None,
            serde_json::to_string(&created).ok().as_deref(),
            "success",
            &actor,
        )
        .await;
    let all_tiers = state.db.get_prize_tiers().await.unwrap_or_default();
    state.hub.emit(
        "prize_tier.updated",
        Some(&user.username),
        json!({ "action": "created", "tier": created, "tiers": all_tiers }),
    );
    state.hub.emit(
        "prize.updated",
        Some(&user.username),
        json!({ "action": "tier_created", "tier": created }),
    );
    Ok((
        StatusCode::CREATED,
        Json(serde_json::to_value(created).map_err(ApiError::internal)?),
    )
        .into_response())
}

async fn admin_update_prize_tier_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(input): Json<PrizeTierInput>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let (prev, updated) = state
        .db
        .admin_update_prize_tier(&id, input)
        .await
        .map_err(map_conflict_or_bad)?;

    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_UPDATE_PRIZE_TIER",
            "prize_tier",
            Some(&id),
            &format!("Updated prize tier '{}' -> '{}'", prev.label, updated.label),
            serde_json::to_string(&prev).ok().as_deref(),
            serde_json::to_string(&updated).ok().as_deref(),
            "success",
            &actor,
        )
        .await;
    let all_tiers = state.db.get_prize_tiers().await.unwrap_or_default();
    let all_prizes = state.db.get_prizes().await.unwrap_or_default();
    state.hub.emit(
        "prize_tier.updated",
        Some(&user.username),
        json!({ "action": "updated", "tier": updated, "tiers": all_tiers }),
    );
    state.hub.emit(
        "prize.updated",
        Some(&user.username),
        json!({ "action": "tier_updated", "tier": updated, "prizes": all_prizes }),
    );
    Ok(Json(json!({ "ok": true, "tier": updated })))
}

#[derive(Deserialize)]
struct DeletePrizeTierQuery {
    reassign_to: Option<String>,
}

async fn admin_delete_prize_tier_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Query(q): Query<DeletePrizeTierQuery>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let deleted = state
        .db
        .admin_delete_prize_tier(&id, q.reassign_to.as_deref())
        .await
        .map_err(map_conflict_or_bad)?;

    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_DELETE_PRIZE_TIER",
            "prize_tier",
            Some(&id),
            &format!(
                "Deleted prize tier '{}' (reassigned_to={:?})",
                deleted.label, q.reassign_to
            ),
            serde_json::to_string(&deleted).ok().as_deref(),
            None,
            "success",
            &actor,
        )
        .await;
    let all_tiers = state.db.get_prize_tiers().await.unwrap_or_default();
    let all_prizes = state.db.get_prizes().await.unwrap_or_default();
    state.hub.emit(
        "prize_tier.updated",
        Some(&user.username),
        json!({ "action": "deleted", "tier_id": id, "tiers": all_tiers }),
    );
    state.hub.emit(
        "prize.updated",
        Some(&user.username),
        json!({ "action": "tier_deleted", "tier_id": id, "prizes": all_prizes }),
    );
    Ok(Json(json!({ "ok": true, "deleted": deleted })))
}

#[derive(Deserialize)]
struct AdminParticipantsQuery {
    search: Option<String>,
    category: Option<String>,
    eligibility: Option<String>,
    limit: Option<usize>,
    offset: Option<usize>,
}

async fn admin_get_participants_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(q): Query<AdminParticipantsQuery>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;
    let rows = state
        .db
        .get_participants(q.search, q.category, q.eligibility, q.limit, q.offset)
        .await
        .map_err(ApiError::from)?;
    let stats = state
        .db
        .get_participant_stats()
        .await
        .map_err(ApiError::from)?;
    Ok(Json(json!({ "participants": rows, "stats": stats })))
}

async fn admin_create_participant_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<ParticipantInput>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let created = state
        .db
        .insert_participant(input)
        .await
        .map_err(map_conflict_or_bad)?;
    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_CREATE_PARTICIPANT",
            "participant",
            Some(&created.id),
            &format!(
                "Super Admin added Bib {} ({})",
                created.bib_number, created.full_name
            ),
            None,
            serde_json::to_string(&created).ok().as_deref(),
            "success",
            &actor,
        )
        .await;
    state.hub.emit(
        "participant.updated",
        Some(&user.username),
        json!({ "action": "created", "participant": created }),
    );
    Ok((
        StatusCode::CREATED,
        Json(serde_json::to_value(created).map_err(ApiError::internal)?),
    )
        .into_response())
}

async fn admin_update_participant_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(input): Json<ParticipantInput>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let prev = state
        .db
        .admin_get_participant_by_id(&id)
        .await
        .map_err(ApiError::from)?
        .ok_or_else(|| ApiError::not_found("Participant not found"))?;
    let ok = state
        .db
        .update_participant(&id, input.clone())
        .await
        .map_err(map_conflict_or_bad)?;
    if !ok {
        return Err(ApiError::not_found("Participant not found"));
    }
    let updated = state
        .db
        .admin_get_participant_by_id(&id)
        .await
        .ok()
        .flatten();
    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_UPDATE_PARTICIPANT",
            "participant",
            Some(&id),
            &format!(
                "Super Admin updated Bib {} ({})",
                input.bib_number, input.full_name
            ),
            serde_json::to_string(&prev).ok().as_deref(),
            updated
                .as_ref()
                .and_then(|u| serde_json::to_string(u).ok())
                .as_deref(),
            "success",
            &actor,
        )
        .await;
    state.hub.emit(
        "participant.updated",
        Some(&user.username),
        json!({ "action": "updated", "participant_id": id }),
    );
    Ok(Json(json!({ "ok": true, "participant": updated })))
}

#[derive(Deserialize)]
struct AdminEligibilityBody {
    status: String,
}

async fn admin_set_participant_eligibility_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<AdminEligibilityBody>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    if !["eligible", "ineligible", "disqualified"].contains(&body.status.as_str()) {
        return Err(ApiError::bad_request("Invalid participant status"));
    }
    let prev = state
        .db
        .admin_get_participant_by_id(&id)
        .await
        .map_err(ApiError::from)?
        .ok_or_else(|| ApiError::not_found("Participant not found"))?;

    let ok = state
        .db
        .set_participant_eligibility(&id, &body.status)
        .await
        .map_err(ApiError::from)?;
    if !ok {
        return Err(ApiError::not_found("Participant not found"));
    }

    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_SET_PARTICIPANT_STATUS",
            "participant",
            Some(&id),
            &format!(
                "Changed Bib {} eligibility '{}' -> '{}'",
                prev.bib_number, prev.eligibility_status, body.status
            ),
            Some(&prev.eligibility_status),
            Some(&body.status),
            "success",
            &actor,
        )
        .await;
    state.hub.emit(
        "participant.updated",
        Some(&user.username),
        json!({ "action": "eligibility", "participant_id": id, "status": body.status }),
    );
    Ok(Json(json!({ "ok": true })))
}

async fn admin_delete_participant_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let prev = state
        .db
        .admin_get_participant_by_id(&id)
        .await
        .map_err(ApiError::from)?
        .ok_or_else(|| ApiError::not_found("Participant not found"))?;

    let related_draws: Vec<DrawRecordData> = state
        .db
        .get_draw_history()
        .await
        .map_err(ApiError::from)?
        .into_iter()
        .filter(|d| d.participant_id == id)
        .collect();
    if !related_draws.is_empty() {
        return Err(ApiError::conflict(format!(
            "Cannot delete Bib {} ({}) because {} historical draw/winner record(s) reference this participant.",
            prev.bib_number,
            prev.full_name,
            related_draws.len()
        )));
    }

    let ok = state
        .db
        .delete_participant(&id)
        .await
        .map_err(|e| match e {
            DbError::ForeignKey(_) | DbError::Conflict(_) => ApiError::conflict(
                "Cannot delete participant referenced by historical draw records.",
            ),
            other => ApiError::from(other),
        })?;
    if !ok {
        return Err(ApiError::not_found("Participant not found"));
    }

    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_DELETE_PARTICIPANT",
            "participant",
            Some(&id),
            &format!(
                "Super Admin deleted Bib {} ({})",
                prev.bib_number, prev.full_name
            ),
            serde_json::to_string(&prev).ok().as_deref(),
            None,
            "success",
            &actor,
        )
        .await;
    state.hub.emit(
        "participant.updated",
        Some(&user.username),
        json!({ "action": "deleted", "participant_id": id }),
    );
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
struct AdminBatchImportBody {
    participants: Vec<ParticipantInput>,
    #[serde(default)]
    on_duplicate_update: bool,
}

async fn admin_batch_import_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<AdminBatchImportBody>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let res = state
        .db
        .batch_import_participants(body.participants, body.on_duplicate_update)
        .await
        .map_err(ApiError::from)?;
    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_BATCH_IMPORT",
            "participant",
            None,
            &format!(
                "Super Admin batch import: {} added, {} updated, {} skipped, {} errors",
                res.imported_count, res.updated_count, res.skipped_count, res.error_count
            ),
            None,
            serde_json::to_string(&res).ok().as_deref(),
            "success",
            &actor,
        )
        .await;
    state.hub.emit(
        "participant.updated",
        Some(&user.username),
        json!({ "action": "batch_import", "result": res }),
    );
    Ok(Json(serde_json::to_value(res).map_err(ApiError::internal)?))
}

async fn admin_get_draws_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;
    let sessions = state
        .db
        .admin_get_draw_sessions()
        .await
        .map_err(ApiError::from)?;
    let total_draws: usize = sessions.iter().map(|s| s.draws.len()).sum();
    Ok(Json(
        json!({ "sessions": sessions, "total_draws": total_draws }),
    ))
}

#[derive(Deserialize)]
struct CorrectWinnerBody {
    action: String, // "confirm_pending" | "invalidate_or_revoke"
    reason: String,
}

async fn admin_correct_winner_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<CorrectWinnerBody>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let (_before, after) = state
        .db
        .admin_correct_winner(&id, &body.action, &body.reason, &actor)
        .await
        .map_err(ApiError::from)?;

    let prizes = state.db.get_prizes().await.unwrap_or_default();
    if after.draw_status == "confirmed" {
        state.hub.emit(
            "winner.confirmed",
            Some(&user.username),
            json!({ "draw_id": id, "draw": after }),
        );
    } else {
        state.hub.emit(
            "winner.invalidated",
            Some(&user.username),
            json!({ "draw_id": id, "reason": body.reason, "draw": after }),
        );
    }
    state.hub.emit(
        "prize.updated",
        Some(&user.username),
        json!({ "action": "stock_changed", "prizes": prizes }),
    );
    state.hub.emit(
        "draw.completed",
        Some(&user.username),
        json!({ "draw_id": id, "status": after.draw_status, "draw": after }),
    );

    Ok(Json(json!({ "ok": true, "draw": after })))
}

async fn admin_get_winners_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let winners = state.db.get_draw_history().await.map_err(ApiError::from)?;
    let prizes = state.db.admin_get_prizes().await.map_err(ApiError::from)?;
    let receipts = state.db.get_receipts().await.map_err(ApiError::from)?;
    Ok(Json(json!({
        "winners": winners,
        "prizes": prizes,
        "receipts": receipts,
    })))
}

async fn admin_database_monitor_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;
    let report = state
        .db
        .admin_get_database_monitor()
        .await
        .map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(report).map_err(ApiError::internal)?,
    ))
}

async fn admin_database_backup_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;
    let snap = state
        .db
        .create_backup("admin_manual")
        .await
        .map_err(ApiError::from)?;
    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_CREATE_BACKUP",
            "system",
            Some(&snap.id),
            &format!("Super Admin created database backup {}", snap.file_name),
            None,
            serde_json::to_string(&json!({
                "file_name": snap.file_name,
                "size_bytes": snap.size_bytes
            }))
            .ok()
            .as_deref(),
            "success",
            &actor,
        )
        .await;
    Ok(Json(
        serde_json::to_value(snap).map_err(ApiError::internal)?,
    ))
}

#[derive(Deserialize)]
struct AdminAuditQuery {
    action: Option<String>,
    entity_type: Option<String>,
    search: Option<String>,
    #[serde(default = "default_admin_audit_limit")]
    limit: usize,
    #[serde(default)]
    offset: usize,
}

fn default_admin_audit_limit() -> usize {
    200
}

async fn admin_get_audit_logs_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(q): Query<AdminAuditQuery>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;
    let logs = state
        .db
        .admin_get_audit_logs(
            q.action.as_deref(),
            q.entity_type.as_deref(),
            q.search.as_deref(),
            q.limit,
            q.offset,
        )
        .await
        .map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(logs).map_err(ApiError::internal)?,
    ))
}

async fn admin_get_settings_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;
    let settings = state.db.get_settings().await.map_err(ApiError::from)?;
    Ok(Json(json!({
        "settings": settings,
        "runtime": {
            "bind_host": state.bind_host,
            "port": state.port,
            "urls": build_lan_urls(state.port),
            "started_at": state.started_at,
            "uptime_seconds": state.started_instant.elapsed().as_secs(),
            "connected_clients_count": state.hub.list_clients().len(),
        }
    })))
}

async fn admin_update_settings_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(settings): Json<DrawSettingsRecord>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;

    let prev = state.db.get_settings().await.ok();
    let ok = state
        .db
        .update_settings(settings.clone())
        .await
        .map_err(ApiError::from)?;
    let _ = state
        .db
        .record_audit_log_full(
            "ADMIN_UPDATE_SETTINGS",
            "settings",
            Some("default"),
            "Super Admin updated system & draw configuration",
            prev.as_ref()
                .and_then(|p| serde_json::to_string(p).ok())
                .as_deref(),
            serde_json::to_string(&settings).ok().as_deref(),
            "success",
            &actor,
        )
        .await;
    state.hub.emit(
        "settings.updated",
        Some(&user.username),
        json!({ "settings": settings }),
    );
    Ok(Json(json!({ "ok": ok, "settings": settings })))
}

async fn admin_test_reset_preview_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(req): Json<TestResetRequest>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;
    let preview = state
        .db
        .admin_preview_test_reset(&req)
        .await
        .map_err(map_conflict_or_bad)?;
    Ok(Json(
        serde_json::to_value(preview).map_err(ApiError::internal)?,
    ))
}

async fn admin_test_reset_execute_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(req): Json<TestResetRequest>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["SUPER_ADMIN"])?;
    let result = state
        .db
        .admin_execute_test_reset(&req, &actor)
        .await
        .map_err(map_conflict_or_bad)?;

    state.hub.emit(
        "participant.updated",
        Some(&user.username),
        json!({
            "action": "admin_test_reset",
            "deleted_participants": result.deleted_participants
        }),
    );
    if result.deleted_draws > 0 {
        let prizes = state.db.get_prizes().await.unwrap_or_default();
        state.hub.emit(
            "prize.updated",
            Some(&user.username),
            json!({ "action": "stock_restored", "prizes": prizes }),
        );
        state.hub.emit(
            "winner.invalidated",
            Some(&user.username),
            json!({
                "action": "admin_test_reset",
                "deleted_draws": result.deleted_draws,
                "deleted_receipts": result.deleted_receipts
            }),
        );
    }
    if result.stage_state_reset {
        if let Ok(Some(st)) = state.db.get_stage_state().await {
            if let Ok(payload) = serde_json::from_str::<Value>(&st.payload_json) {
                state.hub.emit(
                    "stage.state_updated",
                    Some(&user.username),
                    json!({
                        "payload": payload,
                        "revision": st.revision,
                        "updated_at": st.updated_at,
                    }),
                );
            }
        }
    }

    Ok(Json(
        serde_json::to_value(result).map_err(ApiError::internal)?,
    ))
}
