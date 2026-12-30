use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::DiagnosisResponse;

const COLUMNS: &str = "
    d.id, d.encounter_id, d.icd10_code, i.description, d.is_primary,
    i.valid_as_primary, i.sex, i.min_age_years, i.max_age_years, i.is_pmb, d.created_at";
const FROM: &str = "FROM encounter_diagnoses d JOIN icd10_codes i ON i.code = d.icd10_code";

pub async fn list_for_encounter(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    encounter_id: Uuid,
) -> Result<Vec<DiagnosisResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {COLUMNS} {FROM} WHERE d.tenant_id = $1 AND d.encounter_id = $2 ORDER BY d.is_primary DESC, d.created_at"
    ))
    .bind(tenant_id)
    .bind(encounter_id)
    .fetch_all(conn)
    .await
}

pub async fn find(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<DiagnosisResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {COLUMNS} {FROM} WHERE d.tenant_id = $1 AND d.id = $2"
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
    icd10_code: &str,
    created_by: Uuid,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO encounter_diagnoses (tenant_id, encounter_id, icd10_code, created_by) VALUES ($1, $2, $3, $4) RETURNING id",
    )
    .bind(tenant_id)
    .bind(encounter_id)
    .bind(icd10_code)
    .bind(created_by)
    .fetch_one(conn)
    .await
}

pub async fn delete(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<u64, sqlx::Error> {
    Ok(
        sqlx::query("DELETE FROM encounter_diagnoses WHERE tenant_id = $1 AND id = $2")
            .bind(tenant_id)
            .bind(id)
            .execute(conn)
            .await?
            .rows_affected(),
    )
}

/// Clears any current primary on this encounter, then marks `id` primary.
pub async fn set_primary(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    encounter_id: Uuid,
    id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE encounter_diagnoses SET is_primary = false WHERE tenant_id = $1 AND encounter_id = $2 AND is_primary")
        .bind(tenant_id)
        .bind(encounter_id)
        .execute(&mut *conn)
        .await?;
    sqlx::query(
        "UPDATE encounter_diagnoses SET is_primary = true WHERE tenant_id = $1 AND id = $2",
    )
    .bind(tenant_id)
    .bind(id)
    .execute(conn)
    .await?;
    Ok(())
}
