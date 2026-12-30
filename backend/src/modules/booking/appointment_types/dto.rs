use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::{
    error::{AppError, AppResult},
    validation,
};

fn duration(mins: i16) -> AppResult<i16> {
    if !(1..=480).contains(&mins) {
        return Err(AppError::validation(
            "default_duration_mins must be between 1 and 480",
        ));
    }
    Ok(mins)
}

fn color(value: &str) -> AppResult<String> {
    let v = value.trim();
    let hex_ok =
        v.len() == 7 && v.starts_with('#') && v[1..].chars().all(|c| c.is_ascii_hexdigit());
    if !hex_ok {
        return Err(AppError::validation(
            "color must be a hex code like #3ee26c",
        ));
    }
    Ok(v.to_lowercase())
}

#[derive(Deserialize)]
pub struct AppointmentTypeInput {
    pub name: String,
    pub default_duration_mins: i16,
    pub color: String,
    /// Pre-filled onto a new invoice for this appointment type, in order.
    #[serde(default)]
    pub tariff_code_ids: Vec<Uuid>,
}

pub struct NewAppointmentType {
    pub name: String,
    pub default_duration_mins: i16,
    pub color: String,
    pub tariff_code_ids: Vec<Uuid>,
}

impl AppointmentTypeInput {
    pub fn validate(self) -> AppResult<NewAppointmentType> {
        Ok(NewAppointmentType {
            name: validation::text("name", &self.name, 100)?,
            default_duration_mins: duration(self.default_duration_mins)?,
            color: color(&self.color)?,
            tariff_code_ids: self.tariff_code_ids,
        })
    }
}

#[derive(Deserialize)]
pub struct UpdateAppointmentTypeRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub default_duration_mins: Option<i16>,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub is_active: Option<bool>,
    #[serde(default)]
    pub tariff_code_ids: Option<Vec<Uuid>>,
}

pub struct AppointmentTypeChanges {
    pub name: Option<String>,
    pub default_duration_mins: Option<i16>,
    pub color: Option<String>,
    pub is_active: Option<bool>,
    pub tariff_code_ids: Option<Vec<Uuid>>,
}

impl UpdateAppointmentTypeRequest {
    pub fn validate(self) -> AppResult<AppointmentTypeChanges> {
        Ok(AppointmentTypeChanges {
            name: self
                .name
                .map(|n| validation::text("name", &n, 100))
                .transpose()?,
            default_duration_mins: self.default_duration_mins.map(duration).transpose()?,
            color: self.color.map(|c| color(&c)).transpose()?,
            is_active: self.is_active,
            tariff_code_ids: self.tariff_code_ids,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct AppointmentTypeResponse {
    pub id: Uuid,
    pub name: String,
    pub default_duration_mins: i16,
    pub color: String,
    pub is_active: bool,
    pub tariff_code_ids: Vec<Uuid>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct AppointmentTypeFilter {
    #[serde(default)]
    pub include_inactive: bool,
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn input(v: serde_json::Value) -> AppResult<NewAppointmentType> {
        serde_json::from_value::<AppointmentTypeInput>(v)
            .unwrap()
            .validate()
    }

    #[test]
    fn duration_bounds() {
        assert!(
            input(json!({"name": "Consult", "default_duration_mins": 0, "color": "#3ee26c"}))
                .is_err()
        );
        assert!(
            input(json!({"name": "Consult", "default_duration_mins": 481, "color": "#3ee26c"}))
                .is_err()
        );
        assert!(
            input(json!({"name": "Consult", "default_duration_mins": 30, "color": "#3ee26c"}))
                .is_ok()
        );
    }

    #[test]
    fn color_must_be_a_hex_code() {
        assert!(
            input(json!({"name": "Consult", "default_duration_mins": 30, "color": "green"}))
                .is_err()
        );
        assert!(
            input(json!({"name": "Consult", "default_duration_mins": 30, "color": "#3ee26"}))
                .is_err()
        );
        let ok = input(json!({"name": "Consult", "default_duration_mins": 30, "color": "#3EE26C"}))
            .unwrap();
        assert_eq!(ok.color, "#3ee26c", "lowercased");
    }

    #[test]
    fn tariffs_default_to_empty() {
        let ok = input(json!({"name": "Consult", "default_duration_mins": 30, "color": "#3ee26c"}))
            .unwrap();
        assert!(ok.tariff_code_ids.is_empty());
    }
}
