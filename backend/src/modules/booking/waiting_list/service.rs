use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{WaitingListEntryInput, WaitingListEntryResponse, WaitingListFilter},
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
        booking::appointment_types,
        people::patients,
    },
};

#[derive(Clone)]
pub struct WaitingListService {
    pool: PgPool,
}

impl WaitingListService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn add(
        &self,
        actor: &TenantUser,
        input: WaitingListEntryInput,
    ) -> AppResult<WaitingListEntryResponse> {
        let new = input.validate()?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        if patients::repository::find(&mut tx, t, new.patient_id)
            .await?
            .is_none()
        {
            return Err(AppError::NotFound("patient"));
        }
        providers::service::usable(
            &mut tx,
            t,
            new.practitioner_id,
            Some(ProviderKind::Practice),
            "practitioner",
        )
        .await?;
        if let Some(at_id) = new.appointment_type_id {
            let at = appointment_types::repository::find(&mut tx, t, at_id)
                .await?
                .ok_or(AppError::NotFound("appointment type"))?;
            if !at.is_active {
                return Err(AppError::validation("That appointment type is inactive"));
            }
        }

        let row = repo::insert(&mut tx, t, &new, actor.user_id).await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "waiting_list.added",
            "waiting_list_entry",
            row.id,
            json!({"practitioner_id": row.practitioner_id}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn list(&self, actor: &TenantUser) -> AppResult<Vec<WaitingListEntryResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list(&mut tx, actor.tenant_id).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn matches(
        &self,
        actor: &TenantUser,
        f: WaitingListFilter,
    ) -> AppResult<Vec<WaitingListEntryResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::matches(
            &mut tx,
            actor.tenant_id,
            f.practitioner_id,
            f.appointment_type_id,
        )
        .await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn remove(&self, actor: &TenantUser, id: Uuid) -> AppResult<()> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        if !repo::delete(&mut tx, actor.tenant_id, id).await? {
            return Err(AppError::NotFound("waiting list entry"));
        }
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "waiting_list.removed",
            "waiting_list_entry",
            id,
            json!({}),
        )
        .await?;
        tx.commit().await?;
        Ok(())
    }
}
