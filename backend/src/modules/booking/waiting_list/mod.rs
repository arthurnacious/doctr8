//! Patients wanting an earlier slot with a practitioner (optionally for a
//! specific appointment type). `matches` is what a cancellation's handler
//! calls to surface them to the receptionist — read-only, no automatic
//! notification.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{Router, routing::get};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/waiting-list", get(handler::list).post(handler::add))
        .route("/waiting-list/matches", get(handler::matches))
        .route("/waiting-list/{id}", axum::routing::delete(handler::remove))
}
