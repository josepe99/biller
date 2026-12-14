//! `dev-seed` / test data: loads reference data from a JSON fixture shaped like the pull API
//! (`{ "<entity>": [rows] }`). A user row may carry `plainPassword`, which is hashed instead of `password`.

use crate::auth::hash_password;
use crate::db::Store;
use crate::error::{AppError, AppResult};
use crate::time::{new_id, now_iso};
use rusqlite::params;
use serde_json::Value;

/// Order matters only for readability: rows reference each other by id without foreign keys.
const ORDER: [&str; 10] =
    ["permissions", "roles", "role_permissions", "users", "user_roles", "categories", "products", "customers", "checkouts", "settings"];

impl Store {
    pub fn seed(&self, fixture: &Value) -> AppResult<()> {
        let obj = fixture.as_object().ok_or_else(|| AppError::new("INVALID_FIXTURE", "El archivo de datos no es un objeto."))?;
        for entity in ORDER {
            let Some(rows) = obj.get(entity).and_then(Value::as_array) else { continue };
            let mut rows = rows.clone();
            if entity == "users" {
                for row in rows.iter_mut() {
                    if let Some(plain) = row.get("plainPassword").and_then(Value::as_str).map(String::from) {
                        row["password"] = Value::String(hash_password(&plain)?);
                    }
                }
            }
            self.apply_page(entity, &rows)?;
        }
        if let Some(blocks) = obj.get("blocks").and_then(Value::as_array) {
            for b in blocks {
                let checkout =
                    b.get("checkoutId").and_then(Value::as_str).ok_or_else(|| AppError::new("INVALID_FIXTURE", "blocks.checkoutId"))?;
                let from = b.get("fromSeq").and_then(Value::as_i64).unwrap_or(1);
                let to = b.get("toSeq").and_then(Value::as_i64).unwrap_or(from);
                self.add_number_block(checkout, from, to)?;
            }
        }
        Ok(())
    }

    /// Registers a reserved range of invoice numbers (the sync engine does this with the cloud's answer).
    pub fn add_number_block(&self, checkout_id: &str, from_seq: i64, to_seq: i64) -> AppResult<String> {
        self.tx(|tx| {
            let id = new_id();
            tx.execute(
                "INSERT INTO number_blocks(id, checkout_id, from_seq, to_seq, next_seq, created_at) VALUES (?1,?2,?3,?4,?3,?5)",
                params![id, checkout_id, from_seq, to_seq, now_iso()],
            )?;
            Ok(id)
        })
    }
}
#[cfg(feature = "test-support")]
impl Store {
    pub fn test_set_product_price(&self, id: &str, price: f64) -> AppResult<()> {
        self.tx(|tx| {
            tx.execute("UPDATE products SET price = ?2 WHERE id = ?1", params![id, price])?;
            Ok(())
        })
    }
}
