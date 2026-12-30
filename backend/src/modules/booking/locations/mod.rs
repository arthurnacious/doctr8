//! Locations (practice sites) and the rooms within them.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{Router, routing::get};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/locations", get(handler::list).post(handler::create))
        .route("/locations/{id}", axum::routing::put(handler::update))
        .route(
            "/locations/{location_id}/rooms",
            get(handler::list_rooms).post(handler::create_room),
        )
        .route("/rooms/{id}", axum::routing::put(handler::update_room))
}
