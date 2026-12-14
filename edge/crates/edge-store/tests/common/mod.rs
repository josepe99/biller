#![allow(dead_code)]
use edge_store::Store;
use serde_json::Value;

pub const CASHIER: &str = "d00000000000000000000002";
pub const ADMIN: &str = "d00000000000000000000001";
pub const CHECKOUT: &str = "cc0000000000000000000001";
pub const YERBA: &str = "aa0000000000000000000001";
pub const GALLETITAS: &str = "aa0000000000000000000002";
pub const ACEITE: &str = "aa0000000000000000000003";

pub fn fixture() -> Value {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/dev-seed.json");
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

/// A store loaded with the dev fixture.
pub fn seeded() -> Store {
    let store = Store::open_memory().unwrap();
    store.seed(&fixture()).unwrap();
    store
}

/// Seeded store where the cashier already has an OPEN register.
pub fn with_register() -> Store {
    let store = seeded();
    store.open_register(CASHIER, CHECKOUT, 0.0, None).unwrap();
    store
}
