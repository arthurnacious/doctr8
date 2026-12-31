use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::{error::AppResult, validation};

/// A data subject can ask doctr8 to correct their details, or to stop
/// holding/using them. Export isn't requested through this type: it's
/// generated and recorded the moment it's downloaded (`GET .../export`).
#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RequestType {
    Correction,
    Deletion,
}

impl RequestType {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Correction => "correction",
            Self::Deletion => "deletion",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ResolutionStatus {
    InProgress,
    Completed,
    Rejected,
}

impl ResolutionStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::InProgress => "in_progress",
            Self::Completed => "completed",
            Self::Rejected => "rejected",
        }
    }
}

#[derive(Deserialize)]
pub struct NewDataRequest {
    pub request_type: RequestType,
    #[serde(default)]
    pub notes: Option<String>,
}

pub struct ValidNewDataRequest {
    pub request_type: &'static str,
    pub notes: Option<String>,
}

impl NewDataRequest {
    pub fn validate(self) -> AppResult<ValidNewDataRequest> {
        let notes = validation::optional_text("notes", self.notes.as_deref(), 4000)?;
        Ok(ValidNewDataRequest {
            request_type: self.request_type.as_str(),
            notes,
        })
    }
}

#[derive(Deserialize)]
pub struct ResolveDataRequest {
    pub status: ResolutionStatus,
    #[serde(default)]
    pub resolution: Option<String>,
}

pub struct ValidResolve {
    pub status: &'static str,
    pub resolution: Option<String>,
}

impl ResolveDataRequest {
    pub fn validate(self) -> AppResult<ValidResolve> {
        let resolution = validation::optional_text("resolution", self.resolution.as_deref(), 4000)?;
        if self.status != ResolutionStatus::InProgress && resolution.is_none() {
            return Err(crate::common::error::AppError::validation(
                "A resolution note is required to complete or reject a request",
            ));
        }
        Ok(ValidResolve {
            status: self.status.as_str(),
            resolution,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct DataRequestResponse {
    pub id: Uuid,
    pub person_id: Uuid,
    pub request_type: String,
    pub status: String,
    pub notes: Option<String>,
    pub resolution: Option<String>,
    pub requested_by: Option<Uuid>,
    pub requested_at: DateTime<Utc>,
    pub resolved_by: Option<Uuid>,
    pub resolved_at: Option<DateTime<Utc>>,
}
