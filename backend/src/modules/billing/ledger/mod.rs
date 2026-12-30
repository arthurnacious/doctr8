//! Ledger integrity, finance reports, and month-end close.
//!
//! Every transaction already balances on its own -- a DB constraint trigger
//! (`app.validate_transaction`) rejects any transaction whose entries don't
//! match what its kind requires, so `balance-check` here is a defense-in-
//! depth re-derivation (a second query over the same rows, not reusing
//! `transactions::repository::account_totals`), not a check that can
//! currently fail. The five reports below cover what the per-account
//! debtors/billing screens don't: practice-wide totals by transaction
//! kind, a chronological audit trail, daily collections by method, a
//! point-in-time outstanding summary, and adjustments (journals, transfers,
//! reversals) with their reasons. Closing a period is an append-only
//! snapshot in `ledger_closes`; `transactions::service::post` (the one
//! function every transaction kind goes through) rejects a `txn_date` on
//! or before the last close.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{Router, routing::get};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/ledger/balance-check", get(handler::balance_check))
        .route("/ledger/reports/kinds-summary", get(handler::kinds_summary))
        .route("/ledger/reports/journal", get(handler::journal))
        .route("/ledger/reports/collections", get(handler::collections))
        .route("/ledger/reports/outstanding", get(handler::outstanding))
        .route("/ledger/reports/adjustments", get(handler::adjustments))
        .route(
            "/ledger/closes",
            get(handler::list_closes).post(handler::close),
        )
}
