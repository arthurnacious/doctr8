use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::error::{AppError, AppResult};

/// Filters for `GET /debtors`. All optional; an absent `as_of` means today.
#[derive(Debug, Deserialize)]
pub struct DebtorsFilter {
    #[serde(default)]
    pub as_of: Option<NaiveDate>,
    /// Index into `statements::dto::BANDS` (0 = current .. 6 = 180+).
    #[serde(default)]
    pub ageing_bucket: Option<usize>,
    #[serde(default)]
    pub scheme_id: Option<Uuid>,
    #[serde(default)]
    pub min_balance_cents: Option<i64>,
    #[serde(default)]
    pub practitioner_id: Option<Uuid>,
    #[serde(default)]
    pub patient_portion_only: bool,
    #[serde(default)]
    pub page: Option<i64>,
}

pub const DEBTORS_PAGE_SIZE: i64 = 25;

impl DebtorsFilter {
    pub fn ageing_bucket(&self) -> AppResult<Option<usize>> {
        match self.ageing_bucket {
            Some(b) if b > 6 => Err(AppError::validation("ageing_bucket must be 0-6")),
            other => Ok(other),
        }
    }

    pub fn page(&self) -> i64 {
        self.page.unwrap_or(1).max(1)
    }
}

/// One row of the practice-wide debtors list: an account's outstanding
/// balance, split by who owes it and how old.
#[derive(Debug, Serialize)]
pub struct DebtorRow {
    pub account_id: Uuid,
    pub account_no: i64,
    pub guarantor_name: String,
    pub scheme_id: Option<Uuid>,
    pub scheme_name: Option<String>,
    pub medical_aid_cents: i64,
    pub patient_cents: i64,
    pub total_cents: i64,
    pub bands: [&'static str; 7],
    pub medical_aid_bands: [i64; 7],
    pub patient_bands: [i64; 7],
    pub oldest_due_date: NaiveDate,
    pub last_payment_date: Option<NaiveDate>,
    pub last_statement_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Serialize)]
pub struct DebtorsPage {
    pub items: Vec<DebtorRow>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
    pub as_of: NaiveDate,
}

#[derive(Debug, Deserialize)]
pub struct BulkWriteOffRequest {
    pub account_ids: Vec<Uuid>,
    pub notes: String,
}

#[derive(Debug, Serialize)]
pub struct WriteOffSkip {
    pub account_id: Uuid,
    pub reason: String,
}

#[derive(Debug, Serialize)]
pub struct BulkWriteOffResult {
    pub written_off: Vec<Uuid>,
    pub skipped: Vec<WriteOffSkip>,
}

impl BulkWriteOffRequest {
    pub fn validate(&self) -> AppResult<()> {
        if self.account_ids.is_empty() || self.account_ids.len() > 200 {
            return Err(AppError::validation("Choose 1-200 accounts"));
        }
        if self.notes.trim().is_empty() {
            return Err(AppError::validation("Give a reason for the write-off"));
        }
        Ok(())
    }
}

#[derive(Debug, Deserialize)]
pub struct BulkStatementRequest {
    pub account_ids: Vec<Uuid>,
}

#[derive(Debug, Serialize)]
pub struct StatementSendFailure {
    pub account_id: Uuid,
    pub reason: String,
}

#[derive(Debug, Serialize)]
pub struct BulkStatementResult {
    pub sent: Vec<Uuid>,
    pub failed: Vec<StatementSendFailure>,
}

impl BulkStatementRequest {
    pub fn validate(&self) -> AppResult<()> {
        if self.account_ids.is_empty() || self.account_ids.len() > 200 {
            return Err(AppError::validation("Choose 1-200 accounts"));
        }
        Ok(())
    }
}

#[derive(Debug, Deserialize)]
pub struct FollowUpRequest {
    pub note: String,
    pub next_action_date: NaiveDate,
    #[serde(default)]
    pub assigned_to: Option<Uuid>,
}

pub struct ValidFollowUp {
    pub note: String,
    pub next_action_date: NaiveDate,
    pub assigned_to: Option<Uuid>,
}

