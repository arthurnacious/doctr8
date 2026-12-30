use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Deserialize)]
pub struct RecentEncountersQuery {
    pub limit: Option<i64>,
}

/// The real, tracked states only. There's no "in consultation" distinct from
/// `Open` yet — that's the same state until the diary (and its own status)
/// exists to show it differently.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EncounterStatus {
    Open,
    Completed,
    Cancelled,
}

impl EncounterStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Open => "open",
            Self::Completed => "completed",
            Self::Cancelled => "cancelled",
        }
    }

    pub fn from_db(s: &str) -> anyhow::Result<Self> {
        Ok(match s {
            "open" => Self::Open,
            "completed" => Self::Completed,
            "cancelled" => Self::Cancelled,
            other => anyhow::bail!("unknown encounter status {other}"),
        })
    }
}

#[derive(Deserialize)]
pub struct StartEncounterRequest {
    pub practitioner_id: Uuid,
    pub location_id: Uuid,
    #[serde(default)]
    pub appointment_type_id: Option<Uuid>,
    /// Starting from a booked appointment: moves it to `in_consultation`.
    #[serde(default)]
    pub appointment_id: Option<Uuid>,
}

#[derive(Serialize)]
pub struct EncounterPatient {
    pub patient_id: Uuid,
    pub account_id: Uuid,
    pub dependant_code: String,
    pub person_id: Uuid,
    pub first_name: String,
    pub last_name: String,
}

/// A tariff code the appointment type pre-fills, in the order it was set up.
#[derive(Serialize, sqlx::FromRow)]
pub struct TariffRef {
    pub code_set: String,
    pub code: String,
    pub description: String,
}

#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BillingState {
    NotBilled,
    Draft,
    Invoiced,
}

impl BillingState {
    pub fn from_db(draft_id: Option<Uuid>, invoice_id: Option<Uuid>) -> (Self, Option<Uuid>) {
        match (invoice_id, draft_id) {
            (Some(id), _) => (Self::Invoiced, Some(id)),
            (None, Some(id)) => (Self::Draft, Some(id)),
            (None, None) => (Self::NotBilled, None),
        }
    }
}

#[derive(Serialize)]
pub struct BillingStatus {
    pub status: BillingState,
    /// The draft's id, or (once finalised) the invoice's.
    pub id: Option<Uuid>,
}

#[derive(Serialize)]
pub struct EncounterResponse {
    pub id: Uuid,
    pub status: String,
    pub start_time: DateTime<Utc>,
    pub end_time: Option<DateTime<Utc>>,
    pub patient: EncounterPatient,
    pub practitioner_id: Uuid,
    pub practitioner: String,
    pub location_id: Uuid,
    pub location: String,
    pub appointment_type_id: Option<Uuid>,
    pub appointment_id: Option<Uuid>,
    /// Empty unless this is a single-encounter fetch (the Visits list
    /// doesn't need it): the appointment type's own default tariff codes,
    /// for pre-filling "Bill this visit".
    pub default_tariff_codes: Vec<TariffRef>,
    pub billing: BillingStatus,
    pub created_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_round_trips() {
        for s in [
            EncounterStatus::Open,
            EncounterStatus::Completed,
            EncounterStatus::Cancelled,
        ] {
            assert_eq!(EncounterStatus::from_db(s.as_str()).unwrap(), s);
        }
        assert!(EncounterStatus::from_db("in_consultation").is_err());
    }

    #[test]
    fn billing_state_prefers_the_invoice_over_the_draft() {
        let invoice_id = Uuid::from_u128(1);
        let draft_id = Uuid::from_u128(2);
        assert_eq!(
            BillingState::from_db(None, None),
            (BillingState::NotBilled, None)
        );
        assert_eq!(
            BillingState::from_db(Some(draft_id), None),
            (BillingState::Draft, Some(draft_id))
        );
        assert_eq!(
            BillingState::from_db(Some(draft_id), Some(invoice_id)),
            (BillingState::Invoiced, Some(invoice_id)),
            "an invoice always wins, even if a stale draft id is passed too",
        );
    }
}
