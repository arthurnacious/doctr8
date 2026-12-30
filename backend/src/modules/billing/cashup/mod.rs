//! Daily cash-up per location, and bank statement import and
//! reconciliation.
//!
//! * Cash-up compares what was actually counted at a location's till
//!   against what the ledger says was taken that day (patient payments
//!   less refunds, by method) — see `repository::expected_totals`.
//! * Bank reconciliation imports a statement through a `BankStatementSource`
//!   (stub for now, see `provider.rs`) and matches each line to an
//!   already-posted `transactions` row by reference, then by amount and
//!   date; a match only links, it never posts money. What can't be matched
//!   waits in the review queue (`bank_statement_lines`, status
//!   `unmatched`) for a person to match or ignore by hand.

pub mod dto;
pub mod handler;
pub mod provider;
pub mod repository;
pub mod service;

use axum::{
    Router,
    routing::{get, post},
};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/cashup", get(handler::summary))
        .route("/cashup/close", post(handler::close))
        .route(
            "/bank-statements/import",
            post(handler::import_bank_statement),
        )
        .route("/bank-statement-lines", get(handler::list_bank_lines))
        .route(
            "/bank-statement-lines/{id}/match",
            post(handler::manual_match),
        )
        .route(
            "/bank-statement-lines/{id}/ignore",
            post(handler::ignore_bank_line),
        )
}
