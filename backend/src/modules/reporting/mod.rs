//! Dashboard data: KPIs, cashflow, debtors ageing, patient registrations,
//! bookings (not yet — see the stage 2 handoff notes), claims funnel and
//! revenue breakdowns.
//!
//! Today's numbers are always computed live from the source tables;
//! history reads the `daily_metric` nightly rollup, so a long date range
//! stays fast. `reports.view` gates every endpoint here; revenue by
//! practitioner additionally needs `reports.financial`.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{Router, routing::get};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/reports/kpis", get(handler::kpis))
        .route("/reports/cashflow", get(handler::cashflow))
        .route("/reports/registrations", get(handler::registrations))
        .route("/reports/debtors-ageing", get(handler::debtors_ageing))
        .route("/reports/claims-funnel", get(handler::claims_funnel))
        .route(
            "/reports/claims-funnel/rejection-reasons",
            get(handler::rejection_reasons),
        )
        .route(
            "/reports/revenue/practitioners",
            get(handler::revenue_by_practitioner),
        )
        .route(
            "/reports/revenue/medical-aids",
            get(handler::revenue_by_medical_aid),
        )
        .route("/reports/revenue/tariffs", get(handler::revenue_by_tariff))
        .route(
            "/reports/revenue/icd10-chapters",
            get(handler::revenue_by_icd10_chapter),
        )
}
