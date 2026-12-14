//! Outbox: commands for the cloud, written in the SAME transaction as the business change that
//! produced them, so a sale can never exist without its command (nor the other way round).

use crate::error::AppResult;
use crate::time::{new_id, now_iso};
use rusqlite::{params, Connection};
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct OutboxRow {
    pub seq: i64,
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub payload: Value,
    pub occurred_at: String,
    pub status: String,
    pub attempts: i64,
    pub code: Option<String>,
    pub message: Option<String>,
    pub cloud_id: Option<String>,
}

/// Appends a command. Returns its id (a UUID v7: the idempotency key the cloud remembers).
pub fn enqueue(c: &Connection, kind: &str, payload: &Value, occurred_at: &str) -> AppResult<String> {
    let id = new_id();
    c.execute(
        "INSERT INTO outbox(id, type, payload, occurred_at, status, created_at) VALUES (?1, ?2, ?3, ?4, 'pending', ?5)",
        params![id, kind, payload.to_string(), occurred_at, now_iso()],
    )?;
    Ok(id)
}

fn map(r: &rusqlite::Row) -> rusqlite::Result<OutboxRow> {
    let payload: String = r.get(3)?;
    Ok(OutboxRow {
        seq: r.get(0)?,
        id: r.get(1)?,
        kind: r.get(2)?,
        payload: serde_json::from_str(&payload).unwrap_or(Value::Null),
        occurred_at: r.get(4)?,
        status: r.get(5)?,
        attempts: r.get(6)?,
        code: r.get(7)?,
        message: r.get(8)?,
        cloud_id: r.get(9)?,
    })
}

const COLS: &str = "seq, id, type, payload, occurred_at, status, attempts, code, message, cloud_id";

pub fn list(c: &Connection, status: Option<&str>) -> AppResult<Vec<OutboxRow>> {
    let sql = match status {
        Some(_) => format!("SELECT {COLS} FROM outbox WHERE status = ?1 ORDER BY seq"),
        None => format!("SELECT {COLS} FROM outbox ORDER BY seq"),
    };
    let mut stmt = c.prepare(&sql)?;
    let rows = match status {
        Some(s) => stmt.query_map([s], map)?.collect::<Result<Vec<_>, _>>()?,
        None => stmt.query_map([], map)?.collect::<Result<Vec<_>, _>>()?,
    };
    Ok(rows)
}

pub fn counts(c: &Connection) -> AppResult<(i64, i64, i64)> {
    let n = |s: &str| -> rusqlite::Result<i64> {
        c.query_row("SELECT COUNT(*) FROM outbox WHERE status = ?1", [s], |r| r.get(0))
    };
    Ok((n("pending")? + n("inflight")?, n("applied")?, n("rejected")?))
}