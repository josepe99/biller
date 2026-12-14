use thiserror::Error;

/// A business or infrastructure error with a stable `code` and a Spanish `message` for the cashier.
#[derive(Debug, Error, Clone, PartialEq, Eq)]
#[error("{code}: {message}")]
pub struct AppError {
    pub code: String,
    pub message: String,
}

pub type AppResult<T> = Result<T, AppError>;

impl AppError {
    pub fn new(code: &str, message: &str) -> Self {
        Self { code: code.to_string(), message: message.to_string() }
    }
}

impl From<rusqlite::Error> for AppError {
    fn from(e: rusqlite::Error) -> Self {
        tracing::error!("database error: {e}");
        AppError::new("DB_ERROR", "Error de la base de datos local.")
    }
}

impl From<edge_core::CoreError> for AppError {
    fn from(e: edge_core::CoreError) -> Self {
        match e {
            edge_core::CoreError::NoInvoiceNumbers => AppError::new(
                "NO_INVOICE_NUMBERS",
                "No quedan números de factura reservados. Conecta el servidor a internet para pedir más.",
            ),
            other => AppError::new(other.code(), &other.to_string()),
        }
    }
}

impl From<serde_json::Error> for AppError {
    fn from(e: serde_json::Error) -> Self {
        tracing::error!("json error: {e}");
        AppError::new("INTERNAL", "Error interno.")
    }
}
