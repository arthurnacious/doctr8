use chrono::{DateTime, NaiveDate, NaiveTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::{
    error::{AppError, AppResult},
    validation,
};

#[derive(Deserialize)]
pub struct WorkingHourInput {
    pub location_id: Uuid,
    /// 0 = Monday .. 6 = Sunday.
    pub weekday: i16,
    pub starts_at: NaiveTime,
    pub ends_at: NaiveTime,
}

pub struct NewWorkingHour {
    pub location_id: Uuid,
    pub weekday: i16,
    pub starts_at: NaiveTime,
    pub ends_at: NaiveTime,
}

impl WorkingHourInput {
    pub fn validate(self) -> AppResult<NewWorkingHour> {
        if !(0..=6).contains(&self.weekday) {
            return Err(AppError::validation(
                "weekday must be between 0 (Monday) and 6 (Sunday)",
            ));
        }
        if self.ends_at <= self.starts_at {
            return Err(AppError::validation("ends_at must be after starts_at"));
        }
        Ok(NewWorkingHour {
            location_id: self.location_id,
            weekday: self.weekday,
            starts_at: self.starts_at,
            ends_at: self.ends_at,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct WorkingHourResponse {
    pub id: Uuid,
    pub provider_id: Uuid,
    pub location_id: Uuid,
    pub weekday: i16,
    pub starts_at: NaiveTime,
    pub ends_at: NaiveTime,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct WorkingHourFilter {
    #[serde(default)]
    pub location_id: Option<Uuid>,
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ExceptionKind {
    Leave,
    HalfDay,
    PublicHoliday,
    ExtraHours,
}

impl ExceptionKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Leave => "leave",
            Self::HalfDay => "half_day",
            Self::PublicHoliday => "public_holiday",
            Self::ExtraHours => "extra_hours",
        }
    }

    fn needs_hours(self) -> bool {
        matches!(self, Self::HalfDay | Self::ExtraHours)
    }
}

#[derive(Deserialize)]
pub struct WorkingHourExceptionInput {
    /// `null` applies to everyone at the location (a public holiday).
    #[serde(default)]
    pub provider_id: Option<Uuid>,
    pub date: NaiveDate,
    pub kind: ExceptionKind,
    #[serde(default)]
    pub starts_at: Option<NaiveTime>,
    #[serde(default)]
    pub ends_at: Option<NaiveTime>,
    #[serde(default)]
    pub note: Option<String>,
}

pub struct NewWorkingHourException {
    pub provider_id: Option<Uuid>,
    pub date: NaiveDate,
    pub kind: &'static str,
    pub starts_at: Option<NaiveTime>,
    pub ends_at: Option<NaiveTime>,
    pub note: Option<String>,
}

impl WorkingHourExceptionInput {
    pub fn validate(self) -> AppResult<NewWorkingHourException> {
        let needs_hours = self.kind.needs_hours();
        let has_hours = self.starts_at.is_some() && self.ends_at.is_some();
        if needs_hours != has_hours {
            return Err(AppError::validation(
                "half_day and extra_hours need starts_at and ends_at; leave and public_holiday must not set them",
            ));
        }
        if let (Some(s), Some(e)) = (self.starts_at, self.ends_at)
            && e <= s
        {
            return Err(AppError::validation("ends_at must be after starts_at"));
        }
        Ok(NewWorkingHourException {
            provider_id: self.provider_id,
            date: self.date,
            kind: self.kind.as_str(),
            starts_at: self.starts_at,
            ends_at: self.ends_at,
            note: validation::optional_text("note", self.note.as_deref(), 500)?,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct WorkingHourExceptionResponse {
    pub id: Uuid,
    pub provider_id: Option<Uuid>,
    pub location_id: Uuid,
    pub date: NaiveDate,
    pub kind: String,
    pub starts_at: Option<NaiveTime>,
    pub ends_at: Option<NaiveTime>,
    pub note: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct WorkingHourExceptionFilter {
    pub from: NaiveDate,
    pub to: NaiveDate,
    #[serde(default)]
    pub provider_id: Option<Uuid>,
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn working_hour_weekday_bounds() {
        let v = |v| {
            serde_json::from_value::<WorkingHourInput>(v)
                .unwrap()
                .validate()
        };
        assert!(v(json!({"location_id": Uuid::nil(), "weekday": 7, "starts_at": "08:00:00", "ends_at": "17:00:00"})).is_err());
        assert!(v(json!({"location_id": Uuid::nil(), "weekday": -1, "starts_at": "08:00:00", "ends_at": "17:00:00"})).is_err());
        assert!(v(json!({"location_id": Uuid::nil(), "weekday": 0, "starts_at": "08:00:00", "ends_at": "17:00:00"})).is_ok());
    }

    #[test]
    fn working_hour_ends_after_starts() {
        let v = |v| {
            serde_json::from_value::<WorkingHourInput>(v)
                .unwrap()
                .validate()
        };
        assert!(v(json!({"location_id": Uuid::nil(), "weekday": 0, "starts_at": "17:00:00", "ends_at": "08:00:00"})).is_err());
        assert!(v(json!({"location_id": Uuid::nil(), "weekday": 0, "starts_at": "08:00:00", "ends_at": "08:00:00"})).is_err());
    }

    #[test]
    fn exception_hours_match_kind() {
        let v = |v| {
            serde_json::from_value::<WorkingHourExceptionInput>(v)
                .unwrap()
                .validate()
        };
        assert!(
            v(json!({"date": "2026-01-01", "kind": "half_day", "starts_at": "08:00:00", "ends_at": "12:00:00"})).is_ok(),
            "half_day needs hours and has them"
        );
        assert!(
            v(json!({"date": "2026-01-01", "kind": "half_day"})).is_err(),
            "half_day without hours is rejected"
        );
        assert!(
            v(json!({"date": "2026-01-01", "kind": "leave", "starts_at": "08:00:00", "ends_at": "12:00:00"})).is_err(),
            "leave must not carry hours"
        );
        assert!(v(json!({"date": "2026-01-01", "kind": "public_holiday"})).is_ok());
    }
}
