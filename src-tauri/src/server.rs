use axum::{
    body::Body,
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        ConnectInfo, Path as AxumPath, Query, State,
    },
    http::{header, HeaderMap, HeaderValue, Method, StatusCode, Uri},
    response::{IntoResponse, Response},
    routing::{get, patch, post, put},
    Json, Router,
};
use chrono::Utc;
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::watch;
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

use crate::auth_token::{TokenClaims, TokenSigner};
use crate::db::{
    ActorContext, BackupRecord, Database, DbError, DrawRecordData, DrawSettingsRecord,
    ParticipantInput, PrizeInput, PrizeReceiptInput, UserInput, UserRecord,
};
use crate::events::{ConnectedClientInfo, EventHub};

pub type EmbeddedAssetResolver = Arc<dyn Fn(&str) -> Option<(Vec<u8>, String)> + Send + Sync>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerRuntimeConfig {
    pub mode: String,       // "host" | "client"
    pub bind_host: String,  // e.g. "0.0.0.0"
    pub port: u16,          // e.g. 8787
    pub remote_url: String, // Used when mode == "client"
    pub backup_interval_secs: u64,
}

impl Default for ServerRuntimeConfig {
    fn default() -> Self {
        Self {
            mode: "host".to_string(),
            bind_host: "0.0.0.0".to_string(),
            port: 8787,
            remote_url: String::new(),
            backup_interval_secs: 600,
        }
    }
}

#[derive(Clone, Default)]
pub struct AuthRateLimiter {
    failures: Arc<Mutex<HashMap<String, Vec<Instant>>>>,
}

impl AuthRateLimiter {
    const WINDOW: Duration = Duration::from_secs(600);
    const ACCOUNT_THRESHOLD: usize = 5;
    const IP_THRESHOLD: usize = 25;

    fn prune_and_count(entries: &mut Vec<Instant>, now: Instant) -> usize {
        entries.retain(|ts| now.duration_since(*ts) < Self::WINDOW);
        entries.len()
    }

    pub fn check_blocked(&self, username: &str, ip: &str) -> Option<u64> {
        let now = Instant::now();
        let account_key = format!("acct:{}|{}", username.trim().to_lowercase(), ip);
        let ip_key = format!("ip:{}", ip);
        let mut map = self.failures.lock().unwrap();

        if let Some(list) = map.get_mut(&account_key) {
            let cnt = Self::prune_and_count(list, now);
            if cnt >= Self::ACCOUNT_THRESHOLD {
                if let Some(oldest) = list.first() {
                    let rem = Self::WINDOW
                        .saturating_sub(now.duration_since(*oldest))
                        .as_secs()
                        .max(1);
                    return Some(rem);
                }
            }
        }
        if let Some(list) = map.get_mut(&ip_key) {
            let cnt = Self::prune_and_count(list, now);
            if cnt >= Self::IP_THRESHOLD {
                if let Some(oldest) = list.first() {
                    let rem = Self::WINDOW
                        .saturating_sub(now.duration_since(*oldest))
                        .as_secs()
                        .max(1);
                    return Some(rem);
                }
            }
        }
        None
    }

    pub fn record_failure(&self, username: &str, ip: &str) {
        let now = Instant::now();
        let account_key = format!("acct:{}|{}", username.trim().to_lowercase(), ip);
        let ip_key = format!("ip:{}", ip);
        let mut map = self.failures.lock().unwrap();
        let acct_list = map.entry(account_key).or_default();
        Self::prune_and_count(acct_list, now);
        acct_list.push(now);

        let ip_list = map.entry(ip_key).or_default();
        Self::prune_and_count(ip_list, now);
        ip_list.push(now);
    }

    pub fn clear_account_failures(&self, username: &str, ip: &str) {
        let account_key = format!("acct:{}|{}", username.trim().to_lowercase(), ip);
        let mut map = self.failures.lock().unwrap();
        map.remove(&account_key);
    }
}

#[derive(Clone)]
pub struct ServerState {
    pub db: Arc<Database>,
    pub signer: Arc<TokenSigner>,
    pub hub: Arc<EventHub>,
    pub rate_limiter: AuthRateLimiter,
    pub started_at: String,
    pub started_instant: std::time::Instant,
    pub bind_host: String,
    pub port: u16,
    pub static_dir: Option<PathBuf>,
    pub embedded_resolver: Option<EmbeddedAssetResolver>,
}

pub struct RunningServerHandle {
    pub local_addr: SocketAddr,
    pub lan_ips: Vec<String>,
    pub shutdown_tx: watch::Sender<bool>,
    pub hub: Arc<EventHub>,
}

impl RunningServerHandle {
    pub fn shutdown(&self) {
        let _ = self.shutdown_tx.send(true);
    }
}

#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub message: String,
}

impl ApiError {
    pub(crate) fn bad_request(msg: impl std::fmt::Display) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            message: msg.to_string(),
        }
    }
    pub(crate) fn unauthorized(msg: impl std::fmt::Display) -> Self {
        Self {
            status: StatusCode::UNAUTHORIZED,
            message: msg.to_string(),
        }
    }
    pub(crate) fn forbidden(msg: impl std::fmt::Display) -> Self {
        Self {
            status: StatusCode::FORBIDDEN,
            message: msg.to_string(),
        }
    }
    pub(crate) fn not_found(msg: impl std::fmt::Display) -> Self {
        Self {
            status: StatusCode::NOT_FOUND,
            message: msg.to_string(),
        }
    }
    pub(crate) fn conflict(msg: impl std::fmt::Display) -> Self {
        Self {
            status: StatusCode::CONFLICT,
            message: msg.to_string(),
        }
    }
    pub(crate) fn too_many_requests(msg: impl std::fmt::Display) -> Self {
        Self {
            status: StatusCode::TOO_MANY_REQUESTS,
            message: msg.to_string(),
        }
    }
    pub(crate) fn internal(msg: impl std::fmt::Display) -> Self {
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            message: msg.to_string(),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.status,
            Json(json!({
                "error": self.message,
                "status": self.status.as_u16()
            })),
        )
            .into_response()
    }
}

impl From<DbError> for ApiError {
    fn from(err: DbError) -> Self {
        match err {
            DbError::Conflict(m) | DbError::ForeignKey(m) => ApiError::conflict(m),
            DbError::NotFound(m) => ApiError::not_found(m),
            DbError::Validation(m) => ApiError::bad_request(m),
            DbError::Config(m)
            | DbError::Database(m)
            | DbError::TransientLock(m)
            | DbError::Internal(m) => ApiError::internal(m),
        }
    }
}

pub fn discover_lan_ips() -> Vec<String> {
    let mut ips: Vec<String> = Vec::new();
    if let Ok(ifaces) = local_ip_address::list_afinet_netifas() {
        for (_name, ip) in ifaces {
            if let IpAddr::V4(v4) = ip {
                if !v4.is_loopback() && !v4.is_link_local() {
                    let s = v4.to_string();
                    if !ips.contains(&s) {
                        ips.push(s);
                    }
                }
            }
        }
    }
    // Fallback UDP route probe (no packets leave host)
    if ips.is_empty() {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect("192.0.2.1:80").is_ok() {
                if let Ok(addr) = sock.local_addr() {
                    if let IpAddr::V4(v4) = addr.ip() {
                        if !v4.is_loopback() {
                            ips.push(v4.to_string());
                        }
                    }
                }
            }
        }
    }
    ips
}

pub(crate) fn build_lan_urls(port: u16) -> Vec<String> {
    let mut urls = Vec::new();
    for ip in discover_lan_ips() {
        urls.push(format!("http://{}:{}", ip, port));
    }
    urls.push(format!("http://127.0.0.1:{}", port));
    urls
}

fn client_ip_string(addr: &SocketAddr, headers: &HeaderMap) -> String {
    if let Some(fwd) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
        if let Some(first) = fwd.split(',').next() {
            let trimmed = first.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
    }
    addr.ip().to_string()
}

