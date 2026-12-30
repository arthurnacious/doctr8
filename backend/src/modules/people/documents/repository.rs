use chrono::Utc;
use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{DocumentResponse, NewDocument};

const COLUMNS: &str = "id, person_id, encounter_id, doc_type, original_filename, content_type, size_bytes, note, uploaded_by, created_at";

#[allow(clippy::too_many_arguments)]
pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
    id: Uuid,
    object_key: &str,
    new: &NewDocument,
    uploaded_by: Uuid,
) -> Result<DocumentResponse, sqlx::Error> {
    sqlx::query_as(&format!(
        "INSERT INTO documents (id, tenant_id, person_id, encounter_id, doc_type, object_key, original_filename,
                                 content_type, size_bytes, note, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING {COLUMNS}"
    ))
    .bind(id)
    .bind(tenant_id)
    .bind(person_id)
    .bind(new.encounter_id)
    .bind(new.doc_type)
    .bind(object_key)
    .bind(&new.original_filename)
    .bind(new.content_type)
    .bind(new.size_bytes)
    .bind(&new.note)
    .bind(uploaded_by)
    .fetch_one(conn)
    .await
}

/// Active documents for a person, newest first.
pub async fn list(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
) -> Result<Vec<DocumentResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM documents
          WHERE tenant_id = $1 AND person_id = $2 AND status = 'active'
          ORDER BY created_at DESC"
    ))
    .bind(tenant_id)
    .bind(person_id)
    .fetch_all(conn)
    .await
}

/// Active documents attached to one visit, newest first.
pub async fn list_for_encounter(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    encounter_id: Uuid,
) -> Result<Vec<DocumentResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM documents
          WHERE tenant_id = $1 AND encounter_id = $2 AND status = 'active'
          ORDER BY created_at DESC"
    ))
    .bind(tenant_id)
    .bind(encounter_id)
    .fetch_all(conn)
    .await
}

/// The object key of an active document, scoped to the tenant.
pub async fn find_active(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<(Uuid, String, String)>, sqlx::Error> {
    sqlx::query_as(
        "SELECT person_id, object_key, original_filename FROM documents
          WHERE tenant_id = $1 AND id = $2 AND status = 'active'",
    )
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

/// `None` if it isn't active (already deleted, or doesn't exist here).
pub async fn soft_delete(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<Uuid>, sqlx::Error> {
    sqlx::query_scalar(
        "UPDATE documents SET status = 'deleted', deleted_at = $3
          WHERE tenant_id = $1 AND id = $2 AND status = 'active'
      RETURNING person_id",
    )
    .bind(tenant_id)
    .bind(id)
    .bind(Utc::now())
    .fetch_optional(conn)
    .await
}
