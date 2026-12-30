//! Patient documents: uploaded files, metadata-only in the database. See
//! `common::storage` for where the bytes actually live.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{
    Router,
    extract::DefaultBodyLimit,
    routing::{get, post},
};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/persons/{id}/documents",
            post(handler::upload).get(handler::list),
        )
        .route_layer(DefaultBodyLimit::max(dto::MAX_SIZE_BYTES + 64 * 1024))
        .merge(
            Router::new()
                .route("/documents/{id}/download", get(handler::download))
                .route("/documents/{id}", axum::routing::delete(handler::delete))
                .route(
                    "/encounters/{id}/documents",
                    get(handler::list_for_encounter),
                ),
        )
}
