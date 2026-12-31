//! Read side of the audit log, scoped to one patient's clinical record.
//! `common::audit` is the only writer; the view-type events it already
//! records (e.g. `vitals.trend_viewed`) are what this module surfaces.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{Router, routing::get};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new().route("/persons/{id}/access-log", get(handler::list))
}