fn extract_bearer_token(headers: &HeaderMap) -> Option<String> {
    let auth = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let trimmed = auth.trim();
    if trimmed.len() > 7 && trimmed[..7].eq_ignore_ascii_case("bearer ") {
        Some(trimmed[7..].trim().to_string())
    } else {
        None
    }
}

pub(crate) async fn authenticate_request(
    state: &ServerState,
    headers: &HeaderMap,
    addr: &SocketAddr,
) -> Result<(UserRecord, TokenClaims, ActorContext), ApiError> {
    authenticate_request_inner(state, headers, addr, false).await
}

pub(crate) async fn authenticate_request_allowing_pwd_reset(
    state: &ServerState,
    headers: &HeaderMap,
    addr: &SocketAddr,
) -> Result<(UserRecord, TokenClaims, ActorContext), ApiError> {
    authenticate_request_inner(state, headers, addr, true).await
}

async fn authenticate_request_inner(
    state: &ServerState,
    headers: &HeaderMap,
    addr: &SocketAddr,
    allow_pwd_reset: bool,
) -> Result<(UserRecord, TokenClaims, ActorContext), ApiError> {
    let token = extract_bearer_token(headers)
        .ok_or_else(|| ApiError::unauthorized("Authentication required. Provide Bearer token."))?;
    let claims = state
        .signer
        .verify(&token)
        .map_err(ApiError::unauthorized)?;

    let user = state
        .db
        .get_user_by_id(&claims.sub)
        .await
        .map_err(ApiError::from)?
        .ok_or_else(|| ApiError::unauthorized("Account no longer exists"))?;

    if !user.is_active {
        return Err(ApiError::forbidden(
            "This account has been deactivated. Contact your administrator.",
        ));
    }

    if claims.ver != user.token_version {
        return Err(ApiError::unauthorized(
            "Your session has been revoked or superseded. Please sign in again.",
        ));
    }

    if let Some(ref sid) = claims.sid {
        let valid = state
            .db
            .is_session_valid(sid)
            .await
            .map_err(ApiError::from)?;
        if !valid {
            return Err(ApiError::unauthorized(
                "Session has expired or been revoked. Please sign in again.",
            ));
        }
    }

    if !allow_pwd_reset && user.must_change_password {
        return Err(ApiError::forbidden(
            "Temporary password rotation required before accessing application resources.",
        ));
    }

    let actor = ActorContext {
        username: Some(user.username.clone()),
        role: Some(user.role.clone()),
        client_ip: Some(client_ip_string(addr, headers)),
    };

    Ok((user, claims, actor))
}

pub(crate) fn require_roles(user: &UserRecord, allowed: &[&str]) -> Result<(), ApiError> {
    if allowed.iter().any(|r| *r == user.role) {
        Ok(())
    } else {
        Err(ApiError::forbidden(format!(
            "Role '{}' does not have permission for this operation (requires one of: {}).",
            user.role,
            allowed.join(", ")
        )))
    }
}

fn idempotency_key(headers: &HeaderMap) -> Option<String> {
    headers
        .get("x-idempotency-key")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

async fn check_idempotency(
    state: &ServerState,
    headers: &HeaderMap,
    method: &str,
    path: &str,
) -> Result<Option<Response>, ApiError> {
    if let Some(key) = idempotency_key(headers) {
        if let Some((status_u16, body_json)) = state
            .db
            .get_idempotency(&key, method, path)
            .await
            .map_err(ApiError::from)?
        {
            let status = StatusCode::from_u16(status_u16).unwrap_or(StatusCode::OK);
            let parsed: Value = serde_json::from_str(&body_json).unwrap_or(json!({ "ok": true }));
            return Ok(Some((status, Json(parsed)).into_response()));
        }
    }
    Ok(None)
}

async fn store_idempotency_json(
    state: &ServerState,
    headers: &HeaderMap,
    method: &str,
    path: &str,
    actor: Option<&str>,
    status: StatusCode,
    payload: &Value,
) {
    if let Some(key) = idempotency_key(headers) {
        if let Ok(json_str) = serde_json::to_string(payload) {
            let _ = state
                .db
                .store_idempotency(&key, method, path, actor, status.as_u16(), &json_str)
                .await;
        }
    }
}

pub fn build_router(state: ServerState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers(Any);

    Router::new()
        // Health & LAN info
        .route("/api/health", get(health_handler))
        .route("/api/network-info", get(network_info_handler))
        // Authentication
        .route("/api/auth/login", post(auth_login_handler))
        .route("/api/auth/me", get(auth_me_handler))
        .route("/api/auth/logout", post(auth_logout_handler))
        .route("/api/auth/change-password", post(change_password_handler))
        // Public Stage Read-Only Feeds
        .route(
            "/api/stage/state",
            get(get_stage_state_handler).post(set_stage_state_handler),
        )
        .route("/api/stage/public-data", get(get_stage_public_data_handler))
        .route("/api/prizes/active", get(get_active_prizes_handler))
        .route("/api/prize-tiers", get(get_prize_tiers_handler))
        // Participants (CRM Operator only)
        .route(
            "/api/participants",
            get(get_participants_handler)
                .post(insert_participant_handler)
                .delete(clear_participants_handler),
        )
        .route(
            "/api/participants/stats",
            get(get_participant_stats_handler),
        )
        .route("/api/participants/categories", get(get_categories_handler))
        .route("/api/participants/batch-import", post(batch_import_handler))
        .route(
            "/api/participants/{id}",
            put(update_participant_handler).delete(delete_participant_handler),
        )
        .route(
            "/api/participants/{id}/eligibility",
            patch(set_participant_eligibility_handler),
        )
        // Prizes
        .route(
            "/api/prizes",
            get(get_prizes_handler).post(insert_prize_handler),
        )
        .route("/api/prizes/reorder", post(reorder_prizes_handler))
        .route(
            "/api/prizes/{id}",
            put(update_prize_handler).delete(delete_prize_handler),
        )
        // Draws & Calling
        .route("/api/draws", get(get_draws_handler))
        .route("/api/draws/execute", post(execute_draw_handler))
        .route("/api/draws/{id}/confirm", post(confirm_winner_handler))
        .route(
            "/api/draws/{id}/invalidate",
            post(invalidate_winner_handler),
        )
        .route(
            "/api/draws/{id}/call-status",
            patch(update_call_status_handler),
        )
        // Receipts
        .route(
            "/api/receipts",
            get(get_receipts_handler).post(create_receipt_handler),
        )
        .route("/api/receipts/{id}", patch(update_receipt_handler))
        // Settings
        .route(
            "/api/settings",
            get(get_settings_handler).put(update_settings_handler),
        )
        // Users (CRM Operator only)
        .route(
            "/api/users",
            get(get_users_handler).post(create_user_handler),
        )
        .route(
            "/api/users/{id}",
            put(update_user_handler).delete(delete_user_handler),
        )
        // Audit, Backups, Integrity (CRM Operator only)
        .route("/api/audit-logs", get(get_audit_logs_handler))
        .route(
            "/api/backups",
            get(list_backups_handler).post(create_backup_handler),
        )
        .route("/api/system/integrity", get(verify_integrity_handler))
        // Restricted Super Admin API (/api/admin/* — SUPER_ADMIN RBAC required)
        .merge(crate::admin_routes::admin_routes())
        // WebSocket
        .route("/ws", get(ws_handler))
        // Frontend static assets / SPA fallback
        .fallback(static_or_spa_handler)
        .layer(cors)
        .with_state(state)
}

pub async fn start_server(
    db: Arc<Database>,
    signer: Arc<TokenSigner>,
    hub: Arc<EventHub>,
    config: ServerRuntimeConfig,
    static_dir: Option<PathBuf>,
    embedded_resolver: Option<EmbeddedAssetResolver>,
) -> Result<RunningServerHandle, String> {
    let bind_addr_str = format!("{}:{}", config.bind_host, config.port);
    let listener = tokio::net::TcpListener::bind(&bind_addr_str)
        .await
        .map_err(|e| format!("Failed to bind Central Server to {}: {}", bind_addr_str, e))?;
    let local_addr = listener.local_addr().map_err(|e| e.to_string())?;
    let actual_port = local_addr.port();

    let (shutdown_tx, mut shutdown_rx) = watch::channel(false);

    // Prune expired idempotency records on startup and take initial startup backup cleanly
    let _ = db.prune_expired_idempotency(24).await;
    if db.backup_dir.is_some() {
        let _ = db.create_backup("startup").await;
    }

    // Background periodic backup + idempotency maintenance task
    if db.backup_dir.is_some() && config.backup_interval_secs >= 30 {
        let backup_db = Arc::clone(&db);
        let interval_secs = config.backup_interval_secs;
        let mut b_shutdown = shutdown_tx.subscribe();
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(std::time::Duration::from_secs(interval_secs));
            ticker.tick().await; // skip immediate tick (already backed up on startup)
            loop {
                tokio::select! {
                    _ = ticker.tick() => {
                        let _ = backup_db.create_backup("auto").await;
                        let _ = backup_db.prune_expired_idempotency(24).await;
                    }
                    _ = b_shutdown.changed() => {
                        if *b_shutdown.borrow() {
                            break;
                        }
                    }
                }
            }
        });
    }

    let state = ServerState {
        db,
        signer,
        hub: Arc::clone(&hub),
        rate_limiter: AuthRateLimiter::default(),
        started_at: Utc::now().to_rfc3339(),
        started_instant: std::time::Instant::now(),
        bind_host: config.bind_host.clone(),
        port: actual_port,
        static_dir,
        embedded_resolver,
    };

    let app = build_router(state).into_make_service_with_connect_info::<SocketAddr>();
    tokio::spawn(async move {
        let server = axum::serve(listener, app).with_graceful_shutdown(async move {
            loop {
                if *shutdown_rx.borrow() {
                    break;
                }
                if shutdown_rx.changed().await.is_err() {
                    break;
                }
            }
        });
        if let Err(err) = server.await {
            log::error!("Central Server exited with error: {}", err);
        }
    });

    Ok(RunningServerHandle {
        local_addr,
        lan_ips: discover_lan_ips(),
        shutdown_tx,
        hub,
    })
}

