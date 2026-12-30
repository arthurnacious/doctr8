use chrono::{DateTime, NaiveDate, Utc};
use serde::Deserialize;
use uuid::Uuid;

use crate::common::{error::AppResult, validation};
use crate::modules::clinical::allergies::dto::Severity;

#[derive(Deserialize)]
pub struct ConditionInput {
    pub condition: String,
    pub severity: Option<Severity>,
    pub onset_date: Option<NaiveDate>,
}

pub struct NewCondition {
    pub condition: String,
    pub severity: Option<Severity>,
    pub onset_date: Option<NaiveDate>,
}

impl ConditionInput {
    pub fn validate(self) -> AppResult<NewCondition> {
        Ok(NewCondition {
            condition: validation::text("condition", &self.condition, 200)?,
            severity: self.severity,
            onset_date: self.onset_date,
        })
    }
}

#[derive(Deserialize)]
pub struct UpdateConditionRequest {
    #[serde(default)]
    pub condition: Option<String>,
    /// Omit to leave unchanged, `null` to clear.
    #[serde(default, deserialize_with = "validation::double_option")]
    pub severity: Option<Option<Severity>>,
    /// Omit to leave unchanged, `null` to clear.
    #[serde(default, deserialize_with = "validation::double_option")]
    pub onset_date: Option<Option<NaiveDate>>,
    #[serde(default)]
    pub is_active: Option<bool>,
}

pub struct ConditionChanges {
    pub condition: Option<String>,
    pub severity: Option<Option<Severity>>,
    pub onset_date: Option<Option<NaiveDate>>,
    pub is_active: Option<bool>,
}

impl UpdateConditionRequest {
    pub fn validate(self) -> AppResult<ConditionChanges> {
        Ok(ConditionChanges {
            condition: self
                .condition
                .map(|c| validation::text("condition", &c, 200))
                .transpose()?,
            severity: self.severity,
            onset_date: self.onset_date,
            is_active: self.is_active,
        })
    }
}

#[derive(serde::Serialize, sqlx::FromRow)]
pub struct ConditionResponse {
    pub id: Uuid,
    pub person_id: Uuid,
    pub condition: String,
    pub severity: Option<String>,
    pub onset_date: Option<NaiveDate>,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct ConditionFilter {
    #[serde(default)]
    pub include_inactive: bool,
}
