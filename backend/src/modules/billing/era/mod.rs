//! Electronic remittance advice (ERA) import and auto-matching: a
//! `RemittanceSource` (stub for now, see `source.rs`) is asked for what a
//! scheme has paid on the claims the practice is waiting on; each line is
//! matched to a claim and invoice by switch reference, or member and a
//! line's code and date, and posted the same way a manual remittance
//! allocation is (see `transactions`). What can't be matched waits in the
//! review queue (`remittance_lines`, status `unmatched`) for a person to
//! match or ignore by hand.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;
pub mod source;

use axum::{
    Router,
    routing::{get, post},
};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/medical-schemes/{id}/era-import", post(handler::import))
        .route("/era-lines", get(handler::list))
        .route("/era-lines/{id}/match", post(handler::manual_match))
        .route("/era-lines/{id}/ignore", post(handler::ignore))
}
