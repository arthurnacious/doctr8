use chrono::{DateTime, Utc};
use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{NewReminderSetting, ReminderSettingResponse};

const SELECT_SETTING: &str = "
    SELECT id, channel, lead_minutes, is_active, created_at, updated_at
      FROM reminder_settings
";

pub async fn list_settings(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<Vec<ReminderSettingResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "{SELECT_SETTING} WHERE tenant_id = $1 ORDER BY lead_minutes, channel"
    ))
    .bind(tenant_id)
    .fetch_all(conn)
    .await
}

pub async fn find_setting(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<ReminderSettingResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "{SELECT_SETTING} WHERE tenant_id = $1 AND id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

pub async fn insert_setting(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    new: &NewReminderSetting,
    by: Uuid,
) -> Result<ReminderSettingResponse, sqlx::Error> {
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO reminder_settings (tenant_id, channel, lead_minutes, created_by)
         VALUES ($1, $2, $3, $4) RETURNING id",
    )
    .bind(tenant_id)
    .bind(new.channel.as_str())
    .bind(new.lead_minutes)
    .bind(by)
    .fetch_one(&mut *conn)
    .await?;
    Ok(find_setting(conn, tenant_id, id)
        .await?
        .expect("just inserted"))
}

pub async fn set_setting_active(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    is_active: bool,
) -> Result<Option<ReminderSettingResponse>, sqlx::Error> {
    sqlx::query("UPDATE reminder_settings SET is_active = $3 WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(id)
        .bind(is_active)
        .execute(&mut *conn)
        .await?;
    find_setting(conn, tenant_id, id).await
}

pub async fn delete_setting(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<bool, sqlx::Error> {
    let result = sqlx::query("DELETE FROM reminder_settings WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(id)
        .execute(conn)
        .await?;
    Ok(result.rows_affected() > 0)
}

pub struct ActiveSetting {
    pub channel: String,
    pub lead_minutes: i32,
}

pub async fn active_settings(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<Vec<ActiveSetting>, sqlx::Error> {
    sqlx::query_as!(
        ActiveSetting,
        "SELECT channel, lead_minutes FROM reminder_settings WHERE tenant_id = $1 AND is_active",
        tenant_id
    )
    .fetch_all(conn)
    .await
}

/// Drops any reminders not yet sent for this appointment, so a reschedule
/// or cancellation starts from a clean slate.
pub async fn delete_pending(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    appointment_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM appointment_reminders WHERE tenant_id = $1 AND appointment_id = $2 AND status = 'pending'")
        .bind(tenant_id)
        .bind(appointment_id)
        .execute(conn)
        .await?;
    Ok(())
}

pub async fn skip_pending(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    appointment_id: Uuid,
    reason: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE appointment_reminders SET status = 'skipped', skip_reason = $3
         WHERE tenant_id = $1 AND appointment_id = $2 AND status = 'pending'",
    )
    .bind(tenant_id)
    .bind(appointment_id)
    .bind(reason)
    .execute(conn)
    .await?;
    Ok(())
}

pub async fn insert_reminder(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    appointment_id: Uuid,
    channel: &str,
    send_at: DateTime<Utc>,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO appointment_reminders (tenant_id, appointment_id, channel, send_at)
         VALUES ($1, $2, $3, $4)",
    )
    .bind(tenant_id)
    .bind(appointment_id)
    .bind(channel)
    .bind(send_at)
    .execute(conn)
    .await?;
    Ok(())
}

pub struct DueReminder {
    pub id: Uuid,
    pub appointment_id: Uuid,
    pub channel: String,
}

/// Reminders due now, re-checked against the appointment and patient so a
/// cancellation or a patient recorded as deceased after scheduling still
/// suppresses them. Locked and skipped so two dispatch ticks never race.
pub async fn due_reminders(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    now: DateTime<Utc>,
    limit: i64,
) -> Result<Vec<DueReminder>, sqlx::Error> {
    sqlx::query_as!(
        DueReminder,
        r#"
        SELECT ar.id, ar.appointment_id, ar.channel
          FROM appointment_reminders ar
          JOIN appointments a ON a.tenant_id = ar.tenant_id AND a.id = ar.appointment_id
          JOIN patients p ON p.tenant_id = ar.tenant_id AND p.id = a.patient_id
         WHERE ar.tenant_id = $1
           AND ar.status = 'pending'
           AND ar.send_at <= $2
           AND a.status NOT IN ('cancelled', 'no_show')
           AND p.inactive_reason IS DISTINCT FROM 'deceased'
         ORDER BY ar.send_at
         LIMIT $3
           FOR UPDATE OF ar SKIP LOCKED
        "#,
        tenant_id,
        now,
        limit
    )
    .fetch_all(conn)
    .await
}

pub async fn mark_sent(conn: &mut PgConnection, id: Uuid) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE appointment_reminders SET status = 'sent', sent_at = now() WHERE id = $1")
        .bind(id)
        .execute(conn)
        .await?;
    Ok(())
}

pub async fn mark_failed(
    conn: &mut PgConnection,
    id: Uuid,
    reason: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE appointment_reminders SET status = 'failed', skip_reason = $2 WHERE id = $1",
    )
    .bind(id)
    .bind(reason)
    .execute(conn)
    .await?;
    Ok(())
}

/// Every tenant, via `app.all_tenant_ids()` (SECURITY DEFINER): the
/// dispatch loop's connection has no RLS scope of its own, and `tenants`
/// has no policy for an unscoped read.
pub async fn all_tenant_ids(conn: &mut PgConnection) -> Result<Vec<Uuid>, sqlx::Error> {
    sqlx::query_scalar("SELECT * FROM app.all_tenant_ids()")
        .fetch_all(conn)
        .await
}
