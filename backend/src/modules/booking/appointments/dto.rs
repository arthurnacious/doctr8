use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::{
    error::{AppError, AppResult},
    validation,
};

/// The real, tracked states. `Booked`/`Confirmed`/`Arrived` precede the
/// visit; `InConsultation` is set when a consultation starts from this
/// appointment and `Completed` when it ends. `NoShow` and `Cancelled` are
/// the two ways a slot is given up — only `Cancelled` carries a reason.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AppointmentStatus {
    Booked,
    Confirmed,
    Arrived,
    InConsultation,
    Completed,
    NoShow,
    Cancelled,
}

impl AppointmentStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Booked => "booked",
            Self::Confirmed => "confirmed",
            Self::Arrived => "arrived",
            Self::InConsultation => "in_consultation",
            Self::Completed => "completed",
            Self::NoShow => "no_show",
            Self::Cancelled => "cancelled",
        }
    }

    pub fn from_db(s: &str) -> anyhow::Result<Self> {
        Ok(match s {
            "booked" => Self::Booked,
            "confirmed" => Self::Confirmed,
            "arrived" => Self::Arrived,
            "in_consultation" => Self::InConsultation,
            "completed" => Self::Completed,
            "no_show" => Self::NoShow,
            "cancelled" => Self::Cancelled,
            other => anyhow::bail!("unknown appointment status {other}"),
        })
    }

    /// `Completed`, `NoShow` and `Cancelled` are final: nothing changes a
    /// booking's status once it lands there.
    pub const fn is_final(self) -> bool {
        matches!(self, Self::Completed | Self::NoShow | Self::Cancelled)
    }
}

#[derive(Deserialize)]
pub struct AppointmentInput {
    pub patient_id: Uuid,
    pub practitioner_id: Uuid,
    pub location_id: Uuid,
    #[serde(default)]
    pub room_id: Option<Uuid>,
    pub appointment_type_id: Uuid,
    pub starts_at: DateTime<Utc>,
    /// Defaults to the appointment type's `default_duration_mins` after
    /// `starts_at` when omitted.
    #[serde(default)]
    pub ends_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub notes: Option<String>,
    /// Book over an already-booked slot anyway (`appointments.overbook`).
    #[serde(default)]
    pub overbook: bool,
}

pub struct NewAppointment {
    pub patient_id: Uuid,
    pub practitioner_id: Uuid,
    pub location_id: Uuid,
    pub room_id: Option<Uuid>,
    pub appointment_type_id: Uuid,
    pub starts_at: DateTime<Utc>,
    pub ends_at: Option<DateTime<Utc>>,
    pub notes: Option<String>,
    pub overbook: bool,
}

impl AppointmentInput {
    pub fn validate(self) -> AppResult<NewAppointment> {
        if let Some(ends_at) = self.ends_at
            && ends_at <= self.starts_at
        {
            return Err(AppError::validation("ends_at must be after starts_at"));
        }
        Ok(NewAppointment {
            patient_id: self.patient_id,
            practitioner_id: self.practitioner_id,
            location_id: self.location_id,
            room_id: self.room_id,
            appointment_type_id: self.appointment_type_id,
            starts_at: self.starts_at,
            ends_at: self.ends_at,
            notes: validation::optional_text("notes", self.notes.as_deref(), 2000)?,
            overbook: self.overbook,
        })
    }
}

/// A walk-in: booked as `arrived`, right now.
#[derive(Deserialize)]
pub struct WalkInInput {
    pub patient_id: Uuid,
    pub practitioner_id: Uuid,
    pub location_id: Uuid,
    #[serde(default)]
    pub room_id: Option<Uuid>,
    pub appointment_type_id: Uuid,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub overbook: bool,
}

pub struct NewWalkIn {
    pub patient_id: Uuid,
    pub practitioner_id: Uuid,
    pub location_id: Uuid,
    pub room_id: Option<Uuid>,
    pub appointment_type_id: Uuid,
    pub notes: Option<String>,
    pub overbook: bool,
}

impl WalkInInput {
    pub fn validate(self) -> AppResult<NewWalkIn> {
        Ok(NewWalkIn {
            patient_id: self.patient_id,
            practitioner_id: self.practitioner_id,
            location_id: self.location_id,
            room_id: self.room_id,
            appointment_type_id: self.appointment_type_id,
            notes: validation::optional_text("notes", self.notes.as_deref(), 2000)?,
            overbook: self.overbook,
        })
    }
}

