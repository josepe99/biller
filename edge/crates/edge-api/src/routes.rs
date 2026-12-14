use crate::error::{ApiError, ApiResult};
use crate::openapi::RouteDoc;
use crate::session::{self, cookie_header, join, require, require_permission};
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, patch, post, put, MethodRouter};
use axum::{Json, Router};
use edge_store::catalog::ProductSearch;
use edge_store::sales::PaymentInput;
use edge_store::{AppResult, Store};
use serde::Deserialize;
use serde_json::{json, Map, Value};

/// One route: its documentation and its handler. The router AND `openapi.json` are built from this table.
struct Def {
    doc: RouteDoc,
    handler: MethodRouter<AppState>,
}

fn def(method: &'static str, path: &'static str, auth: &'static str, summary: &'static str, handler: MethodRouter<AppState>) -> Def {
    Def { doc: RouteDoc { method, path, summary, auth }, handler }
}

/// axum path syntax from an OpenAPI one: `/x/{id}` -> `/x/:id`.
fn axum_path(openapi: &str) -> String {
    openapi.replace('{', ":").replace('}', "")
}

fn defs() -> Vec<Def> {
    vec![
        def("POST", "/v1/auth/login", "public", "Log in with email and password; sets the session cookie", post(login)),
        def("POST", "/v1/auth/logout", "session", "End the session", post(logout)),
        def("GET", "/v1/auth/session", "session", "Current user, permissions and expiry", get(current_session)),
        def("POST", "/v1/auth/heartbeat", "session", "Record activity and extend the session", post(heartbeat)),
        def(
            "POST",
            "/v1/auth/authorize-admin",
            "session",
            "Check an administrator password for a sensitive operation",
            post(authorize_admin),
        ),
        def("GET", "/v1/products", "products:read", "Search products (search, category, stock, page, pageSize)", get(products)),
        def("GET", "/v1/products/by-barcode/{code}", "session", "Product by exact barcode (null when none)", get(product_by_barcode)),
        def("GET", "/v1/customers/suggest", "session", "Customers whose name or RUC contains q", get(customers_suggest)),
        def(
            "GET",
            "/v1/customers/by-ruc/{ruc}",
            "session",
            "Customer by RUC, with or without check digit (null when none)",
            get(customer_by_ruc),
        ),
        def("POST", "/v1/customers", "customers:create", "Create a customer on this server (synced later)", post(customer_create)),
        def("GET", "/v1/checkouts", "session", "Checkouts of this server", get(checkouts)),
        def(
            "GET",
            "/v1/cash-registers/active",
            "session",
            "The open cash register of the logged-in user (null when none)",
            get(register_active),
        ),
        def("POST", "/v1/cash-registers/open", "cashRegister:create", "Open a cash register", post(register_open)),
        def("POST", "/v1/cash-registers/{id}/close", "cashRegister:update", "Close a cash register", post(register_close)),
        def("GET", "/v1/draft", "session", "The open cart (null when there is none)", get(draft_get)),
        def("POST", "/v1/draft/items", "session", "Add a product to the cart", post(draft_add)),
        def(
            "PATCH",
            "/v1/draft/items/{productId}",
            "session",
            "Change a line quantity (0 removes it and needs an admin password)",
            patch(draft_set_quantity),
        ),
        def("DELETE", "/v1/draft/items/{productId}", "session", "Remove a line (needs an admin password)", delete(draft_remove)),
        def("PUT", "/v1/draft/customer", "session", "Set or clear the cart customer", put(draft_customer)),
        def(
            "POST",
            "/v1/draft/charge",
            "session",
            "Charge the cart: assigns the invoice number and queues the sale for the cloud",
            post(draft_charge),
        ),
        def("GET", "/v1/sales", "sales:read", "Sales history (page, pageSize)", get(sales_history)),
        def(
            "GET",
            "/v1/sales/latest",
            "session",
            "Latest invoice of the logged-in user with its neighbours (null when none)",
            get(sale_latest),
        ),
        def("GET", "/v1/sales/{saleNumber}", "session", "One invoice with its neighbours (null when none)", get(sale_by_number)),
        def("GET", "/v1/settings/public", "session", "Business data, inactivity settings and capabilities", get(settings_public)),
        def("GET", "/v1/sync/status", "session", "Sync state: connectivity, pending commands, last sync", get(sync_status)),
        def("POST", "/v1/sync/run", "session", "Ask the sync engine to run now", post(sync_run)),
        def("GET", "/v1/sync/rejected", "session", "Commands the cloud rejected", get(sync_rejected)),
        def("GET", "/v1/health", "public", "Liveness: { ok, version, schema }", get(health)),
    ]
}

