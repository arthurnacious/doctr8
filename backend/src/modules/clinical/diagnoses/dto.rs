use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::modules::coding::dto::normalise_icd10;

#[derive(Deserialize)]
pub struct AddDiagnosisRequest {
    pub icd10_code: String,
}

impl AddDiagnosisRequest {
    pub fn normalised_code(&self) -> String {
        normalise_icd10(&self.icd10_code)
    }
}

/// The ICD-10 code's own metadata rides along so the screen can warn about
/// primary-validity, sex and age fit the same way the invoice screen does
/// for a line — no extra lookup, no warning logic duplicated server-side.
#[derive(Serialize, sqlx::FromRow)]
pub struct DiagnosisResponse {
    pub id: Uuid,
    pub encounter_id: Uuid,
    pub icd10_code: String,
    pub description: String,
    pub is_primary: bool,
    pub valid_as_primary: bool,
    pub sex: Option<String>,
    pub min_age_years: Option<i16>,
    pub max_age_years: Option<i16>,
    /// Approximate: see the migration's note. Almost always false until a
    /// real PMB code list is imported.
    pub is_pmb: bool,
    pub created_at: DateTime<Utc>,
}
