use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    common::{
        error::{AppError, AppResult},
        validation,
    },
    modules::billing::statements::dto::{StatementPractice, StatementProvider},
};

#[derive(Deserialize)]
pub struct AddItemRequest {
    pub nappi_code: String,
    pub dose: String,
    pub frequency: String,
    pub duration: String,
    pub quantity: i32,
    #[serde(default)]
    pub repeats: i16,
    #[serde(default)]
    pub is_chronic: bool,
}

pub struct NewItem {
    pub nappi_code: String,
    pub dose: String,
    pub frequency: String,
    pub duration: String,
    pub quantity: i32,
    pub repeats: i16,
    pub is_chronic: bool,
}

impl AddItemRequest {
    pub fn validate(self) -> AppResult<NewItem> {
        if !(1..=1000).contains(&self.quantity) {
            return Err(AppError::validation("quantity must be between 1 and 1000"));
        }
        if !(0..=5).contains(&self.repeats) {
            return Err(AppError::validation("repeats must be between 0 and 5"));
        }
        Ok(NewItem {
            nappi_code: self.nappi_code.trim().to_owned(),
            dose: validation::text("dose", &self.dose, 100)?,
            frequency: validation::text("frequency", &self.frequency, 100)?,
            duration: validation::text("duration", &self.duration, 100)?,
            quantity: self.quantity,
            repeats: self.repeats,
            is_chronic: self.is_chronic,
        })
    }
}

/// The columns as stored, before the allergy check (which needs the
/// patient's recorded allergies, fetched separately).
#[derive(sqlx::FromRow)]
pub struct ItemRow {
    pub id: Uuid,
    pub nappi_code: String,
    pub description: String,
    pub dose: String,
    pub frequency: String,
    pub duration: String,
    pub quantity: i32,
    pub repeats: i16,
    pub is_chronic: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub struct PrescriptionItemResponse {
    pub id: Uuid,
    pub nappi_code: String,
    pub description: String,
    pub dose: String,
    pub frequency: String,
    pub duration: String,
    pub quantity: i32,
    pub repeats: i16,
    pub is_chronic: bool,
    /// A case-insensitive text match against a recorded allergy's substance
    /// — not real drug-class or cross-sensitivity checking. Names the
    /// allergy it matched, or `None`.
    pub allergy_warning: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub struct PrescriptionPatient {
    pub first_name: String,
    pub last_name: String,
    pub dependant_code: String,
}

#[derive(Serialize)]
pub struct PrescriptionResponse {
    pub id: Uuid,
    pub encounter_id: Uuid,
    pub practice: StatementPractice,
    pub prescriber: StatementProvider,
    pub patient: PrescriptionPatient,
    pub items: Vec<PrescriptionItemResponse>,
    pub created_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req(quantity: i32, repeats: i16) -> AddItemRequest {
        AddItemRequest {
            nappi_code: " 716541001 ".into(),
            dose: "500mg".into(),
            frequency: "BD".into(),
            duration: "7 days".into(),
            quantity,
            repeats,
            is_chronic: false,
        }
    }

    #[test]
    fn trims_the_code_and_keeps_valid_bounds() {
        let n = req(30, 2).validate().unwrap();
        assert_eq!(n.nappi_code, "716541001");
        assert_eq!((n.quantity, n.repeats), (30, 2));
    }

    #[test]
    fn rejects_out_of_range_quantity_and_repeats() {
        assert!(req(0, 0).validate().is_err());
        assert!(req(1001, 0).validate().is_err());
        assert!(req(1, 6).validate().is_err());
    }

    #[test]
    fn blank_dose_is_rejected() {
        let mut r = req(1, 0);
        r.dose = "   ".into();
        assert!(r.validate().is_err());
    }
}
