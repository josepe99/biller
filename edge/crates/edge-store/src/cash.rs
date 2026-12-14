//! Cash registers: open and close, with their commands queued in the same transaction.

use crate::db::Store;
use crate::error::{AppError, AppResult};
use crate::outbox;
use crate::time::{new_id, now_iso};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Map, Value};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CashRegister {
    pub id: String,
    pub checkout_id: String,
    pub opened_by_id: String,
    pub closed_by_id: Option<String>,
    pub opened_at: String,
    pub closed_at: Option<String>,
    pub status: String,
    pub initial_cash: f64,
    pub expected_money: Option<Value>,
    pub missing_money: Option<Value>,
    pub opening_notes: Option<String>,
    pub closing_notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CheckoutInfo {
    pub id: String,
    pub name: String,
    pub invoice_prefix: String,
    pub invoice_middle: String,
    pub is_principal: bool,
    /// An OPEN register of this checkout, if any (so the UI can say who has it)
    pub open_register_id: Option<String>,
}

const REG_COLS: &str = "id, checkout_id, opened_by, closed_by, opened_at, closed_at, status, initial_cash, expected_money, missing_money, opening_notes, closing_notes";

fn map(r: &rusqlite::Row) -> rusqlite::Result<CashRegister> {
    let json =
        |i: usize| -> rusqlite::Result<Option<Value>> { Ok(r.get::<_, Option<String>>(i)?.and_then(|s| serde_json::from_str(&s).ok())) };
    Ok(CashRegister {
        id: r.get(0)?,
        checkout_id: r.get(1)?,
        opened_by_id: r.get(2)?,
        closed_by_id: r.get(3)?,
        opened_at: r.get(4)?,
        closed_at: r.get(5)?,
        status: r.get(6)?,
        initial_cash: r.get(7)?,
        expected_money: json(8)?,
        missing_money: json(9)?,
        opening_notes: r.get(10)?,
        closing_notes: r.get(11)?,
    })
}

/// camelCase key of a PaymentMethod, as the cloud stores it in `expectedMoney` (`CREDIT_CARD` -> `creditCard`).
pub fn method_key(method: &str) -> String {
    method
        .to_lowercase()
        .split(['_', ' '])
        .enumerate()
        .map(|(i, part)| {
            if i == 0 {
                part.to_string()
            } else {
                let mut c = part.chars();
                c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
            }
        })
        .collect()
}

/// A register created here has a UUID as id; one that came from the cloud has its 24-char ObjectId.
pub fn register_ref(id: &str) -> Value {
    if id.len() == 24 && id.bytes().all(|b| b.is_ascii_hexdigit()) {
        json!({ "cloudId": id })
    } else {
        json!({ "clientId": id })
    }
}

pub fn active_register_for(c: &Connection, user_id: &str) -> AppResult<Option<CashRegister>> {
    Ok(c.query_row(
        &format!("SELECT {REG_COLS} FROM cash_registers WHERE opened_by = ?1 AND status = 'OPEN' AND deleted_at IS NULL ORDER BY opened_at DESC LIMIT 1"),
        [user_id],
        map,
    )
    .optional()?)
}

/// Expected money per method: income transactions of the register + the initial cash (cash).
fn expected_money(c: &Connection, reg: &CashRegister, until: &str) -> AppResult<Map<String, Value>> {
    let mut stmt = c.prepare(
        "SELECT payment_method, SUM(amount) FROM transactions
         WHERE cash_register_id = ?1 AND created_at >= ?2 AND created_at <= ?3 GROUP BY payment_method ORDER BY payment_method",
    )?;
    let mut sums: Vec<(String, f64)> = vec![];
    for row in stmt.query_map(params![reg.id, reg.opened_at, until], |r| Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?)))? {
        let (m, a) = row?;
        sums.push((method_key(&m), a));
    }
    let cash = method_key("CASH");
    match sums.iter_mut().find(|(k, _)| *k == cash) {
        Some((_, a)) => *a += reg.initial_cash,
        None => sums.push((cash, reg.initial_cash)),
    }
    Ok(sums.into_iter().map(|(k, v)| (k, json!(v))).collect())
}

