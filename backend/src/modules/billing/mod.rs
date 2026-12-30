//! Billing & statements.
//!
//! * `providers`    — doctors named on invoices, and service centres
//! * `invoices`     — invoices, lines and credit notes
//! * `claims`       — the medical aid claim lifecycle and switch submission
//! * `drafts`       — invoices being prepared (editable until finalised)
//! * `transactions` — the money ledger: payments, refunds, remittances,
//!   journals, liability transfers, reversals
//! * `era`          — electronic remittance advice import and auto-matching
//! * `statements`   — account statement as of a date, with ageing
//! * `debtors`       — the practice-wide ageing list, bulk write-off,
//!   bulk statement sending and follow-ups
//! * `cashup`        — daily cash-up per location, and bank statement
//!   import and reconciliation
//! * `ledger`        — ledger integrity check, finance reports and
//!   month-end close
//!
//! Money is integer cents (`i64`) everywhere. Posted money is never edited
//! or deleted; corrections are new transactions.

pub mod cashup;
pub mod claims;
pub mod debtors;
pub mod drafts;
pub mod era;
pub mod invoices;
pub mod ledger;
pub mod providers;
pub mod statements;
pub mod transactions;

use axum::Router;
use chrono::{Duration, NaiveDate, Utc};

use crate::state::AppState;

/// Today's date in South Africa (UTC+2, no daylight saving). Business dates
/// (invoice, payment, statement dates) are SA dates, not UTC dates.
pub fn today() -> NaiveDate {
    sa_date(Utc::now())
}

pub fn sa_date(at: chrono::DateTime<Utc>) -> NaiveDate {
    (at + Duration::hours(2)).date_naive()
}

pub fn router() -> Router<AppState> {
    Router::new()
        .merge(providers::router())
        .merge(invoices::router())
        .merge(claims::router())
        .merge(drafts::router())
        .merge(transactions::router())
        .merge(era::router())
        .merge(statements::router())
        .merge(debtors::router())
        .merge(cashup::router())
        .merge(ledger::router())
}

#[cfg(test)]
mod tests {
    use chrono::TimeZone;

    use super::*;

    #[test]
    fn business_dates_are_south_african() {
        // 23:30 UTC on 6 Nov is 01:30 on 7 Nov in Johannesburg.
        assert_eq!(
            sa_date(Utc.with_ymd_and_hms(2026, 11, 6, 23, 30, 0).unwrap()),
            NaiveDate::from_ymd_opt(2026, 11, 7).unwrap()
        );
        assert_eq!(
            sa_date(Utc.with_ymd_and_hms(2026, 11, 6, 21, 59, 0).unwrap()),
            NaiveDate::from_ymd_opt(2026, 11, 6).unwrap()
        );
    }
}
