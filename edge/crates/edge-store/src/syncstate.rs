//! State the sync engine needs: credentials, pull cursors, outbox transitions and number blocks.

use crate::db::{meta_get, meta_set, Store};
use crate::error::AppResult;
use crate::outbox::{self, OutboxRow};
use crate::sync_rows::apply_rows;
use crate::time::now_iso;
use edge_core::blocks::NumberBlock;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::Value;

#[derive(Debug, Clone, PartialEq)]
pub struct SyncCreds {
    pub edge_id: String,
    pub api_key: String,
    pub cloud_url: String,
}

/// Outcome of one command, as the cloud answered it (`CommandResult` of the protocol).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandResult {
    pub id: String,
    pub status: String,
    #[serde(default)]
    pub cloud_id: Option<String>,
    #[serde(default)]
    pub code: Option<String>,
    #[serde(default)]
    pub message: Option<String>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockReport {
    pub checkout_id: String,
    pub checkout_name: String,
    pub remaining: u64,
    pub reserved: u64,
}

impl Store {
    pub fn sync_creds(&self) -> AppResult<Option<SyncCreds>> {
        self.read(|c| {
            Ok(match (meta_get(c, "edge_id")?, meta_get(c, "api_key")?, meta_get(c, "cloud_url")?) {
                (Some(edge_id), Some(api_key), Some(cloud_url)) => Some(SyncCreds { edge_id, api_key, cloud_url }),
                _ => None,
            })
        })
    }

    pub fn set_sync_creds(&self, creds: &SyncCreds) -> AppResult<()> {
        self.tx(|tx| {
            meta_set(tx, "edge_id", &creds.edge_id)?;
            meta_set(tx, "api_key", &creds.api_key)?;
            meta_set(tx, "cloud_url", &creds.cloud_url)
        })
    }

    pub fn cursor(&self, entity: &str) -> AppResult<Option<String>> {
        self.read(|c| {
            Ok(c.query_row("SELECT cursor FROM sync_state WHERE entity = ?1", [entity], |r| r.get::<_, Option<String>>(0))
                .optional()?
                .flatten())
        })
    }

    /// Applies one pulled page and moves the cursor in the SAME transaction: a crash replays the page, never skips it.
    pub fn apply_pull_page(&self, entity: &str, items: &[Value], next_cursor: Option<&str>) -> AppResult<usize> {
        self.tx(|tx| {
            let n = apply_rows(tx, entity, items)?;
            tx.execute(
                "INSERT INTO sync_state(entity, cursor, last_pull_at) VALUES (?1, ?2, ?3)
                 ON CONFLICT(entity) DO UPDATE SET cursor = COALESCE(excluded.cursor, sync_state.cursor), last_pull_at = excluded.last_pull_at",
                params![entity, next_cursor, now_iso()],
            )?;
            Ok(n)
        })
    }

    /// At startup: commands that were in flight when the process died go back to pending (the cloud is idempotent).
    pub fn outbox_requeue_inflight(&self) -> AppResult<usize> {
        self.tx(|tx| Ok(tx.execute("UPDATE outbox SET status = 'pending' WHERE status = 'inflight'", [])?))
    }

    /// Takes up to `limit` pending commands in order (FIFO) and marks them in flight.
    pub fn outbox_take_batch(&self, limit: usize) -> AppResult<Vec<OutboxRow>> {
        self.tx(|tx| {
            let mut stmt = tx.prepare(
                "SELECT seq, id, type, payload, occurred_at, status, attempts, code, message, cloud_id FROM outbox
                 WHERE status = 'pending' ORDER BY seq LIMIT ?1",
            )?;
            let rows = stmt
                .query_map([limit as i64], |r| {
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
                })?
                .collect::<Result<Vec<_>, _>>()?;
            drop(stmt);
            for r in &rows {
                tx.execute("UPDATE outbox SET status = 'inflight', attempts = attempts + 1 WHERE id = ?1", [&r.id])?;
            }
            Ok(rows)
        })
    }

    /// The batch could not be delivered (network, 5xx): back to pending, in the same order.
    pub fn outbox_release(&self, ids: &[String]) -> AppResult<()> {
        self.tx(|tx| {
            for id in ids {
                tx.execute("UPDATE outbox SET status = 'pending' WHERE id = ?1 AND status = 'inflight'", [id])?;
            }
            Ok(())
        })
    }

