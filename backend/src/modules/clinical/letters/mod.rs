//! Referral letters and sick notes: generated from a practice-defined
//! template, filled from the visit, printed from the browser like a
//! prescription (no PDF renderer in this codebase).

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{
    Router,
    routing::{get, patch},
};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/letter-templates",
            get(handler::list_templates).post(handler::create_template),
        )
        .route("/letter-templates/{id}", patch(handler::update_template))
        .route(
            "/encounters/{encounter_id}/letters",
            get(handler::list_for_encounter).post(handler::create),
        )
        .route("/persons/{id}/letters", get(handler::list_for_person))
        .route("/letters/{id}", get(handler::get))
}
