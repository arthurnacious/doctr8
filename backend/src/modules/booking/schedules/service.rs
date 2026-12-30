use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{
        WorkingHourExceptionFilter, WorkingHourExceptionInput, WorkingHourExceptionResponse,
        WorkingHourFilter, WorkingHourInput, WorkingHourResponse,
    },
    repository as repo,
};
use crate::{
    common::{
        audit,
        auth::TenantUser,
        db,
        error::{AppError, AppResult},
    },
    modules::{
        billing::providers::{self, dto::ProviderKind},
        booking::locations,
    },
};

#[derive(Clone)]
pub struct SchedulesService {
    pool: PgPool,
}

impl SchedulesService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn list(
        &self,
        actor: &TenantUser,
        provider_id: Uuid,
        f: WorkingHourFilter,
    ) -> AppResult<Vec<WorkingHourResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list(&mut tx, actor.tenant_id, provider_id, f.location_id).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn create(
        &self,
        actor: &TenantUser,
        provider_id: Uuid,
        input: WorkingHourInput,
    ) -> AppResult<WorkingHourResponse> {
        let new = input.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        providers::service::usable(
            &mut tx,
            actor.tenant_id,
            provider_id,
            Some(ProviderKind::Practice),
            "practitioner",
        )
        .await?;
        locations::service::usable(&mut tx, actor.tenant_id, new.location_id).await?;

        let existing = repo::list(&mut tx, actor.tenant_id, provider_id, None).await?;
        let overlaps = existing.iter().any(|h| {
            h.weekday == new.weekday && h.starts_at < new.ends_at && new.starts_at < h.ends_at
        });
        if overlaps {
            return Err(AppError::validation(
                "This overlaps another shift already set for that day",
            ));
        }

        let row = repo::insert(&mut tx, actor.tenant_id, provider_id, &new, actor.user_id).await?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "working_hours.created",
            "working_hours",
            row.id,
            json!({"provider_id": provider_id, "weekday": row.weekday}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn delete(&self, actor: &TenantUser, id: Uuid) -> AppResult<()> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = repo::delete(&mut tx, actor.tenant_id, id)
            .await?
            .ok_or(AppError::NotFound("working hours"))?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "working_hours.deleted",
            "working_hours",
            id,
            json!({"provider_id": row.provider_id, "weekday": row.weekday}),
        )
        .await?;
        tx.commit().await?;
        Ok(())
    }

    pub async fn list_exceptions(
        &self,
        actor: &TenantUser,
        f: WorkingHourExceptionFilter,
    ) -> AppResult<Vec<WorkingHourExceptionResponse>> {
        if f.to < f.from {
            return Err(AppError::validation("to must not be before from"));
        }
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows =
            repo::list_exceptions(&mut tx, actor.tenant_id, f.provider_id, f.from, f.to).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn create_exception(
        &self,
        actor: &TenantUser,
        location_id: Uuid,
        input: WorkingHourExceptionInput,
    ) -> AppResult<WorkingHourExceptionResponse> {
        let new = input.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        locations::service::usable(&mut tx, actor.tenant_id, location_id).await?;
        if let Some(provider_id) = new.provider_id {
            providers::service::usable(
                &mut tx,
                actor.tenant_id,
                provider_id,
                Some(ProviderKind::Practice),
                "practitioner",
            )
            .await?;
        }
        let row =
            repo::insert_exception(&mut tx, actor.tenant_id, location_id, &new, actor.user_id)
                .await?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "working_hour_exception.created",
            "working_hour_exception",
            row.id,
            json!({"location_id": location_id, "provider_id": row.provider_id, "kind": row.kind}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn delete_exception(&self, actor: &TenantUser, id: Uuid) -> AppResult<()> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = repo::delete_exception(&mut tx, actor.tenant_id, id)
            .await?
            .ok_or(AppError::NotFound("working hour exception"))?;
        audit::record(
            &mut tx, actor.tenant_id, actor.user_id, "working_hour_exception.deleted", "working_hour_exception", id,
            json!({"location_id": row.location_id, "provider_id": row.provider_id, "kind": row.kind}),
        ).await?;
        tx.commit().await?;
        Ok(())
    }
}
