//! Login, sessions, permissions and the admin-password authorization (rules copied from the cloud:
//! `auth.ts` and `admin-authorization.service.ts`).

use crate::db::Store;
use crate::error::{AppError, AppResult};
use crate::time::{new_token, now_iso, plus_days, plus_minutes};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

pub const MAX_LOGIN_FAILURES: i64 = 5;
pub const LOGIN_LOCK_MINUTES: i64 = 5;
pub const SESSION_MINUTES: i64 = 60;
pub const SESSION_REFRESH_DAYS: i64 = 5;
const ADMIN_MAX_FAILURES: u32 = 5;
const ADMIN_LOCK_MS: i64 = 5 * 60 * 1000;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SessionUser {
    pub id: String,
    pub email: String,
    pub name: String,
    pub lastname: String,
    pub role: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Session {
    pub id: String,
    pub user: SessionUser,
    pub permissions: Vec<String>,
    pub expires_at: String,
}

fn invalid() -> AppError {
    AppError::new("INVALID_CREDENTIALS", "Correo o contraseña incorrectos.")
}

pub fn hash_password(plain: &str) -> AppResult<String> {
    bcrypt::hash(plain, 10).map_err(|_| AppError::new("INTERNAL", "No se pudo procesar la contraseña."))
}

fn user_by_email(c: &Connection, email: &str) -> AppResult<Option<(SessionUser, String)>> {
    Ok(c.query_row(
        "SELECT id, email, name, COALESCE(lastname,''), COALESCE(role,''), password_hash FROM users
         WHERE lower(email) = lower(?1) AND deleted_at IS NULL",
        [email.trim()],
        |r| {
            Ok((
                SessionUser { id: r.get(0)?, email: r.get(1)?, name: r.get(2)?, lastname: r.get(3)?, role: r.get(4)? },
                r.get::<_, String>(5)?,
            ))
        },
    )
    .optional()?)
}

pub fn permissions_of(c: &Connection, user_id: &str) -> AppResult<Vec<String>> {
    let mut stmt = c.prepare(
        "SELECT DISTINCT p.resource || ':' || p.action
         FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id AND r.deleted_at IS NULL
         JOIN role_permissions rp ON rp.role_id = r.id AND rp.deleted_at IS NULL
         JOIN permissions p ON p.id = rp.permission_id AND p.deleted_at IS NULL
         WHERE ur.user_id = ?1 AND ur.deleted_at IS NULL
         ORDER BY 1",
    )?;
    let rows = stmt.query_map([user_id], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

impl Store {
    /// Checks the password (with lockout after repeated failures) and opens a session.
    pub fn login(&self, email: &str, password: &str, user_agent: Option<&str>, ip: Option<&str>) -> AppResult<Session> {
        // bcrypt is slow on purpose: do it outside the write transaction.
        let found = self.read(|c| user_by_email(c, email))?;
        let Some((user, hash)) = found else {
            // same answer and similar cost as a wrong password: do not reveal which emails exist
            let _ = bcrypt::verify(password, "$2b$10$CwTycUXWue0Thq9StjUM0uJ8e7Z9o8m2m9wq2m2m2m2m2m2m2m2m2");
            return Err(invalid());
        };
        let locked_until: Option<String> = self.read(|c| {
            Ok(c.query_row("SELECT locked_until FROM login_attempts WHERE user_id = ?1", [&user.id], |r| r.get(0))
                .optional()?
                .flatten())
        })?;
        if locked_until.is_some_and(|t| t > now_iso()) {
            return Err(AppError::new("ACCOUNT_LOCKED", "Cuenta bloqueada por intentos fallidos. Intenta de nuevo en unos minutos."));
        }

        let ok = bcrypt::verify(password, &hash).unwrap_or(false);
        self.tx(|tx| {
            if !ok {
                let attempts: i64 = tx
                    .query_row("SELECT attempts FROM login_attempts WHERE user_id = ?1", [&user.id], |r| r.get(0))
                    .optional()?
                    .unwrap_or(0)
                    + 1;
                let lock = (attempts >= MAX_LOGIN_FAILURES).then(|| plus_minutes(LOGIN_LOCK_MINUTES));
                tx.execute(
                    "INSERT INTO login_attempts(user_id, attempts, locked_until) VALUES(?1, ?2, ?3)
                     ON CONFLICT(user_id) DO UPDATE SET attempts = excluded.attempts, locked_until = excluded.locked_until",
                    params![user.id, if lock.is_some() { 0 } else { attempts }, lock],
                )?;
                return Ok(None);
            }
            tx.execute("DELETE FROM login_attempts WHERE user_id = ?1", [&user.id])?;
            let (id, now, expires) = (new_token(), now_iso(), plus_minutes(SESSION_MINUTES));
            tx.execute(
                "INSERT INTO sessions(id, user_id, created_at, expires_at, refresh_before, last_activity_at, user_agent, ip)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?3, ?6, ?7)",
                params![id, user.id, now, expires, plus_days(SESSION_REFRESH_DAYS), user_agent, ip],
            )?;
            Ok(Some((id, expires)))
        })?
        .map(|(id, expires_at)| {
            let permissions = self.read(|c| permissions_of(c, &user.id))?;
            Ok(Session { id, user: user.clone(), permissions, expires_at })
        })
        .unwrap_or_else(|| Err(invalid()))
    }

    /// The live session for a token, or `SESSION_EXPIRED`. A user deleted after login loses the session.
    pub fn session(&self, token: &str) -> AppResult<Session> {
        self.read(|c| {
            let row = c
                .query_row(
                    "SELECT s.id, s.expires_at, u.id, u.email, u.name, COALESCE(u.lastname,''), COALESCE(u.role,'')
                     FROM sessions s JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL
                     WHERE s.id = ?1",
                    [token],
                    |r| {
                        Ok((
                            r.get::<_, String>(0)?,
                            r.get::<_, String>(1)?,
                            SessionUser { id: r.get(2)?, email: r.get(3)?, name: r.get(4)?, lastname: r.get(5)?, role: r.get(6)? },
                        ))
                    },
                )
                .optional()?;
            match row {
                Some((id, expires_at, user)) if expires_at > now_iso() => {
                    let permissions = permissions_of(c, &user.id)?;
                    Ok(Session { id, user, permissions, expires_at })
                }
                _ => Err(AppError::new("SESSION_EXPIRED", "Tu sesión expiró. Inicia sesión de nuevo.")),
            }
        })
    }

    pub fn logout(&self, token: &str) -> AppResult<()> {
        self.tx(|tx| {
            tx.execute("DELETE FROM sessions WHERE id = ?1", [token])?;
            Ok(())
        })
    }

    /// Records activity and slides the expiry (never past `refresh_before`). Returns the new session.
    pub fn heartbeat(&self, token: &str) -> AppResult<Session> {
        self.session(token)?;
        self.tx(|tx| {
            tx.execute(
                "UPDATE sessions SET last_activity_at = ?2, expires_at = MIN(?3, refresh_before) WHERE id = ?1",
                params![token, now_iso(), plus_minutes(SESSION_MINUTES)],
            )?;
            Ok(())
        })?;
        self.session(token)
    }

    /// Deletes expired sessions; returns how many.
    pub fn purge_expired_sessions(&self) -> AppResult<usize> {
        self.tx(|tx| Ok(tx.execute("DELETE FROM sessions WHERE expires_at <= ?1", [now_iso()])?))
    }

    /// Sessions whose user was deleted or whose password changed are dropped (called after a pull).
    pub fn drop_orphan_sessions(&self) -> AppResult<usize> {
        self.tx(|tx| {
            Ok(tx.execute(
                "DELETE FROM sessions WHERE user_id NOT IN (SELECT id FROM users WHERE deleted_at IS NULL)",
                [],
            )?)
        })
    }

    /// The password of ANY active admin authorizes the operation. Returns the authorizing admin's id.
    /// Repeated failures lock the requester out for a while (in memory, resets on restart).
    pub fn authorize_admin(&self, requester_id: &str, password: &str) -> AppResult<String> {
        let now_ms = chrono::Utc::now().timestamp_millis();
        let prior = {
            let map = self.admin_failures.lock().unwrap_or_else(|p| p.into_inner());
            map.get(requester_id).copied()
        };
        if prior.is_some_and(|(_, until)| until > now_ms) {
            return Err(AppError::new("ADMIN_AUTH_LOCKED", "Demasiados intentos fallidos. Espera unos minutos e intenta de nuevo."));
        }
        let admins: Vec<(String, String)> = self.read(|c| {
            let mut stmt = c.prepare("SELECT id, password_hash FROM users WHERE role = 'ADMIN' AND deleted_at IS NULL")?;
            let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })?;
        if !password.is_empty() {
            for (id, hash) in &admins {
                if bcrypt::verify(password, hash).unwrap_or(false) {
                    self.admin_failures.lock().unwrap_or_else(|p| p.into_inner()).remove(requester_id);
                    return Ok(id.clone());
                }
            }
        }
        let count = prior.map_or(0, |(n, _)| n) + 1;
        let entry = if count >= ADMIN_MAX_FAILURES { (0, now_ms + ADMIN_LOCK_MS) } else { (count, 0) };
        self.admin_failures.lock().unwrap_or_else(|p| p.into_inner()).insert(requester_id.to_string(), entry);
        Err(AppError::new("ADMIN_AUTH_INVALID", "Contraseña de administrador incorrecta."))
    }
}

/// `resource:manage` implies every action (same rule as `accessFor` in the cloud app).
pub fn can(permissions: &[String], resource: &str, action: &str) -> bool {
    permissions.iter().any(|p| *p == format!("{resource}:manage") || *p == format!("{resource}:{action}"))
}