/// Drag to move or resize: a new time, and optionally a new practitioner
/// or room (dragging to another diary column). `room_id` absent keeps the
/// current room, `null` clears it, a value changes it.
#[derive(Deserialize)]
pub struct RescheduleRequest {
    pub starts_at: DateTime<Utc>,
    pub ends_at: DateTime<Utc>,
    #[serde(default)]
    pub practitioner_id: Option<Uuid>,
    #[serde(default, deserialize_with = "validation::double_option")]
    pub room_id: Option<Option<Uuid>>,
    #[serde(default)]
    pub overbook: bool,
}

pub struct Reschedule {
    pub starts_at: DateTime<Utc>,
    pub ends_at: DateTime<Utc>,
    pub practitioner_id: Option<Uuid>,
    /// `None` = keep the current room, `Some(None)` = clear it, `Some(Some(_))` = change it.
    pub room_id: Option<Option<Uuid>>,
    pub overbook: bool,
}

impl RescheduleRequest {
    pub fn validate(self) -> AppResult<Reschedule> {
        if self.ends_at <= self.starts_at {
            return Err(AppError::validation("ends_at must be after starts_at"));
        }
        Ok(Reschedule {
            starts_at: self.starts_at,
            ends_at: self.ends_at,
            practitioner_id: self.practitioner_id,
            room_id: self.room_id,
            overbook: self.overbook,
        })
    }
}

#[derive(Deserialize)]
pub struct StatusChangeRequest {
    pub status: AppointmentStatus,
    /// Required (and only meaningful) when cancelling.
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct AppointmentResponse {
    pub id: Uuid,
    pub patient_id: Uuid,
    pub account_id: Uuid,
    pub dependant_code: String,
    pub patient_first_name: String,
    pub patient_last_name: String,
    pub practitioner_id: Uuid,
    pub practitioner_title: Option<String>,
    pub practitioner_first_name: Option<String>,
    pub practitioner_last_name: String,
    pub location_id: Uuid,
    pub location_name: String,
    pub room_id: Option<Uuid>,
    pub room_name: Option<String>,
    pub appointment_type_id: Uuid,
    pub appointment_type_name: String,
    pub appointment_type_color: String,
    pub starts_at: DateTime<Utc>,
    pub ends_at: DateTime<Utc>,
    pub status: String,
    pub cancel_reason: Option<String>,
    pub notes: Option<String>,
    pub overbooked: bool,
    pub status_changed_at: DateTime<Utc>,
    pub created_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct AppointmentFilter {
    pub from: DateTime<Utc>,
    pub to: DateTime<Utc>,
    #[serde(default)]
    pub practitioner_id: Option<Uuid>,
    #[serde(default)]
    pub location_id: Option<Uuid>,
    #[serde(default)]
    pub patient_id: Option<Uuid>,
}

#[derive(Deserialize)]
pub struct FreeSlotsFilter {
    pub practitioner_id: Uuid,
    pub appointment_type_id: Uuid,
    pub from: NaiveDate,
    pub to: NaiveDate,
    #[serde(default)]
    pub location_id: Option<Uuid>,
}

#[derive(Serialize)]
pub struct FreeSlot {
    pub location_id: Uuid,
    pub starts_at: DateTime<Utc>,
    pub ends_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn status_round_trips() {
        for s in [
            AppointmentStatus::Booked,
            AppointmentStatus::Confirmed,
            AppointmentStatus::Arrived,
            AppointmentStatus::InConsultation,
            AppointmentStatus::Completed,
            AppointmentStatus::NoShow,
            AppointmentStatus::Cancelled,
        ] {
            assert_eq!(AppointmentStatus::from_db(s.as_str()).unwrap(), s);
        }
        assert!(AppointmentStatus::from_db("bogus").is_err());
    }

    #[test]
    fn final_statuses() {
        assert!(AppointmentStatus::Completed.is_final());
        assert!(AppointmentStatus::NoShow.is_final());
        assert!(AppointmentStatus::Cancelled.is_final());
        assert!(!AppointmentStatus::Booked.is_final());
        assert!(!AppointmentStatus::Arrived.is_final());
    }

    #[test]
    fn ends_after_starts() {
        let v = |v: serde_json::Value| {
            serde_json::from_value::<AppointmentInput>(v)
                .unwrap()
                .validate()
        };
        let base = json!({
            "patient_id": Uuid::nil(), "practitioner_id": Uuid::nil(), "location_id": Uuid::nil(),
            "appointment_type_id": Uuid::nil(), "starts_at": "2026-01-01T09:00:00Z",
        });
        assert!(v(base.clone()).is_ok());
        let mut bad = base.clone();
        bad["ends_at"] = json!("2026-01-01T08:00:00Z");
        assert!(v(bad).is_err());
        let mut equal = base;
        equal["ends_at"] = json!("2026-01-01T09:00:00Z");
        assert!(v(equal).is_err());
    }
}
