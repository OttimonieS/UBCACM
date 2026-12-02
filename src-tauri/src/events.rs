use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::RwLock;
use tokio::sync::broadcast;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RealtimeEvent {
    pub event: String,
    pub event_id: String,
    pub revision: u64,
    pub timestamp: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub actor: Option<String>,
    pub data: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectedClientInfo {
    pub client_id: String,
    pub role: String,
    pub device_name: Option<String>,
    pub username: Option<String>,
    pub ip: String,
    pub connected_at: String,
    pub last_seen_at: String,
}

pub struct EventHub {
    sender: broadcast::Sender<RealtimeEvent>,
    revision: AtomicU64,
    clients: RwLock<HashMap<String, ConnectedClientInfo>>,
}

impl EventHub {
    pub fn new() -> Self {
        let (sender, _) = broadcast::channel(2048);
        Self {
            sender,
            revision: AtomicU64::new(1),
            clients: RwLock::new(HashMap::new()),
        }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<RealtimeEvent> {
        self.sender.subscribe()
    }

    pub fn current_revision(&self) -> u64 {
        self.revision.load(Ordering::SeqCst)
    }

    pub fn emit(&self, event_name: &str, actor: Option<&str>, data: Value) -> RealtimeEvent {
        let rev = self.revision.fetch_add(1, Ordering::SeqCst) + 1;
        let evt = RealtimeEvent {
            event: event_name.to_string(),
            event_id: Uuid::new_v4().to_string(),
            revision: rev,
            timestamp: Utc::now().to_rfc3339(),
            actor: actor.map(|s| s.to_string()),
            data,
        };
        let _ = self.sender.send(evt.clone());
        evt
    }

    pub fn register_client(&self, info: ConnectedClientInfo) {
        if let Ok(mut map) = self.clients.write() {
            map.insert(info.client_id.clone(), info);
        }
    }

    pub fn touch_client(&self, client_id: &str, role: Option<&str>, username: Option<&str>) {
        if let Ok(mut map) = self.clients.write() {
            if let Some(c) = map.get_mut(client_id) {
                c.last_seen_at = Utc::now().to_rfc3339();
                if let Some(r) = role {
                    c.role = r.to_string();
                }
                if let Some(u) = username {
                    c.username = Some(u.to_string());
                }
            }
        }
    }

    pub fn unregister_client(&self, client_id: &str) {
        if let Ok(mut map) = self.clients.write() {
            map.remove(client_id);
        }
    }

    pub fn list_clients(&self) -> Vec<ConnectedClientInfo> {
        if let Ok(map) = self.clients.read() {
            let mut list: Vec<_> = map.values().cloned().collect();
            list.sort_by(|a, b| a.connected_at.cmp(&b.connected_at));
            return list;
        }
        Vec::new()
    }
}
