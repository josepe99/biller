//! The cart (a DRAFT sale), charging it, and reading invoices. Charging is ONE transaction: number from the
//! reserved block, totals, payments and the `sale.complete` command are stored together or not at all.

use crate::catalog::{product_by_id, Paginated, Product};
use crate::db::Store;
use crate::error::{AppError, AppResult};
use crate::outbox;
use crate::time::{new_id, now_iso};
use edge_core::blocks::NumberBlock;
use edge_core::calc::{calculate_item_details, PricedProduct};
use edge_core::invoice::format_invoice_number;
use edge_core::totals::{compute_sale_totals, SaleLine};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const PAYMENT_METHODS: [&str; 10] =
    ["CASH", "DEBIT_CARD", "CREDIT_CARD", "TIGO_MONEY", "PERSONAL_PAY", "BANK_TRANSFER", "QR_PAYMENT", "CRYPTO", "CHEQUE", "OTHER"];

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DraftCustomer {
    pub id: String,
    pub name: String,
    pub ruc: Option<String>,
    pub email: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DraftItem {
    pub product_id: String,
    pub quantity: i64,
    pub product: Product,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DraftView {
    pub id: String,
    pub customer: Option<DraftCustomer>,
    pub items: Vec<DraftItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentInput {
    pub method: String,
    pub amount: f64,
    #[serde(default)]
    pub voucher_identifier: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SaleViewItem {
    pub id: String,
    pub barcode: String,
    pub name: String,
    pub quantity: i64,
    pub unit_price: f64,
    #[serde(rename = "unitPriceWithIVA")]
    pub unit_price_with_iva: f64,
    pub price: f64,
    pub discount_percent: f64,
    pub unity: String,
    pub iva_type: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SaleView {
    pub sale_number: String,
    pub date: String,
    pub status: String,
    pub cashier: String,
    pub customer_name: Option<String>,
    pub customer_ruc: Option<String>,
    pub notes: Option<String>,
    pub subtotal: f64,
    pub tax: f64,
    pub discount: f64,
    pub total: f64,
    pub items: Vec<SaleViewItem>,
    pub previous: Option<String>,
    pub next: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SaleSummary {
    pub sale_number: String,
    pub date: String,
    pub status: String,
    pub cashier: String,
    pub customer_name: Option<String>,
    pub total: f64,
}

/// (id, cloud id, client id) of the customer of a sale.
type CustomerRefRow = (String, Option<String>, Option<String>);

struct Ctx {
    register_id: String,
    checkout_id: String,
}

fn no_register() -> AppError {
    AppError::new("NO_CASH_REGISTER", "No tienes una caja abierta.")
}

fn context(c: &Connection, user_id: &str) -> AppResult<Ctx> {
    let reg = crate::cash::active_register_for(c, user_id)?.ok_or_else(no_register)?;
    Ok(Ctx { register_id: reg.id, checkout_id: reg.checkout_id })
}

fn draft_id(c: &Connection, user_id: &str, checkout_id: &str) -> AppResult<Option<String>> {
    Ok(c.query_row("SELECT id FROM sales WHERE user_id = ?1 AND checkout_id = ?2 AND status = 'DRAFT'", [user_id, checkout_id], |r| {
        r.get(0)
    })
    .optional()?)
}

fn ensure_draft(c: &Connection, user_id: &str, ctx: &Ctx) -> AppResult<String> {
    if let Some(id) = draft_id(c, user_id, &ctx.checkout_id)? {
        return Ok(id);
    }
    let (id, client_id, now) = (new_id(), new_id(), now_iso());
    c.execute(
        "INSERT INTO sales(id, client_id, sale_number, status, user_id, checkout_id, cash_register_id, created_at, updated_at)
         VALUES (?1, ?2, ?3, 'DRAFT', ?4, ?5, ?6, ?7, ?7)",
        params![id, client_id, format!("DRAFT-{client_id}"), user_id, ctx.checkout_id, ctx.register_id, now],
    )?;
    Ok(id)
}

fn touch(c: &Connection, sale_id: &str) -> AppResult<()> {
    c.execute("UPDATE sales SET updated_at = ?2 WHERE id = ?1", params![sale_id, now_iso()])?;
    Ok(())
}

/// Whole units only: 1, 2, 3... (the cloud rejects 0, negatives and fractions on add).
fn valid_quantity(q: f64) -> Option<i64> {
    (q.is_finite() && q >= 1.0 && q.fract() == 0.0 && q < 1_000_000.0).then_some(q as i64)
}

fn view_of(c: &Connection, sale_id: &str) -> AppResult<DraftView> {
    let customer = c
        .query_row(
            "SELECT cu.id, cu.name, cu.ruc, cu.email FROM sales s JOIN customers cu ON cu.id = s.customer_id WHERE s.id = ?1",
            [sale_id],
            |r| Ok(DraftCustomer { id: r.get(0)?, name: r.get(1)?, ruc: r.get(2)?, email: r.get(3)? }),
        )
        .optional()?;
    let mut stmt = c.prepare(
        "SELECT i.product_id, i.quantity, i.unit_price, i.list_price, i.discount_percent,
                p.id, COALESCE(p.barcode,''), p.name, p.price, p.stock, COALESCE(k.name,''), p.iva, p.discount, p.unity
         FROM sale_items i JOIN products p ON p.id = i.product_id LEFT JOIN categories k ON k.id = p.category_id
         WHERE i.sale_id = ?1 AND i.deleted_at IS NULL ORDER BY i.created_at, i.id",
    )?;
    let items = stmt
        .query_map([sale_id], |r| {
            let (list_price, discount): (Option<f64>, Option<f64>) = (r.get(3)?, r.get(4)?);
            let unit_price: f64 = r.get(2)?;
            let mut product = Product {
                id: r.get(5)?,
                barcode: r.get(6)?,
                name: r.get(7)?,
                price: r.get(8)?,
                stock: r.get(9)?,
                category: r.get(10)?,
                iva: r.get(11)?,
                discount: r.get(12)?,
                unity: r.get(13)?,
            };
            // The cart shows the price frozen when the product was scanned, which is what will be charged.
            product.price = list_price.unwrap_or(unit_price);
            product.discount = discount.unwrap_or(0.0);
            Ok(DraftItem { product_id: r.get(0)?, quantity: r.get(1)?, product })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(DraftView { id: sale_id.to_string(), customer, items })
}

impl Store {
    pub fn draft_get(&self, user_id: &str) -> AppResult<Option<DraftView>> {
        self.read(|c| {
            let ctx = context(c, user_id)?;
            match draft_id(c, user_id, &ctx.checkout_id)? {
                Some(id) => Ok(Some(view_of(c, &id)?)),
                None => Ok(None),
            }
        })
    }

    pub fn draft_add_item(&self, user_id: &str, product_id: &str, quantity: f64) -> AppResult<DraftView> {
        self.tx(|tx| {
            let ctx = context(tx, user_id)?;
            let qty = valid_quantity(quantity).ok_or_else(|| AppError::new("INVALID_QUANTITY", "La cantidad no es válida."))?;
            let product = product_by_id(tx, product_id)?.ok_or_else(|| AppError::new("PRODUCT_NOT_FOUND", "El producto no existe."))?;
            let sale_id = ensure_draft(tx, user_id, &ctx)?;
            let existing: Option<(String, i64, f64)> = tx
                .query_row(
                    "SELECT id, quantity, unit_price FROM sale_items WHERE sale_id = ?1 AND product_id = ?2 AND deleted_at IS NULL",
                    [&sale_id, product_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            match existing {
                Some((item_id, have, unit_price)) => {
                    let total_qty = have + qty;
                    tx.execute(
                        "UPDATE sale_items SET quantity = ?2, total = ?3 WHERE id = ?1",
                        params![item_id, total_qty, total_qty as f64 * unit_price],
                    )?;
                }
                None => {
                    let d = calculate_item_details(PricedProduct { price: product.price, iva: product.iva, discount: product.discount }, 1.0);
                    tx.execute(
                        "INSERT INTO sale_items(id, sale_id, product_id, quantity, unit_price, total, list_price, discount_percent, created_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                        params![
                            new_id(), sale_id, product_id, qty, d.unit_price_with_iva, qty as f64 * d.unit_price_with_iva,
                            product.price, d.discount_percent.round() as i64, now_iso()
                        ],
                    )?;
                }
            }
            touch(tx, &sale_id)?;
            view_of(tx, &sale_id)
        })
    }

    /// Quantity >= 1 changes the line freely. Quantity 0 removes it and needs an admin password.
    pub fn draft_set_quantity(&self, user_id: &str, product_id: &str, quantity: f64, admin_password: Option<&str>) -> AppResult<DraftView> {
        if quantity == 0.0 {
            return self.draft_remove_item(user_id, product_id, admin_password.unwrap_or(""));
        }
        self.tx(|tx| {
            let ctx = context(tx, user_id)?;
            let qty = valid_quantity(quantity).ok_or_else(|| AppError::new("INVALID_QUANTITY", "La cantidad no es válida."))?;
            let sale_id = draft_id(tx, user_id, &ctx.checkout_id)?.ok_or_else(item_not_found)?;
            let line: Option<(String, f64)> = tx
                .query_row(
                    "SELECT id, unit_price FROM sale_items WHERE sale_id = ?1 AND product_id = ?2 AND deleted_at IS NULL",
                    [&sale_id, product_id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            let (item_id, unit_price) = line.ok_or_else(item_not_found)?;
            tx.execute("UPDATE sale_items SET quantity = ?2, total = ?3 WHERE id = ?1", params![item_id, qty, qty as f64 * unit_price])?;
            touch(tx, &sale_id)?;
            view_of(tx, &sale_id)
        })
    }

    pub fn draft_remove_item(&self, user_id: &str, product_id: &str, admin_password: &str) -> AppResult<DraftView> {
        // Look the line up first (cheap), verify the password OUTSIDE the transaction (bcrypt is slow), then write.
        let found = self.read(|c| {
            let ctx = context(c, user_id)?;
            let sale_id = draft_id(c, user_id, &ctx.checkout_id)?.ok_or_else(item_not_found)?;
            let exists = c
                .query_row(
                    "SELECT 1 FROM sale_items WHERE sale_id = ?1 AND product_id = ?2 AND deleted_at IS NULL",
                    [&sale_id, product_id],
                    |_| Ok(()),
                )
                .optional()?
                .is_some();
            exists.then_some(sale_id).ok_or_else(item_not_found)
        })?;
        let admin_id = self.authorize_admin(user_id, admin_password)?;
        self.tx(|tx| {
            tx.execute(
                "UPDATE sale_items SET deleted_at = ?3, deleted_by = ?4, requested_by = ?5
                 WHERE sale_id = ?1 AND product_id = ?2 AND deleted_at IS NULL",
                params![found, product_id, now_iso(), admin_id, user_id],
            )?;
            touch(tx, &found)?;
            view_of(tx, &found)
        })
    }

    pub fn draft_set_customer(&self, user_id: &str, customer_id: Option<&str>) -> AppResult<DraftView> {
        self.tx(|tx| {
            let ctx = context(tx, user_id)?;
            if let Some(cid) = customer_id {
                let ok =
                    tx.query_row("SELECT 1 FROM customers WHERE id = ?1 AND deleted_at IS NULL", [cid], |_| Ok(())).optional()?.is_some();
                if !ok {
                    return Err(AppError::new("CUSTOMER_NOT_FOUND", "El cliente no existe."));
                }
            }
            let sale_id = ensure_draft(tx, user_id, &ctx)?;
            tx.execute("UPDATE sales SET customer_id = ?2 WHERE id = ?1", params![sale_id, customer_id])?;
            touch(tx, &sale_id)?;
            view_of(tx, &sale_id)
        })
    }

    /// Completes the cart: next invoice number, totals, payments and the `sale.complete` command, atomically.
    pub fn draft_charge(&self, user_id: &str, payments: &[PaymentInput]) -> AppResult<String> {
        self.tx(|tx| {
            let ctx = context(tx, user_id)?;
            let sale_id = draft_id(tx, user_id, &ctx.checkout_id)?.ok_or_else(empty)?;

            struct Line {
                product_id: String,
                quantity: i64,
                unit_price: f64,
                total: f64,
                list_price: Option<f64>,
                discount_percent: Option<i64>,
                iva: f64,
                removed: bool,
                removed_by: Option<String>,
                requested_by: Option<String>,
            }
            let lines: Vec<Line> = {
                let mut stmt = tx.prepare(
                    "SELECT i.product_id, i.quantity, i.unit_price, i.total, i.list_price, i.discount_percent, p.iva,
                            i.deleted_at IS NOT NULL, i.deleted_by, i.requested_by
                     FROM sale_items i JOIN products p ON p.id = i.product_id WHERE i.sale_id = ?1 ORDER BY i.created_at, i.id",
                )?;
                let rows = stmt
                    .query_map([&sale_id], |r| {
                        Ok(Line {
                            product_id: r.get(0)?,
                            quantity: r.get(1)?,
                            unit_price: r.get(2)?,
                            total: r.get(3)?,
                            list_price: r.get(4)?,
                            discount_percent: r.get(5)?,
                            iva: r.get(6)?,
                            removed: r.get(7)?,
                            removed_by: r.get(8)?,
                            requested_by: r.get(9)?,
                        })
                    })?
                    .collect::<Result<Vec<_>, _>>()?;
                rows
            };
            let live: Vec<&Line> = lines.iter().filter(|l| !l.removed).collect();
            if live.is_empty() {
                return Err(empty());
            }
            if payments.is_empty() {
                return Err(AppError::new("INVALID_PAYMENT", "Agrega al menos un pago."));
            }
            for p in payments {
                if !PAYMENT_METHODS.contains(&p.method.as_str()) || !p.amount.is_finite() || p.amount < 0.0 {
                    return Err(AppError::new("INVALID_PAYMENT", "Uno de los pagos no es válido."));
                }
            }

            // number from the reserved block (oldest block with numbers left)
            let (prefix, middle): (String, String) = tx.query_row(
                "SELECT invoice_prefix, invoice_middle FROM checkouts WHERE id = ?1",
                [&ctx.checkout_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            let block: Option<(String, i64, i64, i64)> = tx
                .query_row(
                    "SELECT id, from_seq, to_seq, next_seq FROM number_blocks WHERE checkout_id = ?1 AND next_seq <= to_seq
                     ORDER BY created_at, from_seq LIMIT 1",
                    [&ctx.checkout_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                )
                .optional()?;
            let (block_id, from, to, next) = block.ok_or_else(|| AppError::from(edge_core::CoreError::NoInvoiceNumbers))?;
            let mut nb = NumberBlock { from_seq: from as u64, to_seq: to as u64, next_seq: next as u64 };
            let seq = nb.take().ok_or_else(|| AppError::from(edge_core::CoreError::NoInvoiceNumbers))?;
            tx.execute("UPDATE number_blocks SET next_seq = ?2 WHERE id = ?1", params![block_id, nb.next_seq as i64])?;
            let sale_number = format_invoice_number(&prefix, &middle, seq);

            let totals = compute_sale_totals(
                &live
                    .iter()
                    .map(|l| SaleLine { total: l.total, iva: l.iva, unit_price: l.unit_price, list_price: l.list_price, quantity: l.quantity as f64 })
                    .collect::<Vec<_>>(),
            );
            let now = now_iso();
            tx.execute(
                "UPDATE sales SET sale_number = ?2, status = 'COMPLETED', total = ?3, subtotal = ?4, tax = ?5, discount = ?6,
                   created_at = ?7, updated_at = ?7 WHERE id = ?1",
                params![sale_id, sale_number, totals.total, totals.subtotal, totals.tax, totals.discount, now],
            )?;
            for p in payments {
                let voucher = (p.method != "CASH").then(|| p.voucher_identifier.clone()).flatten().filter(|v| !v.trim().is_empty());
                tx.execute(
                    "INSERT INTO transactions(id, sale_id, payment_method, movement, amount, voucher_identifier, user_id, checkout_id, cash_register_id, created_at)
                     VALUES (?1, ?2, ?3, 'INCOME', ?4, ?5, ?6, ?7, ?8, ?9)",
                    params![new_id(), sale_id, p.method, p.amount, voucher, user_id, ctx.checkout_id, ctx.register_id, now],
                )?;
            }

            // command for the cloud, in the same transaction
            let (client_id, customer): (String, Option<CustomerRefRow>) = (
                tx.query_row("SELECT client_id FROM sales WHERE id = ?1", [&sale_id], |r| r.get(0))?,
                tx.query_row(
                    "SELECT cu.id, cu.cloud_id, cu.client_id FROM sales s JOIN customers cu ON cu.id = s.customer_id WHERE s.id = ?1",
                    [&sale_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?,
            );
            let customer_ref = customer.map(|(id, cloud_id, client)| match (cloud_id, client) {
                (Some(cloud), _) => json!({ "cloudId": cloud }),
                (None, Some(client)) => json!({ "clientId": client }),
                (None, None) => json!({ "cloudId": id }),
            });
            let payload = json!({
                "clientId": client_id,
                "saleNumber": sale_number,
                "checkoutId": ctx.checkout_id,
                "cashRegisterRef": crate::cash::register_ref(&ctx.register_id),
                "userId": user_id,
                "customerRef": customer_ref,
                "createdAt": now,
                "items": lines.iter().map(|l| {
                    let mut item = json!({
                        "productId": l.product_id, "quantity": l.quantity, "unitPrice": l.unit_price, "total": l.total,
                        "listPrice": l.list_price, "discountPercent": l.discount_percent, "removed": l.removed,
                    });
                    if l.removed {
                        item["removedById"] = json!(l.removed_by);
                        item["requestedById"] = json!(l.requested_by);
                    }
                    item
                }).collect::<Vec<Value>>(),
                "payments": payments.iter().map(|p| {
                    let mut o = json!({ "method": p.method, "amount": p.amount });
                    if p.method != "CASH" {
                        if let Some(v) = p.voucher_identifier.as_ref().filter(|v| !v.trim().is_empty()) { o["voucherIdentifier"] = json!(v); }
                    }
                    o
                }).collect::<Vec<Value>>(),
                "totals": { "total": totals.total, "subtotal": totals.subtotal, "tax": totals.tax, "discount": totals.discount },
            });
            outbox::enqueue(tx, "sale.complete", &payload, &now)?;
            Ok(sale_number)
        })
    }

    /// One invoice (the user's latest when `sale_number` is empty) with its neighbours (same cashier).
    pub fn sale_view(&self, user_id: &str, sale_number: Option<&str>) -> AppResult<Option<SaleView>> {
        self.read(|c| {
            let number: Option<String> = match sale_number.map(str::trim).filter(|s| !s.is_empty()) {
                Some(n) => Some(n.to_string()),
                None => c
                    .query_row(
                        "SELECT sale_number FROM sales WHERE user_id = ?1 AND status <> 'DRAFT' ORDER BY created_at DESC, id DESC LIMIT 1",
                        [user_id],
                        |r| r.get(0),
                    )
                    .optional()?,
            };
            let Some(number) = number else { return Ok(None) };
            let head = c
                .query_row(
                    "SELECT s.id, s.created_at, s.status, s.user_id, COALESCE(u.name,''), COALESCE(u.lastname,''), cu.name, cu.ruc, s.notes,
                            s.subtotal, s.tax, s.discount, s.total
                     FROM sales s LEFT JOIN users u ON u.id = s.user_id LEFT JOIN customers cu ON cu.id = s.customer_id
                     WHERE s.sale_number = ?1 AND s.status <> 'DRAFT'",
                    [&number],
                    |r| {
                        Ok((
                            r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?,
                            r.get::<_, String>(4)?, r.get::<_, String>(5)?, r.get::<_, Option<String>>(6)?, r.get::<_, Option<String>>(7)?,
                            r.get::<_, Option<String>>(8)?, r.get::<_, f64>(9)?, r.get::<_, f64>(10)?, r.get::<_, f64>(11)?, r.get::<_, f64>(12)?,
                        ))
                    },
                )
                .optional()?;
            let Some((id, date, status, owner, name, lastname, customer_name, customer_ruc, notes, subtotal, tax, discount, total)) = head else {
                return Ok(None);
            };
            let mut stmt = c.prepare(
                "SELECT i.id, COALESCE(p.barcode,''), COALESCE(p.name,'Producto'), i.quantity, i.unit_price, i.list_price,
                        COALESCE(i.discount_percent,0), COALESCE(p.unity,'UN'), COALESCE(p.iva,10)
                 FROM sale_items i LEFT JOIN products p ON p.id = i.product_id
                 WHERE i.sale_id = ?1 AND i.deleted_at IS NULL ORDER BY i.created_at, i.id",
            )?;
            let items = stmt
                .query_map([&id], |r| {
                    let unit_price: f64 = r.get(4)?;
                    let list: Option<f64> = r.get(5)?;
                    let iva: f64 = r.get(8)?;
                    Ok(SaleViewItem {
                        id: r.get(0)?,
                        barcode: r.get(1)?,
                        name: r.get(2)?,
                        quantity: r.get(3)?,
                        unit_price,
                        unit_price_with_iva: unit_price,
                        price: list.unwrap_or(unit_price),
                        discount_percent: r.get::<_, i64>(6)? as f64,
                        unity: r.get(7)?,
                        iva_type: if iva == 5.0 { "IVA 5%".into() } else { "IVA 10%".into() },
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            let neighbour = |older: bool| -> AppResult<Option<String>> {
                let (cmp, order) = if older { ("<", "DESC") } else { (">", "ASC") };
                Ok(c.query_row(
                    &format!(
                        "SELECT sale_number FROM sales WHERE user_id = ?1 AND status <> 'DRAFT' AND (created_at, id) {cmp} (?2, ?3)
                         ORDER BY created_at {order}, id {order} LIMIT 1"
                    ),
                    params![owner, date, id],
                    |r| r.get(0),
                )
                .optional()?)
            };
            let (previous, next) = (neighbour(true)?, neighbour(false)?);
            Ok(Some(SaleView {
                sale_number: number,
                date,
                status,
                cashier: format!("{name} {lastname}").trim().to_string(),
                customer_name,
                customer_ruc,
                notes,
                subtotal,
                tax,
                discount,
                total,
                items,
                previous,
                next,
            }))
        })
    }

    pub fn sales_history(&self, page: i64, page_size: i64) -> AppResult<Paginated<SaleSummary>> {
        let (page, page_size) = (page.max(1), page_size.clamp(1, 200));
        self.read(|c| {
            let total: i64 = c.query_row("SELECT COUNT(*) FROM sales WHERE status <> 'DRAFT'", [], |r| r.get(0))?;
            let mut stmt = c.prepare(
                "SELECT s.sale_number, s.created_at, s.status, COALESCE(u.name,'') || ' ' || COALESCE(u.lastname,''), cu.name, s.total
                 FROM sales s LEFT JOIN users u ON u.id = s.user_id LEFT JOIN customers cu ON cu.id = s.customer_id
                 WHERE s.status <> 'DRAFT' ORDER BY s.created_at DESC, s.id DESC LIMIT ?1 OFFSET ?2",
            )?;
            let items = stmt
                .query_map(params![page_size, (page - 1) * page_size], |r| {
                    Ok(SaleSummary {
                        sale_number: r.get(0)?,
                        date: r.get(1)?,
                        status: r.get(2)?,
                        cashier: r.get::<_, String>(3)?.trim().to_string(),
                        customer_name: r.get(4)?,
                        total: r.get(5)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(Paginated { items, total_count: total, page, page_size, total_pages: (total + page_size - 1) / page_size })
        })
    }

    /// Reads a product the same way the cart does (used by tests and the API).
    pub fn product(&self, id: &str) -> AppResult<Option<Product>> {
        self.read(|c| product_by_id(c, id))
    }
}

fn item_not_found() -> AppError {
    AppError::new("ITEM_NOT_FOUND", "El producto no está en el carrito.")
}
fn empty() -> AppError {
    AppError::new("DRAFT_EMPTY", "El carrito está vacío.")
}
