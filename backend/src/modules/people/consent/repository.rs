use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{ConsentResponse, NewConsent};

const COLUMNS: &str = "id, person_id, consent_type, status, note, recorded_by, recorded_at";

pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
    new: &NewConsent,
    recorded_by: Uuid,
) -> Result<ConsentResponse, sqlx::Error> {
    sqlx::query_as(&format!(
        "INSERT INTO consent_records (tenant_id, person_id, consent_type, status, note, recorded_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING {COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(person_id)
    .bind(new.consent_type)
    .bind(new.status)
    .bind(&new.note)
    .bind(recorded_by)
    .fetch_one(conn)
    .await
}

/// Full consent history for a person, newest first. The current state for
/// a consent type is simply its first (most recent) row here.
pub async fn list(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
) -> Result<Vec<ConsentResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM consent_records
          WHERE tenant_id = $1 AND person_id = $2
          ORDER BY recorded_at DESC"
    ))
    .bind(tenant_id)
    .bind(person_id)
    .fetch_all(conn)
    .await
}
