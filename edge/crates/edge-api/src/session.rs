use crate::error::{ApiError, ApiResult};
use crate::AppState;
use axum::http::{header, HeaderMap};
use edge_store::auth::{can, Session};

pub const COOKIE: &str = "sessionId";

pub fn token(headers: &HeaderMap) -> Option<String> {
    headers
        .get(header::COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .filter_map(|kv| kv.trim().split_once('='))
        .find(|(k, _)| *k == COOKIE)
        .map(|(_, v)| v.to_string())
}

/// The session behind the cookie (never a user id from the body). Runs on the blocking pool.
pub async fn require(state: &AppState, headers: &HeaderMap) -> ApiResult<Session> {
    let Some(token) = token(headers) else {
        return Err(ApiError::new("UNAUTHENTICATED", "Inicia sesión para continuar."));
    };
    let store = state.store.clone();
    tokio::task::spawn_blocking(move || store.session(&token)).await.map_err(join)?.map_err(Into::into)
}

/// Session + permission `resource:action` (`resource:manage` implies every action).
pub async fn require_permission(state: &AppState, headers: &HeaderMap, resource: &str, action: &str) -> ApiResult<Session> {
    let session = require(state, headers).await?;
    if can(&session.permissions, resource, action) {
        Ok(session)
    } else {
        Err(ApiError::new("FORBIDDEN", "No tienes permiso para hacer esto."))
    }
}

pub fn join(e: tokio::task::JoinError) -> ApiError {
    tracing::error!("blocking task failed: {e}");
    ApiError::new("INTERNAL", "Error interno.")
}

pub fn cookie_header(token: &str, max_age_secs: i64) -> String {
    format!("{COOKIE}={token}; HttpOnly; SameSite=Lax; Path=/; Max-Age={max_age_secs}")
}
