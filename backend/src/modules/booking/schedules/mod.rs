//! Practitioner working hours: a weekly pattern (`working_hours`), plus
//! day-specific exceptions for leave, half days and public holidays
//! (`working_hour_exceptions`).

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{Router, routing::get};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/providers/{provider_id}/working-hours",
            get(handler::list).post(handler::create),
        )
        .route(
            "/working-hours/{id}",
            axum::routing::delete(handler::delete),
        )
        .route(
            "/locations/{location_id}/working-hour-exceptions",
            axum::routing::post(handler::create_exception),
        )
        .route("/working-hour-exceptions", get(handler::list_exceptions))
        .route(
            "/working-hour-exceptions/{id}",
            axum::routing::delete(handler::delete_exception),
        )
}
