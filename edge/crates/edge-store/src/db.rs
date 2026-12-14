use crate::error::{AppError, AppResult};
use rusqlite::{Connection, TransactionBehavior};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Mutex, MutexGuard};

/// Forward-only migrations; `meta.schema_version` records the last applied one.
const MIGRATIONS: &[(u32, &str)] = &[(1, include_str!("../migrations/0001_init.sql"))];

pub const SCHEMA_VERSION: u32 = 1;

/// The database plus small in-memory state (admin-password lockouts).
pub struct Store {
    conn: Mutex<Connection>,
    /// requester id -> (failures, locked-until epoch ms)
    pub(crate) admin_failures: Mutex<HashMap<String, (u32, i64)>>,
}

impl Store {
    pub fn open(path: &Path) -> AppResult<Self> {
        let conn = Connection::open(path)?;
        Self::init(conn)
    }

    pub fn open_memory() -> AppResult<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> AppResult<Self> {
        // WAL + FULL: a committed sale survives power loss. foreign_keys for ON DELETE CASCADE.
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "FULL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.busy_timeout(std::time::Duration::from_millis(5000))?;
        let store = Self { conn: Mutex::new(conn), admin_failures: Mutex::new(HashMap::new()) };
        store.migrate()?;
        Ok(store)
    }

    fn migrate(&self) -> AppResult<()> {
        let mut conn = self.lock();
        conn.execute_batch("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")?;
        let current: u32 = conn
            .query_row("SELECT value FROM meta WHERE key = 'schema_version'", [], |r| r.get::<_, String>(0))
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(0);
        for (version, sql) in MIGRATIONS.iter().filter(|(v, _)| *v > current) {
            let tx = conn.transaction()?;
            tx.execute_batch(sql)?;
            tx.execute(
                "INSERT INTO meta(key, value) VALUES('schema_version', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [version.to_string()],
            )?;
            tx.commit()?;
        }
        Ok(())
    }

    /// The connection. Keep the guard short; never hold it across an `.await`.
    pub fn lock(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Runs `f` inside an IMMEDIATE transaction: it commits when `f` returns Ok and rolls back on Err
    /// (or if the process dies), so an operation is all-or-nothing.
    pub fn tx<T>(&self, f: impl FnOnce(&rusqlite::Transaction) -> AppResult<T>) -> AppResult<T> {
        let mut conn = self.lock();
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let out = f(&tx)?;
        tx.commit()?;
        Ok(out)
    }

    /// Read-only access.
    pub fn read<T>(&self, f: impl FnOnce(&Connection) -> AppResult<T>) -> AppResult<T> {
        let conn = self.lock();
        f(&conn)
    }

    pub fn schema_version(&self) -> AppResult<u32> {
        self.read(|c| {
            Ok(c.query_row("SELECT value FROM meta WHERE key = 'schema_version'", [], |r| r.get::<_, String>(0))?
                .parse()
                .map_err(|_| AppError::new("INTERNAL", "schema_version"))?)
        })
    }

    pub fn meta_get(&self, key: &str) -> AppResult<Option<String>> {
        self.read(|c| meta_get(c, key))
    }

    pub fn meta_set(&self, key: &str, value: &str) -> AppResult<()> {
        self.tx(|tx| meta_set(tx, key, value))
    }

    /// Consistent copy of the database (`VACUUM INTO`) for backups.
    pub fn backup_to(&self, dest: &Path) -> AppResult<()> {
        let conn = self.lock();
        conn.execute("VACUUM INTO ?1", [dest.to_string_lossy().to_string()])?;
        Ok(())
    }
}

pub fn meta_get(c: &Connection, key: &str) -> AppResult<Option<String>> {
    match c.query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get::<_, String>(0)) {
        Ok(v) => Ok(Some(v)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

pub fn meta_set(c: &Connection, key: &str, value: &str) -> AppResult<()> {
    c.execute(
        "INSERT INTO meta(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [key, value],
    )?;
    Ok(())
}