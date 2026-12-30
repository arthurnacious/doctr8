use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::error::{AppError, AppResult};

#[derive(Serialize, sqlx::FromRow)]
pub struct EraLineResponse {
    pub id: Uuid,
    pub remittance_id: Uuid,
    pub remittance_reference: String,
    pub scheme_id: Uuid,
    pub scheme_name: String,
    pub switch_reference: Option<String>,
    pub member_number: Option<String>,
    pub service_date: NaiveDate,
    pub tariff_code: String,
    pub claimed_cents: i64,
    pub paid_cents: i64,
    pub reason_code: Option<String>,
    pub reason_text: Option<String>,
    pub status: String,
    pub matched_invoice_id: Option<Uuid>,
    pub created_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct EraLineFilter {
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub limit: Option<i64>,
}

impl EraLineFilter {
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
    pub remittance_id: Uuid,
    pub lines_imported: usize,
    pub lines_matched: usize,
    pub lines_unmatched: usize,
}

#[derive(Deserialize)]
pub struct ManualMatchRequest {
    pub account_id: Uuid,
    pub invoice_id: Uuid,
    #[serde(default)]
    pub amount_cents: Option<i64>,
    #[serde(default)]
    pub txn_date: Option<NaiveDate>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_filter_accepts_the_three_statuses_and_no_other() {
        let f = |s: &str| EraLineFilter {
            status: Some(s.into()),
            limit: None,
        };
        assert_eq!(f("matched").status().unwrap(), Some("matched"));
        assert_eq!(f("unmatched").status().unwrap(), Some("unmatched"));
        assert_eq!(f("ignored").status().unwrap(), Some("ignored"));
        assert!(f("paid").status().is_err());
        assert_eq!(
            EraLineFilter {
                status: None,
                limit: None
            }
            .status()
            .unwrap(),
            None
        );
    }
}
