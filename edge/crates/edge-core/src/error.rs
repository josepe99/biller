use thiserror::Error;

/// Domain errors. `code()` is the stable string the HTTP API and the sync protocol use.
#[derive(Debug, Error, PartialEq, Eq, Clone)]
pub enum CoreError {
    #[error("no invoice numbers left in the reserved block")]
    NoInvoiceNumbers,
    #[error("invalid invoice number: {0}")]
    InvalidInvoiceNumber(String),
    #[error("invalid number block: {0}")]
    InvalidBlock(String),
}

impl CoreError {
    pub fn code(&self) -> &'static str {
        match self {
            CoreError::NoInvoiceNumbers => "NO_INVOICE_NUMBERS",
            CoreError::InvalidInvoiceNumber(_) => "INVALID_INVOICE_NUMBER",
            CoreError::InvalidBlock(_) => "INVALID_BLOCK",
        }
    }
}
