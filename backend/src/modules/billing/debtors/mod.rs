//! Debtors: a practice-wide ageing view over every open account's balance
//! (see `service::list`, which groups `transactions`'s invoice-level dues
//! by account and buckets them with the same `statements::service::band`
//! every other ageing view uses), bulk small-balance write-off (posts a
//! journal per account through `transactions`, same as doing it by hand),
//! bulk statement sending (a `StatementSender`, stub for now, see
//! `provider.rs`), and a follow-up note per account with a next-action
//! date.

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
        .route("/debtors", get(handler::list))
        .route("/debtors/write-off", post(handler::write_off))
        .route("/debtors/send-statements", post(handler::send_statements))
        .route("/debtors/followups", post(handler::bulk_create_followups))
        .route("/followups/today", get(handler::my_followups_today))
        .route("/followups/{id}/done", post(handler::mark_followup_done))
        .route(
            "/accounts/{id}/followups",
            get(handler::list_followups_for_account).post(handler::create_followup),
        )
}