// =========================================================================
// HANDLERS
// =========================================================================

async fn health_handler(State(state): State<ServerState>) -> Result<Json<Value>, ApiError> {
    let integrity = state.db.verify_integrity().await.map_err(ApiError::from)?;
    let clients = state.hub.list_clients();
    let backups = state.db.list_backups().await.unwrap_or_default();
    let latest_backup = backups.first().cloned();
    Ok(Json(json!({
        "status": if integrity.ok { "ok" } else { "degraded" },
        "server_time": Utc::now().to_rfc3339(),
        "started_at": state.started_at,
        "uptime_seconds": state.started_instant.elapsed().as_secs(),
        "bind_host": state.bind_host,
        "port": state.port,
        "lan_ips": discover_lan_ips(),
        "urls": build_lan_urls(state.port),
        "revision": state.hub.current_revision(),
        "connected_clients": clients,
        "connected_clients_count": clients.len(),
        "database": {
            "ok": integrity.ok,
            "integrity_check": integrity.integrity_check,
            "foreign_key_violations": integrity.foreign_key_violations,
            "schema_version": integrity.schema_version,
            "participants_count": integrity.participants_count,
            "prizes_count": integrity.prizes_count,
            "draws_count": integrity.draws_count,
            "receipts_count": integrity.receipts_count,
        },
        "latest_backup": latest_backup,
    })))
}

async fn network_info_handler(State(state): State<ServerState>) -> Json<Value> {
    Json(json!({
        "bind_host": state.bind_host,
        "port": state.port,
        "lan_ips": discover_lan_ips(),
        "urls": build_lan_urls(state.port),
    }))
}

#[derive(Deserialize)]
struct LoginPayload {
    username: String,
    password: String,
    #[serde(default)]
    device_name: Option<String>,
}

async fn auth_login_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(payload): Json<LoginPayload>,
) -> Result<Json<Value>, ApiError> {
    let ip = client_ip_string(&addr, &headers);
    let clean_username = payload.username.trim().to_string();

    if let Some(retry_secs) = state.rate_limiter.check_blocked(&clean_username, &ip) {
        let failed_actor = ActorContext {
            username: Some(clean_username.clone()),
            role: None,
            client_ip: Some(ip.clone()),
        };
        let _ = state
            .db
            .record_audit_log_full(
                "AUTH_RATE_LIMITED",
                "auth",
                None,
                &format!(
                    "Login throttled for '{}' from {} ({}s remaining)",
                    clean_username, ip, retry_secs
                ),
                None,
                None,
                "denied",
                &failed_actor,
            )
            .await;
        return Err(ApiError::too_many_requests(format!(
            "Too many failed login attempts. Please wait {} seconds before trying again.",
            retry_secs
        )));
    }

    let user = match state
        .db
        .auth_login(&clean_username, &payload.password)
        .await
    {
        Ok(u) => u,
        Err(err) => {
            let err_msg = err.to_string();
            state.rate_limiter.record_failure(&clean_username, &ip);
            let failed_actor = ActorContext {
                username: if clean_username.is_empty() {
                    None
                } else {
                    Some(clean_username.clone())
                },
                role: None,
                client_ip: Some(ip.clone()),
            };
            let _ = state
                .db
                .record_audit_log_full(
                    "USER_LOGIN_FAILED",
                    "auth",
                    None,
                    &format!(
                        "Failed sign-in attempt for '{}' from {}: {}",
                        clean_username, ip, err_msg
                    ),
                    None,
                    None,
                    "failed",
                    &failed_actor,
                )
                .await;
            if err_msg.contains("deactivated") {
                return Err(ApiError::forbidden(err_msg));
            }
            return Err(ApiError::unauthorized(err_msg));
        }
    };

    state
        .rate_limiter
        .clear_account_failures(&user.username, &ip);

    let ttl_secs: i64 = if user.role == "SUPER_ADMIN" {
        60 * 60 * 8
    } else {
        60 * 60 * 24 * 7
    };
    let device_name = payload.device_name.or_else(|| {
        headers
            .get("user-agent")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.chars().take(64).collect())
    });
    let session = state
        .db
        .create_user_session(&user, &ip, device_name.as_deref(), ttl_secs)
        .await
        .map_err(ApiError::from)?;

    let token = state
        .signer
        .sign_user_session(
            &user.id,
            &user.username,
            &user.full_name,
            &user.role,
            Some(&session.id),
            user.token_version,
            user.must_change_password,
            Some(ttl_secs),
        )
        .map_err(ApiError::internal)?;

    let actor = ActorContext {
        username: Some(user.username.clone()),
        role: Some(user.role.clone()),
        client_ip: Some(ip),
    };
    let action_name = if user.role == "SUPER_ADMIN" {
        "ADMIN_LOGIN"
    } else {
        "USER_LOGIN"
    };
    let _ = state
        .db
        .record_audit_log(
            action_name,
            "auth",
            Some(&user.id),
            &format!("Authenticated '{}' ({})", user.username, user.role),
            &actor,
        )
        .await;

    Ok(Json(json!({
        "user": user,
        "token": token,
        "session_id": session.id,
        "login_at": Utc::now().to_rfc3339(),
    })))
}

async fn auth_me_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _claims, _actor) =
        authenticate_request_allowing_pwd_reset(&state, &headers, &addr).await?;
    Ok(Json(json!({ "user": user })))
}

async fn auth_logout_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    if let Ok((user, claims, actor)) =
        authenticate_request_allowing_pwd_reset(&state, &headers, &addr).await
    {
        if let Some(ref sid) = claims.sid {
            let _ = state.db.revoke_single_session(sid, &user.username).await;
        }
        let _ = state
            .db
            .record_audit_log(
                "USER_LOGOUT",
                "auth",
                Some(&user.id),
                &format!("Signed out '{}' ({})", user.username, user.role),
                &actor,
            )
            .await;
    }
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
struct ChangePasswordBody {
    current_password: String,
    new_password: String,
}

