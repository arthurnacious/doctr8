use serde_json::json;
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use super::{
    dto::{
        CreateLetterRequest, LetterResponse, LetterRow, TemplateInput, TemplateResponse,
        UpdateTemplateRequest,
    },
    repository as repo,
};
use crate::{
    common::{
        audit,
        auth::TenantUser,
        db,
        error::{AppError, AppResult, on_unique},
    },
    modules::{
        access::tenants,
        billing::{
            providers,
            statements::dto::{StatementPractice, StatementProvider},
        },
        clinical::encounters,
    },
};

const TEMPLATE_UNIQUES: &[(&str, &str)] = &[(
    "letter_templates_name_uq",
    "A template with this name already exists",
)];

#[derive(Clone)]
pub struct LettersService {
    pool: PgPool,
}

impl LettersService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn list_templates(
        &self,
        actor: &TenantUser,
        kind: Option<&str>,
        include_inactive: bool,
    ) -> AppResult<Vec<TemplateResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list_templates(&mut tx, actor.tenant_id, kind, include_inactive).await?;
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
            .map_err(on_unique(TEMPLATE_UNIQUES))?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "letter_template.created",
            "letter_template",
            row.id,
            json!({"kind": row.kind}),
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
            .map_err(on_unique(TEMPLATE_UNIQUES))?
            .ok_or(AppError::NotFound("template"))?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "letter_template.updated",
            "letter_template",
            row.id,
            json!({}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn create(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
        req: CreateLetterRequest,
    ) -> AppResult<LetterResponse> {
        let new = req.validate()?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let e = encounters::repository::find(&mut tx, t, encounter_id)
            .await?
            .ok_or(AppError::NotFound("encounter"))?;

        if let Some(tpl_id) = new.template_id {
            let tpl = repo::find_template(&mut tx, t, tpl_id)
                .await?
                .ok_or(AppError::NotFound("template"))?;
            if !tpl.is_active {
                return Err(AppError::validation("That template is no longer active"));
            }
            if tpl.kind != new.kind.as_str() {
                return Err(AppError::validation(
                    "That template is for a different kind of letter",
                ));
            }
        }

        let row = repo::insert(&mut tx, t, encounter_id, &new, actor.user_id).await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "letter.created",
            "clinical_letter",
            row.id,
            json!({"kind": row.kind}),
        )
        .await?;
        let out = build_response(&mut tx, t, row, &e).await?;
        tx.commit().await?;
        Ok(out)
    }

    pub async fn get(&self, actor: &TenantUser, id: Uuid) -> AppResult<LetterResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = repo::find(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("letter"))?;
        let e = encounters::repository::find(&mut tx, t, row.encounter_id)
            .await?
            .ok_or(AppError::NotFound("encounter"))?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "letter.viewed",
            "clinical_letter",
            row.id,
            json!({}),
        )
        .await?;
        let out = build_response(&mut tx, t, row, &e).await?;
        tx.commit().await?;
        Ok(out)
    }

    pub async fn list_for_encounter(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
    ) -> AppResult<Vec<LetterResponse>> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let e = encounters::repository::find(&mut tx, t, encounter_id)
            .await?
            .ok_or(AppError::NotFound("encounter"))?;
        let rows = repo::list_for_encounter(&mut tx, t, encounter_id).await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "letter.list_viewed",
            "encounter",
            encounter_id,
            json!({}),
        )
        .await?;
        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            out.push(build_response(&mut tx, t, row, &e).await?);
        }
        tx.commit().await?;
        Ok(out)
    }

    pub async fn list_for_person(
        &self,
        actor: &TenantUser,
        person_id: Uuid,
    ) -> AppResult<Vec<LetterResponse>> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list_for_person(&mut tx, t, person_id).await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "letter.list_viewed",
            "person",
            person_id,
            json!({}),
        )
        .await?;
        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            let e = encounters::repository::find(&mut tx, t, row.encounter_id)
                .await?
                .ok_or_else(|| {
                    AppError::Internal(anyhow::anyhow!("letter's encounter vanished"))
                })?;
            out.push(build_response(&mut tx, t, row, &e).await?);
        }
        tx.commit().await?;
        Ok(out)
    }
}

async fn build_response(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    row: LetterRow,
    e: &encounters::repository::EncounterRow,
) -> AppResult<LetterResponse> {
    let tenant = tenants::repository::find(conn, tenant_id)
        .await?
        .ok_or(AppError::NotFound("practice"))?;
    let practitioner = providers::service::find(conn, tenant_id, e.practitioner_id).await?;

    Ok(LetterResponse {
        id: row.id,
        encounter_id: row.encounter_id,
        kind: row.kind,
        template_id: row.template_id,
        body: row.body,
        sick_from: row.sick_from,
        sick_to: row.sick_to,
        practice: StatementPractice {
            name: tenant.name,
            pcns_number: tenant.pcns_number,
            details: tenant.details,
        },
        practitioner: StatementProvider {
            id: practitioner.id,
            name: practitioner.display_name(),
            practice_number: practitioner.practice_number,
            hpcsa_number: practitioner.hpcsa_number,
        },
        patient: crate::modules::clinical::encounters::dto::EncounterPatient {
            patient_id: e.patient_id,
            account_id: e.account_id,
            dependant_code: e.dependant_code.clone(),
            person_id: e.person_id,
            first_name: e.first_name.clone(),
            last_name: e.last_name.clone(),
        },
        created_at: row.created_at,
    })
}
