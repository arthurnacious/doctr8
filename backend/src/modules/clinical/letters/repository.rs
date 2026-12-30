use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{LetterRow, NewLetter, NewTemplate, TemplateChanges, TemplateResponse};

const TEMPLATE_COLUMNS: &str = "id, name, kind, body, is_active, created_at, updated_at";

pub async fn list_templates(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    kind: Option<&str>,
    include_inactive: bool,
) -> Result<Vec<TemplateResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {TEMPLATE_COLUMNS} FROM letter_templates
          WHERE tenant_id = $1 AND ($2::text IS NULL OR kind = $2) AND ($3 OR is_active)
          ORDER BY lower(name)"
    ))
    .bind(tenant_id)
    .bind(kind)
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
        "SELECT {TEMPLATE_COLUMNS} FROM letter_templates WHERE tenant_id = $1 AND id = $2"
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
        "INSERT INTO letter_templates (tenant_id, name, kind, body, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING {TEMPLATE_COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(&n.name)
    .bind(n.kind.as_str())
    .bind(&n.body)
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
        "UPDATE letter_templates SET
            name = COALESCE($3, name),
            body = COALESCE($4, body),
            is_active = COALESCE($5, is_active)
         WHERE tenant_id = $1 AND id = $2
         RETURNING {TEMPLATE_COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(id)
    .bind(&c.name)
    .bind(&c.body)
    .bind(c.is_active)
    .fetch_optional(conn)
    .await
}

const LETTER_COLUMNS: &str =
    "id, encounter_id, kind, template_id, body, sick_from, sick_to, created_at";

pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    encounter_id: Uuid,
    n: &NewLetter,
    created_by: Uuid,
) -> Result<LetterRow, sqlx::Error> {
    sqlx::query_as(&format!(
        "INSERT INTO clinical_letters (tenant_id, encounter_id, kind, template_id, body, sick_from, sick_to, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING {LETTER_COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(encounter_id)
    .bind(n.kind.as_str())
    .bind(n.template_id)
    .bind(&n.body)
    .bind(n.sick_from)
    .bind(n.sick_to)
    .bind(created_by)
    .fetch_one(conn)
    .await
}

pub async fn find(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<LetterRow>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {LETTER_COLUMNS} FROM clinical_letters WHERE tenant_id = $1 AND id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

/// A visit's letters, newest first.
pub async fn list_for_encounter(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    encounter_id: Uuid,
) -> Result<Vec<LetterRow>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {LETTER_COLUMNS} FROM clinical_letters WHERE tenant_id = $1 AND encounter_id = $2 ORDER BY created_at DESC"
    ))
    .bind(tenant_id)
    .bind(encounter_id)
    .fetch_all(conn)
    .await
}

/// A patient's letters across every visit, newest first.
pub async fn list_for_person(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
) -> Result<Vec<LetterRow>, sqlx::Error> {
    sqlx::query_as(
        "SELECT l.id, l.encounter_id, l.kind, l.template_id, l.body, l.sick_from, l.sick_to, l.created_at
           FROM clinical_letters l
           JOIN encounters e ON e.tenant_id = l.tenant_id AND e.id = l.encounter_id
           JOIN patients pt ON pt.tenant_id = e.tenant_id AND pt.id = e.patient_id
          WHERE l.tenant_id = $1 AND pt.person_id = $2
          ORDER BY l.created_at DESC",
    )
    .bind(tenant_id)
    .bind(person_id)
    .fetch_all(conn)
    .await
}
