use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::{error::AppResult, validation};

#[derive(Debug, Deserialize, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    Mild,
    Moderate,
    Severe,
}

impl Severity {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Mild => "mild",
            Self::Moderate => "moderate",
            Self::Severe => "severe",
        }
    }

    pub fn from_db(s: &str) -> anyhow::Result<Self> {
        Ok(match s {
            "mild" => Self::Mild,
            "moderate" => Self::Moderate,
            "severe" => Self::Severe,
            other => anyhow::bail!("unknown severity {other}"),
        })
    }
}

#[derive(Deserialize)]
pub struct AllergyInput {
    pub substance: String,
    pub severity: Severity,
    pub onset_date: Option<NaiveDate>,
}

pub struct NewAllergy {
    pub substance: String,
    pub severity: Severity,
    pub onset_date: Option<NaiveDate>,
}

impl AllergyInput {
    pub fn validate(self) -> AppResult<NewAllergy> {
        Ok(NewAllergy {
            substance: validation::text("substance", &self.substance, 200)?,
            severity: self.severity,
            onset_date: self.onset_date,
        })
    }
}

#[derive(Deserialize)]
pub struct UpdateAllergyRequest {
    #[serde(default)]
    pub substance: Option<String>,
    #[serde(default)]
    pub severity: Option<Severity>,
    /// Omit to leave unchanged, `null` to clear.
    #[serde(default, deserialize_with = "validation::double_option")]
    pub onset_date: Option<Option<NaiveDate>>,
    #[serde(default)]
    pub is_active: Option<bool>,
}

pub struct AllergyChanges {
    pub substance: Option<String>,
    pub severity: Option<Severity>,
    pub onset_date: Option<Option<NaiveDate>>,
    pub is_active: Option<bool>,
}

impl UpdateAllergyRequest {
    pub fn validate(self) -> AppResult<AllergyChanges> {
        Ok(AllergyChanges {
            substance: self
                .substance
                .map(|s| validation::text("substance", &s, 200))
                .transpose()?,
            severity: self.severity,
            onset_date: self.onset_date,
            is_active: self.is_active,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct AllergyResponse {
    pub id: Uuid,
    pub person_id: Uuid,
    pub substance: String,
    pub severity: String,
    pub onset_date: Option<NaiveDate>,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct AllergyFilter {
    #[serde(default)]
    pub include_inactive: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn severity_round_trips() {
        for s in [Severity::Mild, Severity::Moderate, Severity::Severe] {
            assert_eq!(Severity::from_db(s.as_str()).unwrap(), s);
        }
        assert!(Severity::from_db("critical").is_err());
    }

    #[test]
    fn substance_is_required_and_trimmed() {
        let input = AllergyInput {
            substance: "  Penicillin  ".into(),
            severity: Severity::Severe,
            onset_date: None,
        };
        assert_eq!(input.validate().unwrap().substance, "Penicillin");
        let blank = AllergyInput {
            substance: "   ".into(),
            severity: Severity::Mild,
            onset_date: None,
        };
        assert!(blank.validate().is_err());
    }
}
