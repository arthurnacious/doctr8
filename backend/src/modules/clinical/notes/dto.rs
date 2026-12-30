use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::{error::AppResult, validation};

const SECTION_MAX: usize = 20_000;

#[derive(Deserialize)]
pub struct SaveNoteRequest {
    #[serde(default)]
    pub template_id: Option<Uuid>,
    #[serde(default)]
    pub subjective: Option<String>,
    #[serde(default)]
    pub objective: Option<String>,
    #[serde(default)]
    pub assessment: Option<String>,
    #[serde(default)]
    pub plan: Option<String>,
}

pub struct NoteDraft {
    pub template_id: Option<Uuid>,
    pub subjective: Option<String>,
    pub objective: Option<String>,
    pub assessment: Option<String>,
    pub plan: Option<String>,
}

impl SaveNoteRequest {
    pub fn validate(self) -> AppResult<NoteDraft> {
        Ok(NoteDraft {
            template_id: self.template_id,
            subjective: validation::optional_text(
                "subjective",
                self.subjective.as_deref(),
                SECTION_MAX,
            )?,
            objective: validation::optional_text(
                "objective",
                self.objective.as_deref(),
                SECTION_MAX,
            )?,
            assessment: validation::optional_text(
                "assessment",
                self.assessment.as_deref(),
                SECTION_MAX,
            )?,
            plan: validation::optional_text("plan", self.plan.as_deref(), SECTION_MAX)?,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct NoteResponse {
    pub id: Uuid,
    pub encounter_id: Uuid,
    pub template_id: Option<Uuid>,
    pub subjective: Option<String>,
    pub objective: Option<String>,
    pub assessment: Option<String>,
    pub plan: Option<String>,
    pub status: String,
    pub signed_at: Option<DateTime<Utc>>,
    pub signed_by_name: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct AddAddendumRequest {
    pub body: String,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct AddendumResponse {
    pub id: Uuid,
    pub note_id: Uuid,
    pub body: String,
    pub author_name: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct TemplateInput {
    pub name: String,
    #[serde(default)]
    pub subjective: Option<String>,
    #[serde(default)]
    pub objective: Option<String>,
    #[serde(default)]
    pub assessment: Option<String>,
    #[serde(default)]
    pub plan: Option<String>,
}

pub struct NewTemplate {
    pub name: String,
    pub subjective: Option<String>,
    pub objective: Option<String>,
    pub assessment: Option<String>,
    pub plan: Option<String>,
}

impl TemplateInput {
    pub fn validate(self) -> AppResult<NewTemplate> {
        Ok(NewTemplate {
            name: validation::text("name", &self.name, 100)?,
            subjective: validation::optional_text(
                "subjective",
                self.subjective.as_deref(),
                SECTION_MAX,
            )?,
            objective: validation::optional_text(
                "objective",
                self.objective.as_deref(),
                SECTION_MAX,
            )?,
            assessment: validation::optional_text(
                "assessment",
                self.assessment.as_deref(),
                SECTION_MAX,
            )?,
            plan: validation::optional_text("plan", self.plan.as_deref(), SECTION_MAX)?,
        })
    }
}

#[derive(Deserialize)]
pub struct UpdateTemplateRequest {
    #[serde(default)]
    pub name: Option<String>,
    /// Omit to leave unchanged, `null` to clear.
    #[serde(default, deserialize_with = "validation::double_option")]
    pub subjective: Option<Option<String>>,
    #[serde(default, deserialize_with = "validation::double_option")]
    pub objective: Option<Option<String>>,
    #[serde(default, deserialize_with = "validation::double_option")]
    pub assessment: Option<Option<String>>,
    #[serde(default, deserialize_with = "validation::double_option")]
    pub plan: Option<Option<String>>,
    #[serde(default)]
    pub is_active: Option<bool>,
}

pub struct TemplateChanges {
    pub name: Option<String>,
    pub subjective: Option<Option<String>>,
    pub objective: Option<Option<String>>,
    pub assessment: Option<Option<String>>,
    pub plan: Option<Option<String>>,
    pub is_active: Option<bool>,
}

impl UpdateTemplateRequest {
    pub fn validate(self) -> AppResult<TemplateChanges> {
        fn clean(v: Option<Option<String>>, field: &str) -> AppResult<Option<Option<String>>> {
            v.map(|inner| validation::optional_text(field, inner.as_deref(), SECTION_MAX))
                .transpose()
        }
        Ok(TemplateChanges {
            name: self
                .name
                .map(|n| validation::text("name", &n, 100))
                .transpose()?,
            subjective: clean(self.subjective, "subjective")?,
            objective: clean(self.objective, "objective")?,
            assessment: clean(self.assessment, "assessment")?,
            plan: clean(self.plan, "plan")?,
            is_active: self.is_active,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct TemplateResponse {
    pub id: Uuid,
    pub name: String,
    pub subjective: Option<String>,
    pub objective: Option<String>,
    pub assessment: Option<String>,
    pub plan: Option<String>,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct TemplateFilter {
    #[serde(default)]
    pub include_inactive: bool,
}
