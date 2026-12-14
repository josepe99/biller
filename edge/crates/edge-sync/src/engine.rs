//! The sync loop: push the outbox (FIFO), pull reference data (by cursor), keep invoice numbers topped up.
//! Everything it writes goes through `edge-store` transactions, so a crash at any point replays safely:
//! the cloud is idempotent per command id and pull pages are applied together with their cursor.

use crate::client::{CloudClient, CloudError};
use crate::state::SyncHandle;
use edge_core::blocks::needs_refill;
use edge_store::syncstate::CommandResult;
use edge_store::Store;
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;

/// Order matters: roles and permissions before users, users before their assignments.
pub const PULL_ORDER: [&str; 12] = [
    "permissions",
    "roles",
    "role_permissions",
    "users",
    "user_roles",
    "categories",
    "products",
    "customers",
    "checkouts",
    "settings",
    "cash_registers",
    "tombstones",
];

#[derive(Debug, Clone)]
pub struct SyncConfig {
    /// Seconds between cycles when nothing wakes the engine.
    pub interval: Duration,
    pub max_backoff: Duration,
    pub push_batch: usize,
    pub pull_limit: u32,
    /// Numbers requested per block.
    pub block_size: u32,
    /// Ask for a new block when this percentage (or less) of the reserved numbers is left.
    pub refill_percent: u64,
}

impl Default for SyncConfig {
    fn default() -> Self {
        Self {
            interval: Duration::from_secs(15),
            max_backoff: Duration::from_secs(300),
            push_batch: 50,
            pull_limit: 500,
            block_size: 200,
            refill_percent: 20,
        }
    }
}

pub struct Engine {
    pub store: Arc<Store>,
    pub client: CloudClient,
    pub handle: SyncHandle,
    pub cfg: SyncConfig,
}

fn now_iso() -> String {
    edge_store::time::now_iso()
}

impl Engine {
    pub fn new(store: Arc<Store>, client: CloudClient, handle: SyncHandle, cfg: SyncConfig) -> Self {
        Self { store, client, handle, cfg }
    }

    /// Runs until `stop` fires. Stops by itself when the cloud revokes this server.
    pub async fn run(&self, mut stop: tokio::sync::watch::Receiver<bool>) {
        let store = self.store.clone();
        if let Ok(Err(e)) = tokio::task::spawn_blocking(move || store.outbox_requeue_inflight()).await {
            tracing::error!("cannot requeue in-flight commands: {e}");
        }
        let wake = self.handle.waker();
        loop {
            let outcome = self.cycle().await;
            let wait = match &outcome {
                Ok(()) => self.cfg.interval,
                Err(CloudError::Revoked) => {
                    tracing::error!("this server was revoked in the cloud: sync stopped");
                    return;
                }
                Err(_) => self.backoff(),
            };
            tokio::select! {
                _ = tokio::time::sleep(wait) => {}
                _ = wake.notified() => {}
                _ = stop.changed() => return,
            }
        }
    }

    /// Deterministic exponential backoff: 2, 4, 8... seconds up to `max_backoff`.
    pub fn backoff(&self) -> Duration {
        let failures = self.handle.snapshot().consecutive_failures.clamp(1, 12);
        Duration::from_secs(2u64.saturating_pow(failures)).min(self.cfg.max_backoff)
    }

    /// One full pass. Records the outcome in the shared state.
    pub async fn cycle(&self) -> Result<(), CloudError> {
        let result = self.cycle_inner().await;
        match &result {
            Ok(()) => self.handle.update(|s| {
                s.online = true;
                s.last_ok_at = Some(now_iso());
                s.last_error = None;
                s.consecutive_failures = 0;
            }),
            Err(e) => {
                let revoked = matches!(e, CloudError::Revoked);
                let reachable = !matches!(e, CloudError::Network(_));
                self.handle.update(|s| {
                    s.online = reachable && !revoked;
                    s.revoked = s.revoked || revoked;
                    s.last_error = Some(e.to_string());
                    s.consecutive_failures = s.consecutive_failures.saturating_add(1);
                });
            }
        }
        result
    }

    async fn cycle_inner(&self) -> Result<(), CloudError> {
        self.check_clock().await?;
        self.push_all().await?;
        self.pull_all().await?;
        self.refill_blocks().await?;
        Ok(())
    }