async fn change_password_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<ChangePasswordBody>,
) -> Result<Json<Value>, ApiError> {
    let (user, _claims, actor) =
        authenticate_request_allowing_pwd_reset(&state, &headers, &addr).await?;
    let ip = client_ip_string(&addr, &headers);
    let updated_user = state
        .db
        .change_own_password(&user.id, &body.current_password, &body.new_password)
        .await
        .map_err(ApiError::from)?;

    let ttl_secs: i64 = if updated_user.role == "SUPER_ADMIN" {
        60 * 60 * 8
    } else {
        60 * 60 * 24 * 7
    };
    let session = state
        .db
        .create_user_session(&updated_user, &ip, None, ttl_secs)
        .await
        .map_err(ApiError::from)?;
    let token = state
        .signer
        .sign_user_session(
            &updated_user.id,
            &updated_user.username,
            &updated_user.full_name,
            &updated_user.role,
            Some(&session.id),
            updated_user.token_version,
            false,
            Some(ttl_secs),
        )
        .map_err(ApiError::internal)?;

    let _ = state
        .db
        .record_audit_log(
            "PASSWORD_CHANGED",
            "user",
            Some(&updated_user.id),
            &format!(
                "Account '{}' completed password update/rotation",
                updated_user.username
            ),
            &actor,
        )
        .await;
    state.hub.emit(
        "users.updated",
        Some(&updated_user.username),
        json!({ "action": "password_changed", "user_id": updated_user.id }),
    );

    Ok(Json(json!({
        "ok": true,
        "user": updated_user,
        "token": token,
    })))
}

async fn get_stage_state_handler(
    State(state): State<ServerState>,
) -> Result<Json<Value>, ApiError> {
    let rec = state.db.get_stage_state().await.map_err(ApiError::from)?;
    match rec {
        Some(r) => {
            let payload: Value = serde_json::from_str(&r.payload_json).unwrap_or(Value::Null);
            Ok(Json(json!({
                "payload": payload,
                "revision": r.revision,
                "updated_at": r.updated_at,
            })))
        }
        None => Ok(Json(json!({
            "payload": Value::Null,
            "revision": 0,
            "updated_at": Value::Null,
        }))),
    }
}

async fn set_stage_state_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let (user, _claims, _actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;

    let payload = body.get("payload").cloned().unwrap_or(body);
    let serialized = serde_json::to_string(&payload).map_err(ApiError::bad_request)?;
    let saved = state
        .db
        .set_stage_state(&serialized)
        .await
        .map_err(ApiError::from)?;

    state.hub.emit(
        "stage.state_updated",
        Some(&user.username),
        json!({
            "payload": payload,
            "revision": saved.revision,
            "updated_at": saved.updated_at,
        }),
    );

    Ok(Json(json!({
        "ok": true,
        "revision": saved.revision,
        "updated_at": saved.updated_at,
    })))
}

async fn get_stage_public_data_handler(
    State(state): State<ServerState>,
) -> Result<Json<Value>, ApiError> {
    let data = state
        .db
        .get_stage_public_data()
        .await
        .map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(data).map_err(ApiError::internal)?,
    ))
}

#[derive(Deserialize)]
struct ParticipantsQuery {
    search: Option<String>,
    category: Option<String>,
    eligibility: Option<String>,
    limit: Option<usize>,
    offset: Option<usize>,
}

async fn get_participants_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(q): Query<ParticipantsQuery>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    let rows = state
        .db
        .get_participants(q.search, q.category, q.eligibility, q.limit, q.offset)
        .await
        .map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(rows).map_err(ApiError::internal)?,
    ))
}

async fn get_participant_stats_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    let stats = state
        .db
        .get_participant_stats()
        .await
        .map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(stats).map_err(ApiError::internal)?,
    ))
}

async fn get_categories_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    let cats = state.db.get_categories().await.map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(cats).map_err(ApiError::internal)?,
    ))
}

async fn insert_participant_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<ParticipantInput>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    if let Some(cached) = check_idempotency(&state, &headers, "POST", "/api/participants").await? {
        return Ok(cached);
    }

    let created = state
        .db
        .insert_participant(input)
        .await
        .map_err(ApiError::from)?;
    let _ = state
        .db
        .record_audit_log(
            "CREATE_PARTICIPANT_API",
            "participant",
            Some(&created.id),
            &format!(
                "Added participant Bib {} ({})",
                created.bib_number, created.full_name
            ),
            &actor,
        )
        .await;

    let val = serde_json::to_value(&created).map_err(ApiError::internal)?;
    store_idempotency_json(
        &state,
        &headers,
        "POST",
        "/api/participants",
        Some(&user.username),
        StatusCode::CREATED,
        &val,
    )
    .await;

    state.hub.emit(
        "participant.updated",
        Some(&user.username),
        json!({ "action": "created", "participant": created }),
    );
    Ok((StatusCode::CREATED, Json(val)).into_response())
}

async fn update_participant_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(input): Json<ParticipantInput>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    let ok = state
        .db
        .update_participant(&id, input.clone())
        .await
        .map_err(ApiError::from)?;
    if !ok {
        return Err(ApiError::not_found("Participant not found"));
    }
    let _ = state
        .db
        .record_audit_log(
            "UPDATE_PARTICIPANT",
            "participant",
            Some(&id),
            &format!(
                "Updated participant Bib {} ({})",
                input.bib_number, input.full_name
            ),
            &actor,
        )
        .await;
    state.hub.emit(
        "participant.updated",
        Some(&user.username),
        json!({ "action": "updated", "participant_id": id }),
    );
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
struct EligibilityBody {
    status: String,
}

async fn set_participant_eligibility_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<EligibilityBody>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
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
        .record_audit_log(
            "SET_PARTICIPANT_ELIGIBILITY",
            "participant",
            Some(&id),
            &format!("Set participant {} eligibility to '{}'", id, body.status),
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

async fn delete_participant_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    let ok = state
        .db
        .delete_participant(&id)
        .await
        .map_err(|e| match e {
            DbError::ForeignKey(_) | DbError::Conflict(_) => {
                ApiError::conflict("Cannot delete participant who has historical draw records.")
            }
            other => ApiError::from(other),
        })?;
    if !ok {
        return Err(ApiError::not_found("Participant not found"));
    }
    let _ = state
        .db
        .record_audit_log(
            "DELETE_PARTICIPANT",
            "participant",
            Some(&id),
            &format!("Deleted participant {}", id),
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
struct ClearParticipantsQuery {
    mode: Option<String>,
}

async fn clear_participants_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(q): Query<ClearParticipantsQuery>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;

    if q.mode.as_deref() == Some("unlinked") {
        let (deleted_count, preserved_linked_count) = state
            .db
            .clear_unlinked_participants()
            .await
            .map_err(ApiError::from)?;
        let _ = state
            .db
            .record_audit_log(
                "CLEAR_UNLINKED_PARTICIPANTS_API",
                "participant",
                None,
                &format!(
                    "Cleared {} unlinked participant(s); preserved {} draw-referenced participant(s)",
                    deleted_count, preserved_linked_count
                ),
                &actor,
            )
            .await;
        state.hub.emit(
            "participant.updated",
            Some(&user.username),
            json!({
                "action": "cleared_unlinked",
                "count": deleted_count,
                "preserved_linked_count": preserved_linked_count
            }),
        );
        return Ok(Json(json!({
            "deleted_count": deleted_count,
            "preserved_linked_count": preserved_linked_count,
            "mode": "unlinked"
        })));
    }

    let count = state
        .db
        .clear_all_participants()
        .await
        .map_err(|e| match e {
            DbError::ForeignKey(_) | DbError::Conflict(_) => {
                ApiError::conflict("Cannot clear participants referenced by historical draws.")
            }
            other => ApiError::from(other),
        })?;
    let _ = state
        .db
        .record_audit_log(
            "CLEAR_PARTICIPANTS_API",
            "participant",
            None,
            &format!("Cleared {} participants", count),
            &actor,
        )
        .await;
    state.hub.emit(
        "participant.updated",
        Some(&user.username),
        json!({ "action": "cleared", "count": count }),
    );
    Ok(Json(json!({ "deleted_count": count, "mode": "all" })))
}

#[derive(Deserialize)]
struct BatchImportBody {
    participants: Vec<ParticipantInput>,
    #[serde(default)]
    on_duplicate_update: bool,
}

async fn batch_import_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<BatchImportBody>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    if let Some(cached) =
        check_idempotency(&state, &headers, "POST", "/api/participants/batch-import").await?
    {
        return Ok(cached);
    }

    let res = state
        .db
        .batch_import_participants(body.participants, body.on_duplicate_update)
        .await
        .map_err(ApiError::from)?;
    let _ = state
        .db
        .record_audit_log(
            "BATCH_IMPORT_API",
            "participant",
            None,
            &format!(
                "Batch import: {} added, {} updated, {} skipped, {} errors",
                res.imported_count, res.updated_count, res.skipped_count, res.error_count
            ),
            &actor,
        )
        .await;

    let val = serde_json::to_value(&res).map_err(ApiError::internal)?;
    store_idempotency_json(
        &state,
        &headers,
        "POST",
        "/api/participants/batch-import",
        Some(&user.username),
        StatusCode::OK,
        &val,
    )
    .await;

    state.hub.emit(
        "participant.updated",
        Some(&user.username),
        json!({ "action": "batch_import", "result": res }),
    );
    Ok((StatusCode::OK, Json(val)).into_response())
}

