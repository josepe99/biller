//! HTTP client of the sync API (`/api/sync/*`). Errors are classified so the engine knows what to do:
//! retry later (network, 5xx, 429), stop (revoked), or give up on one item (4xx).

use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;
use thiserror::Error;

#[derive(Debug, Error, Clone, PartialEq)]
pub enum CloudError {
    /// No answer: the cloud is unreachable or too slow. Keep the data, retry with backoff.
    #[error("sin conexión con la nube: {0}")]
    Network(String),
    /// 5xx or 429: the cloud is up but cannot serve now. Retry later.
    #[error("la nube no puede atender ahora (HTTP {0})")]
    Unavailable(u16),
    /// 401: bad or unknown key.
    #[error("credenciales de sincronización inválidas")]
    Unauthorized,
    /// 403 EDGE_REVOKED: stop syncing and tell the cashier.
    #[error("este servidor fue revocado en la nube")]
    Revoked,
    /// Any other 4xx: the request itself is wrong (`code` from the body).
    #[error("{code}: {message}")]
    Rejected { status: u16, code: String, message: String },
    #[error("respuesta inesperada de la nube: {0}")]
    BadResponse(String),
}

impl CloudError {
    /// Worth retrying later without changing anything.
    pub fn is_transient(&self) -> bool {
        matches!(self, CloudError::Network(_) | CloudError::Unavailable(_))
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairReply {
    pub edge_id: String,
    pub api_key: String,
    pub checkouts: Vec<Value>,
    pub server_time: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullReply {
    pub items: Vec<Value>,
    pub next_cursor: Option<String>,
    pub has_more: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockReply {
    pub block_id: String,
    pub checkout_id: String,
    pub from_seq: i64,
    pub to_seq: i64,
}

#[derive(Clone)]
pub struct CloudClient {
    http: reqwest::Client,
    base: String,
    auth: Option<(String, String)>,
}

impl CloudClient {
    pub fn new(base_url: &str, auth: Option<(String, String)>) -> Result<Self, CloudError> {
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(30))
            .user_agent(concat!("biller-edge/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| CloudError::Network(e.to_string()))?;
        Ok(Self { http, base: base_url.trim_end_matches('/').to_string(), auth })
    }

    fn request(&self, method: reqwest::Method, path: &str) -> reqwest::RequestBuilder {
        let mut r = self.http.request(method, format!("{}/api/sync/{path}", self.base));
        if let Some((edge_id, key)) = &self.auth {
            r = r.bearer_auth(key).header("X-Edge-Id", edge_id);
        }
        r
    }

    async fn send<T: for<'de> Deserialize<'de>>(&self, req: reqwest::RequestBuilder) -> Result<T, CloudError> {
        let res = req.send().await.map_err(|e| CloudError::Network(e.without_url().to_string()))?;
        let status = res.status().as_u16();
        let text = res.text().await.map_err(|e| CloudError::Network(e.without_url().to_string()))?;
        if (200..300).contains(&status) {
            return serde_json::from_str(&text).map_err(|e| CloudError::BadResponse(e.to_string()));
        }
        let body: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
        let code = body.get("code").and_then(Value::as_str).unwrap_or("").to_string();
        let message = body.get("message").and_then(Value::as_str).unwrap_or("").to_string();
        Err(match status {
            401 => CloudError::Unauthorized,
            403 if code == "EDGE_REVOKED" => CloudError::Revoked,
            429 | 500..=599 => CloudError::Unavailable(status),
            _ => CloudError::Rejected { status, code, message },
        })
    }

    pub async fn pair(&self, code: &str, name: &str, version: &str) -> Result<PairReply, CloudError> {
        self.send(self.request(reqwest::Method::POST, "pair").json(&json!({ "code": code, "name": name, "version": version }))).await
    }

    pub async fn time(&self) -> Result<String, CloudError> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct T {
            server_time: String,
        }
        Ok(self.send::<T>(self.request(reqwest::Method::GET, "time")).await?.server_time)
    }

    pub async fn pull(&self, entity: &str, cursor: Option<&str>, limit: u32) -> Result<PullReply, CloudError> {
        let mut query = vec![("entity", entity.to_string()), ("limit", limit.to_string())];
        if let Some(c) = cursor {
            query.push(("cursor", c.to_string()));
        }
        self.send(self.request(reqwest::Method::GET, "pull").query(&query)).await
    }

    pub async fn number_block(&self, checkout_id: &str, size: u32) -> Result<BlockReply, CloudError> {
        self.send(self.request(reqwest::Method::POST, "number-blocks").json(&json!({ "checkoutId": checkout_id, "size": size }))).await
    }

    pub async fn push(&self, commands: &[Value]) -> Result<Vec<edge_store::syncstate::CommandResult>, CloudError> {
        #[derive(Deserialize)]
        struct R {
            results: Vec<edge_store::syncstate::CommandResult>,
        }
        Ok(self.send::<R>(self.request(reqwest::Method::POST, "push").json(&json!({ "commands": commands }))).await?.results)
    }
}
