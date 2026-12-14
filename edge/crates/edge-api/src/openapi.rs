//! OpenAPI document, generated from the same route table that builds the router, so the two cannot drift.
//! `edge/openapi.json` is committed and a test compares it with this output.

use serde_json::{json, Map, Value};

/// (method, path in OpenAPI syntax, summary, who may call it)
pub struct RouteDoc {
    pub method: &'static str,
    pub path: &'static str,
    pub summary: &'static str,
    /// "public", "session" or a `resource:action` permission
    pub auth: &'static str,
}

pub fn document(routes: &[RouteDoc], version: &str) -> Value {
    let mut paths = Map::new();
    for r in routes {
        let entry = paths.entry(r.path.to_string()).or_insert_with(|| json!({}));
        entry[r.method.to_lowercase()] = json!({
            "summary": r.summary,
            "x-auth": r.auth,
            "responses": {
                "200": { "description": "OK" },
                "400": { "description": "Business error: { code, message }" },
                "401": { "description": "No session" },
                "403": { "description": "Missing permission" }
            }
        });
    }
    json!({
        "openapi": "3.0.3",
        "info": { "title": "biller-edge", "version": version, "description": "Local server API. Errors are { code, message }; the session travels in the `sessionId` cookie." },
        "paths": Value::Object(paths),
    })
}

/// Document of the real route table (pretty printed, stable order).
pub fn generated() -> String {
    let mut text = serde_json::to_string_pretty(&document(&crate::routes::docs(), "1")).expect("serializable");
    text.push('\n');
    text
}
/// Route table for tests.
pub fn docs_for_tests() -> Vec<RouteDoc> {
    crate::routes::docs()
}
