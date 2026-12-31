//! Data subject requests: export (on demand, self-recording), correction
//! and deletion (recorded and tracked through to resolution). A deletion
//! request restricts further processing immediately; actual erasure
//! follows the practice's retention rules (see `super::retention`), never
//! an early delete.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{
    Router,
    routing::{get, patch, post},
};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/persons/{id}/data-requests",
            post(handler::create).get(handler::list),
        )
        .route("/data-requests/{id}", patch(handler::resolve))
        .route("/persons/{id}/export", get(handler::export))
}