impl FollowUpRequest {
    pub fn validate(self, today: NaiveDate) -> AppResult<ValidFollowUp> {
        let note = self.note.trim();
        if note.is_empty() || note.chars().count() > 2000 {
            return Err(AppError::validation(
                "A follow-up note is required (up to 2000 characters)",
            ));
        }
        if self.next_action_date < today {
            return Err(AppError::validation(
                "next_action_date can't be in the past",
            ));
        }
        Ok(ValidFollowUp {
            note: note.to_string(),
            next_action_date: self.next_action_date,
            assigned_to: self.assigned_to,
        })
    }
}

#[derive(Debug, Deserialize)]
pub struct BulkFollowUpRequest {
    pub account_ids: Vec<Uuid>,
    pub note: String,
    pub next_action_date: NaiveDate,
    #[serde(default)]
    pub assigned_to: Option<Uuid>,
}

impl BulkFollowUpRequest {
    pub fn validate(self, today: NaiveDate) -> AppResult<(Vec<Uuid>, ValidFollowUp)> {
        if self.account_ids.is_empty() || self.account_ids.len() > 200 {
            return Err(AppError::validation("Choose 1-200 accounts"));
        }
        let one = FollowUpRequest {
            note: self.note,
            next_action_date: self.next_action_date,
            assigned_to: self.assigned_to,
        };
        Ok((self.account_ids, one.validate(today)?))
    }
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct FollowUpResponse {
    pub id: Uuid,
    pub account_id: Uuid,
    pub account_no: i64,
    pub guarantor_name: String,
    pub note: String,
    pub next_action_date: NaiveDate,
    pub assigned_to: Option<Uuid>,
    pub assigned_to_name: Option<String>,
    pub status: String,
    pub created_by_name: Option<String>,
    pub created_at: DateTime<Utc>,
    pub done_at: Option<DateTime<Utc>>,
}

#[cfg(test)]
mod tests {
    use chrono::NaiveDate;
    use serde_json::json;

    use super::*;

    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 1, 15).unwrap()
    }

    #[test]
    fn ageing_bucket_accepts_zero_through_six_and_no_other() {
        let f = |b: i64| DebtorsFilter {
            as_of: None,
            ageing_bucket: Some(b as usize),
            scheme_id: None,
            min_balance_cents: None,
            practitioner_id: None,
            patient_portion_only: false,
            page: None,
        };
        assert_eq!(f(0).ageing_bucket().unwrap(), Some(0));
        assert_eq!(f(6).ageing_bucket().unwrap(), Some(6));
        assert!(f(7).ageing_bucket().is_err());
    }

    #[test]
    fn page_defaults_to_one_and_never_below_it() {
        let f = DebtorsFilter {
            as_of: None,
            ageing_bucket: None,
            scheme_id: None,
            min_balance_cents: None,
            practitioner_id: None,
            patient_portion_only: false,
            page: Some(-3),
        };
        assert_eq!(f.page(), 1);
    }

    #[test]
    fn follow_up_rejects_a_blank_note_or_a_past_date() {
        let req: FollowUpRequest =
            serde_json::from_value(json!({"note": "  ", "next_action_date": "2026-02-01"}))
                .unwrap();
        assert!(req.validate(today()).is_err());
        let req: FollowUpRequest =
            serde_json::from_value(json!({"note": "call them", "next_action_date": "2026-01-01"}))
                .unwrap();
        assert!(req.validate(today()).is_err());
        let req: FollowUpRequest =
            serde_json::from_value(json!({"note": "call them", "next_action_date": "2026-01-15"}))
                .unwrap();
        assert!(req.validate(today()).is_ok());
    }

    #[test]
    fn bulk_write_off_needs_accounts_and_a_reason() {
        assert!(
            BulkWriteOffRequest {
                account_ids: vec![],
                notes: "x".into()
            }
            .validate()
            .is_err()
        );
        assert!(
            BulkWriteOffRequest {
                account_ids: vec![Uuid::nil()],
                notes: "  ".into()
            }
            .validate()
            .is_err()
        );
        assert!(
            BulkWriteOffRequest {
                account_ids: vec![Uuid::nil()],
                notes: "small balance".into()
            }
            .validate()
            .is_ok()
        );
    }
}
