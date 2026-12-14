use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use edge_api::{router, AppState, NoSync};
use edge_store::Store;
use http_body_util::BodyExt;
use serde_json::{json, Value};
use std::sync::Arc;
use tower::ServiceExt;

fn app() -> axum::Router {
    let store = Store::open_memory().unwrap();
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/dev-seed.json");
    store.seed(&serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()).unwrap();
    router(AppState { store: Arc::new(store), version: "test", sync: Arc::new(NoSync) })
}

struct Reply {
    status: StatusCode,
    body: Value,
    cookie: Option<String>,
}

async fn call(app: &axum::Router, method: Method, uri: &str, cookie: Option<&str>, body: Option<Value>) -> Reply {
    let mut req = Request::builder().method(method).uri(uri);
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, format!("sessionId={c}"));
    }
    let req = match body {
        Some(b) => req.header(header::CONTENT_TYPE, "application/json").body(Body::from(b.to_string())).unwrap(),
        None => req.body(Body::empty()).unwrap(),
    };
    let res = app.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let cookie = res.headers().get(header::SET_COOKIE).and_then(|v| v.to_str().ok()).map(String::from);
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    Reply { status, body: serde_json::from_slice(&bytes).unwrap_or(Value::Null), cookie }
}

async fn login(app: &axum::Router, email: &str, password: &str) -> String {
    let r = call(app, Method::POST, "/v1/auth/login", None, Some(json!({ "email": email, "password": password }))).await;
    assert_eq!(r.status, StatusCode::OK, "{:?}", r.body);
    let cookie = r.cookie.unwrap();
    assert!(cookie.contains("HttpOnly") && cookie.contains("SameSite=Lax"));
    cookie.split(';').next().unwrap().trim_start_matches("sessionId=").to_string()
}

#[tokio::test]
async fn health_is_public() {
    let r = call(&app(), Method::GET, "/v1/health", None, None).await;
    assert_eq!((r.status, r.body["ok"].clone(), r.body["schema"].clone()), (StatusCode::OK, json!(true), json!(1)));
}

#[tokio::test]
async fn every_protected_route_answers_401_without_a_session() {
    let app = app();
    for d in edge_api::openapi::document(&edge_api::openapi::docs_for_tests(), "t")["paths"].as_object().unwrap() {
        for (method, op) in d.1.as_object().unwrap() {
            if op["x-auth"] == "public" {
                continue;
            }
            let uri =
                d.0.replace("{code}", "x")
                    .replace("{ruc}", "x")
                    .replace("{id}", "x")
                    .replace("{productId}", "x")
                    .replace("{saleNumber}", "x");
            let m = Method::from_bytes(method.to_uppercase().as_bytes()).unwrap();
            let body = (m != Method::GET).then(|| json!({}));
            let r = call(&app, m, &uri, None, body).await;
            assert_eq!(r.status, StatusCode::UNAUTHORIZED, "{method} {uri} must need a session");
            assert_eq!(r.body["code"], "UNAUTHENTICATED");
        }
    }
}

#[tokio::test]
async fn login_session_heartbeat_logout() {
    let app = app();
    let bad = call(&app, Method::POST, "/v1/auth/login", None, Some(json!({ "email": "cajero@pos.com", "password": "mala" }))).await;
    assert_eq!((bad.status, bad.body["code"].clone()), (StatusCode::UNAUTHORIZED, json!("INVALID_CREDENTIALS")));

    let token = login(&app, "cajero@pos.com", "caja123").await;
    let s = call(&app, Method::GET, "/v1/auth/session", Some(&token), None).await;
    assert_eq!(s.body["user"]["email"], "cajero@pos.com");
    assert!(s.body["permissions"].as_array().unwrap().iter().any(|p| p == "sales:create"));
    assert_eq!(call(&app, Method::POST, "/v1/auth/heartbeat", Some(&token), None).await.status, StatusCode::OK);

    let out = call(&app, Method::POST, "/v1/auth/logout", Some(&token), None).await;
    assert!(out.cookie.unwrap().contains("Max-Age=0"));
    let after = call(&app, Method::GET, "/v1/auth/session", Some(&token), None).await;
    assert_eq!((after.status, after.body["code"].clone()), (StatusCode::UNAUTHORIZED, json!("SESSION_EXPIRED")));
}

