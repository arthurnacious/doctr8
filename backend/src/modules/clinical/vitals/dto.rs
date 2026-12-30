use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::error::{AppError, AppResult};

#[derive(Deserialize)]
pub struct SaveVitalsRequest {
    pub systolic_bp: Option<i16>,
    pub diastolic_bp: Option<i16>,
    pub pulse_bpm: Option<i16>,
    pub temperature_celsius: Option<Decimal>,
    pub weight_kg: Option<Decimal>,
    pub height_cm: Option<Decimal>,
    pub oxygen_saturation_pct: Option<i16>,
    pub glucose_mmol_l: Option<Decimal>,
}

/// Loose sanity bounds, just to reject an obvious mistyped reading before it
/// hits the database's own (wider) check constraints.
impl SaveVitalsRequest {
    pub fn validate(self) -> AppResult<Self> {
        fn bounded<T: PartialOrd + std::fmt::Display>(
            field: &str,
            v: Option<T>,
            lo: T,
            hi: T,
        ) -> AppResult<()> {
            if let Some(v) = &v
                && (*v < lo || *v > hi)
            {
                return Err(AppError::validation(format!(
                    "{field} must be between {lo} and {hi}"
                )));
            }
            Ok(())
        }
        bounded("systolic_bp", self.systolic_bp, 40, 300)?;
        bounded("diastolic_bp", self.diastolic_bp, 20, 200)?;
        bounded("pulse_bpm", self.pulse_bpm, 20, 250)?;
        bounded(
            "temperature_celsius",
            self.temperature_celsius,
            Decimal::new(300, 1),
            Decimal::new(450, 1),
        )?;
        bounded(
            "weight_kg",
            self.weight_kg,
            Decimal::new(5, 1),
            Decimal::new(5000, 1),
        )?;
        bounded(
            "height_cm",
            self.height_cm,
            Decimal::new(300, 1),
            Decimal::new(2500, 1),
        )?;
        bounded("oxygen_saturation_pct", self.oxygen_saturation_pct, 50, 100)?;
        bounded(
            "glucose_mmol_l",
            self.glucose_mmol_l,
            Decimal::new(10, 1),
            Decimal::new(400, 1),
        )?;
        Ok(self)
    }
}