impl Store {
    pub fn checkouts(&self) -> AppResult<Vec<CheckoutInfo>> {
        self.read(|c| {
            let mut stmt = c.prepare(
                "SELECT k.id, k.name, k.invoice_prefix, k.invoice_middle, k.is_principal,
                        (SELECT r.id FROM cash_registers r WHERE r.checkout_id = k.id AND r.status = 'OPEN' AND r.deleted_at IS NULL)
                 FROM checkouts k WHERE k.deleted_at IS NULL ORDER BY k.is_principal DESC, k.name",
            )?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(CheckoutInfo {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        invoice_prefix: r.get(2)?,
                        invoice_middle: r.get(3)?,
                        is_principal: r.get::<_, i64>(4)? != 0,
                        open_register_id: r.get(5)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn active_register(&self, user_id: &str) -> AppResult<Option<CashRegister>> {
        self.read(|c| active_register_for(c, user_id))
    }

    pub fn register_by_id(&self, id: &str) -> AppResult<Option<CashRegister>> {
        self.read(|c| Ok(c.query_row(&format!("SELECT {REG_COLS} FROM cash_registers WHERE id = ?1"), [id], map).optional()?))
    }

    pub fn open_register(&self, user_id: &str, checkout_id: &str, initial_cash: f64, notes: Option<&str>) -> AppResult<CashRegister> {
        if !initial_cash.is_finite() || initial_cash < 0.0 {
            return Err(AppError::new("INVALID_AMOUNT", "El monto inicial no es válido."));
        }
        self.tx(|tx| {
            let known: bool = tx
                .query_row("SELECT 1 FROM checkouts WHERE id = ?1 AND deleted_at IS NULL", [checkout_id], |_| Ok(()))
                .optional()?
                .is_some();
            if !known {
                return Err(AppError::new("CHECKOUT_NOT_FOUND", "La caja no existe."));
            }
            if active_register_for(tx, user_id)?.is_some() {
                return Err(AppError::new("USER_HAS_OPEN_REGISTER", "Ya tienes una caja abierta."));
            }
            let busy: bool = tx
                .query_row("SELECT 1 FROM cash_registers WHERE checkout_id = ?1 AND status = 'OPEN' AND deleted_at IS NULL", [checkout_id], |_| Ok(()))
                .optional()?
                .is_some();
            if busy {
                return Err(AppError::new("CHECKOUT_ALREADY_OPEN", "Esa caja ya está abierta por otro usuario."));
            }
            let (id, now) = (new_id(), now_iso());
            let notes = notes.map(str::trim).filter(|s| !s.is_empty());
            tx.execute(
                "INSERT INTO cash_registers(id, cloud_id, checkout_id, opened_by, opened_at, status, initial_cash, opening_notes, dirty, updated_at)
                 VALUES (?1, NULL, ?2, ?3, ?4, 'OPEN', ?5, ?6, 1, ?4)",
                params![id, checkout_id, user_id, now, initial_cash, notes],
            )?;
            outbox::enqueue(
                tx,
                "cashRegister.open",
                &json!({ "clientId": id, "checkoutId": checkout_id, "openedById": user_id, "initialCash": initial_cash, "openingNotes": notes, "openedAt": now }),
                &now,
            )?;
            Ok(tx.query_row(&format!("SELECT {REG_COLS} FROM cash_registers WHERE id = ?1"), [&id], map)?)
        })
    }

    /// Closes a register: computes expected and missing money (like the cloud) and queues the close command.
    /// `assume_exact` is the automatic close of an idle cashier: the counted money is assumed equal to the expected one.
    pub fn close_register(
        &self,
        id: &str,
        closed_by: &str,
        final_amounts: &Map<String, Value>,
        notes: Option<&str>,
        assume_exact: bool,
    ) -> AppResult<CashRegister> {
        self.tx(|tx| {
            let reg = tx
                .query_row(&format!("SELECT {REG_COLS} FROM cash_registers WHERE id = ?1"), [id], map)
                .optional()?
                .ok_or_else(|| AppError::new("CASH_REGISTER_NOT_FOUND", "La caja no existe."))?;
            if reg.status != "OPEN" {
                return Err(AppError::new("CASH_REGISTER_CLOSED", "La caja ya está cerrada."));
            }
            let now = now_iso();
            let expected = expected_money(tx, &reg, &now)?;
            let finals: &Map<String, Value> = if assume_exact { &expected } else { final_amounts };
            let mut missing = Map::new();
            let mut keys: Vec<&String> = expected.keys().chain(finals.keys()).collect();
            keys.sort();
            keys.dedup();
            for k in keys {
                let e = expected.get(k).and_then(Value::as_f64).unwrap_or(0.0);
                let f = finals.get(k).and_then(Value::as_f64).unwrap_or(0.0);
                missing.insert(k.clone(), json!(e - f));
            }
            let notes = notes.map(str::trim).filter(|s| !s.is_empty());
            tx.execute(
                "UPDATE cash_registers SET status = 'CLOSED', closed_by = ?2, closed_at = ?3, expected_money = ?4, missing_money = ?5,
                   closing_notes = ?6, dirty = 1, updated_at = ?3 WHERE id = ?1",
                params![id, closed_by, now, Value::Object(expected.clone()).to_string(), Value::Object(missing).to_string(), notes],
            )?;
            let mut payload = json!({
                "cashRegisterRef": register_ref(id), "closedById": closed_by, "finalAmounts": Value::Object(finals.clone()),
                "closingNotes": notes, "closedAt": now,
            });
            if assume_exact {
                payload["assumeExactCount"] = json!(true);
            }
            outbox::enqueue(tx, "cashRegister.close", &payload, &now)?;
            Ok(tx.query_row(&format!("SELECT {REG_COLS} FROM cash_registers WHERE id = ?1"), [id], map)?)
        })
    }
}
impl Store {
    /// Background housekeeping: drops expired sessions and, when the inactivity setting asks for it, logs out idle
    /// cashiers and closes their open register assuming the count equals the expected money (as the cloud does).
    /// Returns how many registers were closed.
    pub fn sweep_inactivity(&self) -> AppResult<usize> {
        self.purge_expired_sessions()?;
        let cfg = self.inactivity_config()?;
        if !cfg.enabled {
            return Ok(0);
        }
        let threshold = crate::time::iso(chrono::Utc::now() - chrono::Duration::minutes(cfg.timeout_minutes));
        let idle: Vec<(String, String)> = self.read(|c| {
            let mut stmt = c.prepare(
                "SELECT r.id, r.opened_by FROM cash_registers r
                 WHERE r.status = 'OPEN' AND r.deleted_at IS NULL
                   AND COALESCE((SELECT MAX(s.last_activity_at) FROM sessions s WHERE s.user_id = r.opened_by), r.opened_at) < ?1",
            )?;
            let rows = stmt.query_map([&threshold], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })?;
        let mut closed = 0;
        for (register, user) in idle {
            if cfg.auto_close_cash_register {
                self.close_register(&register, &user, &Map::new(), Some("Cierre automático por inactividad"), true)?;
                closed += 1;
            }
            self.tx(|tx| Ok(tx.execute("DELETE FROM sessions WHERE user_id = ?1", [&user])?))?;
        }
        Ok(closed)
    }
}