async fn get_prizes_handler(State(state): State<ServerState>) -> Result<Json<Value>, ApiError> {
    let rows = state.db.get_prizes().await.map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(rows).map_err(ApiError::internal)?,
    ))
}

async fn get_prize_tiers_handler(State(state): State<ServerState>) -> Result<Json<Value>, ApiError> {
    let rows = state.db.get_prize_tiers().await.map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(rows).map_err(ApiError::internal)?,
    ))
}

async fn get_active_prizes_handler(
    State(state): State<ServerState>,
) -> Result<Json<Value>, ApiError> {
    let rows: Vec<_> = state
        .db
        .get_prizes()
        .await
        .map_err(ApiError::from)?
        .into_iter()
        .filter(|p| matches!(p.status.as_deref(), None | Some("active")))
        .collect();
    Ok(Json(
        serde_json::to_value(rows).map_err(ApiError::internal)?,
    ))
}

async fn insert_prize_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<PrizeInput>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    if let Some(cached) = check_idempotency(&state, &headers, "POST", "/api/prizes").await? {
        return Ok(cached);
    }

    let created = state.db.insert_prize(input).await.map_err(ApiError::from)?;
    let _ = state
        .db
        .record_audit_log(
            "CREATE_PRIZE_API",
            "prize",
            Some(&created.id),
            &format!(
                "Created prize '{}' (qty {})",
                created.name, created.quantity
            ),
            &actor,
        )
        .await;
    let val = serde_json::to_value(&created).map_err(ApiError::internal)?;
    store_idempotency_json(
        &state,
        &headers,
        "POST",
        "/api/prizes",
        Some(&user.username),
        StatusCode::CREATED,
        &val,
    )
    .await;

    let all_prizes = state.db.get_prizes().await.unwrap_or_default();
    state.hub.emit(
        "prize.updated",
        Some(&user.username),
        json!({ "action": "created", "prize": created, "prizes": all_prizes }),
    );
    Ok((StatusCode::CREATED, Json(val)).into_response())
}

async fn update_prize_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(input): Json<PrizeInput>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    let ok = state
        .db
        .update_prize(&id, input)
        .await
        .map_err(ApiError::from)?;
    if !ok {
        return Err(ApiError::not_found("Prize not found"));
    }
    let updated_prize = state.db.get_prize_by_id(&id).await.ok().flatten();
    let all_prizes = state.db.get_prizes().await.unwrap_or_default();
    let _ = state
        .db
        .record_audit_log(
            "UPDATE_PRIZE_API",
            "prize",
            Some(&id),
            &format!("Updated prize {}", id),
            &actor,
        )
        .await;
    state.hub.emit(
        "prize.updated",
        Some(&user.username),
        json!({ "action": "updated", "prize": updated_prize, "prizes": all_prizes }),
    );
    Ok(Json(json!({ "ok": true, "prize": updated_prize })))
}

async fn delete_prize_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;

    let before = state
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
        .record_audit_log(
            "DELETE_OR_ARCHIVE_PRIZE_API",
            "prize",
            Some(&id),
            &format!(
                "{} prize '{}' (preserved {} draws)",
                outcome, before.name, draws_count
            ),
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
        "prizeName": before.name,
        "preservedDrawsCount": draws_count,
    })))
}

#[derive(Deserialize)]
struct ReorderPrizesBody {
    ordered_ids: Vec<String>,
}

async fn reorder_prizes_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<ReorderPrizesBody>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    let prizes = state
        .db
        .reorder_prizes(body.ordered_ids)
        .await
        .map_err(ApiError::from)?;
    let _ = state
        .db
        .record_audit_log(
            "REORDER_PRIZES_API",
            "prize",
            None,
            "Reordered prize showcase list",
            &actor,
        )
        .await;
    state.hub.emit(
        "prize.updated",
        Some(&user.username),
        json!({ "action": "reordered", "prizes": prizes }),
    );
    Ok(Json(
        serde_json::to_value(prizes).map_err(ApiError::internal)?,
    ))
}

#[derive(Deserialize)]
struct DrawsQuery {
    scope: Option<String>,
}

async fn get_draws_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(q): Query<DrawsQuery>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(
        &user,
        &["crm_operator", "receipt_officer", "overview_viewer"],
    )?;

    let mut draws: Vec<DrawRecordData> =
        state.db.get_draw_history().await.map_err(ApiError::from)?;
    if user.role == "receipt_officer"
        || user.role == "overview_viewer"
        || q.scope.as_deref() == Some("receipt_eligible")
    {
        // Desk & Overview roles only inspect confirmed draws without pending unconfirmed draws
        draws.retain(|d| d.draw_status == "confirmed");
    }
    Ok(Json(
        serde_json::to_value(draws).map_err(ApiError::internal)?,
    ))
}

#[derive(Deserialize)]
struct ExecuteDrawBody {
    prize_id: String,
    #[serde(default = "default_one")]
    quantity: usize,
}

fn default_one() -> usize {
    1
}

async fn execute_draw_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<ExecuteDrawBody>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;

    if let Some(cached) = check_idempotency(&state, &headers, "POST", "/api/draws/execute").await? {
        return Ok(cached);
    }

    let qty = body.quantity.max(1);
    let results = state
        .db
        .execute_multi_draw(&body.prize_id, qty)
        .await
        .map_err(ApiError::from)?;

    let _ = state
        .db
        .record_audit_log(
            "EXECUTE_DRAW_API",
            "draw",
            results.first().map(|d| d.id.as_str()),
            &format!(
                "Executed draw for prize {} (count: {})",
                body.prize_id,
                results.len()
            ),
            &actor,
        )
        .await;

    let val = serde_json::to_value(&results).map_err(ApiError::internal)?;
    store_idempotency_json(
        &state,
        &headers,
        "POST",
        "/api/draws/execute",
        Some(&user.username),
        StatusCode::CREATED,
        &val,
    )
    .await;

    for d in &results {
        state
            .hub
            .emit("winner.created", Some(&user.username), json!({ "draw": d }));
    }
    state.hub.emit(
        "draw.completed",
        Some(&user.username),
        json!({ "prize_id": body.prize_id, "draws": results }),
    );

    Ok((StatusCode::CREATED, Json(val)).into_response())
}