/// The columns as stored; `VitalsResponse` adds the derived BMI and flags.
#[derive(sqlx::FromRow)]
pub struct VitalsRow {
    pub id: Uuid,
    pub encounter_id: Uuid,
    pub systolic_bp: Option<i16>,
    pub diastolic_bp: Option<i16>,
    pub pulse_bpm: Option<i16>,
    pub temperature_celsius: Option<Decimal>,
    pub weight_kg: Option<Decimal>,
    pub height_cm: Option<Decimal>,
    pub oxygen_saturation_pct: Option<i16>,
    pub glucose_mmol_l: Option<Decimal>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub struct VitalsResponse {
    pub id: Uuid,
    pub encounter_id: Uuid,
    pub systolic_bp: Option<i16>,
    pub diastolic_bp: Option<i16>,
    pub pulse_bpm: Option<i16>,
    pub temperature_celsius: Option<Decimal>,
    pub weight_kg: Option<Decimal>,
    pub height_cm: Option<Decimal>,
    pub bmi: Option<Decimal>,
    pub oxygen_saturation_pct: Option<i16>,
    pub glucose_mmol_l: Option<Decimal>,
    /// Field names outside the generic adult reference range used below —
    /// not adjusted for age, pregnancy or known conditions.
    pub flags: Vec<&'static str>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// weight (kg) / height (m)^2, rounded to one decimal; `None` unless both are recorded.
pub fn bmi(weight_kg: Option<Decimal>, height_cm: Option<Decimal>) -> Option<Decimal> {
    let (w, h) = (weight_kg?, height_cm?);
    if h <= Decimal::ZERO {
        return None;
    }
    let height_m = h / Decimal::from(100);
    Some((w / (height_m * height_m)).round_dp(1))
}

fn out_of_range<T: PartialOrd + Copy>(v: Option<T>, lo: T, hi: T) -> bool {
    v.is_some_and(|v| v < lo || v > hi)
}

pub fn flags(row: &VitalsRow, bmi: Option<Decimal>) -> Vec<&'static str> {
    let mut f = Vec::new();
    if out_of_range(row.systolic_bp, 90, 120) {
        f.push("systolic_bp");
    }
    if out_of_range(row.diastolic_bp, 60, 80) {
        f.push("diastolic_bp");
    }
    if out_of_range(row.pulse_bpm, 60, 100) {
        f.push("pulse_bpm");
    }
    if out_of_range(
        row.temperature_celsius,
        Decimal::new(361, 1),
        Decimal::new(372, 1),
    ) {
        f.push("temperature_celsius");
    }
    if out_of_range(row.oxygen_saturation_pct, 95, 100) {
        f.push("oxygen_saturation_pct");
    }
    if out_of_range(row.glucose_mmol_l, Decimal::new(40, 1), Decimal::new(78, 1)) {
        f.push("glucose_mmol_l");
    }
    if out_of_range(bmi, Decimal::new(185, 1), Decimal::new(249, 1)) {
        f.push("bmi");
    }
    f
}

pub fn to_response(row: VitalsRow) -> VitalsResponse {
    let bmi = bmi(row.weight_kg, row.height_cm);
    let flags = flags(&row, bmi);
    VitalsResponse {
        id: row.id,
        encounter_id: row.encounter_id,
        systolic_bp: row.systolic_bp,
        diastolic_bp: row.diastolic_bp,
        pulse_bpm: row.pulse_bpm,
        temperature_celsius: row.temperature_celsius,
        weight_kg: row.weight_kg,
        height_cm: row.height_cm,
        bmi,
        oxygen_saturation_pct: row.oxygen_saturation_pct,
        glucose_mmol_l: row.glucose_mmol_l,
        flags,
        created_at: row.created_at,
        updated_at: row.updated_at,
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct VitalsTrendPoint {
    pub encounter_id: Uuid,
    pub recorded_at: DateTime<Utc>,
    pub systolic_bp: Option<i16>,
    pub diastolic_bp: Option<i16>,
    pub pulse_bpm: Option<i16>,
    pub temperature_celsius: Option<Decimal>,
    pub weight_kg: Option<Decimal>,
    pub height_cm: Option<Decimal>,
    pub oxygen_saturation_pct: Option<i16>,
    pub glucose_mmol_l: Option<Decimal>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bmi_needs_both_weight_and_height() {
        assert_eq!(bmi(Some(Decimal::new(700, 1)), None), None);
        assert_eq!(bmi(None, Some(Decimal::new(1700, 1))), None);
        // 70kg at 1.70m -> 24.2
        assert_eq!(
            bmi(Some(Decimal::new(700, 1)), Some(Decimal::new(1700, 1))),
            Some(Decimal::new(242, 1))
        );
    }

    #[test]
    fn flags_catch_out_of_range_values() {
        let row = VitalsRow {
            id: Uuid::nil(),
            encounter_id: Uuid::nil(),
            systolic_bp: Some(180),
            diastolic_bp: Some(70),
            pulse_bpm: Some(80),
            temperature_celsius: Some(Decimal::new(368, 1)),
            weight_kg: Some(Decimal::new(700, 1)),
            height_cm: Some(Decimal::new(1700, 1)),
            oxygen_saturation_pct: Some(98),
            glucose_mmol_l: Some(Decimal::new(55, 1)),
            created_at: Utc::now(),
            updated_at: Utc::now(),
        };
        let bmi = bmi(row.weight_kg, row.height_cm);
        assert_eq!(flags(&row, bmi), vec!["systolic_bp"]);
    }

    #[test]
    fn rejects_an_obviously_mistyped_reading() {
        let req = SaveVitalsRequest {
            systolic_bp: Some(900),
            diastolic_bp: None,
            pulse_bpm: None,
            temperature_celsius: None,
            weight_kg: None,
            height_cm: None,
            oxygen_saturation_pct: None,
            glucose_mmol_l: None,
        };
        assert!(req.validate().is_err());
    }
}
