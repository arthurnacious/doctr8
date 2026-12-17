use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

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
    pub created_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_round_trips() {
        for s in [EncounterStatus::Open, EncounterStatus::Completed, EncounterStatus::Cancelled] {
            assert_eq!(EncounterStatus::from_db(s.as_str()).unwrap(), s);
        }
        assert!(EncounterStatus::from_db("in_consultation").is_err());
    }
}
