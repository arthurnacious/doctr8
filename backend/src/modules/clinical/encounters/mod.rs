//! Encounters (visits): a patient seen by a practitioner at a location,
//! open until completed or cancelled. Usually comes from an appointment,
//! but there's no appointments table yet, so every encounter here starts
//! as a walk-in — see the migration's note.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{
    Router,
    routing::{get, post},
};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/patients/{patient_id}/encounters", post(handler::start))
        .route(
            "/persons/{person_id}/encounters",
            get(handler::list_for_person),
        )
        .route("/encounters", get(handler::list_recent))
        .route("/encounters/{id}", get(handler::get))
        .route("/encounters/{id}/complete", post(handler::complete))
        .route("/encounters/{id}/cancel", post(handler::cancel))
}
