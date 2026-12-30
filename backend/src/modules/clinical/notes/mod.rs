//! Consultation notes: one SOAP note per encounter, autosaved while in
//! draft, locked once signed (corrections become a dated addendum, never an
//! edit), plus practice-defined templates.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{
    Router,
    routing::{get, patch, post},
};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/encounters/{encounter_id}/note",
            get(handler::get).put(handler::save),
        )
        .route("/encounters/{encounter_id}/note/sign", post(handler::sign))
        .route(
            "/encounters/{encounter_id}/note/addenda",
            get(handler::list_addenda).post(handler::add_addendum),
        )
        .route(
            "/note-templates",
            get(handler::list_templates).post(handler::create_template),
        )
        .route("/note-templates/{id}", patch(handler::update_template))
}
