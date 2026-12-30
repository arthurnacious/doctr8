use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{AllergyChanges, AllergyResponse, NewAllergy};

const COLUMNS: &str =
    "id, person_id, substance, severity, onset_date, is_active, created_at, updated_at";

pub async fn list_for_person(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
    include_inactive: bool,
) -> Result<Vec<AllergyResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM patient_allergies
          WHERE tenant_id = $1 AND person_id = $2 AND ($3 OR is_active)
          ORDER BY severity = 'severe' DESC, lower(substance)"
    ))
    .bind(tenant_id)
    .bind(person_id)
    .bind(include_inactive)
    .fetch_all(conn)
    .await
}

pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
    n: &NewAllergy,
    created_by: Uuid,
) -> Result<AllergyResponse, sqlx::Error> {
    sqlx::query_as(&format!(
        "INSERT INTO patient_allergies (tenant_id, person_id, substance, severity, onset_date, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING {COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(person_id)
    .bind(&n.substance)
    .bind(n.severity.as_str())
    .bind(n.onset_date)
    .bind(created_by)
    .fetch_one(conn)
    .await
}

pub async fn update(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    c: &AllergyChanges,
) -> Result<Option<AllergyResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "UPDATE patient_allergies SET
            substance = COALESCE($3, substance),
            severity = COALESCE($4, severity),
            onset_date = CASE WHEN $5 THEN $6 ELSE onset_date END,
            is_active = COALESCE($7, is_active)
         WHERE tenant_id = $1 AND id = $2
         RETURNING {COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(id)
    .bind(&c.substance)
    .bind(c.severity.map(|s| s.as_str()))
    .bind(c.onset_date.is_some())
    .bind(c.onset_date.flatten())
    .bind(c.is_active)
    .fetch_optional(conn)
    .await
}
