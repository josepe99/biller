use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use tokio::sync::Notify;

/// What the screen and `/v1/sync/status` show about synchronization.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct SyncState {
    pub paired: bool,
    /// The last attempt reached the cloud.
    pub online: bool,
    /// The cloud revoked this server: syncing is stopped until it is paired again.
    pub revoked: bool,
    pub last_ok_at: Option<String>,
    pub last_error: Option<String>,
    pub last_push_at: Option<String>,
    pub last_pull_at: Option<String>,
    /// Local clock minus cloud clock, in seconds (positive = the local clock is ahead).
    pub clock_drift_seconds: Option<i64>,
    pub consecutive_failures: u32,
}

/// Cheap to clone: shared between the engine (writes) and the HTTP API (reads, `trigger`).
#[derive(Clone, Default)]
pub struct SyncHandle {
    state: Arc<Mutex<SyncState>>,
    wake: Arc<Notify>,
}

impl SyncHandle {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn snapshot(&self) -> SyncState {
        self.state.lock().unwrap_or_else(|p| p.into_inner()).clone()
    }

    pub fn update(&self, f: impl FnOnce(&mut SyncState)) {
        f(&mut self.state.lock().unwrap_or_else(|p| p.into_inner()));
    }

    /// Wakes the engine now (after a sale, or from "sync now").
    pub fn trigger(&self) {
        self.wake.notify_one();
    }

    pub fn waker(&self) -> Arc<Notify> {
        self.wake.clone()
    }

    pub fn to_json(&self) -> Value {
        let s = self.snapshot();
        json!({
            "paired": s.paired, "online": s.online, "revoked": s.revoked, "lastOkAt": s.last_ok_at, "lastError": s.last_error,
            "lastPushAt": s.last_push_at, "lastPullAt": s.last_pull_at, "clockDriftSeconds": s.clock_drift_seconds,
            "consecutiveFailures": s.consecutive_failures,
        })
    }
}
