//! Appointment types: name, default duration, colour, and the tariff codes
//! they pre-fill onto a new invoice.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{Router, routing::get};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/appointment-types",
            get(handler::list).post(handler::create),
        )
        .route(
            "/appointment-types/{id}",
            axum::routing::put(handler::update),
        )
}
