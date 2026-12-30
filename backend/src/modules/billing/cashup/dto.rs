use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::{
    error::{AppError, AppResult},
    validation,
};

#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
pub struct MethodTotals {
    pub cash_cents: i64,
    pub card_cents: i64,
    pub eft_cents: i64,
}

#[derive(Serialize)]
pub struct CashUpSummary {
    pub location_id: Uuid,
    pub business_date: NaiveDate,
    pub expected: MethodTotals,
    /// A closed cash-up for this location and date, if there is one.
    pub closed: Option<CashUpResponse>,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct CashUpResponse {
    pub id: Uuid,
    pub location_id: Uuid,
    pub business_date: NaiveDate,
    pub counted_cash_cents: i64,
    pub counted_card_cents: i64,
    pub counted_eft_cents: i64,
    pub expected_cash_cents: i64,
    pub expected_card_cents: i64,
    pub expected_eft_cents: i64,
    pub variance_cents: i64,
    pub notes: Option<String>,
    pub closed_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct CashUpQuery {
    pub location_id: Uuid,
    #[serde(default)]
    pub date: Option<NaiveDate>,
}

#[derive(Deserialize)]
pub struct CloseCashUpRequest {
    pub location_id: Uuid,
    #[serde(default)]
    pub business_date: Option<NaiveDate>,
    pub counted_cash_cents: i64,
    pub counted_card_cents: i64,
    pub counted_eft_cents: i64,
    #[serde(default)]
    pub notes: Option<String>,
}

pub struct ValidClose {
    pub location_id: Uuid,
    pub business_date: NaiveDate,
    pub counted: MethodTotals,
    pub notes: Option<String>,
}

fn counted(field: &str, cents: i64) -> AppResult<i64> {
    if cents < 0 {
        return Err(AppError::validation(format!("{field} can't be negative")));
    }
    Ok(cents)
}

impl CloseCashUpRequest {
    pub fn validate(self, today: NaiveDate) -> AppResult<ValidClose> {
        let business_date = self.business_date.unwrap_or(today);
        if business_date > today {
            return Err(AppError::validation("business_date can't be in the future"));
        }
        Ok(ValidClose {
            location_id: self.location_id,
            business_date,
            counted: MethodTotals {
                cash_cents: counted("counted_cash_cents", self.counted_cash_cents)?,
                card_cents: counted("counted_card_cents", self.counted_card_cents)?,
                eft_cents: counted("counted_eft_cents", self.counted_eft_cents)?,
            },
            notes: validation::optional_text("notes", self.notes.as_deref(), 500)?,
        })
    }
}

// --- bank statement import and reconciliation -------------------------------------

#[derive(Serialize, sqlx::FromRow)]
pub struct BankLineResponse {
    pub id: Uuid,
    pub bank_statement_id: Uuid,
    pub statement_reference: String,
    pub txn_date: NaiveDate,
    pub amount_cents: i64,
    pub reference: Option<String>,
    pub description: String,
    pub status: String,
    pub matched_transaction_id: Option<Uuid>,
    pub created_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct BankLineFilter {
    #[serde(default)]
    pub status: Option<String>,
}

impl BankLineFilter {
    pub fn status(&self) -> AppResult<Option<&str>> {
        match self.status.as_deref() {
            None => Ok(None),
            Some(s) if ["matched", "unmatched", "ignored"].contains(&s) => Ok(Some(s)),
            Some(_) => Err(AppError::validation(
                "status must be matched, unmatched or ignored",
            )),
        }
    }
}

#[derive(Serialize)]
pub struct ImportResult {
    pub bank_statement_id: Uuid,
    pub lines_imported: usize,
    pub lines_matched: usize,
    pub lines_unmatched: usize,
}

#[derive(Deserialize)]
pub struct ManualBankMatchRequest {
    pub transaction_id: Uuid,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, 22).unwrap()
    }

    #[test]
    fn business_date_cant_be_in_the_future() {
        let req = CloseCashUpRequest {
            location_id: Uuid::nil(),
            business_date: Some(today().succ_opt().unwrap()),
            counted_cash_cents: 0,
            counted_card_cents: 0,
            counted_eft_cents: 0,
            notes: None,
        };
        assert!(req.validate(today()).is_err());
    }

    #[test]
    fn counted_amounts_cant_be_negative() {
        let req = CloseCashUpRequest {
            location_id: Uuid::nil(),
            business_date: None,
            counted_cash_cents: -100,
            counted_card_cents: 0,
            counted_eft_cents: 0,
            notes: None,
        };
        assert!(req.validate(today()).is_err());
    }

    #[test]
    fn defaults_business_date_to_today() {
        let req = CloseCashUpRequest {
            location_id: Uuid::nil(),
            business_date: None,
            counted_cash_cents: 100,
            counted_card_cents: 0,
            counted_eft_cents: 0,
            notes: None,
        };
        assert_eq!(req.validate(today()).unwrap().business_date, today());
    }

    #[test]
    fn status_filter_accepts_the_three_statuses_and_no_other() {
        let f = |s: &str| BankLineFilter {
            status: Some(s.into()),
        };
        assert_eq!(f("matched").status().unwrap(), Some("matched"));
        assert_eq!(f("unmatched").status().unwrap(), Some("unmatched"));
        assert_eq!(f("ignored").status().unwrap(), Some("ignored"));
        assert!(f("paid").status().is_err());
        assert_eq!(BankLineFilter { status: None }.status().unwrap(), None);
    }
}
