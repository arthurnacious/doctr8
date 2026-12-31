//! Retention settings per practice, and the review flags a background job
//! raises for records past that period. Never deletes anything itself —
//! see `run_retention_review_loop` and `service::RetentionService::resolve_flag`.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{
    Router,
    routing::{get, patch},
};

pub use service::run_retention_review_loop;

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/compliance/retention-settings",
            get(handler::get_settings).patch(handler::update_settings),
        )
        .route("/compliance/retention-flags", get(handler::list_flags))
        .route(
            "/compliance/retention-flags/{id}",
            patch(handler::resolve_flag),
        )
}
