//! POPIA consent: what a person has consented to, and when.
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::{error::AppResult, validation};

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ConsentType {
    /// Holding and processing their personal and health information at all.
    Processing,
    ShareWithMedicalAid,
    Marketing,
}

impl ConsentType {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Processing => "processing",
            Self::ShareWithMedicalAid => "share_with_medical_aid",
            Self::Marketing => "marketing",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ConsentStatus {
    Given,
    Withdrawn,
}

impl ConsentStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Given => "given",
            Self::Withdrawn => "withdrawn",
        }
    }
}

/// POST /persons/{id}/consent — always adds a new row; a withdrawal is
/// recorded the same way a grant is, never by editing an earlier one.
#[derive(Deserialize)]
pub struct RecordConsentRequest {
    pub consent_type: ConsentType,
    pub status: ConsentStatus,
    #[serde(default)]
    pub note: Option<String>,
}

pub struct NewConsent {
    pub consent_type: &'static str,
    pub status: &'static str,
    pub note: Option<String>,
}

impl RecordConsentRequest {
    pub fn validate(self) -> AppResult<NewConsent> {
        let note = validation::optional_text("note", self.note.as_deref(), 500)?;
        Ok(NewConsent {
            consent_type: self.consent_type.as_str(),
            status: self.status.as_str(),
            note,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct ConsentResponse {
    pub id: Uuid,
    pub person_id: Uuid,
    pub consent_type: String,
    pub status: String,
    pub note: Option<String>,
    pub recorded_by: Option<Uuid>,
    pub recorded_at: DateTime<Utc>,
}
