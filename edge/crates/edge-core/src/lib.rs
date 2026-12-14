//! Pure domain of the edge server: cart math, sale totals, invoice numbers and number blocks.
//! No I/O. Every formula mirrors `pos-core/src` (TypeScript) and is checked against its golden vectors.
#![forbid(unsafe_code)]

pub mod blocks;
pub mod calc;
pub mod error;
pub mod invoice;
pub mod totals;

pub use error::CoreError;