#[tokio::test]
async fn permissions_are_checked_from_the_session_not_the_request() {
    let app = app();
    // the admin of the fixture has no role assignments, hence no permissions
    let admin = login(&app, "admin@pos.com", "admin123").await;
    let r = call(&app, Method::GET, "/v1/products", Some(&admin), None).await;
    assert_eq!((r.status, r.body["code"].clone()), (StatusCode::FORBIDDEN, json!("FORBIDDEN")));
    let cashier = login(&app, "cajero@pos.com", "caja123").await;
    assert_eq!(call(&app, Method::GET, "/v1/products?search=yerba", Some(&cashier), None).await.status, StatusCode::OK);
}

#[tokio::test]
async fn a_whole_sale_through_http() {
    let app = app();
    let t = login(&app, "cajero@pos.com", "caja123").await;
    let t = t.as_str();

    let reg = call(
        &app,
        Method::POST,
        "/v1/cash-registers/open",
        Some(t),
        Some(json!({ "checkoutId": "cc0000000000000000000001", "initialCash": 1000 })),
    )
    .await;
    assert_eq!(reg.status, StatusCode::OK, "{:?}", reg.body);
    assert_eq!(call(&app, Method::GET, "/v1/cash-registers/active", Some(t), None).await.body["status"], "OPEN");

    assert_eq!(call(&app, Method::GET, "/v1/draft", Some(t), None).await.body, Value::Null);
    let p = call(&app, Method::GET, "/v1/products/by-barcode/7790000000001", Some(t), None).await;
    let pid = p.body["id"].as_str().unwrap().to_string();
    let add = call(&app, Method::POST, "/v1/draft/items", Some(t), Some(json!({ "productId": pid, "quantity": 2 }))).await;
    assert_eq!(add.body["items"][0]["quantity"], 2);
    let bad = call(&app, Method::POST, "/v1/draft/items", Some(t), Some(json!({ "productId": pid, "quantity": 0 }))).await;
    assert_eq!((bad.status, bad.body["code"].clone()), (StatusCode::BAD_REQUEST, json!("INVALID_QUANTITY")));

    let rm = call(&app, Method::DELETE, &format!("/v1/draft/items/{pid}"), Some(t), Some(json!({ "adminPassword": "nope" }))).await;
    assert_eq!(rm.body["code"], "ADMIN_AUTH_INVALID");

    let sale =
        call(&app, Method::POST, "/v1/draft/charge", Some(t), Some(json!({ "payments": [{ "method": "CASH", "amount": 22000 }] }))).await;
    assert_eq!(sale.body["saleNumber"], "001-001-0000001");

    let view = call(&app, Method::GET, "/v1/sales/001-001-0000001", Some(t), None).await;
    assert_eq!((view.body["total"].clone(), view.body["status"].clone()), (json!(22000.0), json!("COMPLETED")));
    assert_eq!(call(&app, Method::GET, "/v1/sales/latest", Some(t), None).await.body["saleNumber"], "001-001-0000001");
    assert_eq!(call(&app, Method::GET, "/v1/sales/001-001-0009999", Some(t), None).await.body, Value::Null);

    let st = call(&app, Method::GET, "/v1/sync/status", Some(t), None).await;
    assert_eq!(st.body["pending"], 2); // register + sale
    let cfg = call(&app, Method::GET, "/v1/settings/public", Some(t), None).await;
    assert_eq!(cfg.body["capabilities"], json!({ "online": false, "posTerminal": false, "qr": false }));
    assert_eq!(cfg.body["inactivity"]["timeoutMinutes"], 30);
}

#[tokio::test]
async fn malformed_bodies_are_client_errors_not_crashes() {
    let app = app();
    let t = login(&app, "cajero@pos.com", "caja123").await;
    let req = Request::builder()
        .method(Method::POST)
        .uri("/v1/draft/items")
        .header(header::COOKIE, format!("sessionId={t}"))
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from("{not json"))
        .unwrap();
    assert!(app.clone().oneshot(req).await.unwrap().status().is_client_error());
}

/// `openapi.json` is generated from the route table; the committed copy must match.
#[test]
fn openapi_json_has_no_drift() {
    let committed = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../openapi.json")).unwrap_or_default();
    let generated = edge_api::openapi::generated();
    if std::env::var("UPDATE_OPENAPI").is_ok() {
        std::fs::write(concat!(env!("CARGO_MANIFEST_DIR"), "/../../openapi.json"), &generated).unwrap();
        return;
    }
    assert_eq!(committed.replace("\r\n", "\n"), generated, "run with UPDATE_OPENAPI=1 to regenerate edge/openapi.json");
}