async fn confirm_winner_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;

    let path = format!("/api/draws/{}/confirm", id);
    if let Some(cached) = check_idempotency(&state, &headers, "POST", &path).await? {
        return Ok(cached);
    }

    let ok = state.db.confirm_winner(&id).await.map_err(ApiError::from)?;
    let draw = state.db.get_draw_by_id(&id).await.ok().flatten();
    let _ = state
        .db
        .record_audit_log(
            "CONFIRM_WINNER_API",
            "draw",
            Some(&id),
            &format!("Confirmed winner draw {}", id),
            &actor,
        )
        .await;

    let payload = json!({ "ok": ok, "draw": draw });
    store_idempotency_json(
        &state,
        &headers,
        "POST",
        &path,
        Some(&user.username),
        StatusCode::OK,
        &payload,
    )
    .await;

    if ok {
        let prizes = state.db.get_prizes().await.unwrap_or_default();
        state.hub.emit(
            "winner.confirmed",
            Some(&user.username),
            json!({ "draw_id": id, "draw": draw }),
        );
        state.hub.emit(
            "prize.updated",
            Some(&user.username),
            json!({ "action": "stock_changed", "prizes": prizes }),
        );
        state.hub.emit(
            "draw.completed",
            Some(&user.username),
            json!({ "draw_id": id, "status": "confirmed", "draw": draw }),
        );
    }

    Ok((StatusCode::OK, Json(payload)).into_response())
}

#[derive(Deserialize)]
struct InvalidateBody {
    reason: String,
}

async fn invalidate_winner_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<InvalidateBody>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;

    let path = format!("/api/draws/{}/invalidate", id);
    if let Some(cached) = check_idempotency(&state, &headers, "POST", &path).await? {
        return Ok(cached);
    }

    let ok = state
        .db
        .invalidate_winner(&id, &body.reason)
        .await
        .map_err(ApiError::from)?;
    let draw = state.db.get_draw_by_id(&id).await.ok().flatten();
    let _ = state
        .db
        .record_audit_log(
            "INVALIDATE_WINNER_API",
            "draw",
            Some(&id),
            &format!("Invalidated draw {} - Reason: {}", id, body.reason),
            &actor,
        )
        .await;

    let payload = json!({ "ok": ok, "draw": draw });
    store_idempotency_json(
        &state,
        &headers,
        "POST",
        &path,
        Some(&user.username),
        StatusCode::OK,
        &payload,
    )
    .await;

    if ok {
        state.hub.emit(
            "winner.invalidated",
            Some(&user.username),
            json!({ "draw_id": id, "reason": body.reason, "draw": draw }),
        );
        state.hub.emit(
            "draw.completed",
            Some(&user.username),
            json!({ "draw_id": id, "status": "invalidated", "draw": draw }),
        );
    }

    Ok((StatusCode::OK, Json(payload)).into_response())
}

#[derive(Deserialize)]
struct CallStatusBody {
    status: String,
    notes: Option<String>,
    skip_reason: Option<String>,
}

async fn update_call_status_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<CallStatusBody>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;

    if !["pending_call", "called", "confirmed", "skipped"].contains(&body.status.as_str()) {
        return Err(ApiError::bad_request(format!(
            "Invalid call status '{}'",
            body.status
        )));
    }
    if body.status == "skipped"
        && body
            .skip_reason
            .as_deref()
            .map(|s| s.trim().is_empty())
            .unwrap_or(true)
    {
        return Err(ApiError::bad_request(
            "Alasan melewati pemenang (skip_reason) wajib diisi.",
        ));
    }

    let path = format!("/api/draws/{}/call-status", id);
    if let Some(cached) = check_idempotency(&state, &headers, "PATCH", &path).await? {
        return Ok(cached);
    }

    let prev = state.db.get_draw_by_id(&id).await.map_err(ApiError::from)?;
    if prev.is_none() {
        return Err(ApiError::not_found("Draw not found"));
    }

    let ok = state
        .db
        .update_winner_call_status(
            &id,
            &body.status,
            body.notes.clone(),
            body.skip_reason.clone(),
        )
        .await
        .map_err(ApiError::from)?;
    let updated = state.db.get_draw_by_id(&id).await.ok().flatten();

    let _ = state
        .db
        .record_audit_log(
            "UPDATE_CALL_STATUS_API",
            "draw",
            Some(&id),
            &format!(
                "Call status -> '{}' for draw {} ({})",
                body.status,
                id,
                body.skip_reason
                    .as_deref()
                    .or(body.notes.as_deref())
                    .unwrap_or("-")
            ),
            &actor,
        )
        .await;

    let payload = json!({ "ok": ok, "draw": updated });
    store_idempotency_json(
        &state,
        &headers,
        "PATCH",
        &path,
        Some(&user.username),
        StatusCode::OK,
        &payload,
    )
    .await;

    if ok {
        let evt_name = match body.status.as_str() {
            "called" => "winner.called",
            "confirmed" => "winner.confirmed",
            "skipped" => "winner.skipped",
            _ => "winner.called",
        };
        state.hub.emit(
            evt_name,
            Some(&user.username),
            json!({ "draw_id": id, "call_status": body.status, "draw": updated }),
        );
        if body.status == "skipped"
            || body.status == "confirmed"
            || prev.as_ref().map(|d| d.call_status.as_str()) == Some("skipped")
        {
            let prizes = state.db.get_prizes().await.unwrap_or_default();
            state.hub.emit(
                "prize.updated",
                Some(&user.username),
                json!({ "action": "stock_changed", "prizes": prizes }),
            );
        }
    }

    Ok((StatusCode::OK, Json(payload)).into_response())
}

async fn get_receipts_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator", "receipt_officer"])?;
    let rows = state.db.get_receipts().await.map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(rows).map_err(ApiError::internal)?,
    ))
}

async fn create_receipt_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<PrizeReceiptInput>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator", "receipt_officer"])?;

    if let Some(cached) = check_idempotency(&state, &headers, "POST", "/api/receipts").await? {
        return Ok(cached);
    }

    let created = state
        .db
        .create_receipt(input)
        .await
        .map_err(ApiError::from)?;

    let _ = state
        .db
        .record_audit_log(
            "CREATE_RECEIPT_API",
            "receipt",
            Some(&created.id),
            &format!(
                "Created receipt {} (status: {})",
                created.receipt_number, created.status
            ),
            &actor,
        )
        .await;

    let val = serde_json::to_value(&created).map_err(ApiError::internal)?;
    store_idempotency_json(
        &state,
        &headers,
        "POST",
        "/api/receipts",
        Some(&user.username),
        StatusCode::CREATED,
        &val,
    )
    .await;

    state.hub.emit(
        "receipt.created",
        Some(&user.username),
        json!({ "receipt": created }),
    );
    if created.status == "issued" {
        state.hub.emit(
            "receipt.issued",
            Some(&user.username),
            json!({ "receipt": created }),
        );
    } else if created.status == "handed_over" {
        state.hub.emit(
            "receipt.handed_over",
            Some(&user.username),
            json!({ "receipt": created }),
        );
    }

    Ok((StatusCode::CREATED, Json(val)).into_response())
}

#[derive(Deserialize)]
struct UpdateReceiptBody {
    status: String,
    notes: Option<String>,
    recipient_signature: Option<String>,
    authorized_staff_signature: Option<String>,
    authorized_staff: Option<String>,
    participant_name: Option<String>,
    recipient_id_card: Option<String>,
    handover_date: Option<String>,
}

