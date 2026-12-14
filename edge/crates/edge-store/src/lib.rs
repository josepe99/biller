//! Local persistence and the transactional business operations of the edge server (SQLite).
#![forbid(unsafe_code)]

pub mod auth;
pub mod cash;
pub mod catalog;
pub mod db;
pub mod error;
pub mod outbox;
pub mod sales;
pub mod seed;
pub mod settings;
pub mod sync_rows;
pub mod syncstate;
pub mod time;

pub use db::Store;
pub use error::{AppError, AppResult};
