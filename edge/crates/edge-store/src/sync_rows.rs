//! Applies rows downloaded from the cloud (shapes of `sync-protocol` `*Row`). The sync engine calls this once per
//! page inside the page's transaction; `dev-seed` uses it to load reference data from a fixture.

use crate::db::Store;
use crate::error::{AppError, AppResult};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

fn bad(entity: &str, what: &str) -> AppError {
    AppError::new("INVALID_ROW", &format!("fila inválida en {entity}: {what}"))
}

fn s(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).map(String::from)
}
fn req(entity: &str, v: &Value, k: &str) -> AppResult<String> {
    s(v, k).ok_or_else(|| bad(entity, k))
}
fn n(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(Value::as_f64)
}
fn json_text(v: &Value, k: &str) -> Option<String> {
    v.get(k).filter(|x| !x.is_null()).map(Value::to_string)
}

/// Table that holds a pull entity (`tombstones` has none).
fn table_of(entity: &str) -> Option<&'static str> {
    Some(match entity {
        "users" => "users",
        "roles" => "roles",
        "permissions" => "permissions",
        "role_permissions" => "role_permissions",
        "user_roles" => "user_roles",
        "categories" => "categories",
        "products" => "products",
        "customers" => "customers",
        "checkouts" => "checkouts",
        "settings" => "settings",
        "cash_registers" => "cash_registers",
        _ => return None,
    })
}

/// Upserts one page of rows. Rows that this edge changed and has not delivered yet (`dirty`) are not overwritten.
pub fn apply_rows(c: &Connection, entity: &str, items: &[Value]) -> AppResult<usize> {
    let mut applied = 0;
    for row in items {
        if apply_row(c, entity, row)? {
            applied += 1;
        }
    }
    Ok(applied)
}

