use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{DataRequestResponse, ValidNewDataRequest};

const COLUMNS: &str = "id, person_id, request_type, status, notes, resolution,
    requested_by, requested_at, resolved_by, resolved_at";

pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
    new: &ValidNewDataRequest,
    requested_by: Uuid,
) -> Result<DataRequestResponse, sqlx::Error> {
    sqlx::query_as(&format!(
        "INSERT INTO data_subject_requests (tenant_id, person_id, request_type, notes, requested_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING {COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(person_id)
    .bind(new.request_type)
    .bind(&new.notes)
    .bind(requested_by)
    .fetch_one(conn)
    .await
}

/// Also used to record a completed export, which is created already
/// resolved (status `completed`, `resolved_at` set to the same moment).
pub async fn insert_completed(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
    request_type: &str,
    actor: Uuid,
) -> Result<DataRequestResponse, sqlx::Error> {
    sqlx::query_as(&format!(
        "INSERT INTO data_subject_requests
                (tenant_id, person_id, request_type, status, requested_by, resolved_by, resolved_at)
         VALUES ($1, $2, $3, 'completed', $4, $4, now())
         RETURNING {COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(person_id)
    .bind(request_type)
    .bind(actor)
    .fetch_one(conn)
    .await
}

pub async fn list_for_person(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
) -> Result<Vec<DataRequestResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM data_subject_requests
          WHERE tenant_id = $1 AND person_id = $2
          ORDER BY requested_at DESC"
    ))
    .bind(tenant_id)
    .bind(person_id)
    .fetch_all(conn)
    .await
}

pub async fn resolve(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    status: &str,
    resolution: Option<&str>,
    resolved_by: Uuid,
) -> Result<Option<DataRequestResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "UPDATE data_subject_requests
            SET status = $3,
                resolution = coalesce($4, resolution),
                resolved_by = CASE WHEN $3 = 'in_progress' THEN resolved_by ELSE $5 END,
                resolved_at = CASE WHEN $3 = 'in_progress' THEN resolved_at ELSE now() END
          WHERE tenant_id = $1 AND id = $2
          RETURNING {COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(id)
    .bind(status)
    .bind(resolution)
    .bind(resolved_by)
    .fetch_optional(conn)
    .await
}