/// Documentation of every route (for `openapi.json`).
pub fn docs() -> Vec<RouteDoc> {
    defs().into_iter().map(|d| d.doc).collect()
}

pub fn build(state: AppState) -> Router {
    let mut router = Router::new();
    for d in defs() {
        // Authentication happens BEFORE the body is read, so an anonymous caller always gets 401.
        let handler = if d.doc.auth == "public" {
            d.handler
        } else {
            d.handler.route_layer(axum::middleware::from_fn_with_state(state.clone(), require_session))
        };
        router = router.route(&axum_path(d.doc.path), handler);
    }
    router.with_state(state)
}

/// Rejects requests without a live session (the handlers still resolve the user and permissions themselves).
async fn require_session(
    State(st): State<AppState>,
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> Result<Response, ApiError> {
    require(&st, request.headers()).await?;
    Ok(next.run(request).await)
}

/// Runs store work on the blocking pool (SQLite and bcrypt block).
async fn blocking<T: Send + 'static>(state: &AppState, f: impl FnOnce(&Store) -> AppResult<T> + Send + 'static) -> ApiResult<T> {
    let store = state.store.clone();
    tokio::task::spawn_blocking(move || f(&store)).await.map_err(join)?.map_err(ApiError::from)
}

fn no_cache(mut response: Response) -> Response {
    response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

/* ---------------------------------- auth ---------------------------------- */

#[derive(Deserialize)]
struct Login {
    email: String,
    password: String,
}

fn session_json(s: &edge_store::auth::Session) -> Value {
    json!({ "user": s.user, "permissions": s.permissions, "expiresAt": s.expires_at })
}

async fn login(State(st): State<AppState>, headers: HeaderMap, Json(body): Json<Login>) -> ApiResult<Response> {
    let ua = headers.get(header::USER_AGENT).and_then(|v| v.to_str().ok()).map(String::from);
    let s = blocking(&st, move |store| store.login(&body.email, &body.password, ua.as_deref(), None)).await?;
    let mut res = Json(session_json(&s)).into_response();
    res.headers_mut().insert(
        header::SET_COOKIE,
        HeaderValue::from_str(&cookie_header(&s.id, edge_store::auth::SESSION_MINUTES * 60 * 24 * 5)).expect("ascii"),
    );
    Ok(no_cache(res))
}

async fn logout(State(st): State<AppState>, headers: HeaderMap) -> ApiResult<Response> {
    if let Some(token) = session::token(&headers) {
        blocking(&st, move |store| store.logout(&token)).await?;
    }
    let mut res = Json(json!({ "ok": true })).into_response();
    res.headers_mut().insert(header::SET_COOKIE, HeaderValue::from_str(&cookie_header("", 0)).expect("ascii"));
    Ok(res)
}

async fn current_session(State(st): State<AppState>, headers: HeaderMap) -> ApiResult<Response> {
    let s = require(&st, &headers).await?;
    Ok(no_cache(Json(session_json(&s)).into_response()))
}

async fn heartbeat(State(st): State<AppState>, headers: HeaderMap) -> ApiResult<Response> {
    let s = require(&st, &headers).await?;
    let s = blocking(&st, move |store| store.heartbeat(&s.id)).await?;
    Ok(no_cache(Json(session_json(&s)).into_response()))
}

#[derive(Deserialize)]
struct AdminPassword {
    password: String,
}

async fn authorize_admin(State(st): State<AppState>, headers: HeaderMap, Json(body): Json<AdminPassword>) -> ApiResult<Json<Value>> {
    let s = require(&st, &headers).await?;
    blocking(&st, move |store| store.authorize_admin(&s.user.id, &body.password)).await?;
    Ok(Json(json!({ "ok": true })))
}

/* -------------------------------- catalog -------------------------------- */

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ProductQuery {
    search: Option<String>,
    category: Option<String>,
    stock: Option<String>,
    page: Option<i64>,
    page_size: Option<i64>,
}

async fn products(State(st): State<AppState>, headers: HeaderMap, Query(q): Query<ProductQuery>) -> ApiResult<Json<Value>> {
    require_permission(&st, &headers, "products", "read").await?;
    let search = ProductSearch { search: q.search, category: q.category, stock: q.stock, page: q.page, page_size: q.page_size };
    let page = blocking(&st, move |store| store.search_products(&search)).await?;
    Ok(Json(serde_json::to_value(page).unwrap_or(Value::Null)))
}

async fn product_by_barcode(State(st): State<AppState>, headers: HeaderMap, Path(code): Path<String>) -> ApiResult<Json<Value>> {
    require(&st, &headers).await?;
    let p = blocking(&st, move |store| store.product_by_barcode(&code)).await?;
    Ok(Json(serde_json::to_value(p).unwrap_or(Value::Null)))
}

#[derive(Deserialize)]
struct SuggestQuery {
    #[serde(default)]
    q: String,
}

async fn customers_suggest(State(st): State<AppState>, headers: HeaderMap, Query(q): Query<SuggestQuery>) -> ApiResult<Json<Value>> {
    require(&st, &headers).await?;
    let rows = blocking(&st, move |store| store.suggest_customers(&q.q)).await?;
    Ok(Json(serde_json::to_value(rows).unwrap_or(Value::Null)))
}

async fn customer_by_ruc(State(st): State<AppState>, headers: HeaderMap, Path(ruc): Path<String>) -> ApiResult<Json<Value>> {
    require(&st, &headers).await?;
    let c = blocking(&st, move |store| store.customer_by_ruc(&ruc)).await?;
    Ok(Json(serde_json::to_value(c).unwrap_or(Value::Null)))
}

#[derive(Deserialize)]
struct NewCustomer {
    name: String,
    #[serde(default)]
    ruc: String,
    email: Option<String>,
    phone: Option<String>,
    address: Option<String>,
}

async fn customer_create(State(st): State<AppState>, headers: HeaderMap, Json(b): Json<NewCustomer>) -> ApiResult<Json<Value>> {
    require_permission(&st, &headers, "customers", "create").await?;
    let c =
        blocking(&st, move |store| store.create_customer(&b.name, &b.ruc, b.email.as_deref(), b.phone.as_deref(), b.address.as_deref()))
            .await?;
    Ok(Json(serde_json::to_value(c).unwrap_or(Value::Null)))
}

async fn checkouts(State(st): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    require(&st, &headers).await?;
    let rows = blocking(&st, |store| store.checkouts()).await?;
    Ok(Json(serde_json::to_value(rows).unwrap_or(Value::Null)))
}

/* ------------------------------ cash registers ------------------------------ */

async fn register_active(State(st): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let s = require(&st, &headers).await?;
    let r = blocking(&st, move |store| store.active_register(&s.user.id)).await?;
    Ok(Json(serde_json::to_value(r).unwrap_or(Value::Null)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OpenRegister {
    checkout_id: String,
    #[serde(default)]
    initial_cash: f64,
    opening_notes: Option<String>,
}

async fn register_open(State(st): State<AppState>, headers: HeaderMap, Json(b): Json<OpenRegister>) -> ApiResult<Json<Value>> {
    let s = require_permission(&st, &headers, "cashRegister", "create").await?;
    let r = blocking(&st, move |store| store.open_register(&s.user.id, &b.checkout_id, b.initial_cash, b.opening_notes.as_deref())).await?;
    Ok(Json(serde_json::to_value(r).unwrap_or(Value::Null)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CloseRegister {
    #[serde(default)]
    final_amounts: Map<String, Value>,
    closing_notes: Option<String>,
}

async fn register_close(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(b): Json<CloseRegister>,
) -> ApiResult<Json<Value>> {
    let s = require_permission(&st, &headers, "cashRegister", "update").await?;
    let r = blocking(&st, move |store| store.close_register(&id, &s.user.id, &b.final_amounts, b.closing_notes.as_deref(), false)).await?;
    Ok(Json(serde_json::to_value(r).unwrap_or(Value::Null)))
}

/* ----------------------------------- cart ----------------------------------- */

fn to_json<T: serde::Serialize>(v: T) -> Json<Value> {
    Json(serde_json::to_value(v).unwrap_or(Value::Null))
}

async fn draft_get(State(st): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let s = require(&st, &headers).await?;
    Ok(to_json(blocking(&st, move |store| store.draft_get(&s.user.id)).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddItem {
    product_id: String,
    quantity: Option<f64>,
}

async fn draft_add(State(st): State<AppState>, headers: HeaderMap, Json(b): Json<AddItem>) -> ApiResult<Json<Value>> {
    let s = require(&st, &headers).await?;
    Ok(to_json(blocking(&st, move |store| store.draft_add_item(&s.user.id, &b.product_id, b.quantity.unwrap_or(1.0))).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SetQuantity {
    quantity: f64,
    admin_password: Option<String>,
}

async fn draft_set_quantity(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(product_id): Path<String>,
    Json(b): Json<SetQuantity>,
) -> ApiResult<Json<Value>> {
    let s = require(&st, &headers).await?;
    Ok(to_json(
        blocking(&st, move |store| store.draft_set_quantity(&s.user.id, &product_id, b.quantity, b.admin_password.as_deref())).await?,
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoveItem {
    #[serde(default)]
    admin_password: String,
}

async fn draft_remove(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(product_id): Path<String>,
    body: Option<Json<RemoveItem>>,
) -> ApiResult<Json<Value>> {
    let s = require(&st, &headers).await?;
    let pw = body.map(|Json(b)| b.admin_password).unwrap_or_default();
    Ok(to_json(blocking(&st, move |store| store.draft_remove_item(&s.user.id, &product_id, &pw)).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SetCustomer {
    customer_id: Option<String>,
}

async fn draft_customer(State(st): State<AppState>, headers: HeaderMap, Json(b): Json<SetCustomer>) -> ApiResult<Json<Value>> {
    let s = require(&st, &headers).await?;
    Ok(to_json(blocking(&st, move |store| store.draft_set_customer(&s.user.id, b.customer_id.as_deref())).await?))
}

#[derive(Deserialize)]
struct Charge {
    payments: Vec<PaymentInput>,
}

async fn draft_charge(State(st): State<AppState>, headers: HeaderMap, Json(b): Json<Charge>) -> ApiResult<Json<Value>> {
    let s = require(&st, &headers).await?;
    let number = blocking(&st, move |store| store.draft_charge(&s.user.id, &b.payments)).await?;
    st.sync.trigger();
    Ok(Json(json!({ "saleNumber": number })))
}

/* ----------------------------------- sales ----------------------------------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PageQuery {
    page: Option<i64>,
    page_size: Option<i64>,
}

async fn sales_history(State(st): State<AppState>, headers: HeaderMap, Query(q): Query<PageQuery>) -> ApiResult<Json<Value>> {
    require_permission(&st, &headers, "sales", "read").await?;
    Ok(to_json(blocking(&st, move |store| store.sales_history(q.page.unwrap_or(1), q.page_size.unwrap_or(20))).await?))
}

async fn sale_latest(State(st): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let s = require(&st, &headers).await?;
    Ok(to_json(blocking(&st, move |store| store.sale_view(&s.user.id, None)).await?))
}

async fn sale_by_number(State(st): State<AppState>, headers: HeaderMap, Path(number): Path<String>) -> ApiResult<Json<Value>> {
    let s = require(&st, &headers).await?;
    Ok(to_json(blocking(&st, move |store| store.sale_view(&s.user.id, Some(&number))).await?))
}

/* ---------------------------- settings, sync, health ---------------------------- */

async fn settings_public(State(st): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    require(&st, &headers).await?;
    let (business, inactivity) = blocking(&st, |store| Ok((store.setting("business_setting")?, store.inactivity_config()?))).await?;
    Ok(Json(json!({
        "business": business,
        "inactivity": inactivity,
        // The invoice e-mail is sent by the cloud when it receives the sale, so it works whenever the cloud has e-mail set up.
        "invoiceEmailConfigured": true,
        "capabilities": { "online": st.sync.online(), "posTerminal": false, "qr": false },
    })))
}

async fn sync_status(State(st): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    require(&st, &headers).await?;
    let (pending, applied, rejected) = blocking(&st, |store| store.read(edge_store::outbox::counts)).await?;
    let mut status = st.sync.status();
    if let Some(o) = status.as_object_mut() {
        o.insert("pending".into(), json!(pending));
        o.insert("applied".into(), json!(applied));
        o.insert("rejected".into(), json!(rejected));
    }
    Ok(Json(status))
}

async fn sync_run(State(st): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    require(&st, &headers).await?;
    st.sync.trigger();
    Ok(Json(json!({ "ok": true })))
}

async fn sync_rejected(State(st): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    require(&st, &headers).await?;
    let rows = blocking(&st, |store| store.read(|c| edge_store::outbox::list(c, Some("rejected")))).await?;
    Ok(to_json(rows))
}

async fn health(State(st): State<AppState>) -> ApiResult<Json<Value>> {
    let schema = blocking(&st, |store| store.schema_version()).await?;
    Ok(Json(json!({ "ok": true, "version": st.version, "schema": schema })))
}
