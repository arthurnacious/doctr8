use chrono::{DateTime, Utc};
use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{
    AddendumResponse, NewTemplate, NoteDraft, NoteResponse, TemplateChanges, TemplateResponse,
};

const NOTE_COLUMNS: &str = "
    n.id, n.encounter_id, n.template_id, n.subjective, n.objective, n.assessment, n.plan,
    n.status, n.signed_at, u.full_name AS signed_by_name, n.created_at, n.updated_at";
const NOTE_FROM: &str = "FROM clinical_notes n LEFT JOIN users u ON u.id = n.signed_by";

pub async fn find_by_encounter(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    encounter_id: Uuid,
) -> Result<Option<NoteResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {NOTE_COLUMNS} {NOTE_FROM} WHERE n.tenant_id = $1 AND n.encounter_id = $2"
    ))
    .bind(tenant_id)
    .bind(encounter_id)
    .fetch_optional(conn)
    .await
}

pub async fn find(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<NoteResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {NOTE_COLUMNS} {NOTE_FROM} WHERE n.tenant_id = $1 AND n.id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    encounter_id: Uuid,
    d: &NoteDraft,
    created_by: Uuid,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO clinical_notes (tenant_id, encounter_id, template_id, subjective, objective, assessment, plan, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id",
    )
    .bind(tenant_id)
    .bind(encounter_id)
    .bind(d.template_id)
    .bind(&d.subjective)
    .bind(&d.objective)
    .bind(&d.assessment)
    .bind(&d.plan)
    .bind(created_by)
    .fetch_one(conn)
    .await
}

pub async fn update_draft(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    d: &NoteDraft,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE clinical_notes SET template_id = $3, subjective = $4, objective = $5, assessment = $6, plan = $7
         WHERE tenant_id = $1 AND id = $2",
    )
    .bind(tenant_id)
    .bind(id)
    .bind(d.template_id)
    .bind(&d.subjective)
    .bind(&d.objective)
    .bind(&d.assessment)
    .bind(&d.plan)
    .execute(conn)
    .await?;
    Ok(())
}

pub async fn sign(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    signed_by: Uuid,
    signed_at: DateTime<Utc>,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE clinical_notes SET status = 'signed', signed_at = $3, signed_by = $4 WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(id)
        .bind(signed_at)
        .bind(signed_by)
        .execute(conn)
        .await?;
    Ok(())
}

const ADDENDUM_COLUMNS: &str = "a.id, a.note_id, a.body, u.full_name AS author_name, a.created_at";
const ADDENDUM_FROM: &str = "FROM clinical_note_addenda a LEFT JOIN users u ON u.id = a.created_by";

pub async fn insert_addendum(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    note_id: Uuid,
    body: &str,
    created_by: Uuid,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar("INSERT INTO clinical_note_addenda (tenant_id, note_id, body, created_by) VALUES ($1, $2, $3, $4) RETURNING id")
        .bind(tenant_id)
        .bind(note_id)
        .bind(body)
        .bind(created_by)
        .fetch_one(conn)
        .await
}

pub async fn find_addendum(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<AddendumResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {ADDENDUM_COLUMNS} {ADDENDUM_FROM} WHERE a.tenant_id = $1 AND a.id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

pub async fn list_addenda(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    note_id: Uuid,
) -> Result<Vec<AddendumResponse>, sqlx::Error> {
    sqlx::query_as(&format!("SELECT {ADDENDUM_COLUMNS} {ADDENDUM_FROM} WHERE a.tenant_id = $1 AND a.note_id = $2 ORDER BY a.created_at"))
        .bind(tenant_id)
        .bind(note_id)
        .fetch_all(conn)
        .await
}

const TEMPLATE_COLUMNS: &str =
    "id, name, subjective, objective, assessment, plan, is_active, created_at, updated_at";

pub async fn list_templates(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    include_inactive: bool,
) -> Result<Vec<TemplateResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {TEMPLATE_COLUMNS} FROM note_templates WHERE tenant_id = $1 AND ($2 OR is_active) ORDER BY lower(name)"
    ))
    .bind(tenant_id)
    .bind(include_inactive)
    .fetch_all(conn)
    .await
}

pub async fn find_template(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<TemplateResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {TEMPLATE_COLUMNS} FROM note_templates WHERE tenant_id = $1 AND id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

pub async fn insert_template(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    n: &NewTemplate,
    created_by: Uuid,
) -> Result<TemplateResponse, sqlx::Error> {
    sqlx::query_as(&format!(
        "INSERT INTO note_templates (tenant_id, name, subjective, objective, assessment, plan, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING {TEMPLATE_COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(&n.name)
    .bind(&n.subjective)
    .bind(&n.objective)
    .bind(&n.assessment)
    .bind(&n.plan)
    .bind(created_by)
    .fetch_one(conn)
    .await
}

pub async fn update_template(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    c: &TemplateChanges,
) -> Result<Option<TemplateResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "UPDATE note_templates SET
            name = COALESCE($3, name),
            subjective = CASE WHEN $4 THEN $5 ELSE subjective END,
            objective = CASE WHEN $6 THEN $7 ELSE objective END,
            assessment = CASE WHEN $8 THEN $9 ELSE assessment END,
            plan = CASE WHEN $10 THEN $11 ELSE plan END,
            is_active = COALESCE($12, is_active)
         WHERE tenant_id = $1 AND id = $2
         RETURNING {TEMPLATE_COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(id)
    .bind(&c.name)
    .bind(c.subjective.is_some())
    .bind(c.subjective.clone().flatten())
    .bind(c.objective.is_some())
    .bind(c.objective.clone().flatten())
    .bind(c.assessment.is_some())
    .bind(c.assessment.clone().flatten())
    .bind(c.plan.is_some())
    .bind(c.plan.clone().flatten())
    .bind(c.is_active)
    .fetch_optional(conn)
    .await
}
