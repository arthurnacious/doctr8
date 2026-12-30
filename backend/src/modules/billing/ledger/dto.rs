use chrono::{DateTime, Datelike, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::error::{AppError, AppResult};

pub const MAX_RANGE_DAYS: i64 = 400;

#[derive(Deserialize)]
pub struct RangeQuery {
    pub from: NaiveDate,
    pub to: NaiveDate,
}

#[derive(Clone, Copy)]
pub struct Range {
    pub from: NaiveDate,
    pub to: NaiveDate,
}

impl RangeQuery {
    pub fn validate(self) -> AppResult<Range> {
        if self.from > self.to {
            return Err(AppError::validation("from must be on or before to"));
        }
        if (self.to - self.from).num_days() > MAX_RANGE_DAYS {
            return Err(AppError::validation(format!(
                "Date ranges are limited to {MAX_RANGE_DAYS} days"
            )));
        }
        Ok(Range {
            from: self.from,
            to: self.to,
        })
    }
}

#[derive(Deserialize)]
pub struct AsOfQuery {
    #[serde(default)]
    pub as_of: Option<NaiveDate>,
}

#[derive(Deserialize)]
pub struct JournalQuery {
    pub from: NaiveDate,
    pub to: NaiveDate,
    #[serde(default)]
    pub page: Option<i64>,
}

pub const JOURNAL_PAGE_SIZE: i64 = 50;

impl JournalQuery {
    pub fn validate(self) -> AppResult<(Range, i64)> {
        let range = RangeQuery {
            from: self.from,
            to: self.to,
        }
        .validate()?;
        Ok((range, self.page.unwrap_or(1).max(1)))
    }
}

// --- balance check -----------------------------------------------------------------

#[derive(Serialize)]
pub struct AccountDiscrepancy {
    pub account_id: Uuid,
    pub account_no: i64,
    pub ledger_medical_aid_cents: i64,
    pub ledger_patient_cents: i64,
    pub balance_medical_aid_cents: i64,
    pub balance_patient_cents: i64,
}

#[derive(Serialize)]
pub struct BalanceCheckResult {
    pub as_of: NaiveDate,
    pub accounts_checked: i64,
    pub discrepancies: Vec<AccountDiscrepancy>,
}

impl BalanceCheckResult {
    pub fn balanced(&self) -> bool {
        self.discrepancies.is_empty()
    }
}

// --- reports -------------------------------------------------------------------------

#[derive(Serialize, sqlx::FromRow)]
pub struct KindTotal {
    pub kind: String,
    pub txn_count: i64,
    pub amount_cents: i64,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct JournalEntryRow {
    pub transaction_id: Uuid,
    pub txn_date: NaiveDate,
    pub posted_at: DateTime<Utc>,
    pub kind: String,
    pub account_id: Uuid,
    pub account_no: i64,
    pub amount_cents: i64,
    pub payment_method: Option<String>,
    pub reference: Option<String>,
    pub reason_name: Option<String>,
    pub created_by_name: Option<String>,
}

#[derive(Serialize)]
pub struct JournalPage {
    pub items: Vec<JournalEntryRow>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct CollectionsRow {
    pub txn_date: NaiveDate,
    pub cash_cents: i64,
    pub card_cents: i64,
    pub eft_cents: i64,
}

#[derive(Serialize)]
pub struct OutstandingSummary {
    pub as_of: NaiveDate,
    pub medical_aid_cents: i64,
    pub patient_cents: i64,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct AdjustmentRow {
    pub transaction_id: Uuid,
    pub txn_date: NaiveDate,
    pub kind: String,
    pub account_id: Uuid,
    pub account_no: i64,
    pub amount_cents: i64,
    pub reason_name: Option<String>,
    pub notes: Option<String>,
    pub created_by_name: Option<String>,
}

// --- month-end close -----------------------------------------------------------------

#[derive(Deserialize)]
pub struct CloseRequest {
    pub period_end: NaiveDate,
}

pub struct ValidClose {
    pub period_end: NaiveDate,
}

impl CloseRequest {
    pub fn validate(self, today: NaiveDate) -> AppResult<ValidClose> {
        let last_day_of_month = {
            let d = self.period_end;
            let next_month = if d.month() == 12 {
                NaiveDate::from_ymd_opt(d.year() + 1, 1, 1)
            } else {
                NaiveDate::from_ymd_opt(d.year(), d.month() + 1, 1)
            };
            next_month.and_then(|n| n.pred_opt()) == Some(d)
        };
        if !last_day_of_month {
            return Err(AppError::validation(
                "period_end must be the last day of a month",
            ));
        }
        if self.period_end >= today {
            return Err(AppError::validation("period_end must be before today"));
        }
        Ok(ValidClose {
            period_end: self.period_end,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct LedgerClose {
    pub id: Uuid,
    pub period_end: NaiveDate,
    pub invoiced_cents: i64,
    pub collected_cents: i64,
    pub written_off_cents: i64,
    pub outstanding_medical_aid_cents: i64,
    pub outstanding_patient_cents: i64,
    pub closed_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn range_rejects_backwards_dates() {
        let q = RangeQuery {
            from: NaiveDate::from_ymd_opt(2026, 2, 1).unwrap(),
            to: NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(),
        };
        assert!(q.validate().is_err());
    }

    #[test]
    fn close_requires_last_day_of_month() {
        let today = NaiveDate::from_ymd_opt(2026, 3, 1).unwrap();
        assert!(
            CloseRequest {
                period_end: NaiveDate::from_ymd_opt(2026, 1, 15).unwrap()
            }
            .validate(today)
            .is_err()
        );
        assert!(
            CloseRequest {
                period_end: NaiveDate::from_ymd_opt(2026, 1, 31).unwrap()
            }
            .validate(today)
            .is_ok()
        );
        assert!(
            CloseRequest {
                period_end: NaiveDate::from_ymd_opt(2026, 2, 28).unwrap()
            }
            .validate(today)
            .is_ok()
        );
    }

    #[test]
    fn close_cant_be_today_or_later() {
        let today = NaiveDate::from_ymd_opt(2026, 1, 31).unwrap();
        assert!(CloseRequest { period_end: today }.validate(today).is_err());
    }
}
