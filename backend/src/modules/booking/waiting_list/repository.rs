use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{NewWaitingListEntry, WaitingListEntryResponse};

const ROW_COLUMNS: &str = "
    w.id, w.patient_id, pt.account_id, pt.dependant_code,
    per.first_name AS patient_first_name, per.last_name AS patient_last_name,
    w.practitioner_id, pr.first_name AS practitioner_first_name, pr.last_name AS practitioner_last_name,
    w.appointment_type_id, at.name AS appointment_type_name, w.notes, w.created_at";

const ROW_JOINS: &str = "
    FROM waiting_list_entries w
    JOIN patients               pt  ON pt.tenant_id = w.tenant_id  AND pt.id = w.patient_id
    JOIN persons                per ON per.tenant_id = w.tenant_id AND per.id = pt.person_id
    JOIN providers              pr  ON pr.tenant_id = w.tenant_id  AND pr.id = w.practitioner_id
    LEFT JOIN appointment_types at  ON at.tenant_id = w.tenant_id  AND at.id = w.appointment_type_id";

pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    new: &NewWaitingListEntry,
    by: Uuid,
) -> Result<WaitingListEntryResponse, sqlx::Error> {
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO waiting_list_entries (tenant_id, patient_id, practitioner_id, appointment_type_id, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    )
    .bind(tenant_id)
    .bind(new.patient_id)
    .bind(new.practitioner_id)
    .bind(new.appointment_type_id)
    .bind(&new.notes)
    .bind(by)
    .fetch_one(&mut *conn)
    .await?;
    sqlx::query_as(&format!(
        "SELECT {ROW_COLUMNS} {ROW_JOINS} WHERE w.tenant_id = $1 AND w.id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_one(conn)
    .await
}

pub async fn list(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<Vec<WaitingListEntryResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {ROW_COLUMNS} {ROW_JOINS} WHERE w.tenant_id = $1 ORDER BY w.created_at"
    ))
    .bind(tenant_id)
    .fetch_all(conn)
    .await
}

/// Entries wanting an earlier slot with this practitioner: either for any
/// appointment type, or for the one just freed up.
pub async fn matches(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Uuid,
    appointment_type_id: Option<Uuid>,
) -> Result<Vec<WaitingListEntryResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {ROW_COLUMNS} {ROW_JOINS}
         WHERE w.tenant_id = $1 AND w.practitioner_id = $2
           AND (w.appointment_type_id IS NULL OR w.appointment_type_id = $3)
         ORDER BY w.created_at"
    ))
    .bind(tenant_id)
    .bind(practitioner_id)
    .bind(appointment_type_id)
    .fetch_all(conn)
    .await
}

pub async fn delete(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<bool, sqlx::Error> {
    let result = sqlx::query("DELETE FROM waiting_list_entries WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(id)
        .execute(conn)
        .await?;
    Ok(result.rows_affected() > 0)
}