    /// Records the cloud's verdicts. APPLIED learns cloud ids (register, customer, sale) and clears `dirty`;
    /// REJECTED keeps code and message for the "requieren atención" list.
    pub fn outbox_apply_results(&self, results: &[CommandResult]) -> AppResult<()> {
        self.tx(|tx| {
            for r in results {
                let row: Option<(String, String)> =
                    tx.query_row("SELECT type, payload FROM outbox WHERE id = ?1", [&r.id], |x| Ok((x.get(0)?, x.get(1)?))).optional()?;
                let Some((kind, payload)) = row else { continue };
                let payload: Value = serde_json::from_str(&payload).unwrap_or(Value::Null);
                if r.status == "APPLIED" {
                    tx.execute(
                        "UPDATE outbox SET status = 'applied', cloud_id = ?2, code = NULL, message = NULL WHERE id = ?1",
                        params![r.id, r.cloud_id],
                    )?;
                    learn_cloud_ids(tx, &kind, &payload, r.cloud_id.as_deref())?;
                } else {
                    tx.execute(
                        "UPDATE outbox SET status = 'rejected', code = ?2, message = ?3 WHERE id = ?1",
                        params![r.id, r.code.as_deref().unwrap_or("UNKNOWN"), r.message],
                    )?;
                }
            }
            Ok(())
        })
    }

    /// Reserved numbers of a checkout, oldest block first.
    pub fn blocks_of(&self, checkout_id: &str) -> AppResult<Vec<NumberBlock>> {
        self.read(|c| blocks_of(c, checkout_id))
    }

    pub fn checkout_ids(&self) -> AppResult<Vec<String>> {
        self.read(|c| {
            let mut stmt = c.prepare("SELECT id FROM checkouts WHERE deleted_at IS NULL ORDER BY id")?;
            let rows = stmt.query_map([], |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?;
            Ok(rows)
        })
    }

    pub fn store_block(&self, checkout_id: &str, cloud_block_id: &str, from: i64, to: i64) -> AppResult<()> {
        self.tx(|tx| {
            // idempotent: the cloud may answer the same reservation twice (lost response, retry)
            let known: bool = tx.query_row("SELECT 1 FROM number_blocks WHERE cloud_block_id = ?1", [cloud_block_id], |_| Ok(())).optional()?.is_some();
            if !known {
                tx.execute(
                    "INSERT INTO number_blocks(id, checkout_id, from_seq, to_seq, next_seq, cloud_block_id, created_at) VALUES (?1,?2,?3,?4,?3,?5,?6)",
                    params![crate::time::new_id(), checkout_id, from, to, cloud_block_id, now_iso()],
                )?;
            }
            Ok(())
        })
    }

    /// Numbers left per checkout (the screen warns the cashier before they run out).
    pub fn block_reports(&self) -> AppResult<Vec<BlockReport>> {
        let ids = self.checkout_ids()?;
        self.read(|c| {
            let mut out = vec![];
            for id in ids {
                let name: String = c.query_row("SELECT name FROM checkouts WHERE id = ?1", [&id], |r| r.get(0))?;
                let blocks = blocks_of(c, &id)?;
                out.push(BlockReport {
                    checkout_id: id,
                    checkout_name: name,
                    remaining: blocks.iter().map(NumberBlock::remaining).sum(),
                    reserved: blocks.iter().map(|b| b.to_seq - b.from_seq + 1).sum(),
                });
            }
            Ok(out)
        })
    }

    pub fn pending_count(&self) -> AppResult<i64> {
        self.read(|c| Ok(outbox::counts(c)?.0))
    }
}

fn blocks_of(c: &Connection, checkout_id: &str) -> AppResult<Vec<NumberBlock>> {
    let mut stmt =
        c.prepare("SELECT from_seq, to_seq, next_seq FROM number_blocks WHERE checkout_id = ?1 ORDER BY created_at, from_seq")?;
    let rows = stmt
        .query_map([checkout_id], |r| {
            Ok(NumberBlock {
                from_seq: r.get::<_, i64>(0)? as u64,
                to_seq: r.get::<_, i64>(1)? as u64,
                next_seq: r.get::<_, i64>(2)? as u64,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// After the cloud applied a command, remember the ids it created and mark local rows as delivered.
fn learn_cloud_ids(tx: &Connection, kind: &str, payload: &Value, cloud_id: Option<&str>) -> AppResult<()> {
    let client_id = payload.get("clientId").and_then(Value::as_str);
    match (kind, client_id, cloud_id) {
        ("cashRegister.open", Some(cid), Some(cloud)) => {
            // `dirty` stays 1 while a close is still waiting to be delivered
            tx.execute(
                "UPDATE cash_registers SET cloud_id = ?2, dirty = CASE WHEN status = 'OPEN' THEN 0 ELSE dirty END WHERE id = ?1",
                params![cid, cloud],
            )?;
        }
        ("cashRegister.close", _, _) => {
            if let Some(reg) = payload.pointer("/cashRegisterRef/clientId").and_then(Value::as_str) {
                tx.execute("UPDATE cash_registers SET dirty = 0 WHERE id = ?1", [reg])?;
            }
        }
        ("customer.upsert", Some(cid), Some(cloud)) => {
            tx.execute("UPDATE customers SET cloud_id = ?2, dirty = 0 WHERE client_id = ?1", params![cid, cloud])?;
        }
        ("sale.complete", Some(cid), Some(cloud)) => {
            tx.execute("UPDATE sales SET cloud_id = ?2 WHERE client_id = ?1", params![cid, cloud])?;
        }
        _ => {}
    }
    Ok(())
}
