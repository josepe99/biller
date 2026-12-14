#![allow(dead_code)]
use edge_store::sales::PaymentInput;
use edge_store::Store;
use edge_sync::{CloudClient, Engine, SyncConfig, SyncHandle};
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;
use wiremock::MockServer;

pub const CASHIER: &str = "d00000000000000000000002";
pub const CHECKOUT: &str = "cc0000000000000000000001";
pub const YERBA: &str = "aa0000000000000000000001";

pub fn fixture() -> Value {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/dev-seed.json");
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

/// A seeded store with an open register.
pub fn store() -> Arc<Store> {
    let s = Store::open_memory().unwrap();
    s.seed(&fixture()).unwrap();
    s.open_register(CASHIER, CHECKOUT, 0.0, None).unwrap();
    Arc::new(s)
}

pub fn cash(a: f64) -> Vec<PaymentInput> {
    vec![PaymentInput { method: "CASH".into(), amount: a, voucher_identifier: None }]
}

/// One sale through the normal path (so its command lands in the outbox).
pub fn sell(s: &Store) -> String {
    s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
    s.draft_charge(CASHIER, &cash(11000.0)).unwrap()
}

pub fn fast_cfg() -> SyncConfig {
    SyncConfig {
        interval: Duration::from_millis(50),
        max_backoff: Duration::from_millis(200),
        push_batch: 50,
        pull_limit: 2,
        block_size: 100,
        refill_percent: 20,
    }
}

pub fn engine(store: Arc<Store>, server: &MockServer) -> Engine {
    let client = CloudClient::new(&server.uri(), Some(("e0000000000000000000000e".into(), "k".repeat(40)))).unwrap();
    Engine::new(store, client, SyncHandle::new(), fast_cfg())
}

pub fn pending(s: &Store) -> Vec<edge_store::outbox::OutboxRow> {
    s.read(|c| edge_store::outbox::list(c, Some("pending"))).unwrap()
}

pub fn all(s: &Store) -> Vec<edge_store::outbox::OutboxRow> {
    s.read(|c| edge_store::outbox::list(c, None)).unwrap()
}

/// A 200 answer for a push: every command applied, with a made-up cloud id.
pub fn applied_for(body: &Value) -> Value {
    let results: Vec<Value> = body["commands"]
        .as_array()
        .unwrap()
        .iter()
        .enumerate()
        .map(|(i, c)| json!({ "id": c["id"], "status": "APPLIED", "cloudId": format!("64b0000000000000{:08x}", i + 1), "code": null, "message": null }))
        .collect();
    json!({ "results": results })
}

pub fn empty_pull(entity: &str) -> Value {
    json!({ "entity": entity, "items": [], "nextCursor": null, "hasMore": false, "serverTime": "2026-12-14T12:00:00.000Z" })
}
