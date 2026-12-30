use chrono::{DateTime, Duration as ChronoDuration, Utc};
use serde_json::json;
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use super::{
    dto::{Channel, ReminderSettingInput, ReminderSettingResponse, UpdateReminderSettingRequest},
    provider::ReminderProvider,
    repository as repo,
};
use crate::common::{
    audit,
    auth::TenantUser,
    db,
    error::{AppError, AppResult},
};

const UNIQUES: &[(&str, &str)] = &[(
    "reminder_settings_tenant_id_channel_lead_minutes_key",
    "That channel and lead time is already set up",
)];

#[derive(Clone)]
pub struct ReminderSettingsService {
    pool: PgPool,
}

impl ReminderSettingsService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn list(&self, actor: &TenantUser) -> AppResult<Vec<ReminderSettingResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list_settings(&mut tx, actor.tenant_id).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn create(
        &self,
        actor: &TenantUser,
        input: ReminderSettingInput,
    ) -> AppResult<ReminderSettingResponse> {
        let new = input.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = repo::insert_setting(&mut tx, actor.tenant_id, &new, actor.user_id)
            .await
            .map_err(crate::common::error::on_unique(UNIQUES))?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "reminder_setting.created",
            "reminder_setting",
            row.id,
            json!({"channel": row.channel, "lead_minutes": row.lead_minutes}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn set_active(
        &self,
        actor: &TenantUser,
        id: Uuid,
        input: UpdateReminderSettingRequest,
    ) -> AppResult<ReminderSettingResponse> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = repo::set_setting_active(&mut tx, actor.tenant_id, id, input.is_active)
            .await?
            .ok_or(AppError::NotFound("reminder setting"))?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "reminder_setting.updated",
            "reminder_setting",
            row.id,
            json!({"is_active": row.is_active}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn delete(&self, actor: &TenantUser, id: Uuid) -> AppResult<()> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        if !repo::delete_setting(&mut tx, actor.tenant_id, id).await? {
            return Err(AppError::NotFound("reminder setting"));
        }
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "reminder_setting.deleted",
            "reminder_setting",
            id,
            json!({}),
        )
        .await?;
        tx.commit().await?;
        Ok(())
    }
}

/// Schedules this appointment's reminders fresh, from the practice's active
/// settings at this moment. Called on booking and on reschedule — any
/// not-yet-sent reminders from a previous schedule are dropped first, so a
/// moved appointment doesn't also fire its old reminder times.
pub async fn schedule_reminders(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    appointment_id: Uuid,
    starts_at: DateTime<Utc>,
) -> AppResult<()> {
    repo::delete_pending(conn, tenant_id, appointment_id).await?;
    let settings = repo::active_settings(conn, tenant_id).await?;
    for setting in settings {
        let send_at = starts_at - ChronoDuration::minutes(i64::from(setting.lead_minutes));
        repo::insert_reminder(conn, tenant_id, appointment_id, &setting.channel, send_at).await?;
    }
    Ok(())
}

/// Cancelling or no-showing an appointment withdraws any reminder not yet
/// sent; a reminder already sent stays, as a record that it went out.
pub async fn skip_reminders(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    appointment_id: Uuid,
    reason: &str,
) -> AppResult<()> {
    repo::skip_pending(conn, tenant_id, appointment_id, reason).await?;
    Ok(())
}

/// Runs for the rest of the process's life: sends whatever reminder is due
/// in every tenant once now (in case the last tick was missed, e.g. after a
/// restart), then again every `tick`. A reminder is re-checked against the
/// appointment and patient right before sending (see
/// `repository::due_reminders`), so a cancellation or a patient recorded as
/// deceased after it was scheduled still suppresses it.
pub async fn run_reminder_dispatch_loop<P: ReminderProvider>(
    pool: PgPool,
    provider: P,
    tick: std::time::Duration,
) {
    dispatch_due_reminders(&pool, &provider).await;
    loop {
        tokio::time::sleep(tick).await;
        dispatch_due_reminders(&pool, &provider).await;
    }
}

async fn dispatch_due_reminders<P: ReminderProvider>(pool: &PgPool, provider: &P) {
    let tenant_ids = {
        let mut conn = match pool.acquire().await {
            Ok(c) => c,
            Err(err) => {
                tracing::error!(%err, "reminder dispatch: couldn't acquire a connection to list tenants");
                return;
            }
        };
        match repo::all_tenant_ids(&mut conn).await {
            Ok(ids) => ids,
            Err(err) => {
                tracing::error!(%err, "reminder dispatch: couldn't list tenants");
                return;
            }
        }
    };
    for tenant_id in tenant_ids {
        if let Err(err) = dispatch_due_reminders_for_tenant(pool, tenant_id, provider).await {
            tracing::error!(%tenant_id, %err, "reminder dispatch failed for tenant");
        }
    }
}

async fn dispatch_due_reminders_for_tenant<P: ReminderProvider>(
    pool: &PgPool,
    tenant_id: Uuid,
    provider: &P,
) -> AppResult<()> {
    let mut tx = db::begin(
        pool,
        db::Scope {
            user_id: None,
            tenant_id: Some(tenant_id),
        },
    )
    .await?;
    let due = repo::due_reminders(&mut tx, tenant_id, Utc::now(), 100).await?;
    for reminder in due {
        let channel = Channel::from_db(&reminder.channel)?;
        match provider.send(channel, reminder.appointment_id).await {
            Ok(()) => repo::mark_sent(&mut tx, reminder.id).await?,
            Err(err) => {
                tracing::warn!(reminder_id = %reminder.id, %err, "reminder send failed");
                repo::mark_failed(&mut tx, reminder.id, "send failed").await?;
            }
        }
    }
    tx.commit().await?;
    Ok(())
}
