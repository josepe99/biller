use crate::db::Store;
use crate::error::AppResult;
use rusqlite::OptionalExtension;
use serde_json::Value;

impl Store {
    pub fn setting(&self, name: &str) -> AppResult<Option<Value>> {
        self.read(|c| {
            let raw: Option<String> = c.query_row("SELECT \"values\" FROM settings WHERE name = ?1", [name], |r| r.get(0)).optional()?;
            Ok(raw.and_then(|s| serde_json::from_str(&s).ok()))
        })
    }

    /// Inactivity configuration (same defaults and clamps as `normalizeInactivityConfig` in the cloud).
    pub fn inactivity_config(&self) -> AppResult<InactivityConfig> {
        let v = self.setting("inactivity_setting")?.unwrap_or(Value::Null);
        let num = |k: &str, min: f64, max: f64, d: f64| {
            v.get(k).and_then(Value::as_f64).map_or(d, |n| n.round().clamp(min, max))
        };
        let flag = |k: &str, d: bool| v.get(k).and_then(Value::as_bool).unwrap_or(d);
        Ok(InactivityConfig {
            enabled: flag("enabled", true),
            timeout_minutes: num("timeoutMinutes", 1.0, 1440.0, 30.0) as i64,
            auto_close_cash_register: flag("autoCloseCashRegister", true),
            warning_seconds: num("warningSeconds", 0.0, 600.0, 60.0) as i64,
        })
    }
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InactivityConfig {
    pub enabled: bool,
    pub timeout_minutes: i64,
    pub auto_close_cash_register: bool,
    pub warning_seconds: i64,
}