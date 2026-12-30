//! Prescriptions: one script per encounter, with one or more medicine
//! lines. The prescriber is always the encounter's own practitioner.
//! "Repeat chronic medicines" copies chronic items forward from the
//! person's last script (any earlier encounter) in one call.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{
    Router,
    routing::{delete, get, post},
};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/encounters/{encounter_id}/prescription", get(handler::get))
        .route(
            "/encounters/{encounter_id}/prescription/items",
            post(handler::add_item),
        )
        .route("/prescription-items/{id}", delete(handler::remove_item))
        .route(
            "/encounters/{encounter_id}/prescription/repeat-chronic",
            post(handler::repeat_chronic),
        )
}
