//! Diagnoses: ICD-10 codes attached to an encounter, at most one primary.
//! Age/sex/primary-validity "fit" is computed by the frontend from the same
//! icd10_codes columns the invoice screen already uses — this module just
//! stores the list and carries that metadata along.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{
    Router,
    routing::{delete, post},
};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/encounters/{encounter_id}/diagnoses",
            post(handler::add).get(handler::list),
        )
        .route("/diagnoses/{id}", delete(handler::remove))
        .route("/diagnoses/{id}/primary", post(handler::set_primary))
}