    async fn db<T: Send + 'static>(&self, f: impl FnOnce(&Store) -> edge_store::AppResult<T> + Send + 'static) -> Result<T, CloudError> {
        let store = self.store.clone();
        tokio::task::spawn_blocking(move || f(&store))
            .await
            .map_err(|e| CloudError::BadResponse(format!("task: {e}")))?
            .map_err(|e| CloudError::BadResponse(format!("database: {e}")))
    }

    /// Cheap authenticated call that also measures how far the local clock is from the cloud's.
    pub async fn check_clock(&self) -> Result<(), CloudError> {
        let before = chrono::Utc::now();
        let server = self.client.time().await?;
        let after = chrono::Utc::now();
        if let Ok(server) = chrono::DateTime::parse_from_rfc3339(&server) {
            let local_mid = before + (after - before) / 2;
            let drift = (local_mid - server.with_timezone(&chrono::Utc)).num_seconds();
            self.handle.update(|s| s.clock_drift_seconds = Some(drift));
        }
        Ok(())
    }

    /// Sends every pending command, oldest first, in batches. Stops at the first transient failure
    /// (the rest stays pending, in order).
    pub async fn push_all(&self) -> Result<(), CloudError> {
        loop {
            let limit = self.cfg.push_batch;
            let batch = self.db(move |s| s.outbox_take_batch(limit)).await?;
            if batch.is_empty() {
                return Ok(());
            }
            let ids: Vec<String> = batch.iter().map(|r| r.id.clone()).collect();
            let commands: Vec<Value> =
                batch.iter().map(|r| json!({ "id": r.id, "type": r.kind, "occurredAt": r.occurred_at, "payload": r.payload })).collect();

            match self.client.push(&commands).await {
                Ok(results) => {
                    self.record(&ids, results).await?;
                    self.handle.update(|s| s.last_push_at = Some(now_iso()));
                }
                // 400: some command does not match the contract. Find it by sending one by one.
                Err(CloudError::Rejected { status: 400, .. }) if commands.len() > 1 => {
                    for (cmd, id) in commands.iter().zip(&ids) {
                        match self.client.push(std::slice::from_ref(cmd)).await {
                            Ok(results) => self.record(std::slice::from_ref(id), results).await?,
                            Err(CloudError::Rejected { code, message, .. }) => {
                                self.reject_locally(id, &code, &message).await?;
                            }
                            Err(e) => {
                                self.release(&ids).await;
                                return Err(e);
                            }
                        }
                    }
                }
                Err(CloudError::Rejected { code, message, .. }) => {
                    // a single bad command: park it so it cannot block the queue forever
                    self.reject_locally(&ids[0], &code, &message).await?;
                }
                Err(e) => {
                    self.release(&ids).await;
                    return Err(e);
                }
            }
        }
    }

    async fn record(&self, ids: &[String], results: Vec<CommandResult>) -> Result<(), CloudError> {
        // Commands the cloud did not mention (should not happen) go back to pending instead of being lost.
        let missing: Vec<String> = ids.iter().filter(|id| !results.iter().any(|r| &r.id == *id)).cloned().collect();
        self.db(move |s| s.outbox_apply_results(&results)).await?;
        if !missing.is_empty() {
            self.release(&missing).await;
        }
        Ok(())
    }

    async fn release(&self, ids: &[String]) {
        let ids = ids.to_vec();
        if let Err(e) = self.db(move |s| s.outbox_release(&ids)).await {
            tracing::error!("cannot release commands: {e}");
        }
    }

    async fn reject_locally(&self, id: &str, code: &str, message: &str) -> Result<(), CloudError> {
        let r = CommandResult {
            id: id.to_string(),
            status: "REJECTED".into(),
            cloud_id: None,
            code: Some(code.to_string()),
            message: Some(message.to_string()),
        };
        self.db(move |s| s.outbox_apply_results(&[r])).await
    }

    /// Downloads every entity page by page; each page and its cursor are committed together.
    pub async fn pull_all(&self) -> Result<(), CloudError> {
        let mut changed_users = false;
        for entity in PULL_ORDER {
            let mut cursor = self.db(move |s| s.cursor(entity)).await?;
            loop {
                let page = self.client.pull(entity, cursor.as_deref(), self.cfg.pull_limit).await?;
                let (items, next) = (page.items, page.next_cursor.clone());
                if !items.is_empty() && matches!(entity, "users" | "tombstones") {
                    changed_users = true;
                }
                let to_save = next.clone();
                self.db(move |s| s.apply_pull_page(entity, &items, to_save.as_deref())).await?;
                if next.is_some() {
                    cursor = next;
                }
                if !page.has_more {
                    break;
                }
            }
        }
        self.handle.update(|s| s.last_pull_at = Some(now_iso()));
        if changed_users {
            // a user deleted or changed in the cloud must not keep a session here
            self.db(|s| s.drop_orphan_sessions()).await?;
        }
        Ok(())
    }

    /// Keeps invoice numbers topped up for every checkout, BEFORE the cashier runs out.
    pub async fn refill_blocks(&self) -> Result<(), CloudError> {
        let ids = self.db(|s| s.checkout_ids()).await?;
        for checkout in ids {
            let c = checkout.clone();
            let blocks = self.db(move |s| s.blocks_of(&c)).await?;
            if !needs_refill(&blocks, self.cfg.refill_percent) {
                continue;
            }
            let reply = self.client.number_block(&checkout, self.cfg.block_size).await?;
            let c = checkout.clone();
            self.db(move |s| s.store_block(&c, &reply.block_id, reply.from_seq, reply.to_seq)).await?;
        }
        Ok(())
    }

    /// `biller-edge pair`: exchange the code for credentials, store them and the checkouts, then ask for numbers and data.
    pub async fn pair(
        store: Arc<Store>,
        cloud_url: &str,
        code: &str,
        name: &str,
        version: &str,
        cfg: SyncConfig,
    ) -> Result<Engine, CloudError> {
        let client = CloudClient::new(cloud_url, None)?;
        let reply = client.pair(code, name, version).await?;
        let creds = edge_store::syncstate::SyncCreds {
            edge_id: reply.edge_id.clone(),
            api_key: reply.api_key.clone(),
            cloud_url: cloud_url.to_string(),
        };
        let (s, rows) = (store.clone(), reply.checkouts.clone());
        tokio::task::spawn_blocking(move || {
            s.set_sync_creds(&creds)?;
            s.apply_page("checkouts", &rows).map(|_| ())
        })
        .await
        .map_err(|e| CloudError::BadResponse(e.to_string()))?
        .map_err(|e| CloudError::BadResponse(e.to_string()))?;
        let authed = CloudClient::new(cloud_url, Some((reply.edge_id, reply.api_key)))?;
        let handle = SyncHandle::new();
        handle.update(|s| s.paired = true);
        let engine = Engine::new(store, authed, handle, cfg);
        engine.refill_blocks().await?;
        engine.pull_all().await?;
        Ok(engine)
    }
}
