pub mod admin_db;
pub mod admin_routes;
pub mod auth_token;
pub mod db;
pub mod events;
pub mod mysql_config;
pub mod server;

use auth_token::TokenSigner;
use db::*;
use events::{ConnectedClientInfo, EventHub};
use mysql_config::{candidate_env_paths, parse_arg_value, redact_sensitive, MySqlConfig};
use serde::{Deserialize, Serialize};
use server::{
    discover_lan_ips, resolve_default_static_dir, start_server, EmbeddedAssetResolver,
    RunningServerHandle, ServerRuntimeConfig,
};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindowBuilder};

pub struct AppState {
    pub db: Option<Arc<Database>>,
    pub signer: Option<Arc<TokenSigner>>,
    pub hub: Arc<EventHub>,
    pub server_handle: Arc<Mutex<Option<RunningServerHandle>>>,
    pub server_config: Arc<Mutex<ServerRuntimeConfig>>,
    pub server_error: Arc<Mutex<Option<String>>>,
    pub config_path: PathBuf,
    pub app_data_dir: PathBuf,
}

impl AppState {
    fn require_db(&self) -> Result<&Arc<Database>, String> {
        self.db.as_ref().ok_or_else(|| {
            "This desktop instance is running in Client mode without local MySQL. Connect to a Central Server over LAN or configure local MySQL '.env'.".to_string()
        })
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ServerStatusPayload {
    pub running: bool,
    pub mode: String,
    pub bind_host: String,
    pub port: u16,
    pub remote_url: String,
    pub backup_interval_secs: u64,
    pub lan_ips: Vec<String>,
    pub lan_urls: Vec<String>,
    pub connected_clients: Vec<ConnectedClientInfo>,
    pub last_error: Option<String>,
}

fn load_server_config(path: &PathBuf) -> ServerRuntimeConfig {
    if let Ok(raw) = std::fs::read_to_string(path) {
        if let Ok(cfg) = serde_json::from_str::<ServerRuntimeConfig>(&raw) {
            return cfg;
        }
    }
    ServerRuntimeConfig::default()
}

fn save_server_config(path: &PathBuf, cfg: &ServerRuntimeConfig) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

fn make_tauri_asset_resolver(handle: tauri::AppHandle) -> EmbeddedAssetResolver {
    Arc::new(move |rel_path: &str| {
        let clean = rel_path.trim_start_matches('/');
        let candidate = if clean.is_empty() {
            "index.html"
        } else {
            clean
        };
        let resolver = handle.asset_resolver();
        if let Some(asset) = resolver.get(candidate.to_string()) {
            return Some((asset.bytes, asset.mime_type));
        }
        None
    })
}

fn build_server_status(
    cfg: &ServerRuntimeConfig,
    handle_guard: &Option<RunningServerHandle>,
    last_error: Option<String>,
) -> ServerStatusPayload {
    let lan_ips = handle_guard
        .as_ref()
        .map(|h| h.lan_ips.clone())
        .unwrap_or_else(discover_lan_ips);
    let actual_port = handle_guard
        .as_ref()
        .map(|h| h.local_addr.port())
        .unwrap_or(cfg.port);
    let mut lan_urls: Vec<String> = lan_ips
        .iter()
        .map(|ip| format!("http://{}:{}", ip, actual_port))
        .collect();
    lan_urls.push(format!("http://127.0.0.1:{}", actual_port));

    let connected_clients = handle_guard
        .as_ref()
        .map(|h| h.hub.list_clients())
        .unwrap_or_default();

    ServerStatusPayload {
        running: handle_guard.is_some(),
        mode: cfg.mode.clone(),
        bind_host: cfg.bind_host.clone(),
        port: actual_port,
        remote_url: cfg.remote_url.clone(),
        backup_interval_secs: cfg.backup_interval_secs,
        lan_ips,
        lan_urls,
        connected_clients,
        last_error,
    }
}

#[tauri::command]
fn server_get_status(state: State<'_, AppState>) -> Result<ServerStatusPayload, String> {
    let cfg = state
        .server_config
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let guard = state.server_handle.lock().map_err(|e| e.to_string())?;
    let err = state
        .server_error
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    Ok(build_server_status(&cfg, &guard, err))
}

#[tauri::command]
fn server_get_config(state: State<'_, AppState>) -> Result<ServerRuntimeConfig, String> {
    Ok(state
        .server_config
        .lock()
        .map_err(|e| e.to_string())?
        .clone())
}

#[tauri::command]
fn server_list_lan_ips() -> Vec<String> {
    discover_lan_ips()
}

#[tauri::command]
fn server_update_config_and_restart(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    config: ServerRuntimeConfig,
) -> Result<ServerStatusPayload, String> {
    let mut normalized = config;
    if normalized.mode != "host" && normalized.mode != "client" {
        normalized.mode = "host".to_string();
    }
    if normalized.bind_host.trim().is_empty() {
        normalized.bind_host = "0.0.0.0".to_string();
    }
    if normalized.port == 0 {
        normalized.port = 8787;
    }

    // Shutdown existing embedded server if running
    if let Ok(mut guard) = state.server_handle.lock() {
        if let Some(old) = guard.take() {
            old.shutdown();
        }
    }

    save_server_config(&state.config_path, &normalized)?;
    if let Ok(mut cfg_guard) = state.server_config.lock() {
        *cfg_guard = normalized.clone();
    }

    let mut new_error: Option<String> = None;
    if normalized.mode == "host" {
        let (Some(db), Some(signer)) = (state.db.as_ref(), state.signer.as_ref()) else {
            return Err(
                "Mode Host membutuhkan konfigurasi MySQL lokal (.env). Jalankan install_mysql.ps1 di Laptop Server, atau pilih Perangkat Klien (Remote)."
                    .to_string(),
            );
        };
        let resolver = make_tauri_asset_resolver(app);
        let static_dir = resolve_default_static_dir();
        match tauri::async_runtime::block_on(start_server(
            Arc::clone(db),
            Arc::clone(signer),
            Arc::clone(&state.hub),
            normalized.clone(),
            static_dir,
            Some(resolver),
        )) {
            Ok(handle) => {
                if let Ok(mut guard) = state.server_handle.lock() {
                    *guard = Some(handle);
                }
            }
            Err(e) => {
                new_error = Some(e);
            }
        }
    }

    if let Ok(mut err_guard) = state.server_error.lock() {
        *err_guard = new_error.clone();
    }

    let guard = state.server_handle.lock().map_err(|e| e.to_string())?;
    Ok(build_server_status(&normalized, &guard, new_error))
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct MonitorDescriptor {
    pub index: usize,
    pub id: String,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ProjectorWindowStatus {
    pub is_open: bool,
    pub is_fullscreen: bool,
    pub is_decorations: bool,
    pub monitor_index: Option<usize>,
    pub width: u32,
    pub height: u32,
}

#[tauri::command]
async fn db_get_participants(
    state: State<'_, AppState>,
    search: Option<String>,
    category: Option<String>,
    eligibility: Option<String>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<Vec<ParticipantRecord>, String> {
    state
        .require_db()?
        .get_participants(search, category, eligibility, limit, offset)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_get_participant_stats(state: State<'_, AppState>) -> Result<ParticipantStats, String> {
    state
        .require_db()?
        .get_participant_stats()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_get_categories(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    state
        .require_db()?
        .get_categories()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_insert_participant(
    state: State<'_, AppState>,
    input: ParticipantInput,
) -> Result<ParticipantRecord, String> {
    state
        .require_db()?
        .insert_participant(input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_update_participant(
    state: State<'_, AppState>,
    id: String,
    input: ParticipantInput,
) -> Result<bool, String> {
    state
        .require_db()?
        .update_participant(&id, input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_set_participant_eligibility(
    state: State<'_, AppState>,
    id: String,
    status: String,
) -> Result<bool, String> {
    state
        .require_db()?
        .set_participant_eligibility(&id, &status)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_delete_participant(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    state
        .require_db()?
        .delete_participant(&id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_clear_all_participants(state: State<'_, AppState>) -> Result<usize, String> {
    state
        .require_db()?
        .clear_all_participants()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_batch_import_participants(
    state: State<'_, AppState>,
    participants: Vec<ParticipantInput>,
    on_duplicate_update: bool,
) -> Result<ImportResult, String> {
    state
        .require_db()?
        .batch_import_participants(participants, on_duplicate_update)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_get_prizes(state: State<'_, AppState>) -> Result<Vec<PrizeRecord>, String> {
    state.require_db()?.get_prizes().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_insert_prize(
    state: State<'_, AppState>,
    input: PrizeInput,
) -> Result<PrizeRecord, String> {
    state
        .require_db()?
        .insert_prize(input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_update_prize(
    state: State<'_, AppState>,
    id: String,
    input: PrizeInput,
) -> Result<bool, String> {
    state
        .require_db()?
        .update_prize(&id, input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_delete_prize(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    state.require_db()?.delete_prize(&id).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_execute_secure_draw(
    state: State<'_, AppState>,
    prize_id: String,
) -> Result<DrawRecordData, String> {
    state
        .require_db()?
        .execute_secure_draw(&prize_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_confirm_winner(state: State<'_, AppState>, draw_id: String) -> Result<bool, String> {
    state
        .require_db()?
        .confirm_winner(&draw_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_invalidate_winner(
    state: State<'_, AppState>,
    draw_id: String,
    reason: String,
) -> Result<bool, String> {
    state
        .require_db()?
        .invalidate_winner(&draw_id, &reason)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_get_draw_history(state: State<'_, AppState>) -> Result<Vec<DrawRecordData>, String> {
    state.require_db()?.get_draw_history().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_get_audit_logs(
    state: State<'_, AppState>,
    limit: usize,
) -> Result<Vec<AuditLogRecord>, String> {
    state
        .require_db()?
        .get_audit_logs(limit)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_get_settings(state: State<'_, AppState>) -> Result<DrawSettingsRecord, String> {
    state.require_db()?.get_settings().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_update_settings(
    state: State<'_, AppState>,
    settings: DrawSettingsRecord,
) -> Result<bool, String> {
    state
        .require_db()?
        .update_settings(settings)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_execute_multi_draw(
    state: State<'_, AppState>,
    prize_id: String,
    quantity: usize,
) -> Result<Vec<DrawRecordData>, String> {
    state
        .require_db()?
        .execute_multi_draw(&prize_id, quantity)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_update_winner_call_status(
    state: State<'_, AppState>,
    draw_id: String,
    status: String,
    notes: Option<String>,
    skip_reason: Option<String>,
) -> Result<bool, String> {
    state
        .require_db()?
        .update_winner_call_status(&draw_id, &status, notes, skip_reason)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_get_receipts(state: State<'_, AppState>) -> Result<Vec<PrizeReceiptRecord>, String> {
    state.require_db()?.get_receipts().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_create_receipt(
    state: State<'_, AppState>,
    input: PrizeReceiptInput,
) -> Result<PrizeReceiptRecord, String> {
    state
        .require_db()?
        .create_receipt(input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_update_receipt(
    state: State<'_, AppState>,
    id: String,
    status: String,
    notes: Option<String>,
    recipient_signature: Option<String>,
    authorized_staff_signature: Option<String>,
    authorized_staff: Option<String>,
    participant_name: Option<String>,
    recipient_id_card: Option<String>,
    handover_date: Option<String>,
) -> Result<bool, String> {
    state
        .require_db()?
        .update_receipt(
            &id,
            &status,
            notes,
            recipient_signature,
            authorized_staff_signature,
            authorized_staff,
            participant_name,
            recipient_id_card,
            handover_date,
        )
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_auth_login(
    state: State<'_, AppState>,
    username: String,
    password: String,
) -> Result<UserRecord, String> {
    state
        .require_db()?
        .auth_login(&username, &password)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_get_users(state: State<'_, AppState>) -> Result<Vec<UserRecord>, String> {
    state.require_db()?.get_users().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_create_user(
    state: State<'_, AppState>,
    input: UserInput,
) -> Result<UserRecord, String> {
    state.require_db()?.create_user(input).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_update_user(
    state: State<'_, AppState>,
    id: String,
    input: UserInput,
) -> Result<bool, String> {
    state
        .require_db()?
        .update_user(&id, input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn db_delete_user(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    state.require_db()?.delete_user(&id).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn projector_list_monitors(app: tauri::AppHandle) -> Result<Vec<MonitorDescriptor>, String> {
    let monitors = app.available_monitors().map_err(|e| e.to_string())?;
    let primary = app.primary_monitor().map_err(|e| e.to_string())?;
    let primary_pos = primary.as_ref().map(|m| (m.position().x, m.position().y));

    let mut list = Vec::new();
    for (idx, m) in monitors.into_iter().enumerate() {
        let pos = m.position();
        let size = m.size();
        let raw_name = m
            .name()
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("Display {}", idx + 1));
        let is_primary = primary_pos
            .map(|(px, py)| px == pos.x && py == pos.y)
            .unwrap_or(idx == 0);

        list.push(MonitorDescriptor {
            index: idx,
            id: format!("monitor_{}", idx),
            name: raw_name,
            width: size.width,
            height: size.height,
            x: pos.x,
            y: pos.y,
            scale_factor: m.scale_factor(),
            is_primary,
        });
    }

    Ok(list)
}

#[tauri::command]
async fn projector_launch_window(
    app: tauri::AppHandle,
    monitor_index: Option<usize>,
    fullscreen: Option<bool>,
) -> Result<ProjectorWindowStatus, String> {
    let monitors = app.available_monitors().map_err(|e| e.to_string())?;
    let target_idx = match monitor_index {
        Some(i) if i < monitors.len() => Some(i),
        _ => {
            if monitors.len() > 1 {
                Some(1)
            } else if !monitors.is_empty() {
                Some(0)
            } else {
                None
            }
        }
    };

    let target_monitor = target_idx.and_then(|i| monitors.get(i).cloned());
    let want_fullscreen = fullscreen.unwrap_or(true);

    if let Some(existing) = app.get_webview_window("stage") {
        let _ = existing.set_decorations(false);
        if let Some(ref mon) = target_monitor {
            let _ = existing.set_fullscreen(false);
            let pos = mon.position();
            let size = mon.size();
            let _ = existing.set_position(PhysicalPosition::new(pos.x, pos.y));
            let _ = existing.set_size(PhysicalSize::new(size.width, size.height));
        }
        let _ = existing.set_fullscreen(want_fullscreen);
        let _ = existing.show();
        let _ = existing.set_focus();

        let size = existing
            .outer_size()
            .unwrap_or(PhysicalSize::new(1920, 1080));
        let is_fs = existing.is_fullscreen().unwrap_or(want_fullscreen);
        let is_dec = existing.is_decorated().unwrap_or(false);

        return Ok(ProjectorWindowStatus {
            is_open: true,
            is_fullscreen: is_fs,
            is_decorations: is_dec,
            monitor_index: target_idx,
            width: size.width,
            height: size.height,
        });
    }

    // Use clean "index.html" asset path so Tauri's embedded asset protocol in production builds
    // always resolves dist/index.html, and inject hash + stage window flag before scripts execute.
    let mut builder = WebviewWindowBuilder::new(
        &app,
        "stage",
        WebviewUrl::App("index.html".into()),
    )
    .initialization_script(
        "window.__GBD_STAGE_WINDOW__ = true; if (!window.location.hash) { window.location.hash = '#/stage'; }",
    )
    .title("BCA × CitraLand Marathon — Stage Projector")
    .decorations(false)
    .fullscreen(want_fullscreen)
    .resizable(true)
    .closable(true)
    .visible(true)
    .focused(true);

    if let Some(ref mon) = target_monitor {
        let scale = mon.scale_factor().max(0.5);
        let pos = mon.position();
        let size = mon.size();
        builder = builder
            .position(pos.x as f64 / scale, pos.y as f64 / scale)
            .inner_size(size.width as f64 / scale, size.height as f64 / scale);
    } else {
        builder = builder.inner_size(1920.0, 1080.0);
    }

    let stage_win = builder.build().map_err(|e| e.to_string())?;
    if let Some(ref mon) = target_monitor {
        let pos = mon.position();
        let size = mon.size();
        let _ = stage_win.set_position(PhysicalPosition::new(pos.x, pos.y));
        let _ = stage_win.set_size(PhysicalSize::new(size.width, size.height));
    }
    let _ = stage_win.set_decorations(false);
    let _ = stage_win.set_fullscreen(want_fullscreen);
    let _ = stage_win.set_focus();

    let size = stage_win
        .outer_size()
        .unwrap_or(PhysicalSize::new(1920, 1080));
    let is_fs = stage_win.is_fullscreen().unwrap_or(want_fullscreen);
    let is_dec = stage_win.is_decorated().unwrap_or(false);

    Ok(ProjectorWindowStatus {
        is_open: true,
        is_fullscreen: is_fs,
        is_decorations: is_dec,
        monitor_index: target_idx,
        width: size.width,
        height: size.height,
    })
}

#[tauri::command]
async fn projector_close_window(app: tauri::AppHandle) -> Result<bool, String> {
    if let Some(existing) = app.get_webview_window("stage") {
        let _ = existing.set_fullscreen(false);
        let _ = existing.set_decorations(true);
        if existing.close().is_err() {
            existing.destroy().map_err(|e| e.to_string())?;
        } else {
            let _ = existing.destroy();
        }
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
async fn projector_get_status(app: tauri::AppHandle) -> Result<ProjectorWindowStatus, String> {
    if let Some(existing) = app.get_webview_window("stage") {
        let size = existing
            .outer_size()
            .unwrap_or(PhysicalSize::new(1920, 1080));
        let is_fs = existing.is_fullscreen().unwrap_or(false);
        let is_dec = existing.is_decorated().unwrap_or(false);
        return Ok(ProjectorWindowStatus {
            is_open: true,
            is_fullscreen: is_fs,
            is_decorations: is_dec,
            monitor_index: None,
            width: size.width,
            height: size.height,
        });
    }
    Ok(ProjectorWindowStatus {
        is_open: false,
        is_fullscreen: false,
        is_decorations: false,
        monitor_index: None,
        width: 0,
        height: 0,
    })
}

fn show_startup_error_dialog(title: &str, body: &str) {
    #[cfg(target_os = "windows")]
    {
        if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_some()
            || std::env::var_os("GBD_NO_DIALOG").is_some()
        {
            return;
        }
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        #[link(name = "user32")]
        extern "system" {
            fn MessageBoxW(hwnd: isize, text: *const u16, caption: *const u16, utype: u32) -> i32;
        }
        let wide_title: Vec<u16> = OsStr::new(title).encode_wide().chain(Some(0)).collect();
        let wide_body: Vec<u16> = OsStr::new(body).encode_wide().chain(Some(0)).collect();
        unsafe {
            MessageBoxW(0, wide_body.as_ptr(), wide_title.as_ptr(), 0x10);
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = (title, body);
}

fn write_desktop_startup_log(log_dir: &std::path::Path, msg: &str) {
    if std::fs::create_dir_all(log_dir).is_err() {
        return;
    }
    let path = log_dir.join("desktop_startup_error.log");
    let _ = std::fs::write(
        path,
        format!("[{}] {}\n", chrono::Utc::now().to_rfc3339(), msg),
    );
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { .. } => {
                if window.label() == "stage" {
                    let _ = window.set_fullscreen(false);
                } else if window.label() == "main" {
                    if let Some(stage_win) = window.app_handle().get_webview_window("stage") {
                        let _ = stage_win.set_fullscreen(false);
                        let _ = stage_win.destroy();
                    }
                }
            }
            tauri::WindowEvent::Destroyed => {
                if window.label() == "main" {
                    if let Some(state) = window.app_handle().try_state::<AppState>() {
                        if let Ok(mut guard) = state.server_handle.lock() {
                            if let Some(handle) = guard.take() {
                                handle.shutdown();
                            }
                        }
                        if let Some(ref db) = state.db {
                            tauri::async_runtime::block_on(db.close());
                        }
                    }
                    if let Some(stage_win) = window.app_handle().get_webview_window("stage") {
                        let _ = stage_win.set_fullscreen(false);
                        let _ = stage_win.destroy();
                    }
                }
            }
            _ => {}
        })
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::path::PathBuf::from("."));
            let _ = std::fs::create_dir_all(&app_data_dir);

            let args: Vec<String> = std::env::args().collect();
            let config_path = app_data_dir.join("server_config.json");
            let mut config = load_server_config(&config_path);

            let cli_client = args.iter().any(|a| a == "--client");
            let cli_host = args.iter().any(|a| a == "--host");
            let cli_server_url = parse_arg_value(&args, "--server")
                .or_else(|| parse_arg_value(&args, "--remote-url"))
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let env_mode = std::env::var("GBD_MODE")
                .ok()
                .map(|v| v.trim().to_ascii_lowercase());
            let env_server_url = std::env::var("GBD_SERVER_URL")
                .ok()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty());

            let has_legacy_sqlite_flag = parse_arg_value(&args, "--db").is_some();
            let has_explicit_mysql = parse_arg_value(&args, "--database-url").is_some()
                || parse_arg_value(&args, "--db-host").is_some()
                || std::env::var("DATABASE_URL")
                    .map(|v| !v.trim().is_empty())
                    .unwrap_or(false)
                || std::env::var("DB_HOST")
                    .map(|v| !v.trim().is_empty())
                    .unwrap_or(false);

            if let Some(url) = cli_server_url.or(env_server_url) {
                config.mode = "client".to_string();
                config.remote_url = url;
                let _ = save_server_config(&config_path, &config);
            } else if cli_client || env_mode.as_deref() == Some("client") {
                config.mode = "client".to_string();
                let _ = save_server_config(&config_path, &config);
            } else if cli_host || env_mode.as_deref() == Some("host") {
                config.mode = "host".to_string();
            }

            let hub = Arc::new(EventHub::new());
            let mut database_opt: Option<Arc<Database>> = None;
            let mut signer_opt: Option<Arc<TokenSigner>> = None;
            let mut initial_handle: Option<RunningServerHandle> = None;
            let mut initial_error: Option<String> = None;

            if config.mode != "client" || has_legacy_sqlite_flag {
                match MySqlConfig::from_args_and_env(&args, Some(app_data_dir.clone())) {
                    Ok(mysql_cfg) => {
                        let _ = std::fs::create_dir_all(&mysql_cfg.data_dir);
                        let _ = std::fs::create_dir_all(&mysql_cfg.backup_dir);
                        let _ = std::fs::create_dir_all(&mysql_cfg.log_dir);

                        let secret_path = mysql_cfg.data_dir.join(".server_secret");
                        let database = Arc::new(
                            match tauri::async_runtime::block_on(Database::connect_mysql(&mysql_cfg))
                            {
                                Ok(db) => db,
                                Err(err) => {
                                    let clean =
                                        redact_sensitive(&err.to_string(), &mysql_cfg.password);
                                    let full_msg = format!(
                                        "Failed to initialize authoritative MySQL database:\n\n{}\n\nTarget: mysql://{}:{}/{}",
                                        clean, mysql_cfg.host, mysql_cfg.port, mysql_cfg.database
                                    );
                                    write_desktop_startup_log(&mysql_cfg.log_dir, &full_msg);
                                    show_startup_error_dialog(
                                        "BCA x CitraLand Marathon — MySQL Connection Error",
                                        &full_msg,
                                    );
                                    return Err(clean.into());
                                }
                            },
                        );

                        if let (Ok(env_user), Ok(env_pass)) = (
                            std::env::var("GBD_SUPER_ADMIN_USERNAME"),
                            std::env::var("GBD_SUPER_ADMIN_PASSWORD"),
                        ) {
                            if !env_user.trim().is_empty() && !env_pass.trim().is_empty() {
                                let existing_super = tauri::async_runtime::block_on(
                                    database.count_super_admins(),
                                )
                                .unwrap_or(0);
                                if existing_super == 0 {
                                    let env_name = std::env::var("GBD_SUPER_ADMIN_NAME").ok();
                                    let _ = tauri::async_runtime::block_on(
                                        database.bootstrap_super_admin(
                                            &env_user,
                                            Some(&env_pass),
                                            env_name.as_deref(),
                                            false,
                                        ),
                                    );
                                }
                            }
                        }

                        let signer = Arc::new(TokenSigner::load_or_create(Some(&secret_path)));
                        if config.mode == "host" {
                            let resolver = make_tauri_asset_resolver(app.handle().clone());
                            let static_dir = resolve_default_static_dir();
                            match tauri::async_runtime::block_on(start_server(
                                Arc::clone(&database),
                                Arc::clone(&signer),
                                Arc::clone(&hub),
                                config.clone(),
                                static_dir,
                                Some(resolver),
                            )) {
                                Ok(handle) => {
                                    log::info!(
                                        "Central Server listening on {} (LAN URLs: {:?})",
                                        handle.local_addr,
                                        handle.lan_ips
                                    );
                                    initial_handle = Some(handle);
                                }
                                Err(err) => {
                                    log::error!("Central Server startup failed: {}", err);
                                    initial_error = Some(err);
                                }
                            }
                        }

                        database_opt = Some(database);
                        signer_opt = Some(signer);
                    }
                    Err(err) => {
                        if has_legacy_sqlite_flag
                            || has_explicit_mysql
                            || cli_host
                            || env_mode.as_deref() == Some("host")
                        {
                            let clean = redact_sensitive(&err.to_string(), "");
                            let checked: String =
                                candidate_env_paths(&args, Some(&app_data_dir))
                                    .into_iter()
                                    .map(|p| format!("• {}", p.display()))
                                    .collect::<Vec<_>>()
                                    .join("\n");
                            let full_msg = format!(
                                "{}\n\nChecked .env locations:\n{}\n\nConfigure MySQL in '.env' (never falling back to SQLite) or launch in Client mode.",
                                clean, checked
                            );
                            write_desktop_startup_log(&app_data_dir.join("logs"), &full_msg);
                            show_startup_error_dialog(
                                "BCA x CitraLand Marathon — MySQL Configuration Required",
                                &full_msg,
                            );
                            return Err(clean.into());
                        }

                        // No local MySQL .env found on this device -> start cleanly in LAN Client mode
                        log::info!(
                            "No local MySQL .env configuration found; starting desktop app in LAN Client mode."
                        );
                        config.mode = "client".to_string();
                    }
                }
            }

            app.manage(AppState {
                db: database_opt,
                signer: signer_opt,
                hub,
                server_handle: Arc::new(Mutex::new(initial_handle)),
                server_config: Arc::new(Mutex::new(config)),
                server_error: Arc::new(Mutex::new(initial_error)),
                config_path,
                app_data_dir,
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db_get_participants,
            db_get_participant_stats,
            db_get_categories,
            db_insert_participant,
            db_update_participant,
            db_set_participant_eligibility,
            db_delete_participant,
            db_clear_all_participants,
            db_batch_import_participants,
            db_get_prizes,
            db_insert_prize,
            db_update_prize,
            db_delete_prize,
            db_execute_secure_draw,
            db_confirm_winner,
            db_invalidate_winner,
            db_get_draw_history,
            db_get_audit_logs,
            db_get_settings,
            db_update_settings,
            db_execute_multi_draw,
            db_update_winner_call_status,
            db_get_receipts,
            db_create_receipt,
            db_update_receipt,
            db_auth_login,
            db_get_users,
            db_create_user,
            db_update_user,
            db_delete_user,
            projector_list_monitors,
            projector_launch_window,
            projector_close_window,
            projector_get_status,
            server_get_status,
            server_get_config,
            server_list_lan_ips,
            server_update_config_and_restart,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Grand Bib Draw application");
}