fn apply_row(c: &Connection, entity: &str, v: &Value) -> AppResult<bool> {
    if entity == "tombstones" {
        let (target, id) = (req(entity, v, "entity")?, req(entity, v, "entityId")?);
        let Some(table) = table_of(&target) else { return Ok(false) };
        let sql = if table == "customers" {
            "DELETE FROM customers WHERE (id = ?1 OR cloud_id = ?1) AND dirty = 0".to_string()
        } else if table == "cash_registers" {
            "DELETE FROM cash_registers WHERE (id = ?1 OR cloud_id = ?1) AND dirty = 0".to_string()
        } else if table == "settings" {
            return Ok(false);
        } else {
            format!("DELETE FROM {table} WHERE id = ?1")
        };
        return Ok(c.execute(&sql, [id])? > 0);
    }
    let updated = req(entity, v, "updatedAt")?;
    let deleted = s(v, "deletedAt");
    match entity {
        "users" => {
            c.execute(
                "INSERT INTO users(id, email, name, lastname, password_hash, role, deleted_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
                 ON CONFLICT(id) DO UPDATE SET email=excluded.email, name=excluded.name, lastname=excluded.lastname,
                   password_hash=excluded.password_hash, role=excluded.role, deleted_at=excluded.deleted_at, updated_at=excluded.updated_at",
                params![req(entity, v, "id")?, req(entity, v, "email")?, req(entity, v, "name")?, s(v, "lastname"), req(entity, v, "password")?, s(v, "role"), deleted, updated],
            )?;
        }
        "roles" => {
            c.execute(
                "INSERT INTO roles(id, name, description, deleted_at, updated_at) VALUES (?1,?2,?3,?4,?5)
                 ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description, deleted_at=excluded.deleted_at, updated_at=excluded.updated_at",
                params![req(entity, v, "id")?, req(entity, v, "name")?, s(v, "description"), deleted, updated],
            )?;
        }
        "permissions" => {
            c.execute(
                "INSERT INTO permissions(id, name, description, resource, action, deleted_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7)
                 ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description, resource=excluded.resource,
                   action=excluded.action, deleted_at=excluded.deleted_at, updated_at=excluded.updated_at",
                params![
                    req(entity, v, "id")?,
                    req(entity, v, "name")?,
                    s(v, "description"),
                    req(entity, v, "resource")?,
                    req(entity, v, "action")?,
                    deleted,
                    updated
                ],
            )?;
        }
        "role_permissions" => {
            c.execute(
                "INSERT INTO role_permissions(id, role_id, permission_id, deleted_at, updated_at) VALUES (?1,?2,?3,?4,?5)
                 ON CONFLICT(id) DO UPDATE SET role_id=excluded.role_id, permission_id=excluded.permission_id, deleted_at=excluded.deleted_at, updated_at=excluded.updated_at",
                params![req(entity, v, "id")?, req(entity, v, "roleId")?, req(entity, v, "permissionId")?, deleted, updated],
            )?;
        }
        "user_roles" => {
            c.execute(
                "INSERT INTO user_roles(id, user_id, role_id, deleted_at, updated_at) VALUES (?1,?2,?3,?4,?5)
                 ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id, role_id=excluded.role_id, deleted_at=excluded.deleted_at, updated_at=excluded.updated_at",
                params![req(entity, v, "id")?, req(entity, v, "userId")?, req(entity, v, "roleId")?, deleted, updated],
            )?;
        }
        "categories" => {
            c.execute(
                "INSERT INTO categories(id, name, color, deleted_at, updated_at) VALUES (?1,?2,?3,?4,?5)
                 ON CONFLICT(id) DO UPDATE SET name=excluded.name, color=excluded.color, deleted_at=excluded.deleted_at, updated_at=excluded.updated_at",
                params![req(entity, v, "id")?, req(entity, v, "name")?, s(v, "color"), deleted, updated],
            )?;
        }
        "products" => {
            c.execute(
                "INSERT INTO products(id, name, description, price, barcode, stock, category_id, discount, unity, iva, deleted_at, updated_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)
                 ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description, price=excluded.price, barcode=excluded.barcode,
                   stock=excluded.stock, category_id=excluded.category_id, discount=excluded.discount, unity=excluded.unity, iva=excluded.iva,
                   deleted_at=excluded.deleted_at, updated_at=excluded.updated_at",
                params![
                    req(entity, v, "id")?, req(entity, v, "name")?, s(v, "description"), n(v, "price").ok_or_else(|| bad(entity, "price"))?,
                    s(v, "barcode"), n(v, "stock").unwrap_or(0.0), s(v, "categoryId"), n(v, "discount").unwrap_or(0.0),
                    s(v, "unity").unwrap_or_else(|| "UN".into()), n(v, "iva").unwrap_or(10.0), deleted, updated
                ],
            )?;
        }
        "customers" => return apply_customer(c, v, &updated, deleted),
        "checkouts" => {
            c.execute(
                "INSERT INTO checkouts(id, name, description, invoice_prefix, invoice_middle, invoice_sequence, is_principal, deleted_at, updated_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
                 ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description, invoice_prefix=excluded.invoice_prefix,
                   invoice_middle=excluded.invoice_middle, invoice_sequence=excluded.invoice_sequence, is_principal=excluded.is_principal,
                   deleted_at=excluded.deleted_at, updated_at=excluded.updated_at",
                params![
                    req(entity, v, "id")?, req(entity, v, "name")?, s(v, "description"), req(entity, v, "invoicePrefix")?,
                    req(entity, v, "invoiceMiddle")?, v.get("invoiceSequence").and_then(Value::as_i64).unwrap_or(0),
                    v.get("isPrincipal").and_then(Value::as_bool).unwrap_or(false) as i64, deleted, updated
                ],
            )?;
        }
        "settings" => {
            c.execute(
                "INSERT INTO settings(name, \"values\", updated_at) VALUES (?1,?2,?3)
                 ON CONFLICT(name) DO UPDATE SET \"values\"=excluded.\"values\", updated_at=excluded.updated_at",
                params![req(entity, v, "name")?, json_text(v, "values").unwrap_or_else(|| "{}".into()), updated],
            )?;
        }
        "cash_registers" => return apply_register(c, v, &updated, deleted),
        other => return Err(bad(other, "entidad desconocida")),
    }
    Ok(true)
}

