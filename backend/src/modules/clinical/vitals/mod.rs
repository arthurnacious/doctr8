//! Vitals: one reading per encounter, with BMI and out-of-range flags
//! computed (never stored), plus a per-person trend across past visits.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{Router, routing::get};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/encounters/{encounter_id}/vitals",
            get(handler::get).put(handler::save),
        )
        .route(
            "/persons/{person_id}/vitals",
            get(handler::trend_for_person),
        )
}
