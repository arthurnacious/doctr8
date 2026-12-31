use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::AccessLogEntry;

/// `audit_log.action` values that represent "opened this patient's clinical
/// record" (see the clinical modules' `list_for_person`/`trend_for_person`
/// methods). Deliberately excludes practice-level reads (e.g. template
/// lists) and write-type events (e.g. `"encounters.started"`).
const CLINICAL_VIEW_ACTIONS: &[&str] = &[
    "encounters.list_viewed",
    "vitals.trend_viewed",
    "allergies.viewed",
    "chronic_conditions.viewed",
    "letter.list_viewed",
];

pub async fn list_for_person(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
    limit: i64,
) -> Result<Vec<AccessLogEntry>, sqlx::Error> {
    sqlx::query_as(
        "SELECT al.id, al.action, al.actor_user_id,
                u.full_name AS actor_name, u.email::text AS actor_email,
                al.created_at AS viewed_at
           FROM audit_log al
           LEFT JOIN users u ON u.id = al.actor_user_id
          WHERE al.tenant_id = $1 AND al.entity_type = 'person' AND al.entity_id = $2
            AND al.action = ANY($3)
          ORDER BY al.created_at DESC
          LIMIT $4",
    )
    .bind(tenant_id)
    .bind(person_id)
    .bind(CLINICAL_VIEW_ACTIONS)
    .bind(limit)
    .fetch_all(conn)
    .await
}
