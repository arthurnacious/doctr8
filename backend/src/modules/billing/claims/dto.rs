use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::error::AppResult;

/// `draft` and `ready` are before submission; `rejected` and `reversed` are
/// terminal (a fix means a brand-new claim, via `resubmission_of`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClaimStatus {
    Draft,
    Ready,
    Submitted,
    Acknowledged,
    Accepted,
    PartlyPaid,
    Paid,
    Rejected,
    Reversed,
}

impl ClaimStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::Ready => "ready",
            Self::Submitted => "submitted",
            Self::Acknowledged => "acknowledged",
            Self::Accepted => "accepted",
            Self::PartlyPaid => "partly_paid",
            Self::Paid => "paid",
            Self::Rejected => "rejected",
            Self::Reversed => "reversed",
        }
    }

    pub fn from_db(s: &str) -> anyhow::Result<Self> {
        Ok(match s {
            "draft" => Self::Draft,
            "ready" => Self::Ready,
            "submitted" => Self::Submitted,
            "acknowledged" => Self::Acknowledged,
            "accepted" => Self::Accepted,
            "partly_paid" => Self::PartlyPaid,
            "paid" => Self::Paid,
            "rejected" => Self::Rejected,
            "reversed" => Self::Reversed,
            other => anyhow::bail!("unknown claim status {other}"),
        })
    }

    /// Mirrors app.claims_status() in migrations/0023_claims.sql.
    pub const fn can_become(self, next: Self) -> bool {
        use ClaimStatus::*;
        matches!(
            (self, next),
            (Draft, Ready | Reversed)
                | (Ready, Draft | Submitted | Reversed)
                | (Submitted, Acknowledged | Rejected | Reversed)
                | (Acknowledged, Accepted | PartlyPaid | Rejected | Reversed)
                | (Accepted, Paid | PartlyPaid | Reversed)
                | (PartlyPaid, Paid | Reversed)
        )
    }

    pub const fn is_terminal(self) -> bool {
        matches!(self, Self::Paid | Self::Rejected | Self::Reversed)
    }
}

/// After a remittance or payment lands on the invoice and
/// `medical_aid_due_after` is what the scheme still owes.
pub fn claim_status_after_payment(
    current: ClaimStatus,
    medical_aid_due_after: i64,
) -> Option<ClaimStatus> {
    use ClaimStatus::*;
    if !matches!(current, Accepted | PartlyPaid) {
        return None;
    }
    if medical_aid_due_after <= 0 {
        Some(Paid)
    } else if current == Accepted {
        Some(PartlyPaid)
    } else {
        None
    }
}

// --- validation --------------------------------------------------------------------

/// One problem found before submission. `line_no` is set when the issue is
/// on a specific invoice line, unset for account/claim-level issues.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ValidationIssue {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_no: Option<i16>,
}

impl ValidationIssue {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            line_no: None,
        }
    }

    pub fn on_line(code: &str, message: impl Into<String>, line_no: i16) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            line_no: Some(line_no),
        }
    }
}

#[derive(Serialize)]
pub struct ValidationResult {
    pub ok: bool,
    pub issues: Vec<ValidationIssue>,
}

// --- requests/responses -------------------------------------------------------------

#[derive(Deserialize)]
pub struct ReverseClaimRequest {
    pub reason: String,
}

#[derive(Deserialize, Default)]
pub struct ClaimsFilter {
    #[serde(default)]
    pub status: Option<ClaimStatus>,
    #[serde(default)]
    pub scheme_id: Option<Uuid>,
    #[serde(default)]
    pub practitioner_id: Option<Uuid>,
    /// By invoice date: every claim, whether submitted yet or not, has one.
    #[serde(default)]
    pub from: Option<NaiveDate>,
    #[serde(default)]
    pub to: Option<NaiveDate>,
    /// The patient's age today, in whole years.
    #[serde(default)]
    pub min_age: Option<i32>,
    #[serde(default)]
    pub max_age: Option<i32>,
    #[serde(default)]
    pub limit: Option<i64>,
}

/// One row of GET /claims: enough to fill the practice-wide table and its
/// filters without a second request per row.
#[derive(Serialize)]
pub struct ClaimListItem {
    pub id: Uuid,
    pub invoice_id: Uuid,
    pub invoice_no: i64,
    pub invoice_date: NaiveDate,
    pub account_id: Uuid,
    pub account_no: i64,
    pub status: String,
    pub claimed_cents: i64,
    pub submitted_date: Option<NaiveDate>,
    pub status_reason: Option<String>,
    pub patient: ClaimListPatient,
    pub treating_provider: String,
    pub scheme_name: Option<String>,
}

