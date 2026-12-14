use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use edge_store::AppError;
use serde_json::json;

/// Error answered as `{ "code", "message" }` with a status derived from the code.
#[derive(Debug)]
pub struct ApiError(pub AppError);

pub type ApiResult<T> = Result<T, ApiError>;

impl From<AppError> for ApiError {
    fn from(e: AppError) -> Self {
        Self(e)
    }
}

impl ApiError {
    pub fn new(code: &str, message: &str) -> Self {
        Self(AppError::new(code, message))
    }

    pub fn status(&self) -> StatusCode {
        match self.0.code.as_str() {
            "UNAUTHENTICATED" | "SESSION_EXPIRED" | "INVALID_CREDENTIALS" => StatusCode::UNAUTHORIZED,
            "FORBIDDEN" => StatusCode::FORBIDDEN,
            "ACCOUNT_LOCKED" | "ADMIN_AUTH_LOCKED" => StatusCode::TOO_MANY_REQUESTS,
            "NOT_FOUND" => StatusCode::NOT_FOUND,
            "DB_ERROR" | "INTERNAL" => StatusCode::INTERNAL_SERVER_ERROR,
            _ => StatusCode::BAD_REQUEST,
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status(), Json(json!({ "code": self.0.code, "message": self.0.message }))).into_response()
    }
}
