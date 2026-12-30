//! Allergies: a patient-level list (not tied to one account), with
//! severity and onset date, shown on the banner of every consultation.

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
            "/persons/{person_id}/allergies",
            post(handler::create).get(handler::list_for_person),
        )
        .route("/allergies/{id}", patch(handler::update))
}
