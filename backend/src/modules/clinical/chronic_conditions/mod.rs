//! Chronic conditions: a patient-level list (not tied to one account),
//! shown on the banner of every consultation alongside allergies.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{
    Router,
    routing::{patch, post},
};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/persons/{person_id}/chronic-conditions",
            post(handler::create).get(handler::list_for_person),
        )
        .route("/chronic-conditions/{id}", patch(handler::update))
}
