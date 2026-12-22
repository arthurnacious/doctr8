use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::{error::AppResult, validation};

#[derive(Deserialize)]
pub struct WaitingListEntryInput {
    pub patient_id: Uuid,
    pub practitioner_id: Uuid,
    #[serde(default)]
    pub appointment_type_id: Option<Uuid>,
    #[serde(default)]
    pub notes: Option<String>,
}

pub struct NewWaitingListEntry {
    pub patient_id: Uuid,
    pub practitioner_id: Uuid,
    pub appointment_type_id: Option<Uuid>,
    pub notes: Option<String>,
}

impl WaitingListEntryInput {
    pub fn validate(self) -> AppResult<NewWaitingListEntry> {
        Ok(NewWaitingListEntry {
            patient_id: self.patient_id,
            practitioner_id: self.practitioner_id,
            appointment_type_id: self.appointment_type_id,
            notes: validation::optional_text("notes", self.notes.as_deref(), 500)?,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct WaitingListEntryResponse {
    pub id: Uuid,
    pub patient_id: Uuid,
    pub account_id: Uuid,
    pub dependant_code: String,
    pub patient_first_name: String,
    pub patient_last_name: String,
    pub practitioner_id: Uuid,
    pub practitioner_first_name: Option<String>,
    pub practitioner_last_name: String,
    pub appointment_type_id: Option<Uuid>,
    pub appointment_type_name: Option<String>,
    pub notes: Option<String>,
    pub created_at: DateTime<Utc>,
}

/// Matches on practitioner, and on the entry's own appointment type when it
/// names one. A deliberately `GET`-only lookup: the receptionist just sees
/// who to call, nothing is sent automatically.
#[derive(Deserialize)]
pub struct WaitingListFilter {
    pub practitioner_id: Uuid,
    #[serde(default)]
    pub appointment_type_id: Option<Uuid>,
}
