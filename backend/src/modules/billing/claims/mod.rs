//! Claims: auto-created as `draft` the moment an invoice with a medical aid
//! portion is posted (see `service::create_draft`, called from
//! `invoices::service::post_invoice`), validated, submitted through a
//! `SwitchProvider` (stub for now, see `provider.rs`), resubmitted after a
//! fix, or reversed. Status history is written by the database
//! (`app.claims_status`, migrations/0023_claims.sql).

pub mod dto;
pub mod handler;
pub mod provider;
pub mod repository;
pub mod service;

use axum::{
    Router,
    routing::{get, post},
};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/claims", get(handler::list))
        .route("/claims/{id}", get(handler::get))
        .route("/claims/{id}/validate", post(handler::validate))
        .route("/claims/{id}/submit", post(handler::submit))
        .route("/claims/{id}/resubmit", post(handler::resubmit))
        .route("/claims/{id}/reverse", post(handler::reverse))
}