async fn update_receipt_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<UpdateReceiptBody>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator", "receipt_officer"])?;

    if !["pending", "draft", "issued", "handed_over"].contains(&body.status.as_str()) {
        return Err(ApiError::bad_request("Invalid receipt status"));
    }

    let path = format!("/api/receipts/{}", id);
    if let Some(cached) = check_idempotency(&state, &headers, "PATCH", &path).await? {
        return Ok(cached);
    }

    let ok = state
        .db
        .update_receipt(
            &id,
            &body.status,
            body.notes.clone(),
            body.recipient_signature.clone(),
            body.authorized_staff_signature.clone(),
            body.authorized_staff.clone(),
            body.participant_name.clone(),
            body.recipient_id_card.clone(),
            body.handover_date.clone(),
        )
        .await
        .map_err(ApiError::from)?;

    if !ok {
        return Err(ApiError::not_found("Receipt not found"));
    }

    let updated = state.db.get_receipt_by_id(&id).await.ok().flatten();
    let _ = state
        .db
        .record_audit_log(
            "UPDATE_RECEIPT_API",
            "receipt",
            Some(&id),
            &format!("Updated receipt {} -> '{}'", id, body.status),
            &actor,
        )
        .await;

    let payload = json!({ "ok": ok, "receipt": updated });
    store_idempotency_json(
        &state,
        &headers,
        "PATCH",
        &path,
        Some(&user.username),
        StatusCode::OK,
        &payload,
    )
    .await;

    if body.status == "issued" {
        state.hub.emit(
            "receipt.issued",
            Some(&user.username),
            json!({ "receipt_id": id, "receipt": updated }),
        );
    } else if body.status == "handed_over" {
        state.hub.emit(
            "receipt.handed_over",
            Some(&user.username),
            json!({ "receipt_id": id, "receipt": updated }),
        );
    }

    Ok((StatusCode::OK, Json(payload)).into_response())
}

async fn get_settings_handler(State(state): State<ServerState>) -> Result<Json<Value>, ApiError> {
    let settings = state.db.get_settings().await.map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(settings).map_err(ApiError::internal)?,
    ))
}

async fn update_settings_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(settings): Json<DrawSettingsRecord>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    let ok = state
        .db
        .update_settings(settings.clone())
        .await
        .map_err(ApiError::from)?;
    let _ = state
        .db
        .record_audit_log(
            "UPDATE_SETTINGS_API",
            "settings",
            Some("default"),
            "Updated presentation & draw configuration",
            &actor,
        )
        .await;
    state.hub.emit(
        "settings.updated",
        Some(&user.username),
        json!({ "settings": settings }),
    );
    Ok(Json(json!({ "ok": ok })))
}

async fn get_users_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator", "SUPER_ADMIN"])?;
    let mut users = state.db.get_users().await.map_err(ApiError::from)?;
    if user.role != "SUPER_ADMIN" {
        users.retain(|u| u.role != "SUPER_ADMIN");
    }
    Ok(Json(
        serde_json::to_value(users).map_err(ApiError::internal)?,
    ))
}

async fn create_user_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<UserInput>,
) -> Result<Response, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator", "SUPER_ADMIN"])?;
    if input.role.trim() == "SUPER_ADMIN" && user.role != "SUPER_ADMIN" {
        return Err(ApiError::forbidden(
            "Only SUPER_ADMIN accounts can provision SUPER_ADMIN credentials.",
        ));
    }
    let created = state.db.create_user(input).await.map_err(ApiError::from)?;
    let _ = state
        .db
        .record_audit_log(
            "CREATE_USER_API",
            "user",
            Some(&created.id),
            &format!("Created user '{}' ({})", created.username, created.role),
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
        Json(serde_json::to_value(created).map_err(ApiError::internal)?),
    )
        .into_response())
}

async fn update_user_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(input): Json<UserInput>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator", "SUPER_ADMIN"])?;
    let target = state
        .db
        .get_user_by_id(&id)
        .await
        .map_err(ApiError::from)?
        .ok_or_else(|| ApiError::not_found("User not found"))?;
    if user.role != "SUPER_ADMIN"
        && (target.role == "SUPER_ADMIN" || input.role.trim() == "SUPER_ADMIN")
    {
        return Err(ApiError::forbidden(
            "Operators cannot modify or elevate SUPER_ADMIN accounts.",
        ));
    }
    let ok = state
        .db
        .update_user(&id, input)
        .await
        .map_err(ApiError::from)?;
    if !ok {
        return Err(ApiError::not_found("User not found"));
    }
    let _ = state
        .db
        .record_audit_log(
            "UPDATE_USER_API",
            "user",
            Some(&id),
            &format!("Updated user {}", id),
            &actor,
        )
        .await;
    state.hub.emit(
        "users.updated",
        Some(&user.username),
        json!({ "action": "updated", "user_id": id }),
    );
    Ok(Json(json!({ "ok": true })))
}

async fn delete_user_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator", "SUPER_ADMIN"])?;
    if user.id == id {
        return Err(ApiError::bad_request(
            "Cannot delete your own active operator account.",
        ));
    }
    let target = state
        .db
        .get_user_by_id(&id)
        .await
        .map_err(ApiError::from)?
        .ok_or_else(|| ApiError::not_found("User not found"))?;
    if target.role == "SUPER_ADMIN" && user.role != "SUPER_ADMIN" {
        return Err(ApiError::forbidden(
            "Operators cannot delete SUPER_ADMIN accounts.",
        ));
    }
    let ok = state.db.delete_user(&id).await.map_err(ApiError::from)?;
    if !ok {
        return Err(ApiError::not_found("User not found"));
    }
    let _ = state
        .db
        .record_audit_log(
            "DELETE_USER_API",
            "user",
            Some(&id),
            &format!("Deleted user {}", id),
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
struct AuditQuery {
    #[serde(default = "default_audit_limit")]
    limit: usize,
}
fn default_audit_limit() -> usize {
    150
}

async fn get_audit_logs_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(q): Query<AuditQuery>,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    let logs = state
        .db
        .get_audit_logs(q.limit.clamp(1, 500))
        .await
        .map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(logs).map_err(ApiError::internal)?,
    ))
}

async fn list_backups_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    let list: Vec<BackupRecord> = state.db.list_backups().await.map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(list).map_err(ApiError::internal)?,
    ))
}

async fn create_backup_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, actor) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    let snap = state
        .db
        .create_backup("manual")
        .await
        .map_err(ApiError::from)?;
    let _ = state
        .db
        .record_audit_log(
            "CREATE_BACKUP",
            "system",
            Some(&snap.id),
            &format!("Created database snapshot {}", snap.file_name),
            &actor,
        )
        .await;
    Ok(Json(
        serde_json::to_value(snap).map_err(ApiError::internal)?,
    ))
}

async fn verify_integrity_handler(
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let (user, _, _) = authenticate_request(&state, &headers, &addr).await?;
    require_roles(&user, &["crm_operator"])?;
    let report = state.db.verify_integrity().await.map_err(ApiError::from)?;
    Ok(Json(
        serde_json::to_value(report).map_err(ApiError::internal)?,
    ))
}

// =========================================================================
// WEBSOCKET REAL-TIME SYNCHRONIZATION
// =========================================================================

#[derive(Deserialize)]
struct WsQuery {
    token: Option<String>,
    role: Option<String>,
    #[serde(rename = "clientId", alias = "client_id")]
    client_id: Option<String>,
    #[serde(alias = "deviceName")]
    device_name: Option<String>,
}

async fn ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<ServerState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(q): Query<WsQuery>,
) -> Response {
    let ip = client_ip_string(&addr, &headers);
    let client_id = q
        .client_id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("ws_{}", Uuid::new_v4()));

    // Verify token when supplied; unauthenticated connections are strictly capped to read-only 'projector'
    let mut verified_role = "projector".to_string();
    let mut verified_username: Option<String> = None;

    if let Some(ref tok) = q.token {
        if !tok.trim().is_empty() {
            if let Ok(claims) = state.signer.verify(tok) {
                if let Ok(Some(user)) = state.db.get_user_by_id(&claims.sub).await {
                    let sid_ok = match claims.sid {
                        Some(ref sid) => state.db.is_session_valid(sid).await.unwrap_or(false),
                        None => true,
                    };
                    if user.is_active
                        && claims.ver == user.token_version
                        && sid_ok
                        && !user.must_change_password
                    {
                        verified_role = user.role;
                        verified_username = Some(user.username);
                    }
                }
            }
        }
    } else if q.role.as_deref() == Some("projector") {
        verified_role = "projector".to_string();
    }

    ws.on_upgrade(move |socket| {
        handle_ws_socket(
            socket,
            state,
            client_id,
            verified_role,
            verified_username,
            q.device_name,
            ip,
        )
    })
}

