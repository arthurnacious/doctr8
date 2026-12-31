use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::error::{AppError, AppResult};

#[derive(Serialize)]
pub struct RetentionSettings {
    pub retention_months: i32,
}

#[derive(Deserialize)]
pub struct UpdateRetentionSettings {
    pub retention_months: i32,
}

impl UpdateRetentionSettings {
    pub fn validate(self) -> AppResult<i32> {
        if !(1..=1200).contains(&self.retention_months) {
            return Err(AppError::validation(
                "retention_months must be between 1 and 1200",
            ));
        }
        Ok(self.retention_months)
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RetentionDecision {
    Kept,
    Extended,
    DeletionRequested,
}

impl RetentionDecision {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Kept => "kept",
            Self::Extended => "extended",
            Self::DeletionRequested => "deletion_requested",
        }
    }
}

#[derive(Deserialize)]
pub struct ResolveRetentionFlag {
    pub decision: RetentionDecision,
}

/// A record flagged for review because its last activity is older than
/// the practice's retention period. `first_name`/`last_name` are here
/// (unlike most audit-style rows) because this screen exists precisely so
/// someone can identify and act on the record.
#[derive(Serialize, sqlx::FromRow)]
pub struct RetentionFlag {
    pub id: Uuid,
    pub person_id: Uuid,
    pub first_name: String,
    pub last_name: String,
    pub last_activity_at: DateTime<Utc>,
    pub flagged_at: DateTime<Utc>,
    pub reviewed_at: Option<DateTime<Utc>>,
    pub reviewed_by: Option<Uuid>,
    pub decision: Option<String>,
}