#[derive(Serialize)]
pub struct ClaimListPatient {
    pub patient_id: Uuid,
    pub dependant_code: String,
    pub first_name: String,
    pub last_name: String,
    pub date_of_birth: Option<NaiveDate>,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct ClaimResponse {
    pub id: Uuid,
    pub invoice_id: Uuid,
    pub invoice_no: i64,
    pub account_id: Uuid,
    pub status: String,
    pub claimed_cents: i64,
    pub submitted_date: Option<NaiveDate>,
    pub status_reason: Option<String>,
    pub switch_reference: Option<String>,
    pub validated_at: Option<DateTime<Utc>>,
    pub resubmission_of: Option<Uuid>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct ClaimLineResponse {
    pub id: Uuid,
    pub invoice_line_id: Uuid,
    pub status: String,
    pub reason_code: Option<String>,
    pub reason_text: Option<String>,
    pub paid_cents: Option<i64>,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct ClaimStatusEvent {
    pub status: String,
    pub reason: Option<String>,
    pub changed_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub struct ClaimDetail {
    #[serde(flatten)]
    pub claim: ClaimResponse,
    pub lines: Vec<ClaimLineResponse>,
    pub history: Vec<ClaimStatusEvent>,
}

pub(super) fn validate_reversal(req: ReverseClaimRequest) -> AppResult<String> {
    let reason = req.reason.trim();
    if reason.is_empty() {
        return Err(crate::common::error::AppError::validation(
            "reason is required",
        ));
    }
    if reason.chars().count() > 500 {
        return Err(crate::common::error::AppError::validation(
            "reason can be at most 500 characters",
        ));
    }
    Ok(reason.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claim_transitions_match_the_database() {
        use ClaimStatus::*;
        let all = [
            Draft,
            Ready,
            Submitted,
            Acknowledged,
            Accepted,
            PartlyPaid,
            Paid,
            Rejected,
            Reversed,
        ];
        let allowed = [
            (Draft, Ready),
            (Draft, Reversed),
            (Ready, Draft),
            (Ready, Submitted),
            (Ready, Reversed),
            (Submitted, Acknowledged),
            (Submitted, Rejected),
            (Submitted, Reversed),
            (Acknowledged, Accepted),
            (Acknowledged, PartlyPaid),
            (Acknowledged, Rejected),
            (Acknowledged, Reversed),
            (Accepted, Paid),
            (Accepted, PartlyPaid),
            (Accepted, Reversed),
            (PartlyPaid, Paid),
            (PartlyPaid, Reversed),
        ];
        for from in all {
            for to in all {
                assert_eq!(
                    from.can_become(to),
                    allowed.contains(&(from, to)),
                    "{from:?} -> {to:?}"
                );
            }
            assert_eq!(ClaimStatus::from_db(from.as_str()).unwrap(), from);
        }
        assert!(Rejected.is_terminal() && Reversed.is_terminal() && Paid.is_terminal());
        assert!(!Draft.is_terminal() && !Submitted.is_terminal() && !Accepted.is_terminal());
    }

    #[test]
    fn claim_status_follows_payment() {
        use ClaimStatus::*;
        assert_eq!(claim_status_after_payment(Accepted, 0), Some(Paid));
        assert_eq!(claim_status_after_payment(Accepted, 1500), Some(PartlyPaid));
        assert_eq!(claim_status_after_payment(PartlyPaid, 1500), None);
        assert_eq!(claim_status_after_payment(PartlyPaid, -10), Some(Paid));
        assert_eq!(
            claim_status_after_payment(Rejected, 0),
            None,
            "closed claims are left alone"
        );
        assert_eq!(claim_status_after_payment(Paid, 0), None);
        assert_eq!(
            claim_status_after_payment(Submitted, 0),
            None,
            "not with the scheme yet"
        );
    }

    #[test]
    fn reversal_needs_a_reason() {
        assert!(
            validate_reversal(ReverseClaimRequest {
                reason: "  ".into()
            })
            .is_err()
        );
        assert!(
            validate_reversal(ReverseClaimRequest {
                reason: "duplicate".into()
            })
            .is_ok()
        );
    }
}
