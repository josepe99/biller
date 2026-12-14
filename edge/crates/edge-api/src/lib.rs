//! HTTP API of the edge server (`/v1`). Same shapes as the cloud's Server Actions (see `pos-core`).
#![forbid(unsafe_code)]

mod error;
mod routes;
mod session;
#[cfg(feature = "test-support")]
mod test_support;

pub mod openapi;

use axum::Router;
use edge_store::Store;
use std::sync::Arc;

pub use error::ApiError;

/// What the handlers share. `sync` is filled by the sync engine (phase 4).
#[derive(Clone)]
pub struct AppState {
    pub store: Arc<Store>,
    pub version: &'static str,
    pub sync: Arc<dyn SyncInfo>,
}

/// Read-only view of the sync engine for `/v1/sync/*` and `/v1/settings/public`.
pub trait SyncInfo: Send + Sync {
    fn status(&self) -> serde_json::Value;
    /// Whether the cloud answered recently.
    fn online(&self) -> bool;
    /// Asks the engine to sync now (returns immediately).
    fn trigger(&self);
}

/// Used until the sync engine exists, and in tests.
pub struct NoSync;
impl SyncInfo for NoSync {
    fn status(&self) -> serde_json::Value {
        serde_json::json!({ "online": false, "paired": false })
    }
    fn online(&self) -> bool {
        false
    }
    fn trigger(&self) {}
}

pub fn router(state: AppState) -> Router {
    let app = routes::build(state.clone());
    #[cfg(feature = "test-support")]
    let app = app.merge(test_support::routes(state));
    app
}