fn apply_customer(c: &Connection, v: &Value, updated: &str, deleted: Option<String>) -> AppResult<bool> {
    let e = "customers";
    let id = req(e, v, "id")?;
    // a customer created on this edge that the cloud now knows (same RUC): keep the local id, learn the cloud id
    let ruc = s(v, "ruc");
    let local: Option<(String, i64)> = c
        .query_row(
            "SELECT id, dirty FROM customers WHERE id = ?1 OR cloud_id = ?1 OR (cloud_id IS NULL AND ruc IS NOT NULL AND ruc = ?2) LIMIT 1",
            params![id, ruc],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    match local {
        Some((_, 1)) => Ok(false), // not delivered yet: the edge's version wins until the cloud applies it
        Some((local_id, _)) => {
            c.execute(
                "UPDATE customers SET cloud_id = ?2, ruc = ?3, name = ?4, email = ?5, phone = ?6, address = ?7, deleted_at = ?8, updated_at = ?9 WHERE id = ?1",
                params![local_id, id, ruc, req(e, v, "name")?, s(v, "email"), s(v, "phone"), s(v, "address"), deleted, updated],
            )?;
            Ok(true)
        }
        None => {
            c.execute(
                "INSERT INTO customers(id, cloud_id, ruc, name, email, phone, address, dirty, deleted_at, updated_at) VALUES (?1,?1,?2,?3,?4,?5,?6,0,?7,?8)",
                params![id, ruc, req(e, v, "name")?, s(v, "email"), s(v, "phone"), s(v, "address"), deleted, updated],
            )?;
            Ok(true)
        }
    }
}

fn apply_register(c: &Connection, v: &Value, updated: &str, deleted: Option<String>) -> AppResult<bool> {
    let e = "cash_registers";
    let id = req(e, v, "id")?;
    let (checkout, opened_by, opened_at) = (req(e, v, "checkoutId")?, req(e, v, "openedById")?, req(e, v, "openedAt")?);
    let local: Option<(String, i64)> = c
        .query_row(
            "SELECT id, dirty FROM cash_registers
             WHERE id = ?1 OR cloud_id = ?1 OR (cloud_id IS NULL AND checkout_id = ?2 AND opened_by = ?3 AND opened_at = ?4) LIMIT 1",
            params![id, checkout, opened_by, opened_at],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let values = params![
        s(v, "closedById"),
        s(v, "closedAt"),
        req(e, v, "status")?,
        n(v, "initialCash").unwrap_or(0.0),
        json_text(v, "expectedMoney"),
        json_text(v, "missingMoney"),
        s(v, "openingNotes"),
        s(v, "closingNotes"),
        deleted,
        updated
    ];
    match local {
        Some((_, 1)) => Ok(false),
        Some((local_id, _)) => {
            let mut p: Vec<&dyn rusqlite::ToSql> = vec![&local_id, &id];
            p.extend(values.iter().copied());
            c.execute(
                "UPDATE cash_registers SET cloud_id = ?2, closed_by = ?3, closed_at = ?4, status = ?5, initial_cash = ?6, expected_money = ?7,
                   missing_money = ?8, opening_notes = ?9, closing_notes = ?10, deleted_at = ?11, updated_at = ?12 WHERE id = ?1",
                p.as_slice(),
            )?;
            Ok(true)
        }
        None => {
            // The cloud knows an OPEN register on a checkout where this edge already has its own open one (they conflicted
            // while offline). Keep the local one (its open command is rejected by the cloud and shown to the admin);
            // inserting would violate the one-open-register-per-checkout rule and stall the sync forever.
            if req(e, v, "status")? == "OPEN" && deleted.is_none() {
                let clash: bool = c
                    .query_row(
                        "SELECT 1 FROM cash_registers WHERE checkout_id = ?1 AND status = 'OPEN' AND deleted_at IS NULL",
                        [&checkout],
                        |_| Ok(()),
                    )
                    .optional()?
                    .is_some();
                if clash {
                    return Ok(false);
                }
            }
            let mut p: Vec<&dyn rusqlite::ToSql> = vec![&id, &checkout, &opened_by, &opened_at];
            p.extend(values.iter().copied());
            c.execute(
                "INSERT INTO cash_registers(id, cloud_id, checkout_id, opened_by, opened_at, closed_by, closed_at, status, initial_cash,
                   expected_money, missing_money, opening_notes, closing_notes, dirty, deleted_at, updated_at)
                 VALUES (?1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 0, ?13, ?14)",
                p.as_slice(),
            )?;
            Ok(true)
        }
    }
}

impl Store {
    /// Applies a page of cloud rows atomically.
    pub fn apply_page(&self, entity: &str, items: &[Value]) -> AppResult<usize> {
        self.tx(|tx| apply_rows(tx, entity, items))
    }
}
