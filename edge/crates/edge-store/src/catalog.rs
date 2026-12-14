//! Products and customers (read paths, and the offline creation of customers).

use crate::db::Store;
use crate::error::{AppError, AppResult};
use crate::outbox;
use crate::time::{new_id, now_iso};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::json;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Product {
    pub id: String,
    pub barcode: String,
    pub name: String,
    pub price: f64,
    pub stock: f64,
    pub category: String,
    pub iva: f64,
    pub discount: f64,
    pub unity: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Paginated<T> {
    pub items: Vec<T>,
    pub total_count: i64,
    pub page: i64,
    pub page_size: i64,
    pub total_pages: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct CustomerSuggestion {
    pub id: String,
    pub name: String,
    pub ruc: Option<String>,
    pub phone: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct CustomerRecord {
    pub id: String,
    pub name: String,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub ruc: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct ProductSearch {
    pub search: Option<String>,
    pub category: Option<String>,
    /// "in" (stock > 0) or "out" (stock <= 0)
    pub stock: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

const PRODUCT_SELECT: &str =
    "SELECT p.id, COALESCE(p.barcode,''), p.name, p.price, p.stock, COALESCE(c.name,''), p.iva, p.discount, p.unity
     FROM products p LEFT JOIN categories c ON c.id = p.category_id";

pub(crate) fn map_product(r: &rusqlite::Row) -> rusqlite::Result<Product> {
    Ok(Product {
        id: r.get(0)?,
        barcode: r.get(1)?,
        name: r.get(2)?,
        price: r.get(3)?,
        stock: r.get(4)?,
        category: r.get(5)?,
        iva: r.get(6)?,
        discount: r.get(7)?,
        unity: r.get(8)?,
    })
}

pub fn product_by_id(c: &Connection, id: &str) -> AppResult<Option<Product>> {
    Ok(c.query_row(&format!("{PRODUCT_SELECT} WHERE p.id = ?1 AND p.deleted_at IS NULL"), [id], map_product).optional()?)
}

/// `%` and `_` typed by the user must not act as wildcards.
fn like(q: &str) -> String {
    let escaped = q.trim().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_");
    format!("%{escaped}%")
}

impl Store {
    pub fn product_by_barcode(&self, code: &str) -> AppResult<Option<Product>> {
        self.read(|c| {
            Ok(c.query_row(&format!("{PRODUCT_SELECT} WHERE p.barcode = ?1 AND p.deleted_at IS NULL"), [code.trim()], map_product)
                .optional()?)
        })
    }

    pub fn search_products(&self, q: &ProductSearch) -> AppResult<Paginated<Product>> {
        let page = q.page.unwrap_or(1).max(1);
        let page_size = q.page_size.unwrap_or(20).clamp(1, 200);
        let pattern = q.search.as_deref().filter(|s| !s.trim().is_empty()).map(like);
        let mut conds = vec!["p.deleted_at IS NULL".to_string()];
        let mut args: Vec<String> = vec![];
        if let Some(p) = &pattern {
            args.push(p.clone());
            conds.push(format!("(p.name LIKE ?{0} ESCAPE '\\' OR p.barcode LIKE ?{0} ESCAPE '\\')", args.len()));
        }
        if let Some(cat) = q.category.as_deref().filter(|s| !s.is_empty()) {
            args.push(cat.to_string());
            conds.push(format!("p.category_id = ?{}", args.len()));
        }
        match q.stock.as_deref() {
            Some("in") => conds.push("p.stock > 0".into()),
            Some("out") => conds.push("p.stock <= 0".into()),
            _ => {}
        }
        let where_sql = conds.join(" AND ");
        self.read(|c| {
            let total: i64 =
                c.query_row(&format!("SELECT COUNT(*) FROM products p WHERE {where_sql}"), rusqlite::params_from_iter(args.iter()), |r| {
                    r.get(0)
                })?;
            let mut stmt = c.prepare(&format!(
                "{PRODUCT_SELECT} WHERE {where_sql} ORDER BY p.name COLLATE NOCASE, p.id LIMIT {page_size} OFFSET {}",
                (page - 1) * page_size
            ))?;
            let items = stmt.query_map(rusqlite::params_from_iter(args.iter()), map_product)?.collect::<Result<Vec<_>, _>>()?;
            Ok(Paginated { items, total_count: total, page, page_size, total_pages: (total + page_size - 1) / page_size })
        })
    }

    pub fn suggest_customers(&self, q: &str) -> AppResult<Vec<CustomerSuggestion>> {
        if q.trim().is_empty() {
            return Ok(vec![]);
        }
        let p = like(q);
        self.read(|c| {
            let mut stmt = c.prepare(
                "SELECT id, name, ruc, phone FROM customers
                 WHERE deleted_at IS NULL AND (name LIKE ?1 ESCAPE '\\' OR ruc LIKE ?1 ESCAPE '\\')
                 ORDER BY name COLLATE NOCASE LIMIT 8",
            )?;
            let rows = stmt
                .query_map([p], |r| Ok(CustomerSuggestion { id: r.get(0)?, name: r.get(1)?, ruc: r.get(2)?, phone: r.get(3)? }))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    /// Exact RUC, or the RUC typed without its check digit (`1234567` finds `1234567-8`).
    pub fn customer_by_ruc(&self, ruc: &str) -> AppResult<Option<CustomerRecord>> {
        let ruc = ruc.trim();
        if ruc.is_empty() {
            return Ok(None);
        }
        self.read(|c| {
            Ok(c.query_row(
                "SELECT id, name, email, phone, address, ruc FROM customers
                 WHERE deleted_at IS NULL AND (ruc = ?1 OR ruc LIKE ?2 ESCAPE '\\') ORDER BY (ruc = ?1) DESC LIMIT 1",
                params![ruc, format!("{}-%", ruc.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"))],
                |r| {
                    Ok(CustomerRecord {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        email: r.get(2)?,
                        phone: r.get(3)?,
                        address: r.get(4)?,
                        ruc: r.get(5)?,
                    })
                },
            )
            .optional()?)
        })
    }

    /// Creates a customer on this edge and queues `customer.upsert`. A RUC is required: the cloud keeps it unique
    /// and cannot store a second customer without one.
    pub fn create_customer(
        &self,
        name: &str,
        ruc: &str,
        email: Option<&str>,
        phone: Option<&str>,
        address: Option<&str>,
    ) -> AppResult<CustomerRecord> {
        let (name, ruc) = (name.trim(), ruc.trim());
        if name.is_empty() {
            return Err(AppError::new("INVALID_CUSTOMER", "El nombre del cliente es obligatorio."));
        }
        if ruc.is_empty() {
            return Err(AppError::new("INVALID_CUSTOMER", "El RUC o documento del cliente es obligatorio."));
        }
        let clean = |s: Option<&str>| s.map(str::trim).filter(|s| !s.is_empty()).map(String::from);
        let (email, phone, address) = (clean(email), clean(phone), clean(address));
        self.tx(|tx| {
            let exists: bool =
                tx.query_row("SELECT 1 FROM customers WHERE ruc = ?1 AND deleted_at IS NULL", [ruc], |_| Ok(())).optional()?.is_some();
            if exists {
                return Err(AppError::new("CUSTOMER_RUC_EXISTS", "Ya existe un cliente con ese RUC."));
            }
            let client_id = new_id();
            let id = format!("c_{client_id}");
            let now = now_iso();
            tx.execute(
                "INSERT INTO customers(id, cloud_id, client_id, ruc, name, email, phone, address, dirty, updated_at)
                 VALUES (?1, NULL, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8)",
                params![id, client_id, ruc, name, email, phone, address, now],
            )?;
            outbox::enqueue(
                tx,
                "customer.upsert",
                &json!({ "clientId": client_id, "name": name, "ruc": ruc, "email": email, "phone": phone, "address": address }),
                &now,
            )?;
            Ok(CustomerRecord { id, name: name.into(), email, phone, address, ruc: Some(ruc.into()) })
        })
    }
}
