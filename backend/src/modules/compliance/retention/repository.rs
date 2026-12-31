use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::RetentionFlag;

pub async fn retention_months(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<i32, sqlx::Error> {
    sqlx::query_scalar("SELECT retention_months FROM tenants WHERE id = $1")
        .bind(tenant_id)
        .fetch_one(conn)
        .await
}

pub async fn set_retention_months(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    months: i32,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE tenants SET retention_months = $2 WHERE id = $1")
        .bind(tenant_id)
        .bind(months)
        .execute(conn)
        .await?;
    Ok(())
}

/// Flags every person whose last known activity (their most recent
/// encounter, or registration if they've never had one) is older than the
/// practice's retention period. Idempotent: `retention_flags` has one row
/// per person, so a person already flagged (reviewed or not) is skipped.
pub async fn flag_past_retention(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<u64, sqlx::Error> {
    let r = sqlx::query(
        "INSERT INTO retention_flags (tenant_id, person_id, last_activity_at)
         SELECT p.tenant_id, p.id, COALESCE(MAX(e.start_time), p.created_at)
           FROM persons p
           LEFT JOIN patients   pt ON pt.tenant_id = p.tenant_id AND pt.person_id = p.id
           LEFT JOIN encounters e  ON e.tenant_id = p.tenant_id AND e.patient_id = pt.id
          WHERE p.tenant_id = $1 AND p.merged_into_person_id IS NULL
          GROUP BY p.id
         HAVING COALESCE(MAX(e.start_time), p.created_at)
                < now() - (SELECT retention_months FROM tenants WHERE id = $1) * interval '1 month'
         ON CONFLICT (tenant_id, person_id) DO NOTHING",
    )
    .bind(tenant_id)
    .execute(conn)
    .await?;
    Ok(r.rows_affected())
}

pub async fn list_pending(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<Vec<RetentionFlag>, sqlx::Error> {
    sqlx::query_as(
        "SELECT rf.id, rf.person_id, p.first_name, p.last_name, rf.last_activity_at,
                rf.flagged_at, rf.reviewed_at, rf.reviewed_by, rf.decision
           FROM retention_flags rf
           JOIN persons p ON p.tenant_id = rf.tenant_id AND p.id = rf.person_id
          WHERE rf.tenant_id = $1 AND rf.reviewed_at IS NULL
          ORDER BY rf.flagged_at",
    )
    .bind(tenant_id)
    .fetch_all(conn)
    .await
}

pub async fn resolve(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    decision: &str,
    reviewed_by: Uuid,
) -> Result<Option<RetentionFlag>, sqlx::Error> {
    sqlx::query_as(
        "UPDATE retention_flags rf
            SET reviewed_at = now(), reviewed_by = $3, decision = $4
          WHERE rf.tenant_id = $1 AND rf.id = $2
          RETURNING rf.id, rf.person_id,
                    (SELECT first_name FROM persons WHERE id = rf.person_id) AS first_name,
                    (SELECT last_name  FROM persons WHERE id = rf.person_id) AS last_name,
                    rf.last_activity_at, rf.flagged_at, rf.reviewed_at, rf.reviewed_by, rf.decision",
    )
    .bind(tenant_id)
    .bind(id)
    .bind(reviewed_by)
    .bind(decision)
    .fetch_optional(conn)
    .await
}
