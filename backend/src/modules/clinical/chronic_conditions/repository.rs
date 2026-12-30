use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{ConditionChanges, ConditionResponse, NewCondition};

const COLUMNS: &str =
    "id, person_id, condition, severity, onset_date, is_active, created_at, updated_at";

pub async fn list_for_person(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
    include_inactive: bool,
) -> Result<Vec<ConditionResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM patient_chronic_conditions
          WHERE tenant_id = $1 AND person_id = $2 AND ($3 OR is_active)
          ORDER BY lower(condition)"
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
    n: &NewCondition,
    created_by: Uuid,
) -> Result<ConditionResponse, sqlx::Error> {
    sqlx::query_as(&format!(
        "INSERT INTO patient_chronic_conditions (tenant_id, person_id, condition, severity, onset_date, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING {COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(person_id)
    .bind(&n.condition)
    .bind(n.severity.map(|s| s.as_str()))
    .bind(n.onset_date)
    .bind(created_by)
    .fetch_one(conn)
    .await
}

pub async fn update(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    c: &ConditionChanges,
) -> Result<Option<ConditionResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "UPDATE patient_chronic_conditions SET
            condition = COALESCE($3, condition),
            severity = CASE WHEN $4 THEN $5 ELSE severity END,
            onset_date = CASE WHEN $6 THEN $7 ELSE onset_date END,
            is_active = COALESCE($8, is_active)
         WHERE tenant_id = $1 AND id = $2
         RETURNING {COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(id)
    .bind(&c.condition)
    .bind(c.severity.is_some())
    .bind(c.severity.flatten().map(|s| s.as_str()))
    .bind(c.onset_date.is_some())
    .bind(c.onset_date.flatten())
    .bind(c.is_active)
    .fetch_optional(conn)
    .await
}
