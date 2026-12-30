//! POPIA consent: an append-only history of what a person has consented to
//! and when. Nothing is ever overwritten; withdrawing consent is a new row,
//! same as `account_memberships`. The current state for a consent type is
//! simply its latest row.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{Router, routing::post};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new().route(
        "/persons/{id}/consent",
        post(handler::record).get(handler::list),
    )
}
