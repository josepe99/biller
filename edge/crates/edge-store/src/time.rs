use chrono::{DateTime, SecondsFormat, Utc};

/// Current time as sortable ISO-8601 UTC text with milliseconds.
pub fn now_iso() -> String {
    iso(Utc::now())
}

pub fn iso(t: DateTime<Utc>) -> String {
    t.to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub fn plus_minutes(minutes: i64) -> String {
    iso(Utc::now() + chrono::Duration::minutes(minutes))
}

pub fn plus_days(days: i64) -> String {
    iso(Utc::now() + chrono::Duration::days(days))
}

pub fn new_id() -> String {
    uuid::Uuid::now_v7().to_string()
}

/// A hard-to-guess session token.
pub fn new_token() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}
