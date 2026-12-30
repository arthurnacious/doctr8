use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    common::{
        error::{AppError, AppResult},
        validation,
    },
    modules::{
        billing::statements::dto::StatementProvider, clinical::encounters::dto::EncounterPatient,
    },
};

const BODY_MAX: usize = 20_000;

#[derive(Debug, Deserialize, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LetterKind {
    Referral,
    SickNote,
}

impl LetterKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Referral => "referral",
            Self::SickNote => "sick_note",
        }
    }
}

// -----------------------------------------------------------------------------
// Templates: practice-authored starting text, like note_templates — the
// doctor edits it before generating, there's no merge-field engine.
// -----------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct TemplateInput {
    pub name: String,
    pub kind: LetterKind,
    pub body: String,
}

pub struct NewTemplate {
    pub name: String,
    pub kind: LetterKind,
    pub body: String,
}

impl TemplateInput {
    pub fn validate(self) -> AppResult<NewTemplate> {
        Ok(NewTemplate {
            name: validation::text("name", &self.name, 100)?,
            kind: self.kind,
            body: validation::text("body", &self.body, BODY_MAX)?,
        })
    }
}

#[derive(Deserialize)]
pub struct UpdateTemplateRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub is_active: Option<bool>,
}

pub struct TemplateChanges {
    pub name: Option<String>,
    pub body: Option<String>,
    pub is_active: Option<bool>,
}

impl UpdateTemplateRequest {
    pub fn validate(self) -> AppResult<TemplateChanges> {
        Ok(TemplateChanges {
            name: self
                .name
                .map(|n| validation::text("name", &n, 100))
                .transpose()?,
            body: self
                .body
                .map(|b| validation::text("body", &b, BODY_MAX))
                .transpose()?,
            is_active: self.is_active,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct TemplateResponse {
    pub id: Uuid,
    pub name: String,
    pub kind: String,
    pub body: String,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct TemplateFilter {
    #[serde(default)]
    pub kind: Option<LetterKind>,
    #[serde(default)]
    pub include_inactive: bool,
}

// -----------------------------------------------------------------------------
// Letters: generated from a template (or from scratch) for one visit.
// Immutable once created — a correction is a new letter, not an edit.
// -----------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct CreateLetterRequest {
    pub kind: LetterKind,
    #[serde(default)]
    pub template_id: Option<Uuid>,
    pub body: String,
    #[serde(default)]
    pub sick_from: Option<NaiveDate>,
    #[serde(default)]
    pub sick_to: Option<NaiveDate>,
}

pub struct NewLetter {
    pub kind: LetterKind,
    pub template_id: Option<Uuid>,
    pub body: String,
    pub sick_from: Option<NaiveDate>,
    pub sick_to: Option<NaiveDate>,
}

impl CreateLetterRequest {
    pub fn validate(self) -> AppResult<NewLetter> {
        let body = validation::text("body", &self.body, BODY_MAX)?;
        match self.kind {
            LetterKind::SickNote => {
                let from = self
                    .sick_from
                    .ok_or_else(|| AppError::validation("Enter the first day off"))?;
                let to = self
                    .sick_to
                    .ok_or_else(|| AppError::validation("Enter the last day off"))?;
                if to < from {
                    return Err(AppError::validation(
                        "The last day off can't be before the first",
                    ));
                }
                Ok(NewLetter {
                    kind: self.kind,
                    template_id: self.template_id,
                    body,
                    sick_from: Some(from),
                    sick_to: Some(to),
                })
            }
            LetterKind::Referral => {
                if self.sick_from.is_some() || self.sick_to.is_some() {
                    return Err(AppError::validation("A referral letter has no leave dates"));
                }
                Ok(NewLetter {
                    kind: self.kind,
                    template_id: self.template_id,
                    body,
                    sick_from: None,
                    sick_to: None,
                })
            }
        }
    }
}

#[derive(sqlx::FromRow)]
pub struct LetterRow {
    pub id: Uuid,
    pub encounter_id: Uuid,
    pub kind: String,
    pub template_id: Option<Uuid>,
    pub body: String,
    pub sick_from: Option<NaiveDate>,
    pub sick_to: Option<NaiveDate>,
    pub created_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub struct LetterResponse {
    pub id: Uuid,
    pub encounter_id: Uuid,
    pub kind: String,
    pub template_id: Option<Uuid>,
    pub body: String,
    pub sick_from: Option<NaiveDate>,
    pub sick_to: Option<NaiveDate>,
    pub practice: crate::modules::billing::statements::dto::StatementPractice,
    pub practitioner: StatementProvider,
    pub patient: EncounterPatient,
    pub created_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(
        kind: LetterKind,
        sick_from: Option<&str>,
        sick_to: Option<&str>,
    ) -> CreateLetterRequest {
        CreateLetterRequest {
            kind,
            template_id: None,
            body: "Dear colleague, please see this patient.".into(),
            sick_from: sick_from.map(|d| d.parse().unwrap()),
            sick_to: sick_to.map(|d| d.parse().unwrap()),
        }
    }

    #[test]
    fn a_sick_note_needs_both_dates_in_order() {
        assert!(
            request(LetterKind::SickNote, None, None)
                .validate()
                .is_err()
        );
        assert!(
            request(LetterKind::SickNote, Some("2026-01-05"), None)
                .validate()
                .is_err()
        );
        assert!(
            request(LetterKind::SickNote, Some("2026-01-05"), Some("2026-01-01"))
                .validate()
                .is_err()
        );
        let ok = request(LetterKind::SickNote, Some("2026-01-01"), Some("2026-01-05"))
            .validate()
            .unwrap();
        assert_eq!(ok.sick_from.unwrap().to_string(), "2026-01-01");
        assert_eq!(ok.sick_to.unwrap().to_string(), "2026-01-05");
    }

    #[test]
    fn a_single_day_off_is_fine() {
        assert!(
            request(LetterKind::SickNote, Some("2026-01-01"), Some("2026-01-01"))
                .validate()
                .is_ok()
        );
    }

    #[test]
    fn a_referral_has_no_leave_dates() {
        assert!(request(LetterKind::Referral, None, None).validate().is_ok());
        assert!(
            request(LetterKind::Referral, Some("2026-01-01"), None)
                .validate()
                .is_err()
        );
    }

    #[test]
    fn body_is_required() {
        let mut r = request(LetterKind::Referral, None, None);
        r.body = "   ".into();
        assert!(r.validate().is_err());
    }
}
