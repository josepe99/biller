//! `/__test/*`: create test data in a running server (feature `test-support`, never in release builds).
//! Used by the PosApi conformance suite, which drives this server through `HttpPosApi`.

use crate::error::{ApiError, ApiResult};
use crate::session::join;
use crate::AppState;
use axum::extract::{Path, State};
use axum::routing::{get, post};
use axum::{Json, Router};
use edge_store::auth::hash_password;
use edge_store::AppResult;
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU64, Ordering};

static COUNTER: AtomicU64 = AtomicU64::new(1);
const NOW: &str = "2026-01-01T00:00:00.000Z";
const ROLE: &str = "c00000000000000000000001"; // "Cajero" of the dev fixture
pub const PASSWORD: &str = "caja123";

fn oid(prefix: &str) -> String {
    format!("{prefix}{:022x}", COUNTER.fetch_add(1, Ordering::SeqCst) + (std::process::id() as u64) * 1_000_000)
}

pub fn routes(state: AppState) -> Router {
    Router::new()
        .route("/__test/new-store", post(new_store))
        .route("/__test/product", post(new_product))
        .route("/__test/customer", post(new_customer))
        .route("/__test/product/:id/price", post(set_price))
        .route("/__test/product/:id/stock", get(stock))
        .with_state(state)
}

async fn run<T: Send + 'static>(st: &AppState, f: impl FnOnce(&edge_store::Store) -> AppResult<T> + Send + 'static) -> ApiResult<T> {
    let store = st.store.clone();
    tokio::task::spawn_blocking(move || f(&store)).await.map_err(join)?.map_err(ApiError::from)
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct NewStore {
    /// false: a cashier without an open register
    #[serde(default = "yes")]
    open_register: bool,
}
fn yes() -> bool {
    true
}

/// A cashier, an admin password to use and (optionally) an open register on its own checkout with a block of numbers.
async fn new_store(State(st): State<AppState>, body: Option<Json<NewStore>>) -> ApiResult<Json<Value>> {
    let open = body.map(|b| b.open_register).unwrap_or(true);
    let (user_id, checkout_id, email) = (oid("d1"), oid("c1"), format!("{}@test.local", oid("u")));
    let last_sequence = (COUNTER.fetch_add(1, Ordering::SeqCst) % 1000) * 10_000;
    let hash = tokio::task::spawn_blocking(|| hash_password(PASSWORD)).await.map_err(join)??;
    let (u, c, e) = (user_id.clone(), checkout_id.clone(), email.clone());
    run(&st, move |store| {
        store.apply_page("users", &[json!({ "id": u, "email": e, "name": "Test", "lastname": "Cashier", "password": hash, "role": "USER", "updatedAt": NOW })])?;
        store.apply_page("user_roles", &[json!({ "id": oid("e1"), "userId": u, "roleId": ROLE, "updatedAt": NOW })])?;
        store.apply_page("checkouts", &[json!({ "id": c, "name": "Caja test", "invoicePrefix": "001", "invoiceMiddle": "001", "invoiceSequence": 0, "isPrincipal": false, "updatedAt": NOW })])?;
        store.add_number_block(&c, last_sequence as i64 + 1, last_sequence as i64 + 500)?;
        if open {
            store.open_register(&u, &c, 0.0, None)?;
        }
        Ok(())
    })
    .await?;
    Ok(Json(json!({
        "email": email, "password": PASSWORD, "userId": user_id, "adminPassword": "admin123",
        "checkout": { "id": checkout_id, "prefix": "001", "middle": "001", "lastSequence": last_sequence },
    })))
}

#[derive(Deserialize)]
struct NewProduct {
    name: Option<String>,
    price: Option<f64>,
    iva: Option<f64>,
    discount: Option<f64>,
    barcode: Option<String>,
}

async fn new_product(State(st): State<AppState>, Json(b): Json<NewProduct>) -> ApiResult<Json<Value>> {
    let id = oid("a1");
    let barcode = b.barcode.unwrap_or_else(|| format!("77{}", COUNTER.fetch_add(1, Ordering::SeqCst) + 1_000_000_000));
    let row = json!({
        "id": id, "name": b.name.unwrap_or_else(|| format!("Producto {id}")), "price": b.price.unwrap_or(10000.0), "barcode": barcode,
        "stock": 100, "discount": b.discount.unwrap_or(0.0), "unity": "UN", "iva": b.iva.unwrap_or(10.0), "updatedAt": NOW
    });
    let r = row.clone();
    run(&st, move |store| store.apply_page("products", &[r])).await?;
    let p = run(&st, move |store| store.product(&id)).await?;
    Ok(Json(serde_json::to_value(p).unwrap_or(Value::Null)))
}

#[derive(Deserialize)]
struct NewCustomerBody {
    name: Option<String>,
    ruc: Option<String>,
}

async fn new_customer(State(st): State<AppState>, Json(b): Json<NewCustomerBody>) -> ApiResult<Json<Value>> {
    let id = oid("b1");
    let name = b.name.unwrap_or_else(|| format!("Cliente {id}"));
    let ruc = b.ruc.unwrap_or_else(|| format!("{}-1", COUNTER.fetch_add(1, Ordering::SeqCst) + 3_000_000));
    let row = json!({ "id": id, "name": name, "ruc": ruc, "updatedAt": NOW });
    run(&st, move |store| store.apply_page("customers", &[row])).await?;
    Ok(Json(json!({ "id": id, "name": name, "ruc": ruc })))
}

#[derive(Deserialize)]
struct Price {
    price: f64,
}

async fn set_price(State(st): State<AppState>, Path(id): Path<String>, Json(b): Json<Price>) -> ApiResult<Json<Value>> {
    run(&st, move |store| store.test_set_product_price(&id, b.price)).await?;
    Ok(Json(json!({ "ok": true })))
}

async fn stock(State(st): State<AppState>, Path(id): Path<String>) -> ApiResult<Json<Value>> {
    let p = run(&st, move |store| store.product(&id)).await?;
    Ok(Json(json!({ "stock": p.map(|p| p.stock) })))
}
