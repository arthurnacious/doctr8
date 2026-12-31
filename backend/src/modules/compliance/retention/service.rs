use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{ResolveRetentionFlag, RetentionFlag, RetentionSettings, UpdateRetentionSettings},
    repository as repo,
};
use crate::{
    common::{audit, auth::TenantUser, db, error::AppError, error::AppResult},
    modules::{
        booking::reminders::repository::all_tenant_ids,
        compliance::data_requests::{self, dto::ValidNewDataRequest},
        people::persons,
    },
};

#[derive(Clone)]
pub struct RetentionService {
    pool: PgPool,
}

impl RetentionService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn get_settings(&self, actor: &TenantUser) -> AppResult<RetentionSettings> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let retention_months = repo::retention_months(&mut tx, actor.tenant_id).await?;
        tx.commit().await?;
        Ok(RetentionSettings { retention_months })
    }

    pub async fn update_settings(
        &self,
        actor: &TenantUser,
        req: UpdateRetentionSettings,
    ) -> AppResult<RetentionSettings> {
        let months = req.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        repo::set_retention_months(&mut tx, actor.tenant_id, months).await?;
        tx.commit().await?;
        Ok(RetentionSettings {
            retention_months: months,
        })
    }

    pub async fn list_pending_flags(&self, actor: &TenantUser) -> AppResult<Vec<RetentionFlag>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list_pending(&mut tx, actor.tenant_id).await?;
        tx.commit().await?;
        Ok(rows)
    }

    /// Reviewing a flag as `deletion_requested` raises a real deletion
    /// request and restricts processing immediately — reviewing it this
    /// way *is* "asking for the deletion", not a separate step.
    pub async fn resolve_flag(
        &self,
        actor: &TenantUser,
        id: Uuid,
        req: ResolveRetentionFlag,
    ) -> AppResult<RetentionFlag> {
        let decision = req.decision.as_str();
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let flag = repo::resolve(&mut tx, actor.tenant_id, id, decision, actor.user_id)
            .await?
            .ok_or(AppError::NotFound("retention flag"))?;
        if decision == "deletion_requested" {
            let new = ValidNewDataRequest {
                request_type: "deletion",
                notes: Some("Raised from retention review".into()),
            };
            data_requests::repository::insert(
                &mut tx,
                actor.tenant_id,
                flag.person_id,
                &new,
                actor.user_id,
            )
            .await?;
            persons::repository::restrict_processing(&mut tx, actor.tenant_id, flag.person_id)
                .await?;
        }
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "retention_flag.resolved",
            "person",
            flag.person_id,
            serde_json::json!({ "decision": decision }),
        )
        .await?;
        tx.commit().await?;
        Ok(flag)
    }
}

/// Periodically flags records past every practice's retention period, for
/// an owner to review — never deletes anything itself.
pub async fn run_retention_review_loop(pool: PgPool, tick: std::time::Duration) {
    scan_all_tenants(&pool).await;
    loop {
        tokio::time::sleep(tick).await;
        scan_all_tenants(&pool).await;
    }
}

async fn scan_all_tenants(pool: &PgPool) {
    let tenant_ids = {
        let mut conn = match pool.acquire().await {
            Ok(c) => c,
            Err(err) => {
                tracing::error!(%err, "retention review: couldn't acquire a connection to list tenants");
                return;
            }
        };
        match all_tenant_ids(&mut conn).await {
            Ok(ids) => ids,
            Err(err) => {
                tracing::error!(%err, "retention review: couldn't list tenants");
                return;
            }
        }
    };
    for tenant_id in tenant_ids {
        if let Err(err) = scan_tenant(pool, tenant_id).await {
            tracing::error!(%tenant_id, %err, "retention review failed for tenant");
        }
    }
}

async fn scan_tenant(pool: &PgPool, tenant_id: Uuid) -> AppResult<()> {
    let mut tx = db::begin(
        pool,
        db::Scope {
            user_id: None,
            tenant_id: Some(tenant_id),
        },
    )
    .await?;
    let flagged = repo::flag_past_retention(&mut tx, tenant_id).await?;
    tx.commit().await?;
    if flagged > 0 {
        tracing::info!(%tenant_id, flagged, "retention review: flagged records past retention");
    }
    Ok(())
}
