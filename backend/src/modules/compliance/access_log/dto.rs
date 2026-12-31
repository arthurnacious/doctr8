use chrono::{DateTime, Utc};
use serde::Serialize;
use uuid::Uuid;

/// One "someone viewed this patient's clinical record" entry. `actor_name`
/// and `actor_email` are `None` only if the acting user's account has since
/// been deleted (`audit_log.actor_user_id` is `ON DELETE SET NULL`).
#[derive(Serialize, sqlx::FromRow)]
pub struct AccessLogEntry {
    pub id: Uuid,
    pub action: String,
    pub actor_user_id: Option<Uuid>,
    pub actor_name: Option<String>,
    pub actor_email: Option<String>,
    pub viewed_at: DateTime<Utc>,
}