async fn handle_ws_socket(
    socket: WebSocket,
    state: ServerState,
    client_id: String,
    role: String,
    username: Option<String>,
    device_name: Option<String>,
    ip: String,
) {
    let now = Utc::now().to_rfc3339();
    state.hub.register_client(ConnectedClientInfo {
        client_id: client_id.clone(),
        role: role.clone(),
        device_name,
        username: username.clone(),
        ip,
        connected_at: now.clone(),
        last_seen_at: now,
    });

    // Notify operator dashboards that client roster changed
    state.hub.emit(
        "clients.updated",
        username.as_deref(),
        json!({ "connected_clients": state.hub.list_clients() }),
    );

    let mut rx = state.hub.subscribe();
    let (mut sender, mut receiver) = socket.split();

    // Send initial authoritative welcome packet including persisted stage_state
    let initial_stage = state.db.get_stage_state().await.ok().flatten();
    let welcome = json!({
        "event": "connection.welcome",
        "event_id": Uuid::new_v4().to_string(),
        "revision": state.hub.current_revision(),
        "timestamp": Utc::now().to_rfc3339(),
        "data": {
            "client_id": client_id,
            "role": role,
            "stage_state": initial_stage.as_ref().and_then(|s| serde_json::from_str::<Value>(&s.payload_json).ok()),
            "stage_revision": initial_stage.as_ref().map(|s| s.revision).unwrap_or(0),
            "connected_clients": state.hub.list_clients(),
            "connected_clients_count": state.hub.list_clients().len(),
        }
    });
    if let Ok(text) = serde_json::to_string(&welcome) {
        let _ = sender.send(Message::Text(text.into())).await;
    }

    let hub_for_recv = Arc::clone(&state.hub);
    let cid_for_send = client_id.clone();
    let cid_for_recv = client_id.clone();
    let role_for_recv = role.clone();
    let user_for_recv = username.clone();

    let mut send_task = tokio::spawn(async move {
        loop {
            match rx.recv().await {
                Ok(evt) => {
                    if let Ok(json_str) = serde_json::to_string(&evt) {
                        if sender.send(Message::Text(json_str.into())).await.is_err() {
                            break;
                        }
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(skipped)) => {
                    log::warn!(
                        "WebSocket client '{}' lagged by {} broadcast events; continuing",
                        cid_for_send,
                        skipped
                    );
                    continue;
                }
                Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
            }
        }
    });

    let mut recv_task = tokio::spawn(async move {
        while let Some(Ok(msg)) = receiver.next().await {
            match msg {
                Message::Text(text) => {
                    hub_for_recv.touch_client(&cid_for_recv, None, None);
                    if let Ok(parsed) = serde_json::from_str::<Value>(&text) {
                        let msg_type = parsed.get("type").and_then(|v| v.as_str()).unwrap_or("");
                        match msg_type {
                            "ping" => {
                                hub_for_recv.touch_client(
                                    &cid_for_recv,
                                    Some(&role_for_recv),
                                    user_for_recv.as_deref(),
                                );
                            }
                            "stage.pong" | "prizes.ack" => {
                                // Relay projector heartbeat/ack to connected operators
                                let data = parsed.get("data").cloned().unwrap_or(Value::Null);
                                hub_for_recv.emit(msg_type, user_for_recv.as_deref(), data);
                            }
                            "stage.ping" => {
                                if role_for_recv == "crm_operator" {
                                    let data = parsed.get("data").cloned().unwrap_or(Value::Null);
                                    hub_for_recv.emit("stage.ping", user_for_recv.as_deref(), data);
                                }
                            }
                            _ => {}
                        }
                    }
                }
                Message::Close(_) => break,
                _ => {}
            }
        }
    });

    tokio::select! {
        _ = (&mut send_task) => recv_task.abort(),
        _ = (&mut recv_task) => send_task.abort(),
    }

    state.hub.unregister_client(&client_id);
    state.hub.emit(
        "clients.updated",
        None,
        json!({ "connected_clients": state.hub.list_clients() }),
    );
}

// =========================================================================
// SAFE STATIC / EMBEDDED SPA ASSET SERVING
// =========================================================================

fn guess_mime(path: &str) -> &'static str {
    let lower = path.to_lowercase();
    if lower.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if lower.ends_with(".js") || lower.ends_with(".mjs") {
        "application/javascript; charset=utf-8"
    } else if lower.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".svg") {
        "image/svg+xml"
    } else if lower.ends_with(".json") {
        "application/json; charset=utf-8"
    } else if lower.ends_with(".woff2") {
        "font/woff2"
    } else if lower.ends_with(".ttf") {
        "font/ttf"
    } else if lower.ends_with(".ico") {
        "image/x-icon"
    } else {
        "application/octet-stream"
    }
}

fn is_forbidden_static_path(rel: &str) -> bool {
    let lower = rel.to_lowercase();
    lower.contains("..")
        || lower.ends_with(".sqlite")
        || lower.ends_with(".sqlite-wal")
        || lower.ends_with(".sqlite-shm")
        || lower.ends_with(".db")
        || lower.starts_with("backups/")
        || lower.starts_with(".server_secret")
        || lower.starts_with(".env")
        || lower.contains("local_temp_credentials")
        || lower.ends_with("server_config.json")
        || lower.ends_with(".sql")
}

async fn static_or_spa_handler(State(state): State<ServerState>, uri: Uri) -> Response {
    let raw_path = uri.path().trim_start_matches('/');
    if is_forbidden_static_path(raw_path) {
        return (StatusCode::FORBIDDEN, "Forbidden").into_response();
    }

    if raw_path.starts_with("api/") {
        return ApiError::not_found("API endpoint not found").into_response();
    }

    let candidate_paths: Vec<&str> = if raw_path.is_empty() {
        vec!["index.html"]
    } else if raw_path.contains('.') {
        vec![raw_path]
    } else {
        vec![raw_path, "index.html"]
    };

    // 1. Prefer filesystem dist/ directory when configured & present (dev + standalone binary)
    if let Some(ref root) = state.static_dir {
        for cand in &candidate_paths {
            let clean_rel = cand.trim_start_matches('/');
            let full = root.join(clean_rel);
            if full.is_file() {
                if let Ok(bytes) = std::fs::read(&full) {
                    let mime = guess_mime(clean_rel);
                    let mut res = Response::new(Body::from(bytes));
                    res.headers_mut()
                        .insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
                    return res;
                }
            }
        }
    }

    // 2. Fallback to Tauri embedded asset resolver (production single-exe host)
    if let Some(ref resolver) = state.embedded_resolver {
        for cand in &candidate_paths {
            if let Some((bytes, mime)) = resolver(cand) {
                let mut res = Response::new(Body::from(bytes));
                if let Ok(hv) = HeaderValue::from_str(&mime) {
                    res.headers_mut().insert(header::CONTENT_TYPE, hv);
                }
                return res;
            }
        }
    }

    (
        StatusCode::NOT_FOUND,
        "Frontend bundle not built or mounted. Run 'npm run build' or access via Vite UI.",
    )
        .into_response()
}

pub fn resolve_default_static_dir() -> Option<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        let mut cur = Some(cwd.as_path());
        for _ in 0..=5 {
            if let Some(dir) = cur {
                roots.push(dir.to_path_buf());
                cur = dir.parent();
            }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut cur = exe.parent();
        for _ in 0..=5 {
            if let Some(dir) = cur {
                if !roots.iter().any(|r| r == dir) {
                    roots.push(dir.to_path_buf());
                }
                cur = dir.parent();
            }
        }
    }
    for base in roots {
        for folder in ["dist", "frontend-dist"] {
            let candidate = base.join(folder);
            if candidate.join("index.html").is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

#[allow(dead_code)]
fn _unused_path_ref(_p: &Path) {}
