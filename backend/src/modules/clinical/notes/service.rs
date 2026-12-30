use chrono::Utc;
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{
        AddendumResponse, NoteResponse, SaveNoteRequest, TemplateInput, TemplateResponse,
        UpdateTemplateRequest,
    },
    repository as repo,
};
use crate::{
    common::{
        audit,
        auth::TenantUser,
        db,
        error::{AppError, AppResult},
        validation,
    },
    modules::clinical::encounters,
};

#[derive(Clone)]
pub struct NotesService {
    pool: PgPool,
}

impl NotesService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn get(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
    ) -> AppResult<Option<NoteResponse>> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        // "No note yet" is a real answer only for an encounter that's actually
        // yours; otherwise this would leak that the id exists at all.
        encounters::repository::find(&mut tx, t, encounter_id)
            .await?
            .ok_or(AppError::NotFound("encounter"))?;
        let row = repo::find_by_encounter(&mut tx, t, encounter_id).await?;
        if let Some(r) = &row {
            audit::record(
                &mut tx,
                t,
                actor.user_id,
                "clinical_note.viewed",
                "clinical_note",
                r.id,
                json!({}),
            )
            .await?;
        }
        tx.commit().await?;
        Ok(row)
    }

    /// Autosave: create-or-update the draft. Rejects once signed — the
    /// screen should stop autosaving the moment it sees `status: "signed"`.
    pub async fn save(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
        req: SaveNoteRequest,
    ) -> AppResult<NoteResponse> {
        let draft = req.validate()?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        if let Some(tpl_id) = draft.template_id {
            let tpl = repo::find_template(&mut tx, t, tpl_id)
                .await?
                .ok_or(AppError::NotFound("template"))?;
            if !tpl.is_active {
                return Err(AppError::validation("That template is no longer active"));
            }
        }

        let existing = repo::find_by_encounter(&mut tx, t, encounter_id).await?;
        let id = match existing {
            Some(n) if n.status == "signed" => {
                return Err(AppError::Conflict(
                    "This note is signed; add an addendum instead".into(),
                ));
            }
            Some(n) => {
                repo::update_draft(&mut tx, t, n.id, &draft).await?;
                audit::record(
                    &mut tx,
                    t,
                    actor.user_id,
                    "clinical_note.updated",
                    "clinical_note",
                    n.id,
                    json!({}),
                )
                .await?;
                n.id
            }
            None => {
                encounters::repository::find(&mut tx, t, encounter_id)
                    .await?
                    .ok_or(AppError::NotFound("encounter"))?;
                let id = repo::insert(&mut tx, t, encounter_id, &draft, actor.user_id).await?;
                audit::record(
                    &mut tx,
                    t,
                    actor.user_id,
                    "clinical_note.created",
                    "clinical_note",
                    id,
                    json!({}),
                )
                .await?;
                id
            }
        };

        let out = find(&mut tx, t, id).await?;
        tx.commit().await?;
        Ok(out)
    }

    pub async fn sign(&self, actor: &TenantUser, encounter_id: Uuid) -> AppResult<NoteResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let note = repo::find_by_encounter(&mut tx, t, encounter_id)
            .await?
            .ok_or(AppError::NotFound("note"))?;
        if note.status == "signed" {
            return Err(AppError::Conflict("This note is already signed".into()));
        }
        repo::sign(&mut tx, t, note.id, actor.user_id, Utc::now()).await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "clinical_note.signed",
            "clinical_note",
            note.id,
            json!({}),
        )
        .await?;
        let out = find(&mut tx, t, note.id).await?;
        tx.commit().await?;
        Ok(out)
    }

    pub async fn add_addendum(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
        body: String,
    ) -> AppResult<AddendumResponse> {
        let body = validation::text("body", &body, 5000)?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let note = repo::find_by_encounter(&mut tx, t, encounter_id)
            .await?
            .ok_or(AppError::NotFound("note"))?;
        if note.status != "signed" {
            return Err(AppError::validation(
                "Only a signed note can have an addendum",
            ));
        }
        let id = repo::insert_addendum(&mut tx, t, note.id, &body, actor.user_id).await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "clinical_note.addendum_added",
            "clinical_note",
            note.id,
            json!({}),
        )
        .await?;
        let out = repo::find_addendum(&mut tx, t, id).await?.ok_or_else(|| {
            AppError::Internal(anyhow::anyhow!("addendum vanished right after insert"))
        })?;
        tx.commit().await?;
        Ok(out)
    }

    pub async fn list_addenda(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
    ) -> AppResult<Vec<AddendumResponse>> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let note = repo::find_by_encounter(&mut tx, t, encounter_id)
            .await?
            .ok_or(AppError::NotFound("note"))?;
        let rows = repo::list_addenda(&mut tx, t, note.id).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn list_templates(
        &self,
        actor: &TenantUser,
        include_inactive: bool,
    ) -> AppResult<Vec<TemplateResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list_templates(&mut tx, actor.tenant_id, include_inactive).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn create_template(
        &self,
        actor: &TenantUser,
        input: TemplateInput,
    ) -> AppResult<TemplateResponse> {
        let new = input.validate()?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = repo::insert_template(&mut tx, t, &new, actor.user_id)
            .await
            .map_err(crate::common::error::on_unique(TEMPLATE_UNIQUES))?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "note_template.created",
            "note_template",
            row.id,
            json!({}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn update_template(
        &self,
        actor: &TenantUser,
        id: Uuid,
        input: UpdateTemplateRequest,
    ) -> AppResult<TemplateResponse> {
        let changes = input.validate()?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = repo::update_template(&mut tx, t, id, &changes)
            .await
            .map_err(crate::common::error::on_unique(TEMPLATE_UNIQUES))?
            .ok_or(AppError::NotFound("template"))?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "note_template.updated",
            "note_template",
            row.id,
            json!({}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }
}

const TEMPLATE_UNIQUES: &[(&str, &str)] = &[(
    "note_templates_name_uq",
    "A template with this name already exists",
)];

async fn find(conn: &mut sqlx::PgConnection, tenant_id: Uuid, id: Uuid) -> AppResult<NoteResponse> {
    repo::find(conn, tenant_id, id)
        .await?
        .ok_or(AppError::NotFound("note"))
}